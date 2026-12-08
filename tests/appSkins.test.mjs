import test from 'node:test';
import assert from 'node:assert/strict';
import {
  APP_SKIN_DEFS, VIBRANT_SKINS, DEFAULT_SKIN, normalizeSkin, skinDef, skinVars, pickNextVibrantSkin,
} from '../src/lib/appSkinsLogic.mjs';

function hslToRgb(h, s, l) {
  s /= 100; l /= 100;
  const k = n => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}
const parse = t => {
  const m = t.match(/(-?[\d.]+)\s+([\d.]+)%\s+([\d.]+)%/);
  assert.ok(m, `cannot read colour "${t}"`);
  return hslToRgb(+m[1], +m[2], +m[3]);
};
const lum = ([r, g, b]) => {
  const c = [r, g, b].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

test('app skins: seven unique skins with light and dark palettes', () => {
  assert.equal(APP_SKIN_DEFS.length, 7);
  assert.equal(new Set(APP_SKIN_DEFS.map(s => s.id)).size, 7);
  assert.deepEqual(skinVars('classic'), {});
  for (const d of APP_SKIN_DEFS.filter(s => s.id !== 'classic')) {
    assert.ok(d.light && d.dark, d.id);
    const v = skinVars(d.id);
    for (const k of ['p', 'f', 'card', 'ga', 'gb']) {
      assert.ok(v[`--qs-${k}-l`], `${d.id} --qs-${k}-l`);
      assert.ok(v[`--qs-${k}-d`], `${d.id} --qs-${k}-d`);
    }
  }
});

test('app skins: readable contrast in both Light and Dark modes (>= 4.5:1 text / >= 3:1 accent)', () => {
  for (const d of APP_SKIN_DEFS) {
    for (const [mode, tone] of [['light', d.light], ['dark', d.dark]]) {
      if (!tone) continue;
      const textOnAccent = contrast(parse(tone.fg), parse(tone.primary));
      const accentOnCard = contrast(parse(tone.primary), parse(tone.card));
      assert.ok(textOnAccent >= 4.5, `${d.id}/${mode}: text on accent ${textOnAccent.toFixed(2)} < 4.5`);
      assert.ok(accentOnCard >= 3, `${d.id}/${mode}: accent on card ${accentOnCard.toFixed(2)} < 3`);
    }
  }
});

test('app skins: normalization & vibrant rotation never repeats current skin', () => {
  assert.equal(normalizeSkin('junk'), DEFAULT_SKIN);
  assert.equal(normalizeSkin('ocean'), 'ocean');
  assert.equal(skinDef('unknown').id, 'classic');
  for (const cur of ['classic', ...VIBRANT_SKINS]) {
    const next = pickNextVibrantSkin(cur, () => 0.4);
    assert.ok(VIBRANT_SKINS.includes(next));
    assert.notEqual(next, cur);
  }
});
