/**
 * Performance mode — keeps scrolling and taps smooth on any phone, with any amount of data.
 *  • Smooth: drops the GPU-expensive effects (backdrop blur, big shadows, looping pulse animations).
 *  • Full: all effects.   • Auto (default): Smooth on weak devices, and switches itself on if scrolling is measured to stutter.
 * Device-local setting (never synced).
 */
import { useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import { jankRatio, liteReason, shouldUseLite, windowIsJanky, type PerfInput, type PerfMode } from './perfLogic.mjs';

const MODE_KEY = 'rj-perf-mode-v1';
const AUTO_KEY = 'rj-perf-auto-lite-v1';
const EVENT = 'rj:perf-changed';

const read = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };

interface NativePerfInfo {
  ramMb?: number;
  availMb?: number;
  lowRam?: boolean;
  lowMemory?: boolean;
  cores?: number;
  crashFallback?: boolean;
  sdk?: number;
}

let cachedNativeInfo: NativePerfInfo | null | undefined;
function readNativePerfInfo(): NativePerfInfo | null {
  if (cachedNativeInfo !== undefined) return cachedNativeInfo;
  try {
    const raw = (window as unknown as { RJNative?: { getDevicePerfInfo?: () => string } }).RJNative?.getDevicePerfInfo?.();
    cachedNativeInfo = raw ? (JSON.parse(raw) as NativePerfInfo) : null;
  } catch {
    cachedNativeInfo = null;
  }
  return cachedNativeInfo;
}

export function getPerfMode(): PerfMode {
  const m = read(MODE_KEY);
  return m === 'smooth' || m === 'full' ? m : 'auto';
}

function signals(): PerfInput {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  const nativeInfo = readNativePerfInfo();
  const navCores = typeof nav.hardwareConcurrency === 'number' && nav.hardwareConcurrency > 0 ? nav.hardwareConcurrency : null;
  const nativeCores = typeof nativeInfo?.cores === 'number' && nativeInfo.cores > 0 ? nativeInfo.cores : null;
  return {
    mode: getPerfMode(),
    deviceMemory: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null,
    ramMb: typeof nativeInfo?.ramMb === 'number' && nativeInfo.ramMb > 0 ? nativeInfo.ramMb : null,
    cores: navCores ?? nativeCores,
    saveData: !!nav.connection?.saveData,
    reducedMotion: typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches,
    autoLite: read(AUTO_KEY) === '1',
    lowRam: !!nativeInfo?.lowRam,
    lowMemory: !!nativeInfo?.lowMemory,
    crashFallback: !!nativeInfo?.crashFallback,
  };
}

export interface PerfState { mode: PerfMode; lite: boolean; reason: string | null }
let state: PerfState = { mode: 'auto', lite: false, reason: null };

function apply(): void {
  const s = signals();
  const next: PerfState = { mode: s.mode ?? 'auto', lite: shouldUseLite(s), reason: liteReason(s) };
  if (next.mode !== state.mode || next.lite !== state.lite || next.reason !== state.reason) {
    state = next;
    window.dispatchEvent(new Event(EVENT));
  }
  document.documentElement.classList.toggle('perf-lite', state.lite);
}

export function setPerfMode(mode: PerfMode): void {
  write(MODE_KEY, mode);
  if (mode !== 'auto') {
    try { localStorage.removeItem(AUTO_KEY); } catch { /* ignore */ }
  } else {
    try { localStorage.removeItem(AUTO_KEY); } catch { /* ignore */ }
    jankyStreak = 0;
    longTaskTimestamps.length = 0;
  }
  apply();
  installMonitors();
}
export const getPerfState = (): PerfState => state;
export const subscribePerf = (cb: () => void) => { window.addEventListener(EVENT, cb); return () => window.removeEventListener(EVENT, cb); };
export const usePerf = (): PerfState => useSyncExternalStore(subscribePerf, getPerfState, getPerfState);

/* ── Runtime stabilization: scroll-fling GPU shedder, continuous FPS monitor, longtask & memory pressure relief ── */
let monitorsInstalled = false;
let scrollShedTimer: number | undefined;
let sampling = false;
let sampleCooldownUntil = 0;
let jankyStreak = 0;
let notifiedAuto = false;
const longTaskTimestamps: number[] = [];

function engageAutoLite(toastTitle: string, toastDesc: string): void {
  if (getPerfMode() !== 'auto' || state.lite) return;
  write(AUTO_KEY, '1');
  apply();
  if (!notifiedAuto) {
    notifiedAuto = true;
    toast.info(toastTitle, { description: toastDesc, duration: 7500 });
  }
}

function sampleScrollWindow(): void {
  if (sampling || getPerfMode() !== 'auto' || state.lite) return;
  sampling = true;
  const deltas: number[] = [];
  let last = performance.now();
  const end = last + 1600;
  const tick = (t: number) => {
    if (document.visibilityState === 'visible') deltas.push(t - last);
    last = t;
    if (t < end) {
      requestAnimationFrame(tick);
      return;
    }
    sampling = false;
    sampleCooldownUntil = performance.now() + 2600;
    const severeJank = deltas.length >= 24 && jankRatio(deltas, 32) >= 0.45;
    if (severeJank) {
      engageAutoLite(
        'Smooth mode turned on',
        'Heavy frame drops detected, so blur effects were turned off for 60/120fps stability.',
      );
      return;
    }
    jankyStreak = windowIsJanky(deltas) ? jankyStreak + 1 : 0;
    if (jankyStreak >= 2) {
      engageAutoLite(
        'Smooth mode turned on',
        'Scrolling was stuttering, so heavy effects are off. Change it in Settings → Performance.',
      );
    }
  };
  requestAnimationFrame(tick);
}

function installMonitors(): void {
  if (monitorsInstalled) return;
  monitorsInstalled = true;

  const bootAt = performance.now();

  // 1. Instant active-scroll GPU shedder: pauses backdrop-filter blur only during touch/wheel movement.
  const onAnyScroll = () => {
    const root = document.documentElement;
    if (!root.classList.contains('rj-scrolling')) {
      root.classList.add('rj-scrolling');
    }
    if (scrollShedTimer !== undefined) window.clearTimeout(scrollShedTimer);
    scrollShedTimer = window.setTimeout(() => {
      document.documentElement.classList.remove('rj-scrolling');
      scrollShedTimer = undefined;
    }, 150);

    if (getPerfMode() === 'auto' && !state.lite && !sampling && performance.now() >= sampleCooldownUntil) {
      sampleScrollWindow();
    }
  };
  document.addEventListener('scroll', onAnyScroll, { capture: true, passive: true });

  // 2. Main-thread long-task watchdog (catches layout/JS freeze spikes outside scroll windows).
  try {
    if (typeof PerformanceObserver !== 'undefined') {
      const obs = new PerformanceObserver((list) => {
        if (getPerfMode() !== 'auto' || state.lite || document.visibilityState !== 'visible') return;
        const now = performance.now();
        if (now - bootAt < 4000) return; // skip initial startup hydration
        for (const entry of list.getEntries()) {
          if (entry.duration >= 110) longTaskTimestamps.push(now);
        }
        while (longTaskTimestamps.length && now - longTaskTimestamps[0] > 8000) {
          longTaskTimestamps.shift();
        }
        if (longTaskTimestamps.length >= 3) {
          longTaskTimestamps.length = 0;
          engageAutoLite(
            'Smooth mode enabled automatically',
            'Main-thread spikes detected; heavy blur effects were lowered for smooth performance.',
          );
        }
      });
      obs.observe({ entryTypes: ['longtask'] });
    }
  } catch { /* longtask observer unsupported in this WebView */ }

  // 3. Android native trimMemory pressure listener (prevents WebView renderer OOM crashes).
  window.addEventListener('rj:memory-pressure', ((e: CustomEvent<{ critical?: boolean }>) => {
    if (getPerfMode() !== 'auto' || state.lite) return;
    const isCritical = !!e?.detail?.critical;
    engageAutoLite(
      'Memory saver enabled',
      isCritical
        ? 'Android reported critical low graphics memory, so blur layers were released to prevent crashes.'
        : 'Android reported low graphics memory, so heavy blur effects were disabled for stability.',
    );
  }) as EventListener);

  // 4. Periodic JS heap saturation guard (Chrome/WebView only).
  window.setInterval(() => {
    if (getPerfMode() !== 'auto' || state.lite || document.visibilityState !== 'visible') return;
    const mem = (performance as Performance & { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } }).memory;
    if (mem && mem.jsHeapSizeLimit > 0 && mem.usedJSHeapSize / mem.jsHeapSizeLimit > 0.85) {
      engageAutoLite(
        'Smooth mode enabled automatically',
        'High memory pressure detected; heavy visual layers were simplified.',
      );
    }
  }, 15000);
}

export function initPerformance(): void {
  const nativeInfo = readNativePerfInfo();
  if (nativeInfo?.crashFallback && getPerfMode() === 'auto') {
    write(AUTO_KEY, '1');
  }
  apply();
  installMonitors();
}
