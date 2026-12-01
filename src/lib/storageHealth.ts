import { toast } from 'sonner';

/**
 * A localStorage write can fail (device storage full, private mode, a corrupted profile). The app used to
 * swallow that silently — the student kept working and the latest changes were lost on the next restart.
 * Now the failure is surfaced once (rate-limited) with the one thing that fixes it: make a backup.
 */
let lastShown = 0;
const COOLDOWN_MS = 60_000;

export function isQuotaError(err: unknown): boolean {
  const e = err as { name?: string; code?: number } | null;
  return !!e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22 || e.code === 1014);
}

export function reportStorageWriteFailure(key: string, err: unknown, now: number = Date.now(), notify: (msg: string, opts?: Record<string, unknown>) => void = (m, o) => { toast.error(m, o); }): boolean {
  if (now - lastShown < COOLDOWN_MS) return false;
  lastShown = now;
  const full = isQuotaError(err);
  notify(full ? "This device's storage is full — your latest changes may not be saved" : "Couldn't save to this device — your latest changes may not be saved", {
    id: 'storage-write-failed',
    duration: 12000,
    description: 'Open Profile → Data & Backup and export a backup now, then free some space.',
  });
  if (typeof console !== 'undefined') console.warn(`[storage] write failed for "${key}"`, err);
  return true;
}

/** Test hook. */
export function _resetStorageHealth(): void { lastShown = 0; }
