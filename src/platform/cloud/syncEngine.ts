/**
 * The sync engine.
 *
 * One loop, every 45 seconds and on every meaningful local edit:
 *
 *   pull (only sections that changed)  →  three-way merge  →  push  →  apply
 *
 * Guarantees
 * ----------
 *  • The app never waits for the network: all writes happen locally first and
 *    are pushed from a debounce.
 *  • A failed sync is retried; nothing is dropped.
 *  • Concurrent edits on two devices are merged per subject / unit / topic, and
 *    every unresolved difference is preserved in the conflict list.
 *  • A push can never blind-overwrite another device: it must name the version
 *    it merged against (409 → merge → retry, up to four times).
 *  • Cloud data is swapped into the running app IN PLACE (rehydrateApp) — the app never reloads, so the screen,
 *    the open sheet and the signed-in session survive every background sync. An edit made in the very instant the
 *    merge lands is merged back in, never dropped.
 */
import { useSyncExternalStore } from 'react';
import { CloudError } from './http';
import { pullDoc, pushDoc, listRevisions, restoreRevisionRemote, wipeRemote, type RemoteDoc } from './remote';
import { createPreMigrationBackup, deleteSafetyCopy, listSafetyCopies, markMigrationVerified, saveSafetyCopy } from './migrate';
import { getSession } from './session';
import { getCloudAuthState } from './authStore';
import { getCloudEndpoint, isCloudConfigured } from './config';
import { getDeviceIdentity } from './device';
import { flushPendingWrites, notifyLocalChange, onLateEdit, onLocalChange, rehydrateApp, setSyncWriteGuard, type PendingEdit } from './changeBus';
import { deepEqual, MergeConflict } from './merge3';
import { mergeSections } from './mergeSections';
import {
  SYNC_SECTION_MAP, SYNC_SECTIONS, SyncMeta,
  clearBase, clearMeta, fingerprint, loadBase, loadMeta, readAllLocalSections,
  readSectionValue, removeSectionValue, saveBase, saveMeta, unreadableLocalSections, writeSectionValue,
} from './sections';
import { getConnectivity, subscribeConnectivity } from '../connectivity';

export type SyncPhase =
  | 'disabled'      // no account / no server
  | 'idle'          // ready, nothing happening
  | 'paused'        // auto-sync off
  | 'syncing'
  | 'synced'
  | 'pending'       // local edits waiting for the next push
  | 'offline'
  | 'error'
  | 'needs-choice'; // first sync against an account that already has data

export interface SyncConflictRecord {
  id: string;
  at: string;
  key: string;
  label: string;
  path: string;
  resolution: 'local' | 'remote';
  localPreview: string;
  remotePreview: string;
  basePreview: string;
  /** Full values, kept only when small enough to be useful in the UI. */
  local?: unknown;
  remote?: unknown;
}

export interface PendingChoice {
  localSections: number;
  remoteSections: number;
  remoteVersion: number;
  remoteUpdatedAt: string | null;
}

export interface SyncState {
  phase: SyncPhase;
  endpoint: string;
  deviceId: string;
  lastSyncAt: string | null;
  lastPushAt: string | null;
  lastReason: string | null;
  version: number;
  pendingKeys: string[];
  conflictCount: number;
  conflicts: SyncConflictRecord[];
  error: string | null;
  online: boolean;
  autoSync: boolean;
  needsChoice: PendingChoice | null;
  dataAppliedAt: string | null;
  appliedKeys: string[];
}

const CONFLICTS_KEY = 'rj-sync-conflicts-v1';
const AUTOSYNC_KEY = 'rj-cloud-autosync-v1';
const POLL_MS = 45_000;
const LOCAL_DEBOUNCE_MS = 2500;
const MAX_CONFLICTS = 40;

export interface SyncResult {
  ok: boolean;
  reason: string;
  version?: number;
  pushed?: string[];
  pulled?: string[];
  conflicts?: number;
  error?: string;
  skipped?: boolean;
}

/* ── state ──────────────────────────────────────────────────────────── */

function readConflicts(): SyncConflictRecord[] {
  try {
    const raw = localStorage.getItem(CONFLICTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, MAX_CONFLICTS) : [];
  } catch { return []; }
}

function readAutoSync(): boolean {
  try { return localStorage.getItem(AUTOSYNC_KEY) !== 'off'; } catch { return true; }
}

const initialMeta = loadMeta();
const initialConflicts = readConflicts();

let state: SyncState = {
  phase: !getSession() ? 'disabled' : readAutoSync() ? 'idle' : 'paused',
  endpoint: getCloudEndpoint(),
  deviceId: getDeviceIdentity().id,
  lastSyncAt: initialMeta.lastSyncAt,
  lastPushAt: null,
  lastReason: null,
  version: initialMeta.version,
  pendingKeys: [],
  conflicts: initialConflicts,
  conflictCount: initialConflicts.length,
  error: null,
  online: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
  autoSync: readAutoSync(),
  needsChoice: null,
  dataAppliedAt: null,
  appliedKeys: [],
};

const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) {
    try { listener(); } catch { /* ignore */ }
  }
}

function setState(patch: Partial<SyncState>): void {
  state = { ...state, ...patch };
  emit();
}

export function getSyncState(): SyncState {
  return state;
}

export function subscribeSync(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useSyncState(): SyncState {
  return useSyncExternalStore(subscribeSync, getSyncState, getSyncState);
}

function persistConflicts(conflicts: SyncConflictRecord[]): void {
  const capped = conflicts.slice(0, MAX_CONFLICTS);
  try { localStorage.setItem(CONFLICTS_KEY, JSON.stringify(capped)); } catch { /* ignore */ }
  setState({ conflicts: capped, conflictCount: capped.length });
}

export function clearConflicts(): void {
  persistConflicts([]);
}

/* ── local change detection ─────────────────────────────────────────── */

export function getLocalPendingKeys(): string[] {
  const meta = loadMeta();
  const local = readAllLocalSections();
  const pending: string[] = [];
  for (const def of SYNC_SECTIONS) {
    const value = local[def.key];
    const last = meta.localFingerprints[def.key];
    if (value === undefined) {
      if (last !== undefined) pending.push(def.key);
      continue;
    }
    if (last === undefined || fingerprint(value) !== last) pending.push(def.key);
  }
  return pending;
}

function refreshPending(): void {
  const pending = getLocalPendingKeys();
  setState({ pendingKeys: pending });
  if (state.phase === 'synced' && pending.length > 0 && state.autoSync) setState({ phase: 'pending' });
}

/* ── helpers ────────────────────────────────────────────────────────── */

function preview(value: unknown): string {
  if (value === undefined) return 'removed';
  if (value === null) return 'empty';
  if (typeof value === 'string') return value.length > 60 ? `${value.slice(0, 57)}…` : value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return `${value.length} item${value.length === 1 ? '' : 's'}`;
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (typeof obj.name === 'string') return obj.name;
    if (typeof obj.date === 'string') return obj.date;
    if (typeof obj.title === 'string') return String(obj.title);
    return `${Object.keys(obj).length} fields`;
  }
  return String(value);
}

function recordConflicts(key: string, conflicts: MergeConflict[]): SyncConflictRecord[] {
  const def = SYNC_SECTION_MAP[key];
  const at = new Date().toISOString();
  return conflicts.map((conflict, index) => {
    const small = (value: unknown): unknown => {
      try { return JSON.stringify(value ?? null).length <= 2048 ? value : undefined; } catch { return undefined; }
    };
    return {
      id: `${key}:${conflict.path}:${index}:${Date.now()}`,
      at,
      key,
      label: def?.label ?? key,
      path: conflict.path || key,
      resolution: conflict.resolution,
      localPreview: preview(conflict.local),
      remotePreview: preview(conflict.remote),
      basePreview: preview(conflict.base),
      local: small(conflict.local),
      remote: small(conflict.remote),
    };
  });
}

function applySectionsToDevice(target: Record<string, unknown>, skip: ReadonlySet<string> = new Set()): string[] {
  const changed: string[] = [];
  setSyncWriteGuard(true);
  try {
    for (const def of SYNC_SECTIONS) {
      if (skip.has(def.key)) continue;   // changed on this device while we were syncing → newer than this merge
      const next = target[def.key];
      const currentRaw = (() => { try { return localStorage.getItem(def.key); } catch { return null; } })();
      const current = (() => {
        if (currentRaw === null) return undefined;
        if (def.type === 'string') return currentRaw;
        try { return JSON.parse(currentRaw); } catch { return undefined; }
      })();
      if (next === undefined) {
        if (currentRaw !== null) { removeSectionValue(def); changed.push(def.key); }
        continue;
      }
      if (current !== undefined && fingerprint(current) === fingerprint(next)) continue;
      writeSectionValue(def, next);
      changed.push(def.key);
    }
  } finally {
    setSyncWriteGuard(false);
  }
  return changed;
}

/** What the last swap started from, so an edit discovered a moment later can still be merged against it. */
let lastSwap: { startedFrom: Record<string, unknown>; at: number } | null = null;
const LATE_EDIT_WINDOW_MS = 15_000;

/**
 * Merge edits that were on screen but not saved when cloud data landed into the data that now fills the screen.
 * Three-way: the device copy the sync started from is the common ancestor, the on-screen value is "mine", and what
 * is now on disk (the cloud merge) is "theirs". Returns the keys whose value changed (written, shown, to be uploaded).
 */
function recoverEdits(
  edits: PendingEdit[],
  current: (key: string) => unknown,
  startedFrom: Record<string, unknown>,
): { recovered: string[]; conflicts: SyncConflictRecord[] } {
  const known = edits.filter(edit => !!SYNC_SECTION_MAP[edit.key]);
  if (known.length === 0) return { recovered: [], conflicts: [] };
  const baseSub: Record<string, unknown> = {};
  const localSub: Record<string, unknown> = {};
  const remoteSub: Record<string, unknown> = {};
  for (const edit of known) {
    baseSub[edit.key] = startedFrom[edit.key];
    localSub[edit.key] = edit.value;
    remoteSub[edit.key] = current(edit.key);
  }
  const result = mergeSections({ base: baseSub, local: localSub, remote: remoteSub });
  const overlay: Record<string, unknown> = {};
  const recovered: string[] = [];
  for (const edit of known) {
    const value = result.merged[edit.key];
    if (value === undefined || deepEqual(value, remoteSub[edit.key])) continue;
    overlay[edit.key] = value;
    recovered.push(edit.key);
  }
  if (recovered.length) {
    // Write ONLY the recovered sections (everything else is skipped, never deleted), then show them.
    const skip = new Set(SYNC_SECTIONS.map(def => def.key).filter(key => !recovered.includes(key)));
    applySectionsToDevice(overlay, skip);
    rehydrateApp(recovered);
  }
  const conflicts: SyncConflictRecord[] = [];
  for (const c of result.conflicts) conflicts.push(...recordConflicts(c.key, c.conflicts));
  return { recovered, conflicts };
}

/**
 * Write the merged data to disk AND hand it to the running app, in one synchronous step (no await in between, so
 * no stale in-memory value can be saved over it). Returns the sections that changed.
 *
 * An edit that was on screen but not yet saved when the data landed comes back from the app as a "pending edit".
 * It is merged into the new data, written, and queued for upload — so the student's last keystroke is never lost
 * to a background sync.
 */
function applyMergedToApp(
  merged: Record<string, unknown>,
  skip: ReadonlySet<string>,
  startedFrom: Record<string, unknown>,
): { applied: string[]; recovered: string[]; conflicts: SyncConflictRecord[] } {
  const applied = applySectionsToDevice(merged, skip);
  if (applied.length === 0) return { applied, recovered: [], conflicts: [] };
  lastSwap = { startedFrom, at: Date.now() };
  const pending = rehydrateApp(applied);
  const { recovered, conflicts } = recoverEdits(pending, key => merged[key], startedFrom);
  return { applied, recovered, conflicts };
}

// An update React had queued but not rendered yet when the swap happened is discovered as the swap renders.
onLateEdit(edit => {
  if (!lastSwap || Date.now() - lastSwap.at > LATE_EDIT_WINDOW_MS) return;
  const { recovered, conflicts } = recoverEdits([edit], key => { const def = SYNC_SECTION_MAP[key]; return def ? readSectionValue(def) : undefined; }, lastSwap.startedFrom);
  if (conflicts.length) persistConflicts([...conflicts, ...state.conflicts].slice(0, MAX_CONFLICTS));
  if (recovered.length) notifyLocalChange();
});

function remoteFromDoc(doc: RemoteDoc, base: Record<string, unknown>): Record<string, unknown> {
  const remote: Record<string, unknown> = { ...base, ...(doc.data ?? {}) };
  for (const key of doc.changedKeys ?? []) {
    if (!(key in (doc.data ?? {}))) delete remote[key];
  }
  return remote;
}

/* ── engine lifecycle ───────────────────────────────────────────────── */

let started = false;
let pollTimer: ReturnType<typeof setInterval> | null = null;
let localTimer: ReturnType<typeof setTimeout> | null = null;
let unsubscribers: Array<() => void> = [];
let running: Promise<SyncResult> | null = null;
let queued = false;
let pendingChoice: { remote: Record<string, unknown>; local: Record<string, unknown>; base: Record<string, unknown>; doc: RemoteDoc } | null = null;

/* ── self-healing retry: a slow or briefly unreachable server is retried quietly (4 s → 10 s → 30 s → 60 s) ── */

const RETRY_STEPS_MS = [4_000, 10_000, 30_000, 60_000];
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retryStep = 0;

function clearRetry(): void {
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
}

function isTransient(err: unknown): boolean {
  if (!(err instanceof CloudError)) return false;
  if (err.code === 'timeout' || err.code === 'offline') return true;
  return err.status >= 500;
}

function scheduleRetry(err: unknown): void {
  clearRetry();
  if (!started || !readAutoSync() || !isTransient(err)) return;
  // Truly offline: the connectivity monitor starts a sync the moment the network is back.
  if (err instanceof CloudError && err.code === 'offline' && getConnectivity().status === 'offline') return;
  const delay = RETRY_STEPS_MS[Math.min(retryStep, RETRY_STEPS_MS.length - 1)];
  retryStep += 1;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (document.visibilityState === 'visible') void syncNow('retry');
  }, delay);
}

function setOnline(online: boolean): void {
  setState({ online, ...(online ? {} : { phase: getSession() ? 'offline' : 'disabled' }) });
}

export function startSyncEngine(): void {
  if (started) return;
  const session = getSession();
  if (!session) { setState({ phase: 'disabled' }); return; }
  started = true;
  setState({ phase: readAutoSync() ? 'idle' : 'paused', endpoint: getCloudEndpoint(), deviceId: getDeviceIdentity().id, error: null });

  const onVisibility = () => {
    if (document.visibilityState === 'visible' && readAutoSync()) void syncNow('visible');
  };
  const onOnline = () => { setOnline(true); if (readAutoSync()) void syncNow('online'); };
  const onOffline = () => setOnline(false);
  const onLocal = () => {
    refreshPending();
    if (!readAutoSync()) return;
    if (localTimer) clearTimeout(localTimer);
    localTimer = setTimeout(() => { void syncNow('local-change'); }, LOCAL_DEBOUNCE_MS);
  };
  const onEndpointChange = () => setState({ endpoint: getCloudEndpoint() });

  // Real connectivity (device online AND cloud answering): pause when offline, sync the moment it recovers.
  let lastNet = getConnectivity().status;
  const onNet = () => {
    const next = getConnectivity().status;
    const prev = lastNet;
    lastNet = next;
    if (next === prev) return;
    setOnline(next !== 'offline');
    if (next === 'online' && prev !== 'online' && readAutoSync()) void syncNow('online');
  };
  unsubscribers.push(subscribeConnectivity(onNet));

  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);
  window.addEventListener('rj:cloud-endpoint-changed', onEndpointChange);
  unsubscribers.push(onLocalChange(onLocal));
  unsubscribers.push(() => document.removeEventListener('visibilitychange', onVisibility));
  unsubscribers.push(() => window.removeEventListener('online', onOnline));
  unsubscribers.push(() => window.removeEventListener('offline', onOffline));
  unsubscribers.push(() => window.removeEventListener('rj:cloud-endpoint-changed', onEndpointChange));

  pollTimer = setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    if (!readAutoSync()) return;
    void syncNow('poll');
  }, POLL_MS);

  refreshPending();
  void syncNow('boot');
}

export function stopSyncEngine(): void {
  started = false;
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
  if (localTimer) { clearTimeout(localTimer); localTimer = null; }
  clearRetry();
  retryStep = 0;
  for (const off of unsubscribers) { try { off(); } catch { /* ignore */ } }
  unsubscribers = [];
  queued = false;
  running = null;
  pendingChoice = null;
  // No reload is coming after this point: let normal saves resume.
  setSyncWriteGuard(false);
  setState({ phase: 'disabled', needsChoice: null, pendingKeys: [], error: null });
}

export function setAutoSync(enabled: boolean): void {
  try { localStorage.setItem(AUTOSYNC_KEY, enabled ? 'on' : 'off'); } catch { /* ignore */ }
  setState({ autoSync: enabled, phase: enabled ? (getSession() ? 'idle' : 'disabled') : 'paused' });
  if (enabled && getSession()) void syncNow('auto-sync-enabled');
}

/* ── the sync itself ────────────────────────────────────────────────── */

export function syncNow(reason = 'manual'): Promise<SyncResult> {
  if (running) {
    queued = true;
    return running;
  }
  if (!getSession()) {
    setState({ phase: 'disabled' });
    return Promise.resolve({ ok: false, reason, skipped: true, error: 'Not signed in' });
  }
  if (!isCloudConfigured()) {
    setState({ phase: 'error', error: 'Cloud sync is not set up in this build.' });
    return Promise.resolve({ ok: false, reason, skipped: true, error: 'Cloud not configured' });
  }
  running = performSync(reason)
    .then(result => {
      if (result.ok) { retryStep = 0; clearRetry(); }
      return result;
    })
    .catch((err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      const phase: SyncPhase = err instanceof CloudError && err.code === 'offline' ? 'offline' : 'error';
      setState({ phase, error: message, lastReason: reason });
      const meta = loadMeta();
      saveMeta({ ...meta, lastError: message });
      scheduleRetry(err);
      return { ok: false, reason, error: message };
    })
    .finally(() => {
      running = null;
      if (queued) {
        queued = false;
        setTimeout(() => { void syncNow('queued'); }, 400);
      }
    });
  return running;
}

async function performSync(reason: string): Promise<SyncResult> {
  const session = getSession();
  if (!session) return { ok: false, reason, skipped: true, error: 'Not signed in' };

  setState({ phase: 'syncing', error: null, lastReason: reason, endpoint: getCloudEndpoint() });

  let meta = loadMeta();
  if (meta.userId && meta.userId !== session.user.id) {
    // A different account signed in on this device: never mix their base data.
    await clearBase();
    clearMeta();
    meta = loadMeta();
  }
  const endpoint = session.endpoint || getCloudEndpoint();
  if (meta.endpoint && meta.endpoint !== endpoint) {
    await clearBase();
    clearMeta();
    meta = loadMeta();
  }

  const base = await loadBase();

  const haveParts = SYNC_SECTIONS
    .map(def => (meta.serverHashes[def.key] ? `${def.key}:${meta.serverHashes[def.key]}` : null))
    .filter(Boolean) as string[];
  const have = haveParts.join(',');
  const doc = await pullDoc(have);
  const remote = remoteFromDoc(doc, base);
  // Read the device data AFTER the network round-trip: the app keeps writing while we wait
  // (default values at start-up, edits), and the merge must start from the freshest copy.
  flushPendingWrites();   // an edit from the last second is still in memory — put it on disk so it is merged, not dropped
  const local = readAllLocalSections();

  const localCount = Object.keys(local).length;
  const remoteCount = Object.keys(remote).length;

  const localDiffers = SYNC_SECTIONS.some(def => !deepEqual(local[def.key] ?? null, remote[def.key] ?? null));

  // First contact with an account that already holds data: ask, never guess.
  if (!meta.userId && localCount > 0 && remoteCount > 0 && localDiffers && !meta.firstSyncDecision) {
    pendingChoice = { remote, local, base, doc };
    setState({
      phase: 'needs-choice',
      needsChoice: {
        localSections: localCount,
        remoteSections: remoteCount,
        remoteVersion: doc.version,
        remoteUpdatedAt: doc.updatedAt ?? null,
      },
      version: doc.version,
      lastReason: reason,
    });
    return { ok: false, reason, skipped: true, error: 'Choose how to combine this device with the cloud copy.' };
  }

  // First time THIS account touches THIS device: keep an untouched copy of the
  // on-device data before anything is merged or uploaded (see migrate.ts).
  const firstContact = !meta.userId || !meta.lastSyncAt;   // no successful sync of this account on this device yet
  if (firstContact && localCount > 0) await createPreMigrationBackup(session.user.id, local);

  const decision = meta.firstSyncDecision ?? (remoteCount === 0 ? 'device' : 'merge');
  // The cloud only wins a disagreement for SETTINGS on a device that is joining an account (its settings are start-up
  // defaults). Study data — time, sessions, topics, moods — always keeps what this device recorded.
  const preferRemote = (key: string) => firstContact && decision === 'merge' && SYNC_SECTION_MAP[key]?.group === 'preferences';
  const unreadable = unreadableLocalSections();

  let merged: Record<string, unknown> = {};
  const newConflicts: SyncConflictRecord[] = [];

  if (decision === 'cloud') {
    merged = { ...remote };
  } else if (decision === 'device') {
    merged = { ...local };
  } else {
    const result = mergeSections({ base, local, remote, preferRemote, unreadable });
    merged = result.merged;
    for (const c of result.conflicts) newConflicts.push(...recordConflicts(c.key, c.conflicts));
  }

  // Work out what the server is missing.
  const sections: Record<string, { value: unknown; updatedAt: string }> = {};
  const now = new Date().toISOString();
  for (const def of SYNC_SECTIONS) {
    const value = merged[def.key];
    if (value === undefined) continue;
    const remoteValue = remote[def.key];
    if (decision === 'device' || remoteValue === undefined || fingerprint(value) !== fingerprint(remoteValue)) {
      sections[def.key] = { value, updatedAt: now };
    }
  }
  let deletions = Object.keys(remote).filter(key => merged[key] === undefined && SYNC_SECTION_MAP[key]);

  let version = doc.version;
  let appliedToServer: string[] = [];
  let serverSections = doc.sections ?? {};

  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await pushDoc({ baseVersion: version, sections, deletions });
      version = res.version;
      serverSections = res.sections ?? serverSections;
      appliedToServer = res.applied ?? [];
      const rejected = res.rejected ?? [];
      if (rejected.length) {
        const first = rejected[0];
        throw new CloudError(`The server rejected "${first.key}" (${first.reason}).`, 'rejected', 400);
      }
      break;
    } catch (err) {
      if (!(err instanceof CloudError) || err.status !== 409 || attempt === 3) throw err;
      // Someone else pushed first — merge their document and retry.
      const details = (err.details ?? {}) as Partial<RemoteDoc>;
      const retryDoc: RemoteDoc = {
        version: Number(details.version) || version + 1,
        updatedAt: String(details.updatedAt ?? new Date().toISOString()),
        sections: details.sections ?? {},
        data: details.data ?? {},
        changedKeys: Object.keys(details.data ?? {}),
      };
      const retryRemote = { ...(details.data ?? retryDoc.data) };
      const again = mergeSections({ base, local, remote: retryRemote, preferRemote, unreadable });
      merged = again.merged;
      for (const c of again.conflicts) newConflicts.push(...recordConflicts(c.key, c.conflicts));
      deletions = Object.keys(retryRemote).filter(key => merged[key] === undefined && SYNC_SECTION_MAP[key]);
      version = retryDoc.version;
      for (const def of SYNC_SECTIONS) {
        const value = merged[def.key];
        if (value === undefined) continue;
        const remoteValue = retryRemote[def.key];
        if (remoteValue === undefined || fingerprint(value) !== fingerprint(remoteValue)) {
          sections[def.key] = { value, updatedAt: now };
        } else {
          delete sections[def.key];
        }
      }
    }
  }

  if (firstContact && localCount > 0) {
    // Every section that existed on the device must now exist in the cloud.
    const missing = Object.keys(local).filter(k => !(k in serverSections) && merged[k] !== undefined);
    if (missing.length) throw new CloudError(`Upload check failed for: ${missing.join(', ')}. Your device data was not changed.`, 'migration_unverified', 0);
    await markMigrationVerified(session.user.id);
  }

  // The app (or the user) may have written to the device while we were talking to the server.
  // Those values are NEWER than this merge: never overwrite or delete them — they are picked
  // up by the follow-up sync below. (Without this, defaults created at start-up were deleted
  // and the app reloaded in an endless loop.)
  const sig = (value: unknown): string => (value === undefined ? '\u2205' : fingerprint(value));
  flushPendingWrites();   // …and again after the network round trip, so a late edit counts as "touched" and is never overwritten
  const freshNow = readAllLocalSections();
  const touched = new Set<string>();
  for (const def of SYNC_SECTIONS) {
    if (sig(freshNow[def.key]) !== sig(local[def.key])) touched.add(def.key);
  }

  // Never overwrite unsynced work without a way back: sections that are about to be rewritten AND hold edits that
  // were never synced are copied to a safety copy first (Cloud sync → Safety copies).
  const atRisk = SYNC_SECTIONS.filter(def => {
    if (touched.has(def.key) || local[def.key] === undefined) return false;
    const next = merged[def.key];
    if (next !== undefined && fingerprint(next) === fingerprint(local[def.key])) return false;
    return base[def.key] === undefined || !deepEqual(base[def.key], local[def.key]);
  });
  if (atRisk.length) await saveSafetyCopy(session.user.id, reason, Object.fromEntries(atRisk.map(def => [def.key, local[def.key]])));

  // Swap the merged data into the running app right now (no reload). Edits made on screen in this very instant
  // are merged back in and uploaded by the follow-up sync.
  const swap = applyMergedToApp(merged, touched, local);
  const appliedKeys = swap.applied;
  newConflicts.push(...swap.conflicts);

  const nextMeta: SyncMeta = {
    ...meta,
    userId: session.user.id,
    endpoint,
    version,
    serverHashes: Object.fromEntries(Object.entries(serverSections).map(([key, section]) => [key, section.hash])),
    localFingerprints: Object.fromEntries(
      Object.keys(merged).map(key => [key, touched.has(key) ? sig(local[key]) : fingerprint(merged[key])]),
    ),
    lastSyncAt: new Date().toISOString(),
    lastError: null,
    // The choice is consumed by this sync; later syncs always merge normally.
    firstSyncDecision: null,
  };
  // Keys touched mid-sync keep the OLD common ancestor so the next sync can still merge a
  // concurrent remote change with the newer local edit instead of overwriting one of them.
  const baseToSave: Record<string, unknown> = { ...merged };
  for (const key of touched) {
    if (merged[key] === undefined) continue;
    if (sig(merged[key]) === sig(local[key])) continue;
    if (base[key] === undefined) delete baseToSave[key]; else baseToSave[key] = base[key];
  }
  await saveBase(baseToSave);
  saveMeta(nextMeta);

  const allConflicts = [...newConflicts, ...state.conflicts].slice(0, MAX_CONFLICTS);
  if (newConflicts.length) persistConflicts(allConflicts);

  const pushed = appliedToServer.filter(key => !key.startsWith('-'));
  setState({
    phase: 'synced',
    lastSyncAt: nextMeta.lastSyncAt,
    lastPushAt: pushed.length ? nextMeta.lastSyncAt : state.lastPushAt,
    version,
    error: null,
    needsChoice: null,
    pendingKeys: [],
    dataAppliedAt: appliedKeys.length ? nextMeta.lastSyncAt : state.dataAppliedAt,
    appliedKeys,
  });

  if (appliedKeys.length) {
    // Purely informational now (a quiet "synced" toast): the data is already live in the app.
    window.dispatchEvent(new CustomEvent('rj:cloud-data-applied', { detail: { keys: appliedKeys, reason } }));
  }
  if (swap.recovered.length) {
    // An on-screen edit was merged into the new data: let the normal pipeline upload it.
    notifyLocalChange();
  } else if (touched.size > 0) {
    // Newer local values are waiting: upload them shortly (no reload needed).
    setTimeout(() => { void syncNow('settle'); }, 700);
  }

  return {
    ok: true,
    reason,
    version,
    pushed,
    pulled: appliedKeys,
    conflicts: newConflicts.length,
  };
}

/* ── first-sync choice ──────────────────────────────────────────────── */

export async function resolveFirstSync(choice: 'merge' | 'cloud' | 'device'): Promise<SyncResult> {
  const meta = loadMeta();
  const session = getSession();
  saveMeta({ ...meta, firstSyncDecision: choice, userId: meta.userId ?? session?.user.id ?? null });
  pendingChoice = null;
  setState({ needsChoice: null, phase: 'syncing' });
  try {
    return await syncNow(`first-sync:${choice}`);
  } finally {
    // The choice applies to exactly one sync — never let a destructive option
    // linger and re-run on the next poll.
    saveMeta({ ...loadMeta(), firstSyncDecision: null });
  }
}

/* ── manual, explicit operations ────────────────────────────────────── */

/** Replace everything on this device with the cloud copy. */
export async function pullCloudOverDevice(): Promise<SyncResult> {
  const meta = loadMeta();
  saveMeta({ ...meta, firstSyncDecision: 'cloud' });
  try {
    return await syncNow('pull-cloud');
  } finally {
    saveMeta({ ...loadMeta(), firstSyncDecision: null });
  }
}

/** Replace the cloud copy with this device's data. */
export async function pushDeviceOverCloud(): Promise<SyncResult> {
  const meta = loadMeta();
  saveMeta({ ...meta, firstSyncDecision: 'device' });
  try {
    return await syncNow('push-device');
  } finally {
    saveMeta({ ...loadMeta(), firstSyncDecision: null });
  }
}

/** Forget the last-synced base and re-download every section. */
export async function requestFullPull(): Promise<SyncResult> {
  await clearBase();
  const meta = loadMeta();
  saveMeta({ ...meta, serverHashes: {}, localFingerprints: {} });
  return syncNow('full-refresh');
}

export interface Revision {
  version: number;
  at: string;
  deviceId: string | null;
  keys: string[];
  bytes: number;
}

export async function fetchRevisions(): Promise<Revision[]> {
  return listRevisions();
}

export async function restoreRevision(version: number): Promise<SyncResult> {
  const data = await restoreRevisionRemote(version);
  // Explicit restore: this IS the data the student asked for, so it replaces what is on screen (in place, no reload).
  const applied = applySectionsToDevice(data.data);
  rehydrateApp(applied);
  await saveBase(data.data);
  const meta = loadMeta();
  saveMeta({
    ...meta,
    version: data.version,
    serverHashes: Object.fromEntries(Object.entries(data.sections ?? {}).map(([key, section]) => [key, section.hash])),
    localFingerprints: Object.fromEntries(Object.entries(data.data).map(([key, value]) => [key, fingerprint(value)])),
    lastSyncAt: new Date().toISOString(),
    lastError: null,
    firstSyncDecision: null,
  });
  setState({ phase: 'synced', version: data.version, lastSyncAt: new Date().toISOString(), appliedKeys: applied, dataAppliedAt: new Date().toISOString() });
  if (applied.length) window.dispatchEvent(new CustomEvent('rj:cloud-data-applied', { detail: { keys: applied, reason: 'restore' } }));
  return { ok: true, reason: 'restore', version: data.version, pulled: applied };
}

/**
 * Bring back the unsynced work a merge was about to rewrite. The copy is MERGED into what the device holds now
 * (nothing present now is dropped; where both disagree the copy's value wins), then synced like any edit.
 */
export async function restoreSafetyCopy(id: string): Promise<SyncResult> {
  const copy = (await listSafetyCopies()).find(c => c.id === id);
  if (!copy) return { ok: false, reason: 'restore-copy', error: 'That safety copy no longer exists.' };
  const current = readAllLocalSections();
  const now = Object.fromEntries(Object.keys(copy.sections).filter(k => current[k] !== undefined).map(k => [k, current[k]]));
  const { merged } = mergeSections({ base: {}, local: copy.sections, remote: now });
  const applied = applySectionsToDevice(merged, new Set(SYNC_SECTIONS.map(def => def.key).filter(key => !(key in merged))));
  rehydrateApp(applied);
  await deleteSafetyCopy(id);
  if (applied.length) notifyLocalChange();
  if (applied.length) window.dispatchEvent(new CustomEvent('rj:cloud-data-applied', { detail: { keys: applied, reason: 'restore' } }));
  return { ok: true, reason: 'restore-copy', pulled: applied };
}

export { listSafetyCopies, deleteSafetyCopy };
export type { SafetyCopy } from './migrate';

export async function wipeCloudCopy(): Promise<void> {
  await wipeRemote();
  await clearBase();
  clearMeta();
  setState({ phase: 'idle', version: 0, lastSyncAt: null, pendingKeys: [], needsChoice: null });
}

/** Called when signing out: local data stays, cloud bookkeeping goes. */
export async function detachCloudAccount(): Promise<void> {
  stopSyncEngine();
  await clearBase();
  clearMeta();
  persistConflicts([]);
  setState({
    phase: 'disabled', needsChoice: null, pendingKeys: [], lastSyncAt: null, version: 0,
    error: null, appliedKeys: [], dataAppliedAt: null,
  });
}

/** Keep the disabled state honest when the account changes without a reload. */
export function refreshEngineForAccount(): void {
  const session = getSession();
  if (!session) {
    stopSyncEngine();
    return;
  }
  const phase = getCloudAuthState().status;
  if (phase === 'signed-in' && !started) startSyncEngine();
  else if (phase !== 'signed-in' && started) stopSyncEngine();
}

// Exported for diagnostics.
export const SYNC_INTERNALS = { POLL_MS, LOCAL_DEBOUNCE_MS };
