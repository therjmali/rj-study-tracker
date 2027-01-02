/**
 * Device-local Screen Wake-Lock coordinator.
 * Uses the native Android FLAG_KEEP_SCREEN_ON bridge when available AND Screen Wake Lock API on Web/PWA.
 */
const PREF_KEY = 'rj-focus-wakelock-v1';

interface WakeLockSentinelLike {
  released?: boolean;
  release: () => Promise<void>;
}

const activeTags = new Set<string>();
let webSentinel: WakeLockSentinelLike | null = null;
let listeners: Array<() => void> = [];

export function getKeepScreenOnPref(): boolean {
  try {
    const raw = localStorage.getItem(PREF_KEY);
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

export function setKeepScreenOnPref(enabled: boolean): void {
  try { localStorage.setItem(PREF_KEY, enabled ? 'true' : 'false'); } catch { /* ignore */ }
  listeners.forEach(fn => fn());
  void syncWakeLockState();
}

export function subscribeWakeLockPref(fn: () => void): () => void {
  listeners.push(fn);
  return () => { listeners = listeners.filter(x => x !== fn); };
}

async function applyNative(on: boolean): Promise<void> {
  try {
    const bridge = (window as unknown as { RJNative?: { setKeepScreenOn?: (v: boolean) => void } }).RJNative;
    bridge?.setKeepScreenOn?.(on);
  } catch { /* ignore */ }
}

async function syncWakeLockState(): Promise<void> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const shouldKeep = activeTags.size > 0 && getKeepScreenOnPref() && document.visibilityState === 'visible';
  void applyNative(shouldKeep);

  if (shouldKeep) {
    if (!webSentinel || webSentinel.released) {
      try {
        const nav = navigator as unknown as { wakeLock?: { request: (t: 'screen') => Promise<WakeLockSentinelLike> } };
        if (nav.wakeLock?.request) {
          webSentinel = await nav.wakeLock.request('screen');
        }
      } catch {
        webSentinel = null;
      }
    }
  } else if (webSentinel) {
    const s = webSentinel;
    webSentinel = null;
    try { await s.release(); } catch { /* ignore */ }
  }
}

export function acquireWakeLock(tag: string): void {
  activeTags.add(tag);
  void syncWakeLockState();
}

export function releaseWakeLock(tag: string): void {
  activeTags.delete(tag);
  void syncWakeLockState();
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    void syncWakeLockState();
  });
}
