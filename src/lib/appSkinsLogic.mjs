/** Pure app-skin definitions and selection rules (unit-tested in Node). */

/** Text colour paired with `--primary` in light and dark modes. */
const DARK_FG = '240 30% 4%';
const LIGHT_FG = '0 0% 100%';

export const APP_SKIN_DEFS = Object.freeze([
  { id: 'classic', name: 'Classic', emoji: '✨', desc: 'Your chosen accent color' },
  {
    id: 'aurora', name: 'Aurora', emoji: '🌌', desc: 'Teal and violet glow',
    light: { primary: '174 84% 26%', fg: LIGHT_FG, card: '170 40% 96%', glowA: '174 80% 45%', glowB: '262 80% 65%' },
    dark: { primary: '172 66% 55%', fg: DARK_FG, card: '195 45% 5%', glowA: '174 80% 45%', glowB: '262 80% 60%' },
  },
  {
    id: 'royal', name: 'Royal', emoji: '👑', desc: 'Deep violet with gold light',
    light: { primary: '263 70% 46%', fg: LIGHT_FG, card: '262 45% 97%', glowA: '263 80% 62%', glowB: '43 96% 56%' },
    dark: { primary: '258 90% 72%', fg: DARK_FG, card: '255 45% 6%', glowA: '258 90% 62%', glowB: '43 96% 56%' },
  },
  {
    id: 'emerald', name: 'Emerald', emoji: '🌿', desc: 'Calm focus green',
    light: { primary: '160 84% 24%', fg: LIGHT_FG, card: '150 40% 96%', glowA: '160 70% 40%', glowB: '84 70% 50%' },
    dark: { primary: '158 64% 52%', fg: DARK_FG, card: '160 40% 5%', glowA: '158 70% 42%', glowB: '84 60% 45%' },
  },
  {
    id: 'sunset', name: 'Sunset', emoji: '🌇', desc: 'Warm orange and rose',
    light: { primary: '14 90% 40%', fg: LIGHT_FG, card: '24 80% 97%', glowA: '24 95% 55%', glowB: '340 90% 62%' },
    dark: { primary: '16 100% 66%', fg: DARK_FG, card: '10 40% 6%', glowA: '24 95% 52%', glowB: '340 85% 55%' },
  },
  {
    id: 'ocean', name: 'Ocean', emoji: '🌊', desc: 'Clear blue depth',
    light: { primary: '212 90% 38%', fg: LIGHT_FG, card: '208 65% 97%', glowA: '212 90% 55%', glowB: '190 90% 50%' },
    dark: { primary: '204 100% 64%', fg: DARK_FG, card: '215 50% 6%', glowA: '212 90% 55%', glowB: '190 85% 45%' },
  },
  {
    id: 'mono', name: 'Mono', emoji: '📄', desc: 'Paper & graphite, serif text', serif: true,
    light: { primary: '220 14% 22%', fg: LIGHT_FG, card: '40 22% 96%', glowA: '40 20% 60%', glowB: '220 10% 60%' },
    dark: { primary: '0 0% 88%', fg: '0 0% 8%', card: '0 0% 4%', glowA: '0 0% 45%', glowB: '220 8% 40%' },
  },
]);

export const VIBRANT_SKINS = Object.freeze(['aurora', 'royal', 'emerald', 'sunset', 'ocean', 'mono']);
export const DEFAULT_SKIN = 'classic';

export function isSkinId(v) {
  return typeof v === 'string' && APP_SKIN_DEFS.some(s => s.id === v);
}

export function skinDef(id) {
  return APP_SKIN_DEFS.find(s => s.id === id) ?? APP_SKIN_DEFS[0];
}

export function normalizeSkin(v) {
  return isSkinId(v) ? v : DEFAULT_SKIN;
}

export function skinVars(id) {
  const d = skinDef(id);
  if (!d.light || !d.dark) return {};
  const out = {};
  const put = (suffix, t) => {
    out[`--qs-p-${suffix}`] = t.primary;
    out[`--qs-f-${suffix}`] = t.fg;
    out[`--qs-card-${suffix}`] = `hsl(${t.card})`;
    out[`--qs-ga-${suffix}`] = t.glowA;
    out[`--qs-gb-${suffix}`] = t.glowB;
  };
  put('l', d.light);
  put('d', d.dark);
  return out;
}

export function pickNextVibrantSkin(current, randomFn = Math.random) {
  const pool = VIBRANT_SKINS.filter(id => id !== current);
  const idx = Math.min(pool.length - 1, Math.max(0, Math.floor(randomFn() * pool.length)));
  return pool[idx] ?? VIBRANT_SKINS[0];
}
