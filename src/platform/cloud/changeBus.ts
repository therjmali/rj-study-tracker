/**
 * Zero-dependency event bus shared by the storage hook and the sync engine.
 *
 *  • `notifyLocalChange()` — "something was written on this device", debounced by
 *    the engine into a background push.
 *  • `setSyncWriteGuard()` — pauses the debounced localStorage writers while a
 *    remote merge is being written, so a stale React state can never overwrite
 *    freshly merged data while the app swaps it in.
 *  • `rehydrateApp()` — LIVE REFRESH. After a cloud merge has been written to this device, every screen's
 *    in-memory copy is replaced with it in place: no reload, no lost screen, no lost session.
 */
type Listener = (key?: string) => void;

const listeners = new Set<Listener>();
let writeGuard = false;

export function notifyLocalChange(key?: string): void {
  if (writeGuard) return;
  for (const listener of listeners) {
    try { listener(key); } catch { /* never break a save because a listener failed */ }
  }
}

export function onLocalChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Every storage hook registers a function that writes its pending (debounced) value to disk. A sync calls
 * `flushPendingWrites()` before it reads this device's data, so an edit made a moment ago is part of the merge
 * instead of being left behind in memory (and dropped when the app reloads with merged data).
 */
const flushers = new Set<() => void>();

export function registerFlusher(fn: () => void): () => void {
  flushers.add(fn);
  return () => { flushers.delete(fn); };
}

export function flushPendingWrites(): void {
  for (const fn of [...flushers]) { try { fn(); } catch { /* one failing writer must not block the others */ } }
}

export function setSyncWriteGuard(active: boolean): void {
  writeGuard = active;
}

export function isSyncWriteGuarded(): boolean {
  return writeGuard;
}

/* ── live rehydration (cloud data arrives while the app is open) ──────────────────────────────────────────── */

/** A value that was edited on screen in the instant before the merge landed and is not on disk yet. */
export interface PendingEdit { key: string; value: unknown }

/** Re-reads the keys it owns from disk into memory. Returns edits that were still unsaved at that moment. */
type Rehydrator = (keys: ReadonlySet<string>) => PendingEdit[] | void;
type RehydratedListener = (keys: ReadonlySet<string>) => void;

const rehydrators = new Set<Rehydrator>();
const lateEditListeners = new Set<(edit: PendingEdit) => void>();

/**
 * An edit that React had queued but not rendered yet when the swap happened is only discovered when the swap
 * renders. State owners report it here (asynchronously) so the sync engine can merge it into the new data.
 */
export function reportLateEdit(edit: PendingEdit): void {
  queueMicrotask(() => {
    for (const fn of [...lateEditListeners]) { try { fn(edit); } catch { /* ignore */ } }
  });
}

export function onLateEdit(fn: (edit: PendingEdit) => void): () => void {
  lateEditListeners.add(fn);
  return () => { lateEditListeners.delete(fn); };
}
const rehydratedListeners = new Set<RehydratedListener>();

/** State owners (storage hooks) register here so cloud data can be swapped in without reloading the app. */
export function registerRehydrator(fn: Rehydrator): () => void {
  rehydrators.add(fn);
  return () => { rehydrators.delete(fn); };
}

/** Screens and stores that read a synced key on their own subscribe here to refresh when it changes. */
export function onRehydrated(fn: RehydratedListener): () => void {
  rehydratedListeners.add(fn);
  return () => { rehydratedListeners.delete(fn); };
}

/**
 * Adopt what is now on disk for `keys`. Runs synchronously with the write guard on, so no stale in-memory value
 * can be written back over the merge. Returns any unsaved on-screen edits that the swap displaced, so the caller
 * can merge them back in (nothing a student typed is silently dropped).
 */
export function rehydrateApp(keys: Iterable<string>): PendingEdit[] {
  const applied = new Set(keys);
  if (applied.size === 0) return [];
  const pending: PendingEdit[] = [];
  const previous = writeGuard;
  writeGuard = true;
  try {
    for (const fn of [...rehydrators]) {
      try { const out = fn(applied); if (out) pending.push(...out); } catch { /* one owner failing must not block the rest */ }
    }
    for (const fn of [...rehydratedListeners]) {
      try { fn(applied); } catch { /* ignore */ }
    }
  } finally {
    writeGuard = previous;
  }
  return pending;
}
