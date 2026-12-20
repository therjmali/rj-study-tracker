/**
 * Header layout guard. At a typical 393 px phone the header has ~345 px: logo + app name + the four round buttons use
 * almost all of it, so a wide "SYNCING" pill used to be drawn ON TOP of the app name. These checks pin the rules that
 * keep the pill a compact circle below 430 px and let the app name keep its space.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const pill = readFileSync(new URL('../src/components/layout/ConnectionStatusPill.tsx', import.meta.url), 'utf8');
const header = readFileSync(new URL('../src/components/layout/TopHeader.tsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');

test('the status pill is a 36 px circle on phones in EVERY state; its label only appears from 430 px', () => {
  assert.match(pill, /h-9 w-9 min-w-9 shrink-0/, 'compact circle by default');
  assert.match(pill, /labelAlways \? 'min-\[430px\]:w-auto min-\[430px\]:px-2\.5'/, 'attention states widen only where there is room');
  assert.match(pill, /labelAlways \? 'hidden min-\[430px\]:flex'/, 'the label is hidden below 430 px');
  assert.doesNotMatch(pill, /labelAlways \? 'px-2\.5'/, 'the old always-wide padding must not come back');
});

test('the header buttons shrink slightly on narrow phones and never get squashed', () => {
  const small = header.match(/h-9 w-9 min-\[400px\]:h-10 min-\[400px\]:w-10 shrink-0/g) ?? [];
  assert.ok(small.length >= 3, `search, reminders and theme buttons use the compact size (found ${small.length})`);
  assert.match(header, /w-9 h-9 min-\[400px\]:w-10 min-\[400px\]:h-10 rounded-2xl/, 'avatar too');
});

test('loading skeletons are clearly visible (the old 2 % contrast made loading look like a blank app)', () => {
  const kf = css.match(/@keyframes skeleton-pulse \{([\s\S]*?)\n\}/)[1];
  const opacities = [...kf.matchAll(/opacity:\s*([\d.]+)/g)].map(m => Number(m[1]));
  assert.ok(Math.min(...opacities) >= 0.5, `skeleton never fades below 50 % (got ${Math.min(...opacities)})`);
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.match(app, /bg-foreground\/\[0\.08\] animate-skeleton/);
});
