/**
 * The sync engine.
 *
 * One loop, every 45 seconds and on every meaningful local edit:
 *
 *   pull (only sections that changed)  →  three-way merge  →  encode/compress/chunk  →  push  →  apply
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
 *  • Device-only `data:` attachment URLs stay strictly on this device (metadata
 *    still syncs), preventing multi-MB PDFs/photos from breaking cloud sync.
 *  • Sections exceeding the server's safe plain-JSON limit are automatically
 *    compressed (`gzip-b64-v1` via fflate) and, if still large, uploaded in safe
 *    2-phase chunks (`<key>.__c.<i>`) so sync works even on the 4 MB schema.
 *  • Permanent size/quota rejections never loop endlessly on 45 s polls; they
 *    surface actionable diagnostics and commit all other healthy sections.
 *  • Cloud data is swapped into the running app IN PLACE (rehydrateApp) — no reload.
 */
import { useSyncExternalStore } from 'react';
import { CloudError } from './http';
import {
  pullDoc, pushDoc, listRevisions, restoreRevisionRemote, wipeRemote,
  getServerLimits, updateServerLimits, resetServerLimits,
  type RemoteDoc, type RemoteRejectedItem, type RemoteSectionMeta,
} from './remote';
import { createPreMigrationBackup, deleteSafetyCopy, listSafetyCopies, markMigrationVerified, saveSafetyCopy } from './migrate';
import { getSession } from './session';
import { getCloudAuthState } from './authStore';
import { getCloudEndpoint, isCloudConfigured } from './config';
import { getDeviceIdentity } from './device';
import { flushPendingWrites, notifyLocalChange, onLateEdit, onLocalChange, rehydrateApp, setSyncWriteGuard, type PendingEdit } from './changeBus';
import { deepEqual, MergeConflict } from './merge3';
import { PROTECTED_SECTIONS, hasMeaningfulStudyValue, mergeSections } from './mergeSections';
import { rebuildMonolithicFromShards } from '../subjectStore';
import {
  DEFAULT_SERVER_LIMITS,
  TRACKER_KEY,
  analyzeAllSections,
  collectOptimizableImageUrls,
  compactDataUrlMap,
  encodeSectionForUpload,
  SETTINGS_KEY,
  extractLocalAttachmentUrls,
  extractLocalDeviceSettings,
  humanRejectionMessage,
  isChunkKey,
  normalizeServerLimits,
  parentKeyOfChunk,
  restoreLocalAttachmentUrls,
  restoreLocalDeviceSettings,
  toWireSection,
  type CloudSizeReport,
  type ServerLimits,
} from './payloadCodec.mjs';
import { optimizeImageUrls } from './mediaOptimizer';
import {
  SYNC_SECTION_MAP, SYNC_SECTIONS, SyncMeta,
  clearBase, clearMeta, fingerprint, loadBase, loadMeta, localFingerprint, readAllLocalSections,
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

export interface SyncRejectedRecord {
  key: string;
  label: string;
  reason: string;
  message: string;
  bytes?: number;
  limit?: number;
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
  rejectedSections: SyncRejectedRecord[];
  compressedKeys: string[];
  serverLimits: ServerLimits;
  cloudBytes: number;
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
const BYPASS_BLOCK_REASONS = new Set(['manual', 'optimize', 'force-compress', 'push-device', 'pull-cloud']);
const SIZE_REJECTION_REASONS = new Set(['section_too_large', 'account_quota_exceeded', 'too_many_sections']);

export interface SyncResult {
  ok: boolean;
  reason: string;
  version?: number;
  pushed?: string[];
  pulled?: string[];
  conflicts?: number;
  rejected?: SyncRejectedRecord[];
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

let serverLimits: ServerLimits = initialMeta.serverLimits
  ? updateServerLimits(initialMeta.serverLimits)
  : { ...DEFAULT_SERVER_LIMITS };

function mergeCompressedKeys(prevCompressed: string[] | undefined, doc: RemoteDoc): string[] {
  const serverSections = doc.sections;
  const returned = new Set(doc.returnedKeys ?? Object.keys(doc.data ?? {}));
  const returnedCompressed = new Set(doc.compressedKeys ?? []);
  const out = new Set<string>();
  for (const k of prevCompressed ?? []) {
    if ((!serverSections || k in serverSections) && !returned.has(k)) {
      out.add(k);
    }
  }
  for (const k of returnedCompressed) out.add(k);
  return [...out];
}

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
  rejectedSections: [],
  compressedKeys: initialMeta.compressedKeys ?? [],
  serverLimits,
  cloudBytes: 0,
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

/* ── wire normalization (device-only attachment URLs stay local) ─────── */

function toWireSections(sections: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(sections)) {
    if (v === undefined) continue;
    out[k] = toWireSection(k, v);
  }
  return out;
}

function withRestoredLocalDeviceData(
  sections: Record<string, unknown>,
  localAttachmentUrls: Map<string, string>,
  localDeviceSettings: Record<string, unknown> | null,
): Record<string, unknown> {
  let next = sections;
  if (localAttachmentUrls.size > 0 && next[TRACKER_KEY] !== undefined) {
    next = {
      ...next,
      [TRACKER_KEY]: restoreLocalAttachmentUrls(next[TRACKER_KEY], localAttachmentUrls),
    };
  }
  if (next[SETTINGS_KEY] !== undefined) {
    next = {
      ...next,
      [SETTINGS_KEY]: restoreLocalDeviceSettings(next[SETTINGS_KEY], localDeviceSettings),
    };
  }
  return next;
}

function mapOwnedChunks(sections: Record<string, RemoteSectionMeta> | undefined): Record<string, string[]> {
  const owned: Record<string, string[]> = {};
  if (!sections) return owned;
  for (const key of Object.keys(sections)) {
    const parent = parentKeyOfChunk(key);
    if (!parent) continue;
    (owned[parent] ??= []).push(key);
  }
  return owned;
}

/* ── local change detection ─────────────────────────────────────────── */

export function getLocalPendingKeys(): string[] {
  rebuildMonolithicFromShards();
  const meta = loadMeta();
  const pending: string[] = [];
  for (const def of SYNC_SECTIONS) {
    // Remembered per stored text: nothing is parsed or hashed unless this section's text actually changed.
    const now = localFingerprint(def, toWireSection);
    const last = meta.localFingerprints[def.key];
    if (now === undefined) {
      if (last !== undefined) pending.push(def.key);
      continue;
    }
    if (last === undefined || now !== last) pending.push(def.key);
  }
  return pending;
}

function refreshPending(): void {
  const pending = getLocalPendingKeys();
  setState({ pendingKeys: pending });
  if (state.phase === 'synced' && pending.length > 0 && state.autoSync) setState({ phase: 'pending' });
}

/* ── diagnostics & one-tap image optimization ───────────────────────── */

export function analyzeCloudPayload(): CloudSizeReport {
  flushPendingWrites();
  rebuildMonolithicFromShards();
  const local = readAllLocalSections();
  return analyzeAllSections(local, serverLimits);
}

export interface MediaOptimizeSummary {
  imagesShrunk: number;
  bytesBefore: number;
  bytesAfter: number;
  savedBytes: number;
  synced?: SyncResult;
}

/**
 * Re-compresses oversized inline `data:image/*` (> 120 KB) inside synced sections
 * (never touches text, notes, MCQs, progress, logs, or device-only attachments).
 * Saves a safety copy first and triggers a cloud sync afterwards.
 */
export async function compactEmbeddedMedia(opts?: { maxEdge?: number; quality?: number }): Promise<MediaOptimizeSummary> {
  flushPendingWrites();
  const before = readAllLocalSections();
  const beforeReport = analyzeAllSections(before, serverLimits);
  const candidates = collectOptimizableImageUrls(before, 120_000);
  if (candidates.length === 0) {
    return { imagesShrunk: 0, bytesBefore: beforeReport.totalRawBytes, bytesAfter: beforeReport.totalRawBytes, savedBytes: 0 };
  }

  const { replacements, shrunkCount } = await optimizeImageUrls(candidates, {
    maxEdge: opts?.maxEdge ?? 1280,
    quality: opts?.quality ?? 0.78,
  });
  if (shrunkCount === 0) {
    return { imagesShrunk: 0, bytesBefore: beforeReport.totalRawBytes, bytesAfter: beforeReport.totalRawBytes, savedBytes: 0 };
  }

  const session = getSession();
  if (session) await saveSafetyCopy(session.user.id, 'pre-media-optimize', before);

  const compacted = compactDataUrlMap(before, replacements);
  const afterReport = analyzeAllSections(compacted, serverLimits);
  const savedBytes = Math.max(0, beforeReport.totalRawBytes - afterReport.totalRawBytes);

  const changedKeys = applySectionsToDevice(compacted);
  if (changedKeys.length) rehydrateApp(changedKeys);

  let synced: SyncResult | undefined;
  if (session) synced = await syncNow('optimize');

  return {
    imagesShrunk: shrunkCount,
    bytesBefore: beforeReport.totalRawBytes,
    bytesAfter: afterReport.totalRawBytes,
    savedBytes,
    synced,
  };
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

function formatRejections(raw: RemoteRejectedItem[]): SyncRejectedRecord[] {
  return raw.map(item => {
    const parent = parentKeyOfChunk(item.key) ?? item.key;
    const def = SYNC_SECTION_MAP[parent];
    return {
      key: parent,
      label: def?.label ?? parent,
      reason: item.reason,
      message: humanRejectionMessage(parent, item.reason, { bytes: item.bytes, limit: item.limit }),
      bytes: item.bytes,
      limit: item.limit,
    };
  });
}

function applySectionsToDevice(
  target: Record<string, unknown>,
  skip: ReadonlySet<string> = new Set(),
  opts: { allowCoreDelete?: boolean } = {},
): string[] {
  const changed: string[] = [];
  setSyncWriteGuard(true);
  try {
    for (const def of SYNC_SECTIONS) {
      if (skip.has(def.key)) continue;   // changed on this device while we were syncing → newer than this merge
      const next = target[def.key];
      const currentRaw = (() => { try { return localStorage.getItem(def.key); } catch { return null; } })();
      // Parsed only when a protected-section check really needs it (a full parse of every section per apply was wasted work).
      const parseCurrent = (): unknown => {
        if (currentRaw === null) return undefined;
        if (def.type === 'string') return currentRaw;
        try { return JSON.parse(currentRaw); } catch { return undefined; }
      };
      if (next === undefined) {
        if (!opts.allowCoreDelete && PROTECTED_SECTIONS.has(def.key) && hasMeaningfulStudyValue(def.key, parseCurrent())) {
          continue; // never silently wipe populated study data on device
        }
        if (currentRaw !== null) { removeSectionValue(def); changed.push(def.key); }
        continue;
      }
      const currentFp = currentRaw === null ? undefined : localFingerprint(def);
      if (currentFp !== undefined && currentFp === fingerprint(next)) continue;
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
    const skip = new Set(SYNC_SECTIONS.map(def => def.key).filter(key => !recovered.includes(key)));
    applySectionsToDevice(overlay, skip);
    rehydrateApp(recovered);
  }
  const conflicts: SyncConflictRecord[] = [];
  for (const c of result.conflicts) conflicts.push(...recordConflicts(c.key, c.conflicts));
  return { recovered, conflicts };
}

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

onLateEdit(edit => {
  if (!lastSwap || Date.now() - lastSwap.at > LATE_EDIT_WINDOW_MS) return;
  const { recovered, conflicts } = recoverEdits(
    [edit],
    key => { const def = SYNC_SECTION_MAP[key]; return def ? readSectionValue(def) : undefined; },
    lastSwap.startedFrom,
  );
  if (conflicts.length) persistConflicts([...conflicts, ...state.conflicts].slice(0, MAX_CONFLICTS));
  if (recovered.length) notifyLocalChange();
});

function remoteFromDoc(doc: RemoteDoc, base: Record<string, unknown>): Record<string, unknown> {
  const remote: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(doc.data ?? {})) {
    if (isChunkKey(key)) continue;
    remote[key] = value;
  }
  for (const key of doc.changedKeys ?? []) {
    if (isChunkKey(key)) continue;
    if (!(key in (doc.data ?? {}))) delete remote[key];
  }
  return remote;
}

/* ── upload planner (plain / gzip-inline / 2-phase gzip-chunked) ────── */

interface UploadPlan {
  chunkRows: Record<string, { value: unknown; updatedAt: string }>;
  manifestRows: Record<string, { value: unknown; updatedAt: string }>;
  orphanDeletions: string[];
  compressedNow: Set<string>;
  logicalWireBytes: Record<string, number>;
  logicalRawBytes: Record<string, number>;
  preRejected: RemoteRejectedItem[];
}

function buildUploadPlan(
  pendingLogical: Record<string, unknown>,
  logicalDeletions: string[],
  serverSections: Record<string, RemoteSectionMeta>,
  wasCompressedSet: ReadonlySet<string>,
  forceCompressKeys: ReadonlySet<string>,
  limits: ServerLimits,
  now: string,
  chunkTargetBytes?: number,
): UploadPlan {
  const ownedChunks = mapOwnedChunks(serverSections);
  const chunkRows: Record<string, { value: unknown; updatedAt: string }> = {};
  const manifestRows: Record<string, { value: unknown; updatedAt: string }> = {};
  const orphanDeletions = new Set<string>();
  const compressedNow = new Set<string>();
  const logicalWireBytes: Record<string, number> = {};
  const logicalRawBytes: Record<string, number> = {};
  const preRejected: RemoteRejectedItem[] = [];

  for (const delKey of logicalDeletions) {
    for (const ck of ownedChunks[delKey] ?? []) orphanDeletions.add(ck);
  }

  for (const [key, value] of Object.entries(pendingLogical)) {
    const encoded = encodeSectionForUpload(key, value, {
      limits,
      forceCompress: forceCompressKeys.has(key),
      wasCompressed: wasCompressedSet.has(key),
      chunkTargetBytes,
    });
    logicalWireBytes[key] = encoded.wireBytes;
    logicalRawBytes[key] = encoded.rawEstBytes;

    const newChunkKeys = Object.keys(encoded.chunks);
    const oldChunkKeys = ownedChunks[key] ?? [];
    const newChunkSet = new Set(newChunkKeys);
    for (const oldCk of oldChunkKeys) {
      if (!newChunkSet.has(oldCk)) orphanDeletions.add(oldCk);
    }

    if (encoded.mode !== 'plain') compressedNow.add(key);

    if (encoded.mode === 'gzip-chunked') {
      const projectedRows = new Set(Object.keys(serverSections));
      for (const d of logicalDeletions) projectedRows.delete(d);
      for (const d of orphanDeletions) projectedRows.delete(d);
      projectedRows.add(key);
      for (const ck of newChunkKeys) projectedRows.add(ck);

      if (projectedRows.size > limits.maxSections) {
        preRejected.push({
          key,
          reason: 'too_many_sections',
          bytes: encoded.wireBytes,
          limit: limits.maxSections,
        });
        // Never leave orphan deletions queued for a section we skipped.
        for (const oldCk of oldChunkKeys) orphanDeletions.delete(oldCk);
        continue;
      }

      for (const [ck, row] of Object.entries(encoded.chunks)) {
        chunkRows[ck] = { value: row, updatedAt: now };
      }
      manifestRows[key] = { value: encoded.manifest, updatedAt: now };
    } else {
      manifestRows[key] = { value: encoded.manifest, updatedAt: now };
    }
  }

  return {
    chunkRows,
    manifestRows,
    orphanDeletions: [...orphanDeletions],
    compressedNow,
    logicalWireBytes,
    logicalRawBytes,
    preRejected,
  };
}

/* ── engine lifecycle ───────────────────────────────────────────────── */

let started = false;
let pollTimer: ReturnType<typeof setInterval> | null = null;
let localTimer: ReturnType<typeof setTimeout> | null = null;
let bootTimer: ReturnType<typeof setTimeout> | null = null;
const BOOT_SYNC_DELAY_MS = 900;
let unsubscribers: Array<() => void> = [];
let running: Promise<SyncResult> | null = null;
let queued = false;
let queuedForceCompress = false;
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
  const onLocal = (changedKey?: string) => {
    if (changedKey && !SYNC_SECTION_MAP[changedKey]) return;
    refreshPending();
    if (!readAutoSync()) return;
    if (getLocalPendingKeys().length === 0) return;
    if (localTimer) clearTimeout(localTimer);
    localTimer = setTimeout(() => { void syncNow('local-change'); }, LOCAL_DEBOUNCE_MS);
  };
  const onEndpointChange = () => setState({ endpoint: getCloudEndpoint() });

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
  // The first sync after launch loads the stored snapshot and checks everything once. Doing that while the home
  // screen is still painting made start-up stutter, so it waits for the first idle moment (never longer than ~2.5 s).
  const runBoot = () => { bootTimer = null; if (started) void syncNow('boot'); };
  const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  bootTimer = idle ? setTimeout(() => idle.call(window, runBoot, { timeout: 2500 }), BOOT_SYNC_DELAY_MS) : setTimeout(runBoot, BOOT_SYNC_DELAY_MS);
}

export function stopSyncEngine(): void {
  started = false;
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
  if (localTimer) { clearTimeout(localTimer); localTimer = null; }
  if (bootTimer) { clearTimeout(bootTimer); bootTimer = null; }
  clearRetry();
  retryStep = 0;
  for (const off of unsubscribers) { try { off(); } catch { /* ignore */ } }
  unsubscribers = [];
  queued = false;
  queuedForceCompress = false;
  running = null;
  pendingChoice = null;
  setSyncWriteGuard(false);
  setState({ phase: 'disabled', needsChoice: null, pendingKeys: [], error: null, rejectedSections: [] });
}

export function setAutoSync(enabled: boolean): void {
  try { localStorage.setItem(AUTOSYNC_KEY, enabled ? 'on' : 'off'); } catch { /* ignore */ }
  setState({ autoSync: enabled, phase: enabled ? (getSession() ? 'idle' : 'disabled') : 'paused' });
  if (enabled && getSession()) void syncNow('auto-sync-enabled');
}

/* ── the sync itself ────────────────────────────────────────────────── */

export function syncNow(reason = 'manual', opts?: { forceCompress?: boolean }): Promise<SyncResult> {
  if (running) {
    queued = true;
    if (opts?.forceCompress) queuedForceCompress = true;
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
  running = performSync(reason, { forceCompress: opts?.forceCompress || reason === 'force-compress' })
    .then(result => {
      if (result.ok) { retryStep = 0; clearRetry(); }
      return result;
    })
    .catch((err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      const phase: SyncPhase = err instanceof CloudError && err.code === 'offline' ? 'offline' : 'error';
      serverLimits = getServerLimits();
      setState({ phase, error: message, lastReason: reason, serverLimits });
      const meta = loadMeta();
      saveMeta({ ...meta, lastError: message, serverLimits });
      scheduleRetry(err);
      return { ok: false, reason, error: message };
    })
    .finally(() => {
      running = null;
      if (queued) {
        const fc = queuedForceCompress;
        queued = false;
        queuedForceCompress = false;
        setTimeout(() => { void syncNow('queued', fc ? { forceCompress: true } : undefined); }, 400);
      }
    });
  return running;
}

export function syncNowForceCompress(): Promise<SyncResult> {
  return syncNow('force-compress', { forceCompress: true });
}

/**
 * A routine background check (the 45 s poll, or coming back to the app) must not light up "Syncing" for the few
 * milliseconds it takes when nothing changed — that only made the header flicker and re-rendered every subscriber.
 * The state is shown only if the check turns out to take noticeable time (real work, or a slow server).
 */
const QUIET_REASONS = new Set(['poll', 'visible']);
const QUIET_SHOW_AFTER_MS = 900;

async function performSync(reason: string, opts: { forceCompress?: boolean } = {}): Promise<SyncResult> {
  const quiet = QUIET_REASONS.has(reason);
  let reveal: ReturnType<typeof setTimeout> | null = null;
  if (quiet && getSession()) {
    reveal = setTimeout(() => setState({ phase: 'syncing', error: null, lastReason: reason, endpoint: getCloudEndpoint() }), QUIET_SHOW_AFTER_MS);
  }
  try {
    return await performSyncCore(reason, opts, !quiet);
  } finally {
    if (reveal) clearTimeout(reveal);
  }
}

async function performSyncCore(reason: string, opts: { forceCompress?: boolean }, announce: boolean): Promise<SyncResult> {
  const session = getSession();
  if (!session) return { ok: false, reason, skipped: true, error: 'Not signed in' };

  if (announce) setState({ phase: 'syncing', error: null, lastReason: reason, endpoint: getCloudEndpoint() });

  let meta = loadMeta();
  if (meta.userId && meta.userId !== session.user.id) {
    await clearBase();
    clearMeta();
    resetServerLimits();
    serverLimits = { ...DEFAULT_SERVER_LIMITS };
    meta = loadMeta();
  }
  const endpoint = session.endpoint || getCloudEndpoint();
  if (meta.endpoint && meta.endpoint !== endpoint) {
    await clearBase();
    clearMeta();
    resetServerLimits();
    serverLimits = { ...DEFAULT_SERVER_LIMITS };
    meta = loadMeta();
  }

  const prevLimitMax = serverLimits.maxSectionBytes;
  const base = await loadBase();

  // Send ALL known server hashes (including `.__c.<i>` chunk rows) so unchanged chunks stay cached.
  const haveParts = Object.entries(meta.serverHashes)
    .filter(([, h]) => Boolean(h))
    .map(([k, h]) => `${k}:${h}`);
  const have = haveParts.join(',');
  const doc = await pullDoc(have);

  if (doc.limits) {
    serverLimits = normalizeServerLimits(doc.limits);
  }
  const blockedFingerprints: Record<string, string> =
    serverLimits.maxSectionBytes > prevLimitMax ? {} : { ...(meta.blockedFingerprints ?? {}) };
  const serverCompressedKeys = mergeCompressedKeys(meta.compressedKeys, doc);
  const healKeys = new Set<string>([...(doc.repairedKeys ?? []), ...(doc.corruptKeys ?? [])]);

  // QUIET FAST PATH — the common case by far: the cloud has nothing new, this device has no unsynced edit and no
  // section is waiting on a size rejection or checksum repair. Nothing to merge, upload or apply.
  if (
    meta.userId === session.user.id && meta.lastSyncAt && !meta.lastError && !meta.firstSyncDecision &&
    state.rejectedSections.length === 0 && Object.keys(meta.blockedFingerprints ?? {}).length === 0 &&
    healKeys.size === 0 && !opts.forceCompress && !BYPASS_BLOCK_REASONS.has(reason) && !reason.startsWith('first-sync:') &&
    (doc.changedKeys ?? []).length === 0 && Object.keys(doc.data ?? {}).length === 0 &&
    getLocalPendingKeys().length === 0
  ) {
    const serverHashes = doc.sections && Object.keys(doc.sections).length
      ? Object.fromEntries(Object.entries(doc.sections).map(([key, section]) => [key, section.hash]))
      : meta.serverHashes;
    const stamp = new Date().toISOString();
    saveMeta({
      ...meta,
      endpoint,
      version: doc.version,
      serverHashes,
      lastSyncAt: stamp,
      lastError: null,
      compressedKeys: serverCompressedKeys,
      serverLimits,
    });
    setState({
      phase: 'synced',
      lastSyncAt: stamp,
      version: doc.version,
      error: null,
      needsChoice: null,
      pendingKeys: [],
      lastReason: reason,
      compressedKeys: serverCompressedKeys,
      serverLimits,
      cloudBytes: doc.bytes ?? state.cloudBytes,
    });
    return { ok: true, reason, version: doc.version, pushed: [], pulled: [], conflicts: 0 };
  }

  const remote = toWireSections(remoteFromDoc(doc, base));
  // Read device data AFTER the network round-trip so we merge against the freshest copy.
  flushPendingWrites();
  rebuildMonolithicFromShards();
  const rawLocal = readAllLocalSections();
  const localAttachmentUrls = extractLocalAttachmentUrls(rawLocal[TRACKER_KEY]);
  const localDeviceSettings = extractLocalDeviceSettings(rawLocal[SETTINGS_KEY]);
  const local = toWireSections(rawLocal);
  // What each section looked like when we read it (remembered per stored text — hashed only if it changed). Used to
  // tell which sections the app touched while we were talking to the server, without re-reading and re-hashing them.
  const localFpAtRead: Record<string, string | undefined> = {};
  for (const def of SYNC_SECTIONS) localFpAtRead[def.key] = rawLocal[def.key] === undefined ? undefined : localFingerprint(def, toWireSection);
  // Per-sync memo: a section that is the same object on both sides is hashed once.
  const fpMemo = new WeakMap<object, string>();
  const fpm = (value: unknown): string => {
    if (value === null || typeof value !== 'object') return fingerprint(value);
    const hit = fpMemo.get(value as object);
    if (hit !== undefined) return hit;
    const out = fingerprint(value);
    fpMemo.set(value as object, out);
    return out;
  };
  const EMPTY = '\u2205';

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
      serverLimits,
      cloudBytes: doc.bytes ?? state.cloudBytes,
      lastReason: reason,
    });
    return { ok: false, reason, skipped: true, error: 'Choose how to combine this device with the cloud copy.' };
  }

  const firstContact = !meta.userId || !meta.lastSyncAt;
  if (firstContact && localCount > 0) await createPreMigrationBackup(session.user.id, rawLocal);

  const decision = meta.firstSyncDecision ?? (remoteCount === 0 ? 'device' : 'merge');
  const preferRemote = (key: string) => firstContact && decision === 'merge' && SYNC_SECTION_MAP[key]?.group === 'preferences';
  const unreadable = unreadableLocalSections();

  if (decision === 'device' && !hasMeaningfulStudyValue(TRACKER_KEY, local[TRACKER_KEY]) && hasMeaningfulStudyValue(TRACKER_KEY, remote[TRACKER_KEY])) {
    throw new CloudError(
      'Blocked empty upload: this device has 0 subjects while the cloud has study data. Tap "Download the cloud copy" here, or upload from the device that has your subjects.',
      'empty_wipe_blocked',
      400,
    );
  }
  if (decision === 'cloud' && !hasMeaningfulStudyValue(TRACKER_KEY, remote[TRACKER_KEY]) && hasMeaningfulStudyValue(TRACKER_KEY, local[TRACKER_KEY])) {
    throw new CloudError(
      'Blocked empty download: the cloud copy has 0 subjects while this device has study data. Tap "Upload this device" to restore the cloud copy.',
      'empty_wipe_blocked',
      400,
    );
  }
  if (decision === 'cloud' && (doc.corruptKeys ?? []).length > 0) {
    throw new CloudError(
      `Could not decode corrupted cloud data for ${(doc.corruptKeys ?? []).join(', ')}. Tap "Upload this device" to repair the cloud copy.`,
      'corrupt_compressed_section',
      422,
    );
  }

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

  const bypassBlock = BYPASS_BLOCK_REASONS.has(reason) || reason.startsWith('first-sync:') || Boolean(opts.forceCompress) || healKeys.size > 0;
  const wasCompressedSet = new Set<string>(serverCompressedKeys);

  const planPending = (
    targetMerged: Record<string, unknown>,
    targetRemote: Record<string, unknown>,
    isForceDevice: boolean,
  ) => {
    const pendingLogical: Record<string, unknown> = {};
    const skippedBlocked = new Set<string>();
    for (const def of SYNC_SECTIONS) {
      const value = targetMerged[def.key];
      if (value === undefined) continue;
      const remoteValue = targetRemote[def.key];
      const differs = isForceDevice || healKeys.has(def.key) || remoteValue === undefined || !(value === remoteValue || fpm(value) === fpm(remoteValue));
      if (!differs) {
        delete blockedFingerprints[def.key];
        continue;
      }
      const fp = fpm(value);
      if (!bypassBlock && blockedFingerprints[def.key] === fp) {
        skippedBlocked.add(def.key);
        continue;
      }
      if (blockedFingerprints[def.key] && blockedFingerprints[def.key] !== fp) {
        delete blockedFingerprints[def.key];
      }
      pendingLogical[def.key] = value;
    }
    const deletions = Object.keys(targetRemote).filter(key => {
      if (targetMerged[key] !== undefined || !SYNC_SECTION_MAP[key]) return false;
      // Never delete a populated core study section on the server from sync.
      if (PROTECTED_SECTIONS.has(key) && hasMeaningfulStudyValue(key, targetRemote[key])) return false;
      return true;
    });
    return { pendingLogical, deletions, skippedBlocked };
  };

  let { pendingLogical, deletions: logicalDeletions, skippedBlocked } = planPending(merged, remote, decision === 'device');
  const forceCompressKeys = new Set<string>();
  if (opts.forceCompress) {
    for (const k of Object.keys(pendingLogical)) forceCompressKeys.add(k);
  }
  const escalatedKeys = new Set<string>();
  let chunkTargetBytes: number | undefined;

  let version = doc.version;
  const appliedToServer: string[] = [];
  let serverSections: Record<string, RemoteSectionMeta> = doc.sections ?? {};
  let cloudBytes = doc.bytes ?? state.cloudBytes;
  let currentRemote = remote;
  let finalCompressed = new Set<string>(wasCompressedSet);
  const rejectedRaw: RemoteRejectedItem[] = [];

  const now = new Date().toISOString();

  for (let attempt = 0; attempt < 5; attempt++) {
    const plan = buildUploadPlan(
      pendingLogical,
      logicalDeletions,
      serverSections,
      finalCompressed,
      forceCompressKeys,
      serverLimits,
      now,
      chunkTargetBytes,
    );

    // Update compressed membership for keys we actually queued.
    for (const k of Object.keys(pendingLogical)) {
      if (plan.compressedNow.has(k)) finalCompressed.add(k);
      else finalCompressed.delete(k);
    }
    for (const delKey of logicalDeletions) finalCompressed.delete(delKey);

    try {
      const hasChunks = Object.keys(plan.chunkRows).length > 0;
      const attemptApplied: string[] = [];
      const attemptRejected: RemoteRejectedItem[] = [...plan.preRejected];

      // Phase 1: push chunk rows one-at-a-time BEFORE manifests so each RPC stays ~1 MB (prevents 8 s
      // Postgres statement_timeout on Free-tier CPUs) and the server can never hold a dangling manifest.
      const rollbackChunkDeletes: string[] = [];
      if (hasChunks) {
        const appliedByParent = new Map<string, string[]>();
        const badParents = new Set<string>();
        for (const [ck, chunkEntry] of Object.entries(plan.chunkRows)) {
          const parent = parentKeyOfChunk(ck) ?? ck;
          if (badParents.has(parent)) continue;
          const chunkRes = await pushDoc({ baseVersion: version, sections: { [ck]: chunkEntry }, deletions: [] });
          version = chunkRes.version;
          serverSections = chunkRes.sections ?? serverSections;
          if (chunkRes.limits) serverLimits = normalizeServerLimits(chunkRes.limits);
          if (chunkRes.bytes !== undefined) cloudBytes = chunkRes.bytes;
          attemptApplied.push(...(chunkRes.applied ?? []));

          for (const appliedKey of chunkRes.applied ?? []) {
            if (!appliedKey.startsWith('-') && parentKeyOfChunk(appliedKey) === parent) {
              const list = appliedByParent.get(parent) ?? [];
              list.push(appliedKey);
              appliedByParent.set(parent, list);
            }
          }

          const chunkRej = chunkRes.rejected ?? [];
          if (chunkRej.length > 0) {
            badParents.add(parent);
            delete plan.manifestRows[parent];
            finalCompressed.delete(parent);
            for (const appliedKey of appliedByParent.get(parent) ?? []) rollbackChunkDeletes.push(appliedKey);
            attemptRejected.push(...chunkRej);
          }
        }
      }

      // Phase 2: push manifests, plain sections, and orphan/rolled-back chunk deletions.
      const allDeletions = [...new Set([...logicalDeletions, ...plan.orphanDeletions, ...rollbackChunkDeletes])];
      const phase2Res = await pushDoc({ baseVersion: version, sections: plan.manifestRows, deletions: allDeletions });
      version = phase2Res.version;
      serverSections = phase2Res.sections ?? serverSections;
      if (phase2Res.limits) serverLimits = normalizeServerLimits(phase2Res.limits);
      if (phase2Res.bytes !== undefined) cloudBytes = phase2Res.bytes;
      attemptApplied.push(...(phase2Res.applied ?? []));
      attemptRejected.push(...(phase2Res.rejected ?? []));

      // Escalate unexpected `section_too_large` / 413 once via forced gzip compression.
      const escalatable = attemptRejected.filter(r => {
        const parent = parentKeyOfChunk(r.key) ?? r.key;
        return r.reason === 'section_too_large' && !isChunkKey(r.key) && !escalatedKeys.has(parent) && parent in pendingLogical;
      });
      if (escalatable.length > 0 && attempt < 4) {
        for (const r of escalatable) {
          forceCompressKeys.add(r.key);
          escalatedKeys.add(r.key);
        }
        // Keep only rejected keys + any remaining deletions for retry.
        const retryLogical: Record<string, unknown> = {};
        for (const r of escalatable) retryLogical[r.key] = pendingLogical[r.key];
        pendingLogical = retryLogical;
        logicalDeletions = [];
        appliedToServer.push(...attemptApplied);
        continue;
      }

      appliedToServer.push(...attemptApplied);
      rejectedRaw.push(...attemptRejected);
      break;
    } catch (err) {
      // Request body itself exceeded gateway/proxy 413 limit → force compress or halve chunk target size.
      if (err instanceof CloudError && err.code === 'payload_too_large' && attempt < 4) {
        let addedAny = false;
        for (const k of Object.keys(pendingLogical)) {
          if (!escalatedKeys.has(k)) {
            forceCompressKeys.add(k);
            escalatedKeys.add(k);
            addedAny = true;
          }
        }
        if (!addedAny) {
          chunkTargetBytes = Math.max(200_000, Math.floor((chunkTargetBytes ?? 900_000) / 2));
        }
        continue;
      }

      if (!(err instanceof CloudError) || err.status !== 409 || attempt === 4) throw err;

      // Another device pushed first — merge against their decoded document and retry cleanly.
      const details = (err.details ?? {}) as Partial<RemoteDoc>;
      const retryRemote = toWireSections(details.data ?? {});
      const again = mergeSections({ base, local, remote: retryRemote, preferRemote, unreadable });
      merged = again.merged;
      for (const c of again.conflicts) newConflicts.push(...recordConflicts(c.key, c.conflicts));
      version = Number(details.version) || version + 1;
      serverSections = details.sections ?? serverSections;
      if (details.limits) serverLimits = normalizeServerLimits(details.limits);
      if (details.bytes !== undefined) cloudBytes = details.bytes;
      currentRemote = retryRemote;
      finalCompressed = new Set<string>(details.compressedKeys ?? [...finalCompressed]);

      const replanned = planPending(merged, retryRemote, false);
      pendingLogical = replanned.pendingLogical;
      logicalDeletions = replanned.deletions;
      skippedBlocked = replanned.skippedBlocked;
    }
  }

  // Record permanent rejections + update circuit breaker so polls don't spam oversized uploads.
  const rejectedRecords = formatRejections(rejectedRaw);
  const rejectedLogicalKeys = new Set(rejectedRecords.map(r => r.key));
  for (const r of rejectedRaw) {
    const parent = parentKeyOfChunk(r.key) ?? r.key;
    if (SIZE_REJECTION_REASONS.has(r.reason) && merged[parent] !== undefined) {
      blockedFingerprints[parent] = fingerprint(merged[parent]);
    }
  }
  for (const k of skippedBlocked) {
    if (!rejectedLogicalKeys.has(k)) {
      rejectedLogicalKeys.add(k);
      rejectedRecords.push({
        key: k,
        label: SYNC_SECTION_MAP[k]?.label ?? k,
        reason: 'section_too_large',
        message: humanRejectionMessage(k, 'section_too_large', { limit: serverLimits.maxSectionBytes }),
        limit: serverLimits.maxSectionBytes,
      });
    }
  }

  // If this was first contact with local data, verify accepted non-rejected sections reached the cloud.
  if (firstContact && localCount > 0 && rejectedLogicalKeys.size === 0) {
    const missing = Object.keys(local).filter(k => !(k in serverSections) && merged[k] !== undefined);
    if (missing.length) {
      throw new CloudError(`Upload check failed for: ${missing.join(', ')}. Your device data was not changed.`, 'migration_unverified', 0);
    }
    await markMigrationVerified(session.user.id);
  }

  // Protect edits written during the network round-trip.
  flushPendingWrites();
  const touched = new Set<string>();
  for (const def of SYNC_SECTIONS) {
    // The stored text is compared (and re-hashed only if it changed) — no second parse of the whole document.
    if ((localFingerprint(def, toWireSection) ?? EMPTY) !== (localFpAtRead[def.key] ?? EMPTY)) touched.add(def.key);
  }

  // Never let a rejected section's local copy get overwritten by stale server data.
  const skipOnApply = new Set<string>([...touched, ...rejectedLogicalKeys]);

  // Safety copy for any unsynced work about to be rewritten.
  const atRisk = SYNC_SECTIONS.filter(def => {
    if (skipOnApply.has(def.key) || local[def.key] === undefined) return false;
    const next = merged[def.key];
    if (next !== undefined && (next === local[def.key] || fpm(next) === localFpAtRead[def.key])) return false;
    return base[def.key] === undefined || !deepEqual(base[def.key], local[def.key]);
  });
  if (atRisk.length) {
    await saveSafetyCopy(
      session.user.id,
      reason,
      Object.fromEntries(atRisk.map(def => [def.key, rawLocal[def.key]])),
    );
  }

  // Restore device-only attachment URLs & local appearance/sound settings before applying merged data.
  const deviceMerged = withRestoredLocalDeviceData(merged, localAttachmentUrls, localDeviceSettings);
  const deviceStartedFrom = withRestoredLocalDeviceData(local, localAttachmentUrls, localDeviceSettings);
  const swap = applyMergedToApp(deviceMerged, skipOnApply, deviceStartedFrom);
  const appliedKeys = swap.applied;
  newConflicts.push(...swap.conflicts);

  // Build updated `base` & `localFingerprints` cleanly (leaving rejected/touched keys pending!).
  const baseToSave: Record<string, unknown> = { ...merged };
  const localFingerprints: Record<string, string> = {};
  for (const [key, val] of Object.entries(merged)) {
    if (rejectedLogicalKeys.has(key)) {
      if (currentRemote[key] !== undefined) baseToSave[key] = currentRemote[key];
      else if (base[key] !== undefined) baseToSave[key] = base[key];
      else delete baseToSave[key];
      if (meta.localFingerprints[key] !== undefined) localFingerprints[key] = meta.localFingerprints[key];
      continue;
    }
    if (touched.has(key)) {
      localFingerprints[key] = localFpAtRead[key] ?? EMPTY;
      if (!(val === local[key] || fpm(val) === (localFpAtRead[key] ?? EMPTY))) {
        if (base[key] === undefined) delete baseToSave[key];
        else baseToSave[key] = base[key];
      }
      continue;
    }
    localFingerprints[key] = val === local[key] && localFpAtRead[key] !== undefined ? localFpAtRead[key]! : fpm(val);
  }

  const nextCompressed = [...finalCompressed].filter(k => k in serverSections && !rejectedLogicalKeys.has(k));
  const hasRejections = rejectedRecords.length > 0;
  const firstRejectionMsg = rejectedRecords[0]?.message ?? null;

  const nextMeta: SyncMeta = {
    ...meta,
    userId: session.user.id,
    endpoint,
    version,
    serverHashes: Object.fromEntries(Object.entries(serverSections).map(([key, section]) => [key, section.hash])),
    localFingerprints,
    compressedKeys: nextCompressed,
    blockedFingerprints,
    serverLimits,
    lastSyncAt: hasRejections ? meta.lastSyncAt : new Date().toISOString(),
    lastError: firstRejectionMsg,
    firstSyncDecision: null,
  };

  await saveBase(baseToSave);
  saveMeta(nextMeta);

  const allConflicts = [...newConflicts, ...state.conflicts].slice(0, MAX_CONFLICTS);
  if (newConflicts.length) persistConflicts(allConflicts);

  const pushed = appliedToServer.filter(key => !key.startsWith('-') && !isChunkKey(key));
  const stillPending = [...new Set([...touched, ...swap.recovered, ...rejectedLogicalKeys])];
  const nextPhase: SyncPhase = hasRejections
    ? 'error'
    : (stillPending.length > 0 ? 'pending' : 'synced');

  setState({
    phase: nextPhase,
    lastSyncAt: nextMeta.lastSyncAt,
    lastPushAt: pushed.length ? new Date().toISOString() : state.lastPushAt,
    version,
    error: firstRejectionMsg,
    needsChoice: null,
    pendingKeys: stillPending,
    rejectedSections: rejectedRecords,
    compressedKeys: nextCompressed,
    serverLimits,
    cloudBytes,
    dataAppliedAt: appliedKeys.length ? new Date().toISOString() : state.dataAppliedAt,
    appliedKeys,
  });

  if (appliedKeys.length) {
    window.dispatchEvent(new CustomEvent('rj:cloud-data-applied', { detail: { keys: appliedKeys, reason } }));
  }
  if (swap.recovered.length) {
    notifyLocalChange();
  } else if (touched.size > 0) {
    setTimeout(() => { void syncNow('settle'); }, 700);
  }

  return {
    ok: !hasRejections,
    reason,
    version,
    pushed,
    pulled: appliedKeys,
    conflicts: newConflicts.length,
    rejected: hasRejections ? rejectedRecords : undefined,
    error: firstRejectionMsg ?? undefined,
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
    saveMeta({ ...loadMeta(), firstSyncDecision: null });
  }
}

/* ── manual, explicit operations ────────────────────────────────────── */

export async function pullCloudOverDevice(): Promise<SyncResult> {
  const meta = loadMeta();
  saveMeta({ ...meta, firstSyncDecision: 'cloud' });
  try {
    return await syncNow('pull-cloud');
  } finally {
    saveMeta({ ...loadMeta(), firstSyncDecision: null });
  }
}

export async function pushDeviceOverCloud(): Promise<SyncResult> {
  const meta = loadMeta();
  saveMeta({ ...meta, firstSyncDecision: 'device', blockedFingerprints: {} });
  try {
    return await syncNow('push-device');
  } finally {
    saveMeta({ ...loadMeta(), firstSyncDecision: null });
  }
}

export async function requestFullPull(): Promise<SyncResult> {
  await clearBase();
  const meta = loadMeta();
  saveMeta({ ...meta, serverHashes: {}, localFingerprints: {}, blockedFingerprints: {} });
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
  // Serialize with any in-flight background sync so restore cannot race with merge/apply.
  if (running) {
    try { await running; } catch { /* proceed with explicit restore */ }
  }
  const rawLocal = readAllLocalSections();
  const localAttachmentUrls = extractLocalAttachmentUrls(rawLocal[TRACKER_KEY]);
  const localDeviceSettings = extractLocalDeviceSettings(rawLocal[SETTINGS_KEY]);
  const data = await restoreRevisionRemote(version);
  if (data.limits) serverLimits = normalizeServerLimits(data.limits);
  const wireData = toWireSections(data.data);
  const deviceData = withRestoredLocalDeviceData(wireData, localAttachmentUrls, localDeviceSettings);
  const applied = applySectionsToDevice(deviceData, new Set(), { allowCoreDelete: true });
  rehydrateApp(applied);
  await saveBase(wireData);
  const meta = loadMeta();
  const compressedKeys = (data.compressedKeys ?? []).filter(k => !isChunkKey(k));
  saveMeta({
    ...meta,
    version: data.version,
    serverHashes: Object.fromEntries(Object.entries(data.sections ?? {}).map(([key, section]) => [key, section.hash])),
    localFingerprints: Object.fromEntries(Object.entries(wireData).map(([key, value]) => [key, fingerprint(value)])),
    compressedKeys,
    blockedFingerprints: {},
    serverLimits,
    lastSyncAt: new Date().toISOString(),
    lastError: null,
    firstSyncDecision: null,
  });
  const nowIso = new Date().toISOString();
  setState({
    phase: 'synced',
    version: data.version,
    lastSyncAt: nowIso,
    appliedKeys: applied,
    dataAppliedAt: nowIso,
    pendingKeys: [],
    rejectedSections: [],
    compressedKeys,
    serverLimits,
    cloudBytes: data.bytes ?? state.cloudBytes,
    error: null,
  });
  if (applied.length) window.dispatchEvent(new CustomEvent('rj:cloud-data-applied', { detail: { keys: applied, reason: 'restore' } }));
  return { ok: true, reason: 'restore', version: data.version, pulled: applied };
}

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
  if (running) {
    try { await running; } catch { /* proceed */ }
  }
  await wipeRemote();
  await clearBase();
  clearMeta();
  setState({
    phase: 'idle',
    version: 0,
    lastSyncAt: null,
    pendingKeys: [],
    needsChoice: null,
    rejectedSections: [],
    compressedKeys: [],
    cloudBytes: 0,
    error: null,
  });
}

export async function detachCloudAccount(): Promise<void> {
  stopSyncEngine();
  await clearBase();
  clearMeta();
  resetServerLimits();
  serverLimits = { ...DEFAULT_SERVER_LIMITS };
  persistConflicts([]);
  setState({
    phase: 'disabled', needsChoice: null, pendingKeys: [], lastSyncAt: null, version: 0,
    serverLimits, error: null, appliedKeys: [], dataAppliedAt: null, rejectedSections: [], compressedKeys: [], cloudBytes: 0,
  });
}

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

export const SYNC_INTERNALS = { POLL_MS, LOCAL_DEBOUNCE_MS };
