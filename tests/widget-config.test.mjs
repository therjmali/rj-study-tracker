import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { loadTs, closeLoader } from './_load.mjs';

const mod = await loadTs('src/lib/widgetConfig.ts');
after(closeLoader);
const { parseWidgetStore, sanitizeWidgetConfig, buildNativeWidgetConfigs, defaultWidgetStore, DEFAULT_WIDGET_CONFIG, WIDGET_KINDS } = mod;

test('a legacy shared config is migrated onto every widget (nobody loses their theme)', () => {
  const legacy = JSON.stringify({ theme: 'parchment', size: 'large', cornerRadius: 30, bgOpacity: 80, headerIdentity: 'app-logo', showBorder: false });
  const s = parseWidgetStore(legacy);
  assert.equal(s.v, 2);
  for (const k of WIDGET_KINDS) {
    assert.equal(s.kinds[k].theme, 'parchment', k);
    assert.equal(s.kinds[k].size, 'large', k);
    assert.equal(s.kinds[k].cornerRadius, 30, k);
    assert.equal(s.kinds[k].headerIdentity, 'app-logo', k);
    assert.equal(s.kinds[k].showBorder, false, k);
  }
});

test('empty / corrupt storage falls back to defaults instead of throwing', () => {
  assert.deepEqual(parseWidgetStore(null).kinds.study, DEFAULT_WIDGET_CONFIG);
  assert.deepEqual(parseWidgetStore('{not json').kinds.focus, DEFAULT_WIDGET_CONFIG);
  assert.deepEqual(parseWidgetStore('42').kinds.exam, DEFAULT_WIDGET_CONFIG);
});

test('v2 values are kept per widget', () => {
  const store = defaultWidgetStore();
  store.kinds.study.theme = 'ocean';
  store.kinds.subject.theme = 'rose';
  store.kinds.subject.logoSize = 'large';
  const back = parseWidgetStore(JSON.stringify(store));
  assert.equal(back.kinds.study.theme, 'ocean');
  assert.equal(back.kinds.subject.theme, 'rose');
  assert.equal(back.kinds.subject.logoSize, 'large');
  assert.equal(back.kinds.exam.theme, 'auto');
});

test('out-of-range and unknown values are clamped to something the widget can render', () => {
  const c = sanitizeWidgetConfig({ cornerRadius: 999, bgOpacity: -5, fontScale: 10, theme: 'neon', bgMode: 'wat', maxRows: 12, borderWidth: 0, accentColor: 'red', customBgColor: '#12', headerTitle: 'x'.repeat(100) });
  assert.equal(c.cornerRadius, 40);
  assert.equal(c.bgOpacity, 0);
  assert.equal(c.fontScale, 80);
  assert.equal(c.theme, 'auto');
  assert.equal(c.bgMode, 'theme');
  assert.equal(c.maxRows, 5);
  assert.equal(c.borderWidth, 1);
  assert.equal(c.accentColor, '');
  assert.equal(c.customBgColor, DEFAULT_WIDGET_CONFIG.customBgColor);
  assert.equal(c.headerTitle.length, 28);
});

test('custom logos: only valid choices survive, uploads need an image data URL', () => {
  const raw = JSON.stringify({
    v: 2, kinds: {},
    subjectLogos: {
      a: { mode: 'emoji', emoji: '🩺' },
      b: { mode: 'upload', data: 'data:image/png;base64,AAAA' },
      c: { mode: 'upload', data: 'javascript:alert(1)' },
      d: { mode: 'initials' },
      e: { mode: 'auto' },
      f: { mode: 'bogus' },
    },
  });
  const logos = parseWidgetStore(raw).subjectLogos;
  assert.deepEqual(Object.keys(logos).sort(), ['a', 'b', 'd']);
  assert.equal(logos.a.emoji, '🩺');
  assert.equal(logos.b.data, 'data:image/png;base64,AAAA');
});

test('the native payload carries one block per widget; the photo and logos only travel when used', () => {
  const store = defaultWidgetStore();
  store.kinds.study.bgMode = 'image';
  store.kinds.study.customBgImage = 'data:image/jpeg;base64,BBBB';
  store.kinds.exam.customBgImage = 'data:image/jpeg;base64,CCCC'; // not in image mode → must not be sent
  store.subjectLogos = { s1: { mode: 'upload', data: 'data:image/png;base64,DDDD' }, s2: { mode: 'emoji', emoji: '📘' } };
  const out = buildNativeWidgetConfigs(store);
  assert.deepEqual(Object.keys(out).sort(), ['exam', 'focus', 'study', 'subject']);
  assert.equal(out.study.customBgData, 'data:image/jpeg;base64,BBBB');
  assert.equal('customBgImage' in out.study, false);
  assert.equal('customBgData' in out.exam, false);
  assert.equal(out.subject.logos.s1.data, 'data:image/png;base64,DDDD');
  assert.equal(out.subject.logos.s2.emoji, '📘');
  assert.equal('logos' in out.study, false);
  // everything Android reads is present on every block
  for (const k of ['theme', 'textTone', 'size', 'fontScale', 'bgMode', 'bgOpacity', 'cornerRadius', 'showBorder', 'tapAction']) {
    for (const kind of Object.keys(out)) assert.ok(k in out[kind], `${kind}.${k}`);
  }
});

test('every theme the app offers is a theme Android knows', async () => {
  const fs = await import('node:fs');
  const java = fs.readFileSync(new URL('../android-res/java/WidgetRenderer.java', import.meta.url), 'utf8');
  for (const p of mod.WIDGET_THEME_PRESETS) {
    if (p.id === 'auto' || p.id === 'obsidian') continue; // auto resolves; obsidian is the default branch
    assert.ok(java.includes(`"${p.id}".equals(key)`), `Android has no palette for theme "${p.id}"`);
  }
});
