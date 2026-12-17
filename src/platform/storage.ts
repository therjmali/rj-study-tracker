/**
 * Durable storage engine.
 *
 * The app persists nearly everything through `localStorage`, which browsers cap at
 * ~5 MB and may silently evict. This module installs a drop-in replacement for
 * `window.localStorage` that is:
 *
 *   • synchronous (served from memory, so the app code does not change),
 *   • write-through to the real localStorage when the value fits (fast + survives
 *     a crash between ticks),
 *   • mirrored to IndexedDB (large quota, far more durable, restores data if the
 *     browser ever clears localStorage),
 *   • quota-safe: if localStorage rejects a write the value is kept in IndexedDB
 *     instead of being lost silently,
 *   • read-failure safe: if IndexedDB is available but fails to read on boot,
 *     persistent writes are locked so an empty session never hides real data.
 */
import { STORE, idbApplyBatch, idbAvailable, idbGetAllEntries } from './idb';

export interface StorageEngineDeps {
  getRealLocalStorage?: () => Storage | null;
  idbAvailable?: () => boolean;
  readMirror?: () => Promise<Array<[IDBValidKey, unknown]>>;
  applyBatch?: (batch: Array<[string, string | null]>) => Promise<void>;
  installGlobal?: (storage: Storage) => void;
  addLifecycleListeners?: (flush: () => void) => void;
  requestPersistence?: () => Promise<boolean>;
}

export interface StorageReadFailure {
  failed: boolean;
  error: string | null;
  writesLocked: boolean;
}

export interface StorageHealth {
  persistent: boolean;
  usageBytes: number | null;
  quotaBytes: number | null;
  mirrorHealthy: boolean;
  mirrorError: string | null;
  keys: number;
}

function defaultProbeLocalStorage(): Storage | null {
  try {
    const ls = window.localStorage;
    const k = '__rj_probe__';
    ls.setItem(k, '1');
    ls.removeItem(k);
    return ls;
  } catch {
    return null;
  }
}

export function createStorageEngine(deps: StorageEngineDeps = {}) {
  const mem = new Map<string, string>();
  let realLS: Storage | null = null;
  let booted = false;
  let idbHealthy = true;
  let idbReadFailed = false;
  let writesLocked = false;
  let lastIdbError: string | null = null;
  let listenersAdded = false;

  const pending = new Map<string, string | null>();
  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  let flushing: Promise<void> = Promise.resolve();

  const applyBatchFn = deps.applyBatch ?? ((batch) => idbApplyBatch(STORE.mirror, batch));
  const readMirrorFn = deps.readMirror ?? (() => idbGetAllEntries(STORE.mirror));
  const checkIdbAvailable = deps.idbAvailable ?? idbAvailable;
  const probeLS = deps.getRealLocalStorage ?? defaultProbeLocalStorage;

  function queue(key: string, value: string | null) {
    if (!idbHealthy || writesLocked) return;
    pending.set(key, value);
    if (flushTimer == null) flushTimer = setTimeout(() => { void flushMirror(); }, 300);
  }

  function flushMirror(): Promise<void> {
    if (flushTimer != null) { clearTimeout(flushTimer); flushTimer = null; }
    if (writesLocked || !pending.size) {
      if (writesLocked) pending.clear();
      return flushing;
    }
    const batch = Array.from(pending.entries());
    pending.clear();
    flushing = flushing
      .catch(() => undefined)
      .then(() => applyBatchFn(batch))
      .catch((err: unknown) => {
        // Re-queue so a transient failure does not drop data; give up after a hard failure.
        lastIdbError = err instanceof Error ? err.message : String(err);
        for (const [k, v] of batch) if (!pending.has(k)) pending.set(k, v);
        if (flushTimer == null) flushTimer = setTimeout(() => { void flushMirror(); }, 2000);
      });
    return flushing;
  }

  class DurableStorage implements Storage {
    get length(): number { return mem.size; }
    clear(): void {
      if (writesLocked) return;
      const keys = Array.from(mem.keys());
      mem.clear();
      try { realLS?.clear(); } catch { /* ignore */ }
      for (const k of keys) queue(k, null);
    }
    getItem(key: string): string | null {
      const v = mem.get(String(key));
      return v === undefined ? null : v;
    }
    key(index: number): string | null {
      return Array.from(mem.keys())[index] ?? null;
    }
    removeItem(key: string): void {
      if (writesLocked) return;
      const k = String(key);
      mem.delete(k);
      try { realLS?.removeItem(k); } catch { /* ignore */ }
      queue(k, null);
    }
    setItem(key: string, value: string): void {
      const k = String(key);
      const v = String(value);
      mem.set(k, v);
      if (writesLocked) return; // Never overwrite real localStorage / IDB mirror while a failed DB read is unresolved
      if (realLS) {
        try {
          realLS.setItem(k, v);
        } catch {
          // Quota exceeded: keep it only in the IndexedDB mirror so nothing is lost.
          try { realLS.removeItem(k); } catch { /* ignore */ }
        }
      }
      queue(k, v);
    }
    [name: string]: unknown;
  }

  const durable = new DurableStorage();

  async function bootStorage(timeoutMs = 4000): Promise<void> {
    if (booted) return;
    booted = true;
    idbHealthy = true;
    idbReadFailed = false;
    writesLocked = false;
    lastIdbError = null;
    mem.clear();
    if (!realLS) realLS = probeLS();

    // 1. Real localStorage wins.
    if (realLS) {
      try {
        for (let i = 0; i < realLS.length; i++) {
          const k = realLS.key(i);
          if (k != null) { const v = realLS.getItem(k); if (v != null) mem.set(k, v); }
        }
      } catch { /* ignore */ }
    }

    // 2. Restore anything missing from the IndexedDB mirror, seed the mirror with the rest.
    if (checkIdbAvailable()) {
      let timer: ReturnType<typeof setTimeout> | null = null;
      try {
        const entries = await Promise.race([
          readMirrorFn(),
          new Promise<never>((_, rej) => {
            timer = setTimeout(() => rej(new Error('IndexedDB timed out')), timeoutMs);
          }),
        ]);
        if (timer != null) clearTimeout(timer);
        const inMirror = new Set<string>();
        for (const [k, v] of entries) {
          const key = String(k);
          inMirror.add(key);
          if (!mem.has(key) && typeof v === 'string') {
            mem.set(key, v);
            try { realLS?.setItem(key, v); } catch { /* too big for localStorage: memory + mirror only */ }
          }
        }
        for (const [k, v] of mem) if (!inMirror.has(k)) queue(k, v);
      } catch (err) {
        if (timer != null) clearTimeout(timer);
        idbHealthy = false;
        idbReadFailed = true;
        writesLocked = true;
        lastIdbError = err instanceof Error ? err.message : String(err);
      }
    } else {
      idbHealthy = false;
      lastIdbError = 'IndexedDB unavailable';
    }

    // 3. Install the engine.
    if (deps.installGlobal) {
      deps.installGlobal(durable);
    } else if (typeof window !== 'undefined') {
      try {
        Object.defineProperty(window, 'localStorage', { configurable: true, enumerable: true, value: durable });
      } catch { /* extremely locked-down browsers: fall back to the native object */ }
    }

    // 4. Never lose a pending write when the page goes away.
    if (!listenersAdded) {
      listenersAdded = true;
      const flush = () => { void flushMirror(); };
      if (deps.addLifecycleListeners) {
        deps.addLifecycleListeners(flush);
      } else if (typeof window !== 'undefined' && typeof document !== 'undefined') {
        window.addEventListener('pagehide', flush);
        document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
      }
    }

    // 5. Ask the browser not to evict our data.
    if (!idbReadFailed) {
      void (deps.requestPersistence ?? requestPersistence)();
    }
  }

  function getStorageReadFailure(): StorageReadFailure {
    return { failed: idbReadFailed, error: idbReadFailed ? lastIdbError : null, writesLocked };
  }

  async function retryBootStorage(timeoutMs = 10000): Promise<boolean> {
    booted = false;
    await bootStorage(timeoutMs);
    return !idbReadFailed;
  }

  function allowUnsafeEmptySession(): void {
    idbReadFailed = false;
    writesLocked = false;
  }

  function allEntries(): Array<[string, string]> {
    return Array.from(mem.entries());
  }

  async function getStorageHealth(): Promise<StorageHealth> {
    let persistent = false;
    let usageBytes: number | null = null;
    let quotaBytes: number | null = null;
    try { persistent = !!(await navigator.storage?.persisted?.()); } catch { /* ignore */ }
    try {
      const est = await navigator.storage?.estimate?.();
      usageBytes = est?.usage ?? null;
      quotaBytes = est?.quota ?? null;
    } catch { /* ignore */ }
    return { persistent, usageBytes, quotaBytes, mirrorHealthy: idbHealthy, mirrorError: lastIdbError, keys: mem.size };
  }

  return {
    storage: durable,
    bootStorage,
    retryBootStorage,
    allowUnsafeEmptySession,
    getStorageReadFailure,
    flushMirror,
    allEntries,
    getStorageHealth,
  };
}

export async function requestPersistence(): Promise<boolean> {
  try {
    if (navigator.storage?.persisted && (await navigator.storage.persisted())) return true;
    if (navigator.storage?.persist) return await navigator.storage.persist();
  } catch { /* ignore */ }
  return false;
}

const defaultEngine = createStorageEngine();

export const bootStorage = (timeoutMs = 4000) => defaultEngine.bootStorage(timeoutMs);
export const retryBootStorage = (timeoutMs = 10000) => defaultEngine.retryBootStorage(timeoutMs);
export const allowUnsafeEmptySession = () => defaultEngine.allowUnsafeEmptySession();
export const getStorageReadFailure = () => defaultEngine.getStorageReadFailure();
export const flushMirror = () => defaultEngine.flushMirror();
export const allEntries = () => defaultEngine.allEntries();
export const getStorageHealth = () => defaultEngine.getStorageHealth();
