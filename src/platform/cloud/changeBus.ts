/**
 * Zero-dependency event bus shared by the storage hook and the sync engine.
 *
 *  • `notifyLocalChange()` — "something was written on this device", debounced by
 *    the engine into a background push.
 *  • `setSyncWriteGuard()` — pauses the debounced localStorage writers while a
 *    remote merge is being written, so a stale React state can never overwrite
 *    freshly merged data just before the app reloads it.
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
