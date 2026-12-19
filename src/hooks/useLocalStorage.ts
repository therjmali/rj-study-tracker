import { reportStorageWriteFailure } from '../lib/storageHealth';
import { useState, useCallback, useRef, useEffect } from 'react';
import { isSyncWriteGuarded, notifyLocalChange, registerFlusher, registerRehydrator, reportLateEdit, flushPendingWrites } from '../platform/cloud/changeBus';

// Keys that hold large data get a longer debounce
const HEAVY_KEYS = new Set(['nursing-tracker-v6', 'nursing-history-v1']);
// Critical keys write immediately (no debounce) to avoid data loss on close/refresh
const IMMEDIATE_KEYS = new Set(['nursing-dbsessions-v1', 'nursing-settings-v2']);

// Components that still read these keys straight from localStorage must see the latest value:
// every hook instance registers its flush function so readers can force pending writes out first.
export function flushAllLocalStorage() { flushPendingWrites(); }

function scheduleWrite(fn: () => void, delayMs: number) {
  if (typeof requestIdleCallback === 'function') {
    // Use idle callback with a timeout fallback
    return requestIdleCallback(() => fn(), { timeout: delayMs + 500 }) as unknown as ReturnType<typeof setTimeout>;
  }
  return setTimeout(fn, delayMs);
}

function cancelWrite(id: ReturnType<typeof setTimeout>) {
  if (typeof cancelIdleCallback === 'function' && typeof id === 'number') {
    try { cancelIdleCallback(id as unknown as number); } catch {}
  }
  clearTimeout(id);
}

const isPlain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * Fill in anything a saved object is missing from the current defaults (new settings added by an update,
 * an old backup, a partial import …), so a missing field can never crash the app. Saved values always win;
 * arrays are taken as saved.
 */
export function withDefaults<T>(defaults: T, saved: unknown): T {
  if (!isPlain(defaults) || !isPlain(saved)) return saved as T;
  const out: Record<string, unknown> = { ...saved };
  for (const [k, d] of Object.entries(defaults)) {
    if (out[k] === undefined || out[k] === null) { if (d !== undefined) out[k] = d; }
    else if (isPlain(d) && Object.keys(d).length > 0 && isPlain(out[k])) out[k] = withDefaults(d, out[k]);
  }
  return out as T;
}

/**
 * useState that persists to localStorage.
 *
 * - The updater passed to setState is now pure (the old version scheduled the
 *   write from inside the updater, which React may run during render).
 * - Writes are scheduled from an effect, after the UI has been painted.
 * - Pending writes are flushed (not dropped) when the tab is hidden, the page
 *   is closed, or the component unmounts, so no data is lost.
 */
export function useLocalStorage<T>(key: string, defaultValue: T): [T, (v: T | ((prev: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const stored = localStorage.getItem(key);
      return stored ? withDefaults(defaultValue, JSON.parse(stored)) : defaultValue;
    } catch {
      return defaultValue;
    }
  });

  const latestRef = useRef(value);
  const defaultRef = useRef(defaultValue);
  defaultRef.current = defaultValue;
  /** Set when cloud data was swapped in: the render it causes is NOT a user edit and must not be written back. */
  const rehydratedRef = useRef<{ v: T } | null>(null);
  const dirtyRef = useRef(false);
  const mountedRef = useRef(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout>>();
  const debounceMs = HEAVY_KEYS.has(key) ? 1500 : 800;
  const isImmediate = IMMEDIATE_KEYS.has(key);

  const flush = useCallback(() => {
    if (timeoutRef.current != null) {
      cancelWrite(timeoutRef.current);
      timeoutRef.current = undefined;
    }
    if (!dirtyRef.current) return;
    dirtyRef.current = false;
    // A cloud merge is being written right now: never push a stale React value
    // over it — the app reloads with the merged data instead.
    if (isSyncWriteGuarded()) return;
    try { localStorage.setItem(key, JSON.stringify(latestRef.current)); } catch (err) { reportStorageWriteFailure(key, err); }
    notifyLocalChange(key);
  }, [key]);

  const set = useCallback((v: T | ((prev: T) => T)) => {
    setValue(prev => (typeof v === 'function' ? (v as (p: T) => T)(prev) : v));
  }, []);

  // Schedule a write whenever the value changes (skip the initial mount)
  useEffect(() => {
    latestRef.current = value;
    if (rehydratedRef.current && Object.is(rehydratedRef.current.v, value)) { rehydratedRef.current = null; mountedRef.current = true; return; }
    if (!mountedRef.current) { mountedRef.current = true; return; }
    dirtyRef.current = true;
    if (isImmediate) { flush(); return; }
    if (timeoutRef.current != null) cancelWrite(timeoutRef.current);
    timeoutRef.current = scheduleWrite(flush, debounceMs);
  }, [value, isImmediate, debounceMs, flush]);

  // Cloud data merged onto this device while the app is open: adopt it in place (no reload, no lost screen).
  useEffect(() => registerRehydrator(keys => {
    if (!keys.has(key)) return;
    let next: T;
    try {
      const stored = localStorage.getItem(key);
      next = stored ? withDefaults(defaultRef.current, JSON.parse(stored)) : defaultRef.current;
    } catch { return; }
    // An on-screen edit that was not on disk yet is handed back so the sync engine can merge it into the new data.
    const hadEdit = dirtyRef.current;
    const before = latestRef.current;
    if (timeoutRef.current != null) { cancelWrite(timeoutRef.current); timeoutRef.current = undefined; }
    dirtyRef.current = false;
    let same = false;
    try { same = JSON.stringify(next) === JSON.stringify(before); } catch { /* treat as different */ }
    if (same) return;
    latestRef.current = next;
    rehydratedRef.current = { v: next };
    // If an update was queued but not rendered yet, `prev` is no longer what is on screen: that edit is reported
    // so it is merged into the new data instead of being replaced by it.
    setValue(prev => {
      if (!Object.is(prev, before)) reportLateEdit({ key, value: prev });
      return next;
    });
    return hadEdit ? [{ key, value: before }] : undefined;
  }), [key]);

  // Never lose a pending write: flush when the app is backgrounded / closed / unmounted
  useEffect(() => {
    const unregister = registerFlusher(flush);
    const onHide = () => { if (document.visibilityState === 'hidden') flush(); };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onHide);
      unregister();
      flush();
    };
  }, [flush]);

  return [value, set];
}
