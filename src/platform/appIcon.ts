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
import launcherData from './launcherIcons.json';

export const MAX_ICON_BYTES = 12 * 1024 * 1024;
export const ACCEPTED_ICON_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/avif'];

const KEY = 'rj-app-icon-v1';
const CUSTOM_PHOTO_KEY = 'rj-app-custom-photo-v1';
const EVENT = 'rj:app-icon-changed';

export type LoadedIconImage = ImageBitmap | HTMLImageElement;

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
let cachedCustomPhoto: AppIconData | null | undefined;
let rawCustomPhoto: string | null = null;
let rawCustomFallbackKey: string | null = null;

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

export function getSavedCustomPhoto(): AppIconData | null {
  let now: string | null = null;
  try { now = localStorage.getItem(CUSTOM_PHOTO_KEY); } catch { /* ignore */ }
  const active = getAppIcon();
  const activeKeyNow = raw;
  if (
    cachedCustomPhoto !== undefined &&
    now === rawCustomPhoto &&
    (now !== null || activeKeyNow === rawCustomFallbackKey)
  ) {
    return cachedCustomPhoto ?? null;
  }
  rawCustomPhoto = now;
  rawCustomFallbackKey = activeKeyNow;
  let parsed: AppIconData | null = null;
  try {
    const p = now ? JSON.parse(now) : null;
    parsed = p && typeof p.dataUrl === 'string' && p.dataUrl.startsWith('data:image/') ? p : null;
    if (parsed && parsed.bg !== undefined && !isHexColor(parsed.bg)) parsed = { ...parsed, bg: undefined };
  } catch { parsed = null; }
  // Backfill if user currently uses a custom photo that wasn't stored in CUSTOM_PHOTO_KEY yet
  if (!parsed && active && !active.preset) {
    parsed = active;
  }
  cachedCustomPhoto = parsed;
  return cachedCustomPhoto;
}

export function clearSavedCustomPhoto(): void {
  try { localStorage.removeItem(CUSTOM_PHOTO_KEY); } catch { /* ignore */ }
  cachedCustomPhoto = undefined;
  rawCustomPhoto = null;
  rawCustomFallbackKey = null;
  window.dispatchEvent(new Event(EVENT));
}

export function useAppIcon(): AppIconData | null {
  return useSyncExternalStore(
    cb => { window.addEventListener(EVENT, cb); return () => window.removeEventListener(EVENT, cb); },
    getAppIcon,
    () => null,
  );
}

export function useSavedCustomPhoto(): AppIconData | null {
  return useSyncExternalStore(
    cb => { window.addEventListener(EVENT, cb); return () => window.removeEventListener(EVENT, cb); },
    getSavedCustomPhoto,
    () => null,
  );
}

export function saveAppIcon(dataUrl: string, preset?: string, bg?: string): void {
  const data: AppIconData = { dataUrl, updatedAt: Date.now(), ...(preset ? { preset } : {}), ...(isHexColor(bg) ? { bg: bg.toUpperCase() } : {}) };
  localStorage.setItem(KEY, JSON.stringify(data));
  if (!preset) {
    try {
      localStorage.setItem(CUSTOM_PHOTO_KEY, JSON.stringify(data));
      cachedCustomPhoto = undefined;
    } catch { /* ignore quota */ }
  }
  cached = undefined;
  window.dispatchEvent(new Event(EVENT));
  applyAppIcon();
  applyNativeSplash(data); // the launch screen follows the icon, always
}

export function resetAppIcon(): void {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
  cached = undefined;
  window.dispatchEvent(new Event(EVENT));
  applyAppIcon();
  applyNativeSplash(null);
}

/* ───────────────────────────── image processing ───────────────────────────── */

export function validateIconFile(file: File): void {
  const isImgMime = file.type ? (file.type.startsWith('image/') || ACCEPTED_ICON_TYPES.includes(file.type)) : false;
  if (!isImgMime && !/\.(jpe?g|png|webp|heic|heif|avif|bmp)$/i.test(file.name)) {
    throw new IconError('Please choose a photo or image file (JPG, PNG, WebP).');
  }
  if (file.size > MAX_ICON_BYTES) {
    throw new IconError(`That image is ${(file.size / 1024 / 1024).toFixed(1)} MB — the maximum is ${MAX_ICON_BYTES / 1024 / 1024} MB.`);
  }
  if (file.size === 0) throw new IconError('That file is empty.');
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new IconError('This image could not be decoded. Try a JPG or PNG screenshot.')); };
    img.src = url;
  });
}

function imgDims(src: LoadedIconImage): { w: number; h: number } {
  return 'naturalWidth' in src
    ? { w: src.naturalWidth || src.width, h: src.naturalHeight || src.height }
    : { w: src.width, h: src.height };
}

export function closeLoadedImage(src: LoadedIconImage | null): void {
  if (src && 'close' in src && typeof src.close === 'function') {
    try { src.close(); } catch { /* ignore */ }
  }
}

export async function loadBitmap(file: File): Promise<LoadedIconImage> {
  validateIconFile(file);
  try {
    let loaded: LoadedIconImage;
    if (typeof createImageBitmap === 'function') {
      try {
        loaded = await createImageBitmap(file);
      } catch {
        loaded = await loadImageElement(file);
      }
    } else {
      loaded = await loadImageElement(file);
    }
    const { w, h } = imgDims(loaded);
    if (Math.min(w, h) < 72) {
      closeLoadedImage(loaded);
      throw new IconError('The image is too small — use at least 72 × 72 pixels.');
    }
    return loaded;
  } catch (e) {
    if (e instanceof IconError) throw e;
    throw new IconError('This image could not be read. Try a different file.');
  }
}

/** Draw the cropped square into a canvas of `size`. `rounded` adds a launcher-style mask. */
export function renderIcon(bmp: LoadedIconImage, crop: CropState, size: number, shape: 'square' | 'rounded' = 'square'): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new IconError('Your browser cannot process images.');

  const { w, h } = imgDims(bmp);
  const side = Math.min(w, h) / Math.max(1, crop.zoom);
  const maxX = (w - side) / 2;
  const maxY = (h - side) / 2;
  const sx = w / 2 - side / 2 + Math.max(-1, Math.min(1, crop.x)) * maxX;
  const sy = h / 2 - side / 2 + Math.max(-1, Math.min(1, crop.y)) * maxY;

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

export interface NativeIconMeta {
  isGallery?: boolean;
  presetId?: string;
  glyph?: string;
  bg?: string;
}

interface IconBridge {
  setCustomIcon?: (b64: string, label: string) => string;
  setCustomIconMeta?: (b64: string, label: string, isGallery: boolean, presetId: string, glyph: string, bg: string) => string;
  clearCustomIcon?: () => string;
  canPinCustomShortcut?: () => boolean;
  pinCustomShortcut?: (label: string) => string;
  isPinWidgetSupported?: () => boolean;
  requestPinWidget?: (widgetType: string) => boolean;
  getPhotoWidgetCount?: () => number;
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
 * notifications, widgets) and never pins a shortcut unasked.
 */
export async function syncNativeIcon(dataUrl: string | null, meta?: NativeIconMeta): Promise<NativeIconResult> {
  const b = iconBridge();
  if (!b?.setCustomIcon && !b?.setCustomIconMeta) return 'unsupported';
  try {
    if (!dataUrl) return b.clearCustomIcon?.() === 'error' ? 'error' : 'cleared';
    const png = await buildLauncherIcon(dataUrl);
    const b64 = png.split(',')[1] ?? '';
    const r = b.setCustomIconMeta
      ? b.setCustomIconMeta(b64, 'RJ Tracker', Boolean(meta?.isGallery), meta?.presetId ?? '', meta?.glyph ?? '', meta?.bg ?? '')
      : b.setCustomIcon!(b64, 'RJ Tracker');
    return r === 'error' || !r ? 'error' : r === 'unsupported' ? 'unsupported' : 'applied';
  } catch {
    return 'error';
  }
}

export function canPinCustomShortcut(): boolean {
  try { return Boolean(iconBridge()?.canPinCustomShortcut?.()); } catch { return false; }
}

export function pinCustomShortcut(label = 'RJ Tracker'): 'pinned' | 'unsupported' | 'error' {
  const b = iconBridge();
  if (!b?.pinCustomShortcut) return 'unsupported';
  try {
    const r = b.pinCustomShortcut(label);
    return r === 'pinned' ? 'pinned' : r === 'unsupported' ? 'unsupported' : 'error';
  } catch {
    return 'error';
  }
}

export function canPinPhotoWidget(): boolean {
  try { return Boolean(iconBridge()?.isPinWidgetSupported?.()); } catch { return false; }
}

export function getPhotoWidgetCount(): number {
  try { return Math.max(0, Number(iconBridge()?.getPhotoWidgetCount?.() ?? 0)); } catch { return 0; }
}

export function requestPinPhotoWidget(): boolean {
  const b = iconBridge();
  if (!b?.requestPinWidget) return false;
  try {
    return Boolean(b.requestPinWidget('photo'));
  } catch {
    return false;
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
  const presetEntry = icon.preset
    ? (launcherData.icons as { id: string; glyph?: string; bg?: string }[]).find(x => x.id === icon.preset)
    : undefined;
  void syncNativeIcon(icon.dataUrl, {
    isGallery: !icon.preset,
    presetId: icon.preset,
    glyph: presetEntry?.glyph,
    bg: icon.bg ?? presetEntry?.bg,
  });
  applyNativeSplash(icon);
  backfillIconBg(icon);
}
