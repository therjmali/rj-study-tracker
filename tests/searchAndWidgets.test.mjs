import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadTs, closeLoader } from './_load.mjs';

const root = path.resolve(import.meta.dirname, '..');

test('settingsSearchCatalog and domHighlight helpers work cleanly', async () => {
  try {
    const { SETTINGS_CATEGORIES, SETTINGS_GROUPS } = await loadTs('src/lib/settingsSearchCatalog.ts');
    const { extractSearchTerms } = await loadTs('src/lib/domHighlight.ts');

    assert.ok(Array.isArray(SETTINGS_GROUPS) && SETTINGS_GROUPS.length >= 4);
    const ids = SETTINGS_CATEGORIES.flatMap(c => c.items.map(i => i.id));
    assert.ok(ids.length >= 20);
    assert.equal(new Set(ids).size, ids.length, 'Every setting item id must be unique');
    assert.ok(ids.includes('appSkin'));
    assert.ok(ids.includes('dataHub'));

    assert.deepEqual(extractSearchTerms('bill Bill invoice 2026'), ['invoice', 'bill', '2026']);
    assert.deepEqual(extractSearchTerms(''), []);
  } finally {
    await closeLoader();
  }
});

test('Android widget XMLs share consistent sans-serif fonts and Sonner enables right close + L/R swipe', () => {
  for (const name of ['rj_widget_study.xml', 'rj_widget_subject.xml', 'rj_widget_focus.xml', 'rj_widget_exam.xml']) {
    const xml = fs.readFileSync(path.join(root, 'android-res', 'layout', name), 'utf8');
    assert.ok(xml.includes('android:fontFamily="sans-serif'), `${name} must declare android:fontFamily`);
    assert.ok(xml.includes('android:fontFeatureSettings="tnum"'), `${name} must enable tabular numerals`);
  }
  const sonner = fs.readFileSync(path.join(root, 'packages', 'components', 'ui', 'sonner.tsx'), 'utf8');
  assert.ok(sonner.includes('closeButton'), 'Sonner wrapper must pass closeButton');
  assert.ok(sonner.includes("'left', 'right'") || sonner.includes('"left", "right"'), 'Sonner wrapper must configure left/right swipeDirections');

  const css = fs.readFileSync(path.join(root, 'src', 'index.css'), 'utf8');
  assert.ok(css.includes('[data-sonner-toast] [data-close-button]') && css.includes('right: 9px'), 'Sonner close button CSS must shift to right corner');
  assert.ok(css.includes('mark.rj-search-hit') && css.includes('#FDE047'), 'Yellow search highlight CSS must exist');
});
