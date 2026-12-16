/**
 * Custom app icon.
 *
 * The app has ONE icon, shown everywhere the app draws it: the header logo, the browser tab /
 * bookmark icon, the installed-app (PWA) icon manifest and — inside the Android APK — the recent-apps
 * card, the timer notification and the widgets' "App logo". It comes from one of two places:
 *   - a built-in design picked in the gallery (src/platform/launcherIcons.ts), which inside the APK
 *     ALSO switches the real home-screen / app-drawer icon, or
 *   - the student's own picture (JPG / PNG / WebP, max 2 MB, cropped to a square). Android cannot put an
 *     arbitrary picture on the launcher icon, so a picture is used inside the app only.
 * It never creates a second home-screen shortcut.
 */
import { useSyncExternalStore } from 'react';
import { applyNativeSplash, edgeColor, isHexColor } from './splashTheme';

export const MAX_ICON_BYTES = 2 * 1024 * 1024;
export const ACCEPTED_ICON_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

const KEY = 'rj-app-icon-v1';
const EVENT = 'rj:app-icon-changed';

export interface AppIconData {
  dataUrl: string;
  updatedAt: number;
  /** id of the built-in design this came from, if any */
  preset?: string;
  /** #RRGGBB the launch screens use as their background (the design's colour, or a picture's edge colour) */
  bg?: string;
}
export interface CropState { zoom: number; x: number; y: number }

export class IconError extends Error {}

/* ───────────────────────────── store ───────────────────────────── */

let cached: AppIconData | null | undefined;
let raw: string | null = null;

export function getAppIcon(): AppIconData | null {
  let now: string | null = null;
  try { now = localStorage.getItem(KEY); } catch { /* ignore */ }
  if (cached !== undefined && now === raw) return cached ?? null;
  raw = now;
  try {
    const p = now ? JSON.parse(now) : null;
    cached = p && typeof p.dataUrl === 'string' && p.dataUrl.startsWith('data:image/') ? p : null;
    if (cached && cached.bg !== undefined && !isHexColor(cached.bg)) cached = { ...cached, bg: undefined };
  } catch { cached = null; }
  return cached ?? null;
}

export function useAppIcon(): AppIconData | null {
  return useSyncExternalStore(
    cb => { window.addEventListener(EVENT, cb); return () => window.removeEventListener(EVENT, cb); },
    getAppIcon,
    () => null,
  );
}

export function saveAppIcon(dataUrl: string, preset?: string, bg?: string): void {
  const data: AppIconData = { dataUrl, updatedAt: Date.now(), ...(preset ? { preset } : {}), ...(isHexColor(bg) ? { bg: bg.toUpperCase() } : {}) };
  localStorage.setItem(KEY, JSON.stringify(data));
  window.dispatchEvent(new Event(EVENT));
  applyAppIcon();
  applyNativeSplash(data); // the launch screen follows the icon, always
}

export function resetAppIcon(): void {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
  window.dispatchEvent(new Event(EVENT));
  applyAppIcon();
  applyNativeSplash(null);
}

/* ───────────────────────────── image processing ───────────────────────────── */

export function validateIconFile(file: File): void {
  if (!ACCEPTED_ICON_TYPES.includes(file.type) && !/\.(jpe?g|png|webp)$/i.test(file.name)) {
    throw new IconError('Please choose a JPG, PNG or WebP image.');
  }
  if (file.size > MAX_ICON_BYTES) {
    throw new IconError(`That image is ${(file.size / 1024 / 1024).toFixed(1)} MB — the maximum is 2 MB.`);
  }
  if (file.size === 0) throw new IconError('That file is empty.');
}

export async function loadBitmap(file: File): Promise<ImageBitmap> {
  validateIconFile(file);
  try {
    const bmp = await createImageBitmap(file);
    if (Math.min(bmp.width, bmp.height) < 96) {
      bmp.close?.();
      throw new IconError('The image is too small — use at least 96 × 96 pixels.');
    }
    return bmp;
  } catch (e) {
    if (e instanceof IconError) throw e;
    throw new IconError('This image could not be read. Try a different file.');
  }
}

/** Draw the cropped square into a canvas of `size`. `rounded` adds a launcher-style mask. */
export function renderIcon(bmp: ImageBitmap, crop: CropState, size: number, shape: 'square' | 'rounded' = 'square'): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new IconError('Your browser cannot process images.');

  const side = Math.min(bmp.width, bmp.height) / Math.max(1, crop.zoom);
  const maxX = (bmp.width - side) / 2;
  const maxY = (bmp.height - side) / 2;
  const sx = bmp.width / 2 - side / 2 + Math.max(-1, Math.min(1, crop.x)) * maxX;
  const sy = bmp.height / 2 - side / 2 + Math.max(-1, Math.min(1, crop.y)) * maxY;

  if (shape === 'rounded') {
    const r = size * 0.22;
    ctx.beginPath();
    ctx.roundRect(0, 0, size, size, r);
    ctx.clip();
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, sx, sy, side, side, 0, 0, size, size);
  return canvas;
}

/* ───────────────────────────── applying it ───────────────────────────── */

const BASE = import.meta.env.BASE_URL;
let manifestUrl: string | null = null;

function setLink(rel: string, href: string, extra: Record<string, string> = {}) {
  let el = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]${extra.sizes ? `[sizes="${extra.sizes}"]` : ''}`);
  if (!el) { el = document.createElement('link'); el.rel = rel; document.head.appendChild(el); }
  Object.entries(extra).forEach(([k, v]) => el!.setAttribute(k, v));
  el.href = href;
  if (extra.type === undefined) el.removeAttribute('type');
}

/** Update favicon, touch icon and the web-app manifest to match the current icon. */
export function applyAppIcon(): void {
  const icon = getAppIcon();
  if (!icon) {
    setLink('icon', `${BASE}icons/icon.svg`, { type: 'image/svg+xml' });
    setLink('apple-touch-icon', `${BASE}icons/apple-touch-icon.png`);
    const m = document.head.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (m) m.href = `${BASE}manifest.webmanifest`;
    if (manifestUrl) { URL.revokeObjectURL(manifestUrl); manifestUrl = null; }
    return;
  }
  setLink('icon', icon.dataUrl, { type: 'image/png' });
  setLink('apple-touch-icon', icon.dataUrl);

  const origin = window.location.origin;
  const manifest = {
    name: 'RJ Tracker Pro', short_name: 'RJ Tracker', description: 'Private, offline-first study tracker.',
    start_url: `${origin}${BASE}`, scope: `${origin}${BASE}`, id: `${origin}${BASE}`,
    display: 'standalone', orientation: 'portrait', background_color: '#ecdfc8', theme_color: '#b4452b',
    icons: [
      { src: icon.dataUrl, sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: icon.dataUrl, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
  if (manifestUrl) URL.revokeObjectURL(manifestUrl);
  manifestUrl = URL.createObjectURL(new Blob([JSON.stringify(manifest)], { type: 'application/manifest+json' }));
  const link = document.head.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  if (link) link.href = manifestUrl;
}

interface IconBridge {
  setCustomIcon?: (b64: string, label: string) => string;
  clearCustomIcon?: () => string;
}
const iconBridge = (): IconBridge | undefined => (window as unknown as { RJNative?: IconBridge }).RJNative;

/** Launcher-style rounded 192 px PNG (what the Android recent-apps card and notifications use). */
export function buildLauncherIcon(srcDataUrl: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = c.height = 192;
      const ctx = c.getContext('2d');
      if (!ctx) { reject(new Error('canvas unavailable')); return; }
      ctx.beginPath();
      ctx.roundRect(0, 0, 192, 192, 42);
      ctx.clip();
      ctx.drawImage(img, 0, 0, 192, 192);
      resolve(c.toDataURL('image/png'));
    };
    img.onerror = () => reject(new Error('icon unreadable'));
    img.src = srcDataUrl;
  });
}

export type NativeIconResult = 'unsupported' | 'applied' | 'cleared' | 'error';

/**
 * Push the universal icon to the Android layer: it is stored for native surfaces (recent-apps card,
 * timer notification) and no home-screen shortcut is ever created. Android never lets an installed app
 * swap its own launcher-drawer icon for an arbitrary picture, so the picture is applied to everything
 * the app itself owns instead. Older APK builds answer 'updated' / 'needs-pin'; both mean "stored",
 * and 'needs-pin' is deliberately ignored — the app no longer asks Android to pin anything.
 */
export async function syncNativeIcon(dataUrl: string | null): Promise<NativeIconResult> {
  const b = iconBridge();
  if (!b?.setCustomIcon) return 'unsupported';
  try {
    if (!dataUrl) return b.clearCustomIcon?.() === 'error' ? 'error' : 'cleared';
    const png = await buildLauncherIcon(dataUrl);
    const r = b.setCustomIcon(png.split(',')[1] ?? '', 'RJ Tracker');
    return r === 'error' || !r ? 'error' : r === 'unsupported' ? 'unsupported' : 'applied';
  } catch {
    return 'error';
  }
}

/** An icon saved by an earlier version has no splash colour yet: measure it once and keep it. */
function backfillIconBg(icon: AppIconData): void {
  if (icon.bg) return;
  const img = new Image();
  img.onload = () => {
    try {
      const now = getAppIcon();
      if (!now || now.updatedAt !== icon.updatedAt) return; // changed while decoding
      const bg = edgeColor(img);
      localStorage.setItem(KEY, JSON.stringify({ ...now, bg }));
      window.dispatchEvent(new Event(EVENT));
      applyNativeSplash({ preset: now.preset, bg });
    } catch { /* cosmetic */ }
  };
  img.src = icon.dataUrl;
}

/** Boot-time sync so the native layer always has the current icon and splash (even ones saved before those features). */
export function syncNativeIconOnBoot(): void {
  const icon = getAppIcon();
  if (!icon) { applyNativeSplash(null); return; }
  void syncNativeIcon(icon.dataUrl);
  applyNativeSplash(icon);
  backfillIconBg(icon);
}
