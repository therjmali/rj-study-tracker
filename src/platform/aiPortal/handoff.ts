/**
 * Native WebView bridge + web/PWA handoff + armed one-shot file-chooser state machine.
 */
import { isNative } from '@/platform/native';
import type { BuiltPortalContext } from './contextLogic.mjs';
import { getStarterPrompt, type PortalProviderId } from './portalLogic.mjs';

export type ExternalPortalId = 'claude' | 'gemini';
export type PortalAuthStatus = 'signed-in' | 'signed-out' | 'unknown';

export interface PortalBoundsRatio {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface NativePortalEvent {
  provider: ExternalPortalId | string;
  type:
    | 'loading'
    | 'loaded'
    | 'progress'
    | 'error'
    | 'auth-blocked'
    | 'auth-status'
    | 'attach-consumed'
    | 'attach-expired'
    | 'attach-cancelled'
    | 'can-go-back'
    | 'memory-evicted'
    | 'external-opened'
    | 'session-cleared';
  progress?: number;
  status?: PortalAuthStatus;
  canGoBack?: boolean;
  error?: string;
  url?: string;
}

export interface NativePortalBridge {
  aiPortalShow?: (provider: string, url: string, left: number, top: number, right: number, bottom: number) => boolean;
  aiPortalHide?: (provider: string) => void;
  aiPortalReload?: (provider: string) => void;
  aiPortalGoBack?: (provider: string) => boolean;
  aiPortalOpenExternal?: (url: string, preferChrome: boolean) => boolean;
  aiPortalOpenOfficialApp?: (provider: string) => boolean;
  aiPortalIsAppInstalled?: (provider: string) => boolean;
  aiPortalGetAuthStatus?: (provider: string) => string;
  aiPortalSignOut?: (provider: string) => boolean;
  aiPortalArmAttach?: (provider: string, fileName: string, mime: string, content: string) => string;
  aiPortalCancelAttach?: (provider: string) => void;
  aiPortalShareToApp?: (provider: string, fileName: string, mime: string, content: string, starterPrompt: string) => string;
  aiPortalCleanupCache?: () => void;
}

export const ATTACH_ARM_TTL_MS = 60_000;

export function getPortalBridge(): NativePortalBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { RJNative?: NativePortalBridge }).RJNative;
}

export function isNativePortalAvailable(): boolean {
  return typeof getPortalBridge()?.aiPortalShow === 'function';
}

export function subscribePortalEvents(cb: (evt: NativePortalEvent) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const listener = (e: Event) => {
    const detail = (e as CustomEvent<NativePortalEvent>).detail;
    if (detail && detail.type) cb(detail);
  };
  window.addEventListener('rj:portal-event', listener);
  return () => window.removeEventListener('rj:portal-event', listener);
}

/** Subtle haptic tick on provider switch (respects prefers-reduced-motion). */
export function portalHapticTick(): void {
  try {
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    navigator.vibrate?.(8);
  } catch { /* ignore */ }
}

export function showPortalSurface(provider: ExternalPortalId, url: string, bounds: PortalBoundsRatio): boolean {
  try {
    const b = getPortalBridge();
    if (!b?.aiPortalShow) return false;
    const clamp = (v: number) => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
    return Boolean(b.aiPortalShow(provider, url, clamp(bounds.left), clamp(bounds.top), clamp(bounds.right), clamp(bounds.bottom)));
  } catch {
    return false;
  }
}

export function hidePortalSurface(provider: ExternalPortalId | '' = ''): void {
  try { getPortalBridge()?.aiPortalHide?.(provider); } catch { /* ignore */ }
}

export function reloadPortalSurface(provider: ExternalPortalId): void {
  try { getPortalBridge()?.aiPortalReload?.(provider); } catch { /* ignore */ }
}

export function goBackPortalSurface(provider: ExternalPortalId): boolean {
  try { return Boolean(getPortalBridge()?.aiPortalGoBack?.(provider)); } catch { return false; }
}

export function openPortalExternal(url: string, preferChrome = false): boolean {
  const b = getPortalBridge();
  if (b?.aiPortalOpenExternal) {
    try { return Boolean(b.aiPortalOpenExternal(url, preferChrome)); } catch { /* fallback below */ }
  }
  try {
    window.open(url, '_blank', 'noopener,noreferrer');
    return true;
  } catch {
    return false;
  }
}

export function isOfficialAppInstalled(provider: ExternalPortalId): boolean {
  try { return Boolean(getPortalBridge()?.aiPortalIsAppInstalled?.(provider)); } catch { return false; }
}

export function openOfficialApp(provider: ExternalPortalId): boolean {
  try { return Boolean(getPortalBridge()?.aiPortalOpenOfficialApp?.(provider)); } catch { return false; }
}

export function getPortalAuthStatus(provider: ExternalPortalId): PortalAuthStatus {
  try {
    const s = getPortalBridge()?.aiPortalGetAuthStatus?.(provider);
    if (s === 'signed-in' || s === 'signed-out' || s === 'unknown') return s;
  } catch { /* ignore */ }
  return 'unknown';
}

export function signOutPortalProvider(provider: ExternalPortalId): boolean {
  try { return Boolean(getPortalBridge()?.aiPortalSignOut?.(provider)); } catch { return false; }
}

export function cleanupPortalCache(): void {
  try { getPortalBridge()?.aiPortalCleanupCache?.(); } catch { /* ignore */ }
}

export interface ArmResult {
  ok: boolean;
  expiresAt?: number;
  error?: string;
}

export function armNativeFileAttach(provider: ExternalPortalId, digest: BuiltPortalContext): ArmResult {
  const b = getPortalBridge();
  if (!b?.aiPortalArmAttach) return { ok: false, error: 'Native attach is not available on this device.' };
  try {
    const raw = b.aiPortalArmAttach(provider, digest.fileName, digest.mimeType, digest.content);
    const parsed = raw ? JSON.parse(raw) : { ok: false };
    if (parsed?.ok) return { ok: true, expiresAt: Number(parsed.expiresAt) || (Date.now() + ATTACH_ARM_TTL_MS) };
    return { ok: false, error: String(parsed?.error || 'Could not prepare the study data file.') };
  } catch (err) {
    return { ok: false, error: (err as Error)?.message || 'Could not prepare the study data file.' };
  }
}

export function cancelNativeFileAttach(provider: ExternalPortalId | '' = ''): void {
  try { getPortalBridge()?.aiPortalCancelAttach?.(provider); } catch { /* ignore */ }
}

export interface ShareResult {
  ok: boolean;
  mode: 'app' | 'chooser' | 'web-share' | 'download';
  error?: string;
}

export function downloadDigestFile(digest: BuiltPortalContext): void {
  const blob = new Blob([digest.content], { type: digest.mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = digest.fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fallback below */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export async function shareDigestToProvider(
  provider: ExternalPortalId,
  digest: BuiltPortalContext,
): Promise<ShareResult> {
  const starter = getStarterPrompt(digest.tier, digest.fileName, digest.includedSections);
  const b = getPortalBridge();
  if ((isNative || isNativePortalAvailable()) && b?.aiPortalShareToApp) {
    try {
      const raw = b.aiPortalShareToApp(provider, digest.fileName, digest.mimeType, digest.content, starter);
      const parsed = raw ? JSON.parse(raw) : { ok: false };
      if (parsed?.ok) {
        return { ok: true, mode: parsed.target === 'app' ? 'app' : 'chooser' };
      }
      return { ok: false, mode: 'chooser', error: String(parsed?.error || 'Could not share the file.') };
    } catch (err) {
      return { ok: false, mode: 'chooser', error: (err as Error)?.message || 'Could not share the file.' };
    }
  }

  // Web / PWA: Web Share API with file first, then download + clipboard fallback.
  try {
    const file = new File([digest.content], digest.fileName, { type: digest.mimeType });
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    if (typeof nav.share === 'function' && nav.canShare?.({ files: [file] })) {
      await nav.share({ files: [file], title: digest.fileName, text: starter });
      return { ok: true, mode: 'web-share' };
    }
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') return { ok: false, mode: 'web-share', error: 'cancelled' };
  }

  try {
    downloadDigestFile(digest);
    await copyToClipboard(starter);
    return { ok: true, mode: 'download' };
  } catch (err) {
    return { ok: false, mode: 'download', error: (err as Error)?.message || 'Could not download file.' };
  }
}

/**
 * Pure one-shot arm/expire controller for JS state & unit tests (mirrors native Java semantics).
 */
export interface ArmedAttachState {
  provider: PortalProviderId | null;
  fileName: string | null;
  expiresAt: number;
}

export function createAttachController(ttlMs = ATTACH_ARM_TTL_MS, nowFn: () => number = () => Date.now()) {
  let state: ArmedAttachState = { provider: null, fileName: null, expiresAt: 0 };
  return {
    arm(provider: PortalProviderId, fileName: string): ArmedAttachState {
      state = { provider, fileName, expiresAt: nowFn() + ttlMs };
      return { ...state };
    },
    cancel(): void {
      state = { provider: null, fileName: null, expiresAt: 0 };
    },
    isArmed(provider: PortalProviderId): boolean {
      if (state.provider !== provider || !state.fileName) return false;
      if (nowFn() > state.expiresAt) {
        this.cancel();
        return false;
      }
      return true;
    },
    /** Consumes the armed file ONLY when armed for this provider and unexpired. */
    consume(provider: PortalProviderId): string | null {
      if (!this.isArmed(provider)) return null;
      const file = state.fileName;
      this.cancel();
      return file;
    },
    getState(): ArmedAttachState {
      if (state.provider && nowFn() > state.expiresAt) this.cancel();
      return { ...state };
    },
  };
}
