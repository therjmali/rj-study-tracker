/**
 * Home-screen (launcher) icon gallery.
 *
 * Android only lets an app pick its launcher icon from icons that were shipped inside the APK, so the designs
 * live in src/platform/launcherIcons.json: scripts/launcher-icons.mjs turns every entry into an adaptive icon +
 * <activity-alias> at build time, and this module draws the very same artwork in the app and switches the
 * enabled alias at runtime (inside the APK). The same artwork also becomes the in-app icon, so the header,
 * notifications, widgets and the home screen always match.
 */
import data from './launcherIcons.json';
import { resetAppIcon, saveAppIcon, syncNativeIcon } from './appIcon';

export interface LauncherIcon { id: string; label: string; bg: string; fg: string; glyph: string; hidden?: boolean }
interface GlyphPath { d: string; stroke?: number; fill?: boolean; alpha?: number }
interface Glyph { transform?: { s: number; tx: number; ty: number }; paths: GlyphPath[] }

const GLYPHS = data.glyphs as unknown as Record<string, Glyph>;
const ALL = data.icons as unknown as LauncherIcon[];

export const DEFAULT_LAUNCHER_ICON: string = data.default;
/** Designs shown in the picker. */
export const LAUNCHER_ICONS: LauncherIcon[] = ALL.filter(i => !i.hidden);
/** Every id shipped in the APK, default first — the native side needs the full list to switch aliases safely. */
export const LAUNCHER_ICON_IDS: string[] = [DEFAULT_LAUNCHER_ICON, ...ALL.map(i => i.id).filter(id => id !== DEFAULT_LAUNCHER_ICON)];

/** The 72x72 window of the 108x108 adaptive-icon canvas that launchers actually show. */
export const ICON_VIEWBOX = '18 18 72 72';

export interface IconShape { d: string; fill: string; fillOpacity?: number; stroke?: string; strokeWidth?: number }

export function iconShapes(icon: LauncherIcon): { transform?: string; shapes: IconShape[] } {
  const g = GLYPHS[icon.glyph];
  if (!g) return { shapes: [] };
  const shapes = g.paths.map<IconShape>(p => {
    const hasStroke = p.stroke != null;
    return {
      d: p.d,
      fill: p.fill === true || !hasStroke ? icon.fg : 'none',
      ...(p.alpha != null && p.alpha !== 1 ? { fillOpacity: p.alpha } : {}),
      ...(hasStroke ? { stroke: icon.fg, strokeWidth: p.stroke } : {}),
    };
  });
  const t = g.transform;
  return { transform: t ? `translate(${t.tx} ${t.ty}) scale(${t.s})` : undefined, shapes };
}

/** Standalone SVG (square, full-bleed) — what gets rasterised into the in-app icon. */
export function launcherIconSvg(icon: LauncherIcon, size = 512): string {
  const { transform, shapes } = iconShapes(icon);
  const paths = shapes.map(s =>
    `<path d="${s.d}" fill="${s.fill}"${s.fillOpacity != null ? ` fill-opacity="${s.fillOpacity}"` : ''}` +
    `${s.stroke ? ` stroke="${s.stroke}" stroke-width="${s.strokeWidth}" stroke-linecap="round" stroke-linejoin="round"` : ''}/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${ICON_VIEWBOX}">` +
    `<rect x="18" y="18" width="72" height="72" fill="${icon.bg}"/>` +
    `${transform ? `<g transform="${transform}">${paths}</g>` : paths}</svg>`;
}

/** Rasterise a design to a PNG data URL (square, full-bleed; Android rounds the corners itself). */
export function renderLauncherIconPng(icon: LauncherIcon, size = 512): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const ctx = c.getContext('2d');
      if (!ctx) { reject(new Error('canvas unavailable')); return; }
      ctx.drawImage(img, 0, 0, size, size);
      resolve(c.toDataURL('image/png'));
    };
    img.onerror = () => reject(new Error('icon could not be drawn'));
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(launcherIconSvg(icon, size))}`;
  });
}

/* ───────────────────────────── Android bridge ───────────────────────────── */

interface LauncherBridge {
  getLauncherIcon?: (idsCsv: string) => string;
  setLauncherIcon?: (id: string, idsCsv: string) => string;
}
const bridge = (): LauncherBridge | undefined => (window as unknown as { RJNative?: LauncherBridge }).RJNative;

/** True inside an APK that can switch its home-screen icon. */
export const canSwitchLauncherIcon = (): boolean => typeof bridge()?.setLauncherIcon === 'function';

/** Id of the icon the launcher currently shows, or null outside the APK / when unknown. */
export function getNativeLauncherIcon(): string | null {
  try {
    const id = bridge()?.getLauncherIcon?.(LAUNCHER_ICON_IDS.join(','));
    return id && LAUNCHER_ICON_IDS.includes(id) ? id : null;
  } catch { return null; }
}

/**
 * 'applied'     — home-screen icon switched (APK) and the in-app icon follows.
 * 'in-app-only' — no launcher to switch (browser / PWA / old APK): the in-app icon still changed.
 * 'error'       — nothing was changed.
 */
export type LauncherApplyResult = 'applied' | 'in-app-only' | 'error';

export async function applyLauncherIcon(icon: LauncherIcon): Promise<LauncherApplyResult> {
  try {
    // Draw first: if that fails nothing has been touched yet.
    const png = icon.id === DEFAULT_LAUNCHER_ICON ? null : await renderLauncherIconPng(icon, 512);

    let switched = false;
    const b = bridge();
    if (b?.setLauncherIcon) {
      if (b.setLauncherIcon(icon.id, LAUNCHER_ICON_IDS.join(',')) !== 'applied') return 'error';
      switched = true;
    }

    // Same artwork everywhere the app draws its own icon (header, tab, PWA manifest, recents, notifications, widgets).
    if (png) saveAppIcon(png, icon.id, icon.bg); else resetAppIcon();
    await syncNativeIcon(png, { isGallery: false, presetId: icon.id, glyph: icon.glyph, bg: icon.bg });
    return switched ? 'applied' : 'in-app-only';
  } catch {
    return 'error';
  }
}
