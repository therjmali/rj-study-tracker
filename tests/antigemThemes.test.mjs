import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ANTIGEM_BUILT_IN_THEMES,
  SCENIC_ART_LIST,
  checkThemeReadability,
  computeThemeCssVars,
  contrastRatio,
  exportThemeJson,
  getThemeScenicArtId,
  importThemeJson,
} from '../src/lib/antigemThemes.mjs';

test('RJ Tracker Pro ships all 44 AntiGem built-in themes (15 Light + 29 Dark) and 18 scenic wallpapers', () => {
  const lights = ANTIGEM_BUILT_IN_THEMES.filter(t => !t.dark);
  const darks = ANTIGEM_BUILT_IN_THEMES.filter(t => t.dark);
  const scenics = ANTIGEM_BUILT_IN_THEMES.filter(t => !!getThemeScenicArtId(t));

  assert.equal(ANTIGEM_BUILT_IN_THEMES.length, 44);
  assert.equal(lights.length, 15);
  assert.equal(darks.length, 29);
  assert.equal(SCENIC_ART_LIST.length, 18);
  assert.equal(scenics.length, 18);
});

test('All 44 AntiGem themes pass WCAG readability & derive RJ Tracker CSS variables', () => {
  for (const theme of ANTIGEM_BUILT_IN_THEMES) {
    const warnings = checkThemeReadability(theme.colors);
    assert.deepEqual(warnings, [], `readability warning on ${theme.id}: ${warnings.join('; ')}`);

    const { cssVars, bgHex, cardHex, fgHex, primaryHex } = computeThemeCssVars(theme);
    assert.ok(contrastRatio(fgHex, bgHex) >= 7, `fg contrast below 7:1 on ${theme.id}`);
    assert.ok(contrastRatio(primaryHex, cardHex) >= 4.5, `primary/card contrast below 4.5:1 on ${theme.id}`);
    for (const key of [
      '--background',
      '--foreground',
      '--card',
      '--primary',
      '--glass-bg',
      '--glass-border',
      '--state-complete-border',
      '--state-progress-border',
      '--diff-easy',
      '--diff-medium',
      '--diff-hard',
      '--module-accent',
      '--submodule-accent',
      '--accent-ink',
    ]) {
      assert.ok(cssVars[key], `missing CSS token ${key} on ${theme.id}`);
    }
  }
});

test('AntiGem JSON theme export/import round-trips and validates scenic wallpapers', () => {
  const starry = ANTIGEM_BUILT_IN_THEMES.find(t => t.id === 'starry_night');
  assert.ok(starry);
  const exported = exportThemeJson(starry);
  const parsed = importThemeJson(exported);
  assert.equal(parsed.error, undefined);
  assert.equal(parsed.theme?.name, 'Starry Night');
  assert.equal(getThemeScenicArtId(parsed.theme), 'starry_night');

  assert.ok(importThemeJson('not json').error);
  assert.ok(importThemeJson('{"name":"OnlyName"}').error);
});
