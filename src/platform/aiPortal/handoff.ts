/**
 * Native Android FileProvider share + Web Share / download + clipboard handoff for Claude, Gemini & AI apps.
 */
import { isNative } from '@/platform/native';
import type { BuiltPortalContext } from './contextLogic.mjs';
import { getStarterPrompt, type ShareTargetId } from './portalLogic.mjs';

export type ExternalPortalId = 'claude' | 'gemini';

export interface NativeShareBridge {
  aiPortalOpenOfficialApp?: (provider: string) => boolean;
  aiPortalIsAppInstalled?: (provider: string) => boolean;
  aiPortalShareToApp?: (provider: string, fileName: string, mime: string, content: string, starterPrompt: string) => string;
  aiPortalCleanupCache?: () => void;
}

export function getShareBridge(): NativeShareBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { RJNative?: NativeShareBridge }).RJNative;
}

export function isNativeShareAvailable(): boolean {
  return typeof getShareBridge()?.aiPortalShareToApp === 'function';
}

export function isOfficialAppInstalled(provider: ExternalPortalId): boolean {
  try { return Boolean(getShareBridge()?.aiPortalIsAppInstalled?.(provider)); } catch { return false; }
}

export function openOfficialApp(provider: ExternalPortalId): boolean {
  try { return Boolean(getShareBridge()?.aiPortalOpenOfficialApp?.(provider)); } catch { return false; }
}

export function cleanupPortalCache(): void {
  try { getShareBridge()?.aiPortalCleanupCache?.(); } catch { /* ignore */ }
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
  target: ShareTargetId,
  digest: BuiltPortalContext,
  customPrompt?: string,
): Promise<ShareResult> {
  const starter = (customPrompt && customPrompt.trim())
    || getStarterPrompt(digest.tier, digest.fileName, digest.includedSections);
  const b = getShareBridge();

  if ((isNative || isNativeShareAvailable()) && b?.aiPortalShareToApp) {
    try {
      const nativeTarget = target === 'system' ? '' : target;
      const raw = b.aiPortalShareToApp(nativeTarget, digest.fileName, digest.mimeType, digest.content, starter);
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
    await copyToClipboard(`${starter}\n\n---\n\n${digest.content}`);
    return { ok: true, mode: 'download' };
  } catch (err) {
    return { ok: false, mode: 'download', error: (err as Error)?.message || 'Could not download file.' };
  }
}
