/**
 * Keeps the launch screen in step with the app icon.
 *
 * Three things draw a launch screen, and all of them follow the icon automatically:
 *   1. the Android system splash (before the app process runs) — a style chosen per icon and handed to
 *      SplashScreen.setSplashScreenTheme() (Android 13+) so the NEXT cold start uses it;
 *   2. the web boot splash in index.html — reads the colour saved with the icon;
 *   3. the in-app loading screen — shows the icon itself.
 *
 * Built-in designs get their own exact style (icon + colour, `RJLaunch_<id>`). A picture from the gallery cannot have
 * its own resource (resources are fixed at build time), so it gets the colour-only style (`RJField_<RRGGBB>`) closest to
 * the picture's edge colour; the picture itself appears on the web splash right after.
 */
import data from './launcherIcons.json';

const HEX = /^#[0-9A-Fa-f]{6}$/;
export const isHexColor = (v: unknown): v is string => typeof v === 'string' && HEX.test(v);

const fromJson = (data as unknown as { fields?: string[] }).fields ?? [];
/** Colour-only splash styles shipped in the APK (every design's background + a few neutrals), upper-case #RRGGBB. */
export const SPLASH_FIELDS: string[] = [...new Set([...data.icons.map(i => i.bg), ...fromJson].map(c => c.toUpperCase()))];

export const fieldStyleName = (hex: string): string => `RJField_${hex.replace('#', '').toUpperCase()}`;

const rgb = (h: string): [number, number, number] => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];

/** "Redmean" colour distance: close to how the eye ranks colours, with no colour-space maths. */
function distance(a: string, b: string): number {
  const [r1, g1, b1] = rgb(a), [r2, g2, b2] = rgb(b);
  const rm = (r1 + r2) / 2;
  const dr = r1 - r2, dg = g1 - g2, db = b1 - b2;
  return (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db;
}

export function nearestField(hex: string): string {
  let best = SPLASH_FIELDS[0], bd = Infinity;
  for (const f of SPLASH_FIELDS) {
    const d = distance(hex, f);
    if (d < bd) { bd = d; best = f; }
  }
  return best;
}

export interface SplashSelection { preset?: string; bg?: string }

/** Name of the Android style to use for the system splash; '' means "back to the built-in default". */
export function splashStyleFor(sel: SplashSelection | null | undefined): string {
  if (!sel) return '';
  if (sel.preset) return sel.preset === data.default ? '' : `RJLaunch_${sel.preset}`;
  if (isHexColor(sel.bg)) return fieldStyleName(nearestField(sel.bg));
  return '';
}

interface SplashBridge { setSplashStyle?: (name: string) => string }

/** Tell Android which splash the next cold start should show. Safe everywhere: no-op outside the APK / below Android 13. */
export function applyNativeSplash(sel: SplashSelection | null | undefined): void {
  try {
    (window as unknown as { RJNative?: SplashBridge }).RJNative?.setSplashStyle?.(splashStyleFor(sel));
  } catch { /* cosmetic */ }
}

/**
 * Average colour of the outer band of an RGBA pixel buffer (alpha-weighted). A picture's edge is what its tile
 * blends into, so it makes a better splash background than the overall average.
 */
export function bandAverage(px: ArrayLike<number>, w: number, h: number, band: number): string {
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x >= band && x < w - band && y >= band && y < h - band) continue;
      const i = (y * w + x) * 4, a = px[i + 3] / 255;
      if (a < 0.5) continue;
      r += px[i] * a; g += px[i + 1] * a; b += px[i + 2] * a; n += a;
    }
  }
  if (!n) return '#B4452B';
  const hx = (v: number) => Math.round(v / n).toString(16).padStart(2, '0');
  return `#${hx(r)}${hx(g)}${hx(b)}`.toUpperCase();
}

/** Edge colour of a canvas / image, as #RRGGBB. */
export function edgeColor(source: CanvasImageSource): string {
  const N = 48;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return '#B4452B';
  ctx.drawImage(source, 0, 0, N, N);
  return bandAverage(ctx.getImageData(0, 0, N, N).data, N, N, 5);
}
