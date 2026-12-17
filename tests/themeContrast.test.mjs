import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadTs, closeLoader } from './_load.mjs';

function hslToRgb(h, s, l) {
  s /= 100;
  l /= 100;
  const k = n => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}

function parseHsl(token) {
  const m = String(token).match(/(-?[\d.]+)\s+([\d.]+)%\s+([\d.]+)%/);
  assert.ok(m, `Invalid HSL token "${token}"`);
  return hslToRgb(+m[1], +m[2], +m[3]);
}

function lum([r, g, b]) {
  const c = [r, g, b].map(v => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

function contrast(a, b) {
  const [x, y] = [lum(parseHsl(a)), lum(parseHsl(b))].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

test('all MODES maintain >= 4.5:1 foreground & muted-foreground contrast on background, card & muted', async () => {
  const { MODES } = await loadTs('src/hooks/useTheme.ts');
  for (const mode of MODES) {
    const v = mode.vars;
    for (const surface of ['--background', '--card', '--muted']) {
      const fgCr = contrast(v['--foreground'], v[surface]);
      assert.ok(fgCr >= 7, `${mode.id} --foreground vs ${surface}: ${fgCr.toFixed(2)} < 7`);
      const mutedCr = contrast(v['--muted-foreground'], v[surface]);
      assert.ok(mutedCr >= 4.5, `${mode.id} --muted-foreground (${v['--muted-foreground']}) vs ${surface} (${v[surface]}): ${mutedCr.toFixed(2)} < 4.5`);
    }
  }
});

test('all THEMES maintain >= 4.5:1 primary/chart/button contrast on light & dark canvases', async () => {
  const { THEMES, MODES } = await loadTs('src/hooks/useTheme.ts');
  const lightCards = MODES.filter(m => !['amoled', 'vyxeldark', 'bitchorddark'].includes(m.id)).map(m => [m.id, m.vars['--card']]);
  const darkCards = MODES.filter(m => ['amoled', 'vyxeldark', 'bitchorddark'].includes(m.id)).map(m => [m.id, m.vars['--card']]);

  for (const theme of THEMES) {
    const v = theme.vars;
    const btnCr = contrast(v['--primary'], v['--primary-foreground']);
    assert.ok(btnCr >= 4.5, `${theme.id} light primary button contrast ${btnCr.toFixed(2)} < 4.5`);

    for (const [mId, card] of lightCards) {
      const textCr = contrast(v['--primary'], card);
      assert.ok(textCr >= 4.5, `${theme.id} text-primary on ${mId} card: ${textCr.toFixed(2)} < 4.5`);
    }

    if (theme.darkVars) {
      const d = theme.darkVars;
      const darkBtnCr = contrast(d['--primary'], d['--primary-foreground']);
      assert.ok(darkBtnCr >= 4.5, `${theme.id} darkVars primary button contrast ${darkBtnCr.toFixed(2)} < 4.5`);
      for (const [mId, card] of darkCards) {
        const darkTextCr = contrast(d['--primary'], card);
        assert.ok(darkTextCr >= 4.5, `${theme.id} darkVars text-primary on ${mId} card: ${darkTextCr.toFixed(2)} < 4.5`);
      }
    }
  }
});

test('index.css base light and amoled token contrast >= 4.5:1', () => {
  const css = fs.readFileSync('src/index.css', 'utf8');
  const rootMatch = css.match(/@layer base\s*\{\s*:root\s*\{([\s\S]*?)\n  \}/);
  const amoledMatch = css.match(/html\.amoled-mode\s*\{([\s\S]*?)\n\}/);
  assert.ok(rootMatch && amoledMatch, 'index.css should define :root and html.amoled-mode blocks');

  const getVar = (block, name) => {
    const m = block.match(new RegExp(`${name}:\\s*([^;]+);`));
    assert.ok(m, `Missing ${name}`);
    return m[1].trim();
  };

  const rootCard = getVar(rootMatch[1], '--card');
  for (const token of ['--muted-foreground', '--accent-ink', '--chart-4', '--diff-medium']) {
    const cr = contrast(getVar(rootMatch[1], token), rootCard);
    assert.ok(cr >= 4.5, `:root ${token} on --card: ${cr.toFixed(2)} < 4.5`);
  }

  const amoledCard = getVar(amoledMatch[1], '--card');
  for (const token of ['--muted-foreground', '--chart-4', '--diff-medium']) {
    const cr = contrast(getVar(amoledMatch[1], token), amoledCard);
    assert.ok(cr >= 4.5, `amoled-mode ${token} on --card: ${cr.toFixed(2)} < 4.5`);
  }
});

test.after(closeLoader);
