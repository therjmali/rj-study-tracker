import { useCallback, useEffect, useRef, useState } from 'react';
import { flushPendingWrites, isSyncWriteGuarded, notifyLocalChange, registerFlusher, registerRehydrator, reportLateEdit } from './cloud/changeBus';
import { reportStorageWriteFailure } from '../lib/storageHealth';
import { withDefaults } from '../hooks/useLocalStorage';
import { cyrb53 } from './cloud/payloadCodec.mjs';
import type { AppState, Subject } from '../types';

export const MONOLITHIC_TRACKER_KEY = 'nursing-tracker-v6';
export const TRACKER_META_KEY = 'rj-tracker-meta-v1';
export const SUBJECT_KEY_PREFIX = 'rj-subject-v1:';

interface TrackerMeta extends Omit<AppState, 'subjects'> {
  subjectIds: string[];
  dirtyV6?: boolean;
  v6Len?: number;
  v6Hash?: string;
  v6UpdatedAt?: string;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function defaultStorage(): StorageLike {
  return localStorage;
}

function safeParseJson<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeMeta(storage: StorageLike, meta: TrackerMeta): void {
  try {
    storage.setItem(TRACKER_META_KEY, JSON.stringify(meta));
  } catch (err) {
    reportStorageWriteFailure(TRACKER_META_KEY, err);
  }
}

function buildMeta(state: AppState, subjectIds: string[], patch: Partial<TrackerMeta> = {}): TrackerMeta {
  const { subjects: _subjects, ...rest } = state;
  return {
    ...rest,
    subjectIds,
    ...patch,
  };
}

/**
 * Reconstructs AppState from sharded per-subject keys (`rj-subject-v1:<id>`) + `rj-tracker-meta-v1`,
 * falling back to (and migrating) `nursing-tracker-v6` when first upgrading or when `nursing-tracker-v6`
 * was modified externally (e.g., cloud merge, snapshot restore, or test fixture setup).
 */
export function loadShardedAppState(defaultState: AppState, storage: StorageLike = defaultStorage()): AppState {
  const rawV6 = storage.getItem(MONOLITHIC_TRACKER_KEY);
  const parsedV6 = safeParseJson<Partial<AppState>>(rawV6);
  const meta = safeParseJson<TrackerMeta>(storage.getItem(TRACKER_META_KEY));

  let shardedSubjects: Subject[] | null = null;
  if (meta && Array.isArray(meta.subjectIds)) {
    const loaded: Subject[] = [];
    let valid = true;
    for (const id of meta.subjectIds) {
      const s = safeParseJson<Subject>(storage.getItem(`${SUBJECT_KEY_PREFIX}${id}`));
      if (!s || typeof s.id !== 'string') {
        valid = false;
        break;
      }
      loaded.push(s);
    }
    if (valid) shardedSubjects = loaded;
  }

  // Detect whether nursing-tracker-v6 changed externally since our last materialized write.
  // Checking v6Hash catches same-length, same-timestamp cloud merges (e.g. "Easy" -> "Hard").
  const v6Untouched =
    !!rawV6 &&
    !!meta &&
    meta.v6Len === rawV6.length &&
    meta.v6UpdatedAt === parsedV6?.lastUpdated &&
    (!meta.v6Hash || meta.v6Hash === cyrb53(rawV6));

  const canUseSharded =
    shardedSubjects !== null &&
    (!rawV6 || (v6Untouched && (meta!.dirtyV6 === true || (parsedV6?.subjects?.length ?? 0) === shardedSubjects.length)));

  if (canUseSharded && meta) {
    const { subjectIds: _ids, dirtyV6: _d, v6Len: _l, v6Hash: _h, v6UpdatedAt: _u, ...metaRest } = meta;
    return withDefaults(defaultState, {
      ...metaRest,
      subjects: shardedSubjects,
    });
  }

  if (parsedV6 && typeof parsedV6 === 'object') {
    const next = withDefaults(defaultState, parsedV6 as AppState);
    if (Array.isArray(next.subjects)) {
      persistAllShards(next, storage, {
        dirtyV6: false,
        v6Len: rawV6?.length,
        v6Hash: rawV6 ? cyrb53(rawV6) : undefined,
        v6UpdatedAt: parsedV6.lastUpdated,
      });
    }
    return next;
  }

  return defaultState;
}

/** Persist every subject + metadata slice initially (migration or full replacement). */
export function persistAllShards(
  state: AppState,
  storage: StorageLike = defaultStorage(),
  metaPatch: Partial<TrackerMeta> = {},
): string[] {
  const ids: string[] = [];
  for (const subject of state.subjects) {
    if (!subject?.id) continue;
    ids.push(subject.id);
    try {
      storage.setItem(`${SUBJECT_KEY_PREFIX}${subject.id}`, JSON.stringify(subject));
    } catch (err) {
      reportStorageWriteFailure(`${SUBJECT_KEY_PREFIX}${subject.id}`, err);
    }
  }
  writeMeta(storage, buildMeta(state, ids, metaPatch));
  return ids;
}

/** Persist only subjects whose object reference changed (plus metadata & deleted subject cleanup). */
export function syncShardedDiff(
  prevSubjects: Subject[],
  nextState: AppState,
  metaStamp: { v6Len?: number; v6Hash?: string; v6UpdatedAt?: string },
  storage: StorageLike = defaultStorage(),
): string[] {
  const prevById = new Map<string, Subject>();
  for (const s of prevSubjects) {
    if (s?.id) prevById.set(s.id, s);
  }

  const nextIds = new Set<string>();
  const orderedIds: string[] = [];
  for (const subject of nextState.subjects) {
    if (!subject?.id) continue;
    orderedIds.push(subject.id);
    nextIds.add(subject.id);
    if (prevById.get(subject.id) !== subject) {
      try {
        storage.setItem(`${SUBJECT_KEY_PREFIX}${subject.id}`, JSON.stringify(subject));
      } catch (err) {
        reportStorageWriteFailure(`${SUBJECT_KEY_PREFIX}${subject.id}`, err);
      }
    }
  }

  for (const oldId of prevById.keys()) {
    if (!nextIds.has(oldId)) {
      try {
        storage.removeItem(`${SUBJECT_KEY_PREFIX}${oldId}`);
      } catch { /* ignore */ }
    }
  }

  writeMeta(storage, buildMeta(nextState, orderedIds, {
    dirtyV6: true,
    v6Len: metaStamp.v6Len,
    v6Hash: metaStamp.v6Hash,
    v6UpdatedAt: metaStamp.v6UpdatedAt,
  }));
  return orderedIds;
}

/**
 * Reconstructs and writes `nursing-tracker-v6` from `rj-subject-v1:*` shards + `rj-tracker-meta-v1`
 * when the monolithic key is missing or corrupt while valid non-empty shards exist.
 * Returns true if `nursing-tracker-v6` was repaired.
 */
/** The last tracker text found healthy. This check runs before every sync and every pending-change check; parsing the whole ~3 MB tracker each time froze the screen, so unchanged text is accepted without re-parsing. */
let lastHealthyTrackerRaw: string | null = null;

export function rebuildMonolithicFromShards(storage: StorageLike = defaultStorage()): boolean {
  const rawV6 = storage.getItem(MONOLITHIC_TRACKER_KEY);
  if (rawV6 !== null && rawV6 === lastHealthyTrackerRaw) return false;
  const parsedV6 = safeParseJson<Partial<AppState>>(rawV6);
  if (parsedV6 && Array.isArray(parsedV6.subjects) && parsedV6.subjects.length > 0) { lastHealthyTrackerRaw = rawV6; return false; }

  const meta = safeParseJson<TrackerMeta>(storage.getItem(TRACKER_META_KEY));
  if (!meta || !Array.isArray(meta.subjectIds) || meta.subjectIds.length === 0) return false;

  const loaded: Subject[] = [];
  for (const id of meta.subjectIds) {
    const s = safeParseJson<Subject>(storage.getItem(`${SUBJECT_KEY_PREFIX}${id}`));
    if (!s || typeof s.id !== 'string') return false;
    loaded.push(s);
  }
  if (loaded.length === 0) return false;

  const { subjectIds, dirtyV6: _d, v6Len: _l, v6Hash: _h, v6UpdatedAt: _u, ...metaRest } = meta;
  const rebuilt = { ...metaRest, subjects: loaded } as AppState;
  const serialized = JSON.stringify(rebuilt);
  try {
    storage.setItem(MONOLITHIC_TRACKER_KEY, serialized);
  } catch (err) {
    reportStorageWriteFailure(MONOLITHIC_TRACKER_KEY, err);
    return false;
  }
  writeMeta(storage, buildMeta(rebuilt, subjectIds, {
    dirtyV6: false,
    v6Len: serialized.length,
    v6Hash: cyrb53(serialized),
    v6UpdatedAt: rebuilt.lastUpdated,
  }));
  return true;
}

/** Materialize the backward-compatible `nursing-tracker-v6` JSON blob for cloud sync, snapshots, and export. */
export function materializeMonolithicTracker(
  state: AppState,
  subjectIds: string[],
  storage: StorageLike = defaultStorage(),
): { v6Len?: number; v6Hash?: string; v6UpdatedAt?: string } {
  const serialized = JSON.stringify(state);
  try {
    storage.setItem(MONOLITHIC_TRACKER_KEY, serialized);
  } catch (err) {
    reportStorageWriteFailure(MONOLITHIC_TRACKER_KEY, err);
    return {};
  }
  const v6Hash = cyrb53(serialized);
  const stamp = {
    dirtyV6: false,
    v6Len: serialized.length,
    v6Hash,
    v6UpdatedAt: state.lastUpdated,
  };
  writeMeta(storage, buildMeta(state, subjectIds, stamp));
  notifyLocalChange(MONOLITHIC_TRACKER_KEY);
  return { v6Len: serialized.length, v6Hash, v6UpdatedAt: state.lastUpdated };
}

/** Subject slices left behind by a subject another device deleted must not linger in storage. */
function removeOrphanShards(keepIds: string[], storage: Storage = localStorage): void {
  const keep = new Set(keepIds.map(id => `${SUBJECT_KEY_PREFIX}${id}`));
  const stale: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (k && k.startsWith(SUBJECT_KEY_PREFIX) && !keep.has(k)) stale.push(k);
  }
  for (const k of stale) { try { storage.removeItem(k); } catch { /* ignore */ } }
}

function scheduleBackground(fn: () => void, delayMs: number): ReturnType<typeof setTimeout> {
  if (typeof requestIdleCallback === 'function') {
    return requestIdleCallback(() => fn(), { timeout: delayMs }) as unknown as ReturnType<typeof setTimeout>;
  }
  return setTimeout(fn, delayMs);
}

function cancelBackground(id: ReturnType<typeof setTimeout>): void {
  if (typeof cancelIdleCallback === 'function' && typeof id === 'number') {
    try { cancelIdleCallback(id as unknown as number); } catch { /* ignore */ }
  }
  clearTimeout(id);
}

/**
 * Drop-in replacement for `useLocalStorage<AppState>('nursing-tracker-v6', ...)` that stores each
 * subject separately (`rj-subject-v1:<id>`) so a single-topic edit serializes ~15 KB instead of ~500 KB,
 * while lazily materializing `nursing-tracker-v6` on idle and synchronously via `flushPendingWrites()`.
 */
export function useSubjectAppState(defaultState: AppState): [AppState, (v: AppState | ((prev: AppState) => AppState)) => void] {
  const [state, setState] = useState<AppState>(() => loadShardedAppState(defaultState));

  const latestRef = useRef(state);
  const defaultRef = useRef(defaultState);
  defaultRef.current = defaultState;
  /** The state object a cloud merge was swapped in as: the render it causes is NOT a user edit. */
  const rehydratedRef = useRef<AppState | null>(null);
  const prevSubjectsRef = useRef<Subject[]>(state.subjects);
  const orderedIdsRef = useRef<string[]>(state.subjects.map(s => s.id).filter(Boolean));
  const metaStampRef = useRef<{ v6Len?: number; v6Hash?: string; v6UpdatedAt?: string } | null>(null);

  const dirtyShardsRef = useRef(false);
  const dirtyV6Ref = useRef(false);
  const mountedRef = useRef(false);
  const v6TimerRef = useRef<ReturnType<typeof setTimeout>>();

  const getMetaStamp = useCallback(() => {
    if (metaStampRef.current === null) {
      const meta = safeParseJson<TrackerMeta>(localStorage.getItem(TRACKER_META_KEY));
      metaStampRef.current = { v6Len: meta?.v6Len, v6Hash: meta?.v6Hash, v6UpdatedAt: meta?.v6UpdatedAt };
    }
    return metaStampRef.current;
  }, []);

  const flushShards = useCallback(() => {
    if (!dirtyShardsRef.current) return;
    dirtyShardsRef.current = false;
    if (isSyncWriteGuarded()) return;
    orderedIdsRef.current = syncShardedDiff(prevSubjectsRef.current, latestRef.current, getMetaStamp());
    prevSubjectsRef.current = latestRef.current.subjects;
  }, [getMetaStamp]);

  const flushV6 = useCallback(() => {
    if (v6TimerRef.current != null) {
      cancelBackground(v6TimerRef.current);
      v6TimerRef.current = undefined;
    }
    flushShards();
    // Self-heal if `nursing-tracker-v6` disappeared while live subjects exist in memory/shards.
    if (!dirtyV6Ref.current && latestRef.current.subjects.length > 0 && !isSyncWriteGuarded()) {
      const existing = safeParseJson<Partial<AppState>>(localStorage.getItem(MONOLITHIC_TRACKER_KEY));
      if (!existing || !Array.isArray(existing.subjects) || existing.subjects.length === 0) {
        dirtyV6Ref.current = true;
      }
    }
    if (!dirtyV6Ref.current) return;
    dirtyV6Ref.current = false;
    if (isSyncWriteGuarded()) return;
    const stamp = materializeMonolithicTracker(latestRef.current, orderedIdsRef.current);
    if (stamp.v6Len != null) metaStampRef.current = stamp;
  }, [flushShards]);

  const set = useCallback((v: AppState | ((prev: AppState) => AppState)) => {
    setState(prev => (typeof v === 'function' ? (v as (p: AppState) => AppState)(prev) : v));
  }, []);

  // Catch up monolithic mirror if the prior session closed right after a shard write or v6 was dropped.
  useEffect(() => {
    const meta = safeParseJson<TrackerMeta>(localStorage.getItem(TRACKER_META_KEY));
    const missingV6 = latestRef.current.subjects.length > 0 && !localStorage.getItem(MONOLITHIC_TRACKER_KEY);
    if (meta?.dirtyV6 || missingV6) {
      dirtyV6Ref.current = true;
      v6TimerRef.current = scheduleBackground(flushV6, missingV6 ? 50 : 500);
    }
  }, [flushV6]);

  useEffect(() => {
    latestRef.current = state;
    if (rehydratedRef.current === state) {
      rehydratedRef.current = null;
      mountedRef.current = true;
      return;
    }
    if (!mountedRef.current) {
      mountedRef.current = true;
      return;
    }
    dirtyShardsRef.current = true;
    dirtyV6Ref.current = true;
    // Persist changed subject slice immediately (~1 ms per subject) so state is crash-safe right away.
    flushShards();
    if (v6TimerRef.current != null) cancelBackground(v6TimerRef.current);
    v6TimerRef.current = scheduleBackground(flushV6, 700);
  }, [state, flushShards, flushV6]);

  // Cloud data merged onto this device while the app is open: adopt it in place (no reload, no lost screen).
  useEffect(() => registerRehydrator(keys => {
    if (!keys.has(MONOLITHIC_TRACKER_KEY)) return;
    // Edits that were not saved yet are handed back so the sync engine can merge them into the new data.
    const hadEdit = dirtyShardsRef.current || dirtyV6Ref.current;
    const before = latestRef.current;
    if (v6TimerRef.current != null) { cancelBackground(v6TimerRef.current); v6TimerRef.current = undefined; }
    dirtyShardsRef.current = false;
    dirtyV6Ref.current = false;
    const next = loadShardedAppState(defaultRef.current);
    const ids = next.subjects.map(s => s.id).filter(Boolean);
    removeOrphanShards(ids);
    latestRef.current = next;
    prevSubjectsRef.current = next.subjects;
    orderedIdsRef.current = ids;
    metaStampRef.current = null;
    rehydratedRef.current = next;
    // If an update was queued but not rendered yet, `prev` is no longer what is on screen: that edit is reported
    // so it is merged into the new data instead of being replaced by it.
    setState(prev => {
      if (prev !== before) reportLateEdit({ key: MONOLITHIC_TRACKER_KEY, value: prev });
      return next;
    });
    return hadEdit ? [{ key: MONOLITHIC_TRACKER_KEY, value: before }] : undefined;
  }), []);

  useEffect(() => {
    const unregister = registerFlusher(flushV6);
    const onHide = () => { if (document.visibilityState === 'hidden') flushV6(); };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', flushV6);
    window.addEventListener('beforeunload', flushV6);
    return () => {
      unregister();
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', flushV6);
      window.removeEventListener('beforeunload', flushV6);
      flushV6();
    };
  }, [flushV6]);

  return [state, set];
}

export { flushPendingWrites };
