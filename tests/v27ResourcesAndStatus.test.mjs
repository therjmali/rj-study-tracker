import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTs, closeLoader } from './_load.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const catMod = await loadTs('src/lib/resourceCategories.ts');
after(closeLoader);

test('autoDetectResourceCategory classifies Telegram & web links into Video, Audio, PDF (Notes), Test, and Other by title and URL', () => {
  const { autoDetectResourceCategory } = catMod;

  // Telegram links classified purely by title
  assert.equal(autoDetectResourceCategory('Anatomy Lecture 12 - Cardiac Cycle', 'https://t.me/norcet/101'), 'video');
  assert.equal(autoDetectResourceCategory('Live Class Part 2 Recording', 'https://t.me/norcet/102'), 'video');
  assert.equal(autoDetectResourceCategory('Heart Sounds Voice Note Audio', 'https://t.me/norcet/103'), 'audio');
  assert.equal(autoDetectResourceCategory('Pharmacology Quick Podcast VN', 'https://t.me/norcet/104'), 'audio');
  assert.equal(autoDetectResourceCategory('Cardiology Handwritten Notes PDF', 'https://t.me/norcet/105'), 'pdf');
  assert.equal(autoDetectResourceCategory('OBG Formula Cheat Sheet Slides', 'https://t.me/norcet/106'), 'pdf');
  assert.equal(autoDetectResourceCategory('NORCET Grand Test 05 PYQ', 'https://t.me/norcet/107'), 'test');
  assert.equal(autoDetectResourceCategory('Cardiology Daily MCQ Quiz Series', 'https://t.me/norcet/108'), 'test');
  assert.equal(autoDetectResourceCategory('Nursing Main Channel Reference', 'https://t.me/norcet/109'), 'other');

  // Conflict resolution: deliverable format wins over generic lecture label
  assert.equal(autoDetectResourceCategory('Anatomy Lecture 12 Notes PDF', 'https://t.me/norcet/110'), 'pdf');
  assert.equal(autoDetectResourceCategory('Cardiology Class 4 MCQ Test', 'https://t.me/norcet/111'), 'test');
  assert.equal(autoDetectResourceCategory('Heart Sound Audio Lecture', 'https://t.me/norcet/112'), 'audio');

  // URL signals when title is blank or generic
  assert.equal(autoDetectResourceCategory('youtu.be', 'https://youtu.be/abc123'), 'video');
  assert.equal(autoDetectResourceCategory('Episode 1', 'https://cdn.example.com/clip.mp3'), 'audio');
  assert.equal(autoDetectResourceCategory('Study guide', 'https://cdn.example.com/file.pdf?dl=1'), 'pdf');
  assert.equal(autoDetectResourceCategory('Practice', 'https://forms.gle/xyz123'), 'test');

  // False-positive safety (substrings like "testosterone", "intestine", "provide")
  assert.equal(autoDetectResourceCategory('Testosterone Hormone Physiology', 'https://t.me/norcet/113'), 'other');
  assert.equal(autoDetectResourceCategory('Small Intestine Overview', 'https://t.me/norcet/114'), 'other');
  assert.equal(autoDetectResourceCategory('Provide Study Schedule', 'https://t.me/norcet/115'), 'other');
});

test('resolveResourceCategory respects manual overrides while auto-upgrading legacy generic links', () => {
  const { resolveResourceCategory } = catMod;

  // Legacy Telegram links stored as 'article' auto-categorize cleanly
  assert.equal(resolveResourceCategory({ title: 'ECG Mock Test 2', url: 'https://t.me/c/1/2', type: 'article' }), 'test');
  assert.equal(resolveResourceCategory({ title: 'Renal Physiology Notes', url: 'https://t.me/c/1/3', type: 'article' }), 'pdf');
  assert.equal(resolveResourceCategory({ title: 'youtube', url: 'https://youtu.be/xyz', type: 'youtube' }), 'video');

  // Manual override (`categoryLocked: true`) stays intact even if title looks like another category
  assert.equal(resolveResourceCategory({ title: 'Lecture Video Notes', url: 'https://t.me/c/1/4', type: 'other', categoryLocked: true }), 'other');
  assert.equal(resolveResourceCategory({ title: 'General link', url: 'https://t.me/c/1/5', type: 'audio', categoryLocked: true }), 'audio');
});

test('normalizeResourceUrl & resourceHostOf handle schemes and invalid inputs cleanly', () => {
  const { normalizeResourceUrl, resourceHostOf } = catMod;
  assert.equal(normalizeResourceUrl('t.me/nursing/42'), 'https://t.me/nursing/42');
  assert.equal(normalizeResourceUrl('https://www.youtube.com/watch?v=1'), 'https://www.youtube.com/watch?v=1');
  assert.equal(normalizeResourceUrl('not a url'), null);
  assert.equal(resourceHostOf('https://www.t.me/nursing'), 't.me');
});

test('v27.0.0 Resource icons, status badges, and HeroClock layout contracts stay intact', () => {
  const resMgr = read('src/components/syllabus/topicSheet/ResourceManager.tsx');
  assert.match(resMgr, /ResourceCategoryIcon/, 'ResourceManager swaps left-end icon for ResourceCategoryIcon');
  assert.match(resMgr, /ResourceCategoryGlyph/, 'Category selector displays live icon alongside category name');
  assert.match(resMgr, /data-testid="resource-edit-form"/, 'Edit resource form renders active icon + category name header');
  assert.doesNotMatch(resMgr, /from 'lucide-react'[\s\S]*\bSend\b/, 'ResourceManager no longer uses Telegram Send icon');
  assert.match(resMgr, /toggleStatus/, 'ResourceManager exposes compact Done/Pending status toggle');

  const resIcon = read('src/components/syllabus/topicSheet/ResourceCategoryIcon.tsx');
  for (const cat of ['video', 'audio', 'pdf', 'test', 'other']) {
    assert.match(resIcon, new RegExp(`\\b${cat}:`), `ResourceCategoryIcon maps ${cat}`);
  }

  const badge = read('src/components/shared/TopicStatusBadge.tsx');
  assert.match(badge, /LiveOrbitalGlyph/, 'TopicStatusBadge uses live orbital progress glyph');
  assert.match(badge, /rj-status-done-pill/, 'TopicStatusBadge renders luminous done sheen pill');

  const compactParts = read('src/components/syllabus/topicSheet/CompactParts.tsx');
  assert.match(compactParts, /StatusOptionGlyph/, 'CompactStatus uses custom live status glyphs instead of raw emojis');

  const hero = read('src/components/dashboard/HeroClock.tsx');
  assert.match(hero, /data-testid="hero-telemetry"/, 'HeroClock renders right-side 3-tile telemetry');
  assert.match(hero, /rj-live-fire rj-hero-fire/, 'HeroClock Streak badge includes live hero fire animation');
  assert.match(hero, /streak-embers rj-hero-embers/, 'HeroClock Streak badge includes floating live fire embers');
  assert.match(hero, /rj-hero-tile/, 'HeroClock tiles scale with landscape/tablet responsive styles');
  assert.match(hero, /CLOCK_ORDER/, 'HeroClock cycles watch styles directly on tap without popup');
  assert.doesNotMatch(hero, /data-testid="popup-clock"/, 'HeroClock does not render a clock style popup');
  assert.doesNotMatch(hero, /tap to change|tap card to switch style/i, 'HeroClock removes tap-to-change hint text');
  assert.ok(hero.indexOf('data-testid="clock-card"') < hero.indexOf('data-testid="hero-telemetry"'), 'Watch sits on the left side and status tiles sit on the right side');

  const dash = read('src/components/Dashboard.tsx');
  assert.match(dash, /rj-home-streak-card/, 'Streak button redirects to Home Streak card');
  assert.match(dash, /onOpenTodayCalendar=\{.*focus:\s*'day-detail'/, 'Today button redirects to Calendar Today');
  assert.match(dash, /onOpenProgress=\{.*onNavigate\('syllabus'\)/, 'Progress button redirects to Syllabus');

  const css = read('src/index.css');
  assert.match(css, /\.rj-hero-telemetry/, 'index.css defines responsive portrait/landscape telemetry grid');
  assert.match(css, /grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/, 'Landscape telemetry switches to 3 horizontal columns');
  assert.match(css, /grid-template-columns:\s*minmax\(0,\s*0\.84fr\)\s+minmax\(0,\s*1\.16fr\)/, 'Wide landscape fills hero card cleanly without empty gaps');
  assert.match(css, /html\.perf-lite[\s\S]*\.rj-live-fire/, 'perf-lite disables non-hero live fire animation cleanly while preserving HeroClock flame');
  assert.match(css, /\.streak-embers:not\(\.rj-hero-embers\)/, 'perf-lite preserves HeroClock streak embers');

  const themeStore = read('src/lib/antigemThemeStore.ts');
  assert.match(themeStore, /rj_antigem_boot_v1/, 'Theme auto-rotate locks to the open session across reloads');
  assert.match(themeStore, /getSessionBootTheme/, 'Theme store syncs boot session with Android savedInstanceState');
  assert.doesNotMatch(read('src/App.tsx'), /rotateThemeOnResume/, 'App never rotates theme on Home/background resume');
  const prepare = read('scripts/android-prepare.sh');
  assert.match(prepare, /smallestScreenSize\|screenLayout\|uiMode\|density\|fontScale\|layoutDirection/, 'Android manifest preserves Activity across dark-mode & layout config changes');
  assert.doesNotMatch(prepare, /smallestScreenWidthDp/, 'Android manifest uses valid smallestScreenSize configChanges flag instead of smallestScreenWidthDp');
  assert.match(read('android-res/MainActivity.java'), /@Override\s+public void onSaveInstanceState\(Bundle outState\)/, 'MainActivity overrides onSaveInstanceState with public visibility');
});
