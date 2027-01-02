import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTs, closeLoader } from './_load.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function withMockStorage(seed = {}) {
  const store = new Map(Object.entries(seed));
  const prevLS = globalThis.localStorage;
  const prevWin = globalThis.window;
  const mockLS = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(String(k), String(v)); },
    removeItem: (k) => { store.delete(String(k)); },
    clear: () => { store.clear(); },
    key: (i) => Array.from(store.keys())[i] ?? null,
    get length() { return store.size; },
  };
  Object.defineProperty(globalThis, 'localStorage', { value: mockLS, configurable: true, writable: true });
  if (prevWin === undefined) {
    Object.defineProperty(globalThis, 'window', {
      value: {
        localStorage: mockLS,
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => true,
      },
      configurable: true,
      writable: true,
    });
  }
  return {
    store,
    restore: () => {
      if (prevLS === undefined) delete globalThis.localStorage;
      else Object.defineProperty(globalThis, 'localStorage', { value: prevLS, configurable: true, writable: true });
      if (prevWin === undefined) delete globalThis.window;
      else Object.defineProperty(globalThis, 'window', { value: prevWin, configurable: true, writable: true });
    },
  };
}

test('Tailwind config defines xs: 400px & HeroClock uses RJ TRACKER brand', () => {
  const tw = read('tailwind.config.ts');
  assert.match(tw, /xs:\s*['"]400px['"]/);

  const header = read('src/components/layout/TopHeader.tsx');
  assert.match(header, /min-\[480px\]:flex/);

  const clock = read('src/components/dashboard/HeroClock.tsx');
  assert.match(clock, /RJ TRACKER/);
  assert.doesNotMatch(clock, />NURSETRACK</);
});

test('ConnectionStatusPill, StudyDock & TargetsTicker v33 UI upgrades stay intact', () => {
  const pill = read('src/components/layout/ConnectionStatusPill.tsx');
  assert.match(pill, /NET|OFF/);

  const dock = read('src/components/layout/StudyDock.tsx');
  assert.match(dock, /right-2\.5 sm:bottom-24 sm:right-6/);
  assert.match(dock, /rj-dock-compact-v1/);

  const ticker = read('src/components/dashboard/TargetsTicker.tsx');
  assert.match(ticker, /maskImage|WebkitMaskImage/);
});

test('RevisionPanel preserves current SRS level and passes srsConfig', async () => {
  const revSrc = read('src/components/RevisionPanel.tsx');
  assert.match(revSrc, /getNextDueDate\(currentLevel,\s*gotIt,\s*difficulty,\s*srsConfig\)/);
  assert.doesNotMatch(revSrc, /getNextDueDate\(0,\s*gotIt/);

  const appSrc = read('src/App.tsx');
  assert.match(appSrc, /<RevisionPanel[^>]*srsConfig=\{settings\.srsConfig\}/);

  const { getNextDueDate } = await loadTs('src/lib/srs.ts');
  const r1 = getNextDueDate(2, true, 'Medium');
  assert.equal(r1.newLevel, 3);
});

test('Batch resource line parser handles markdown, pipe separators, titled blocks & duplicates', async () => {
  const { parseBatchResourceLines, reclassifyUnlockedResources } = await loadTs('src/lib/resourceCategories.ts');
  const existing = new Set(['https://youtu.be/already1']);
  const raw = [
    '[Obstetric Hemorrhage Video](https://youtu.be/obs1)',
    'PPH Pharmacology Notes | https://drive.google.com/file/d/abc/view',
    'AIIMS NORCET Mock Test Series',
    'https://testbook.com/mock/norcet-1',
    'Duplicate Lecture | https://youtu.be/already1',
  ].join('\n');

  const parsed = parseBatchResourceLines(raw, existing);
  assert.equal(parsed.length, 4);
  assert.equal(parsed[0].category, 'video');
  assert.equal(parsed[0].duplicate, false);
  assert.equal(parsed[1].category, 'pdf');
  assert.equal(parsed[2].title, 'AIIMS NORCET Mock Test Series');
  assert.equal(parsed[2].category, 'test');
  assert.equal(parsed[3].duplicate, true);

  const { next, changed } = reclassifyUnlockedResources([
    { id: '1', title: 'Grand Mock Test', url: 'https://t.me/c/123/4', type: 'video' },
    { id: '2', title: 'Manual Audio Note', url: 'https://t.me/c/123/5', type: 'other', categoryLocked: true },
  ]);
  assert.equal(changed, 1);
  assert.equal(next[0].type, 'test');
  assert.equal(next[1].type, 'other');
});

test('Cross-app Quiz Master URL builder, parser & sync idempotency work end-to-end', async () => {
  const env = withMockStorage();
  try {
    const {
      buildQuizMasterPracticeUrl,
      parseRjTrackerDeepLink,
      hasCrossAppSynced,
      markCrossAppSynced,
    } = await loadTs('src/platform/crossApp.ts');

    const launchUrl = buildQuizMasterPracticeUrl({
      subject: 'OBG',
      unit: 'High Risk Pregnancy',
      topic: 'Eclampsia & MgSO4',
      mode: 'practice',
      mcqs: [{ q: 'Antidote for MgSO4 toxicity?', a: 'Calcium gluconate 10%' }],
    });
    assert.ok(launchUrl.startsWith('rjquiz://practice?'));
    assert.match(launchUrl, /subject=OBG/);
    assert.match(launchUrl, /Calcium\+gluconate|Calcium%20gluconate/);

    const incoming = parseRjTrackerDeepLink(
      'rjtracker://log-quiz?id=qz-99&subject=OBG&topic=Eclampsia&minutes=18&correct=16&wrong=4&total=20&pct=80&ts=1798850000000',
    );
    assert.ok(incoming);
    assert.equal(incoming.id, 'qz-99');
    assert.equal(incoming.minutes, 18);
    assert.equal(incoming.pct, 80);
    assert.equal(parseRjTrackerDeepLink('https://evil.com/log-quiz?id=1'), null);

    assert.equal(hasCrossAppSynced('qz-99'), false);
    markCrossAppSynced('qz-99');
    assert.equal(hasCrossAppSynced('qz-99'), true);
    const ma = read('android-res/MainActivity.java');
    const pkgMethodCount = (ma.match(/\bboolean\s+isPackageInstalled\s*\(/g) || []).length;
    assert.equal(pkgMethodCount, 1);
    assert.doesNotMatch(ma, /MainActivity\.this\.isPackageInstalled/);
  } finally {
    env.restore();
  }
});

test('Focus ambience options and wake-lock prefs persist locally', async () => {
  const env = withMockStorage();
  try {
    const { AMBIENT_OPTIONS, loadAmbientPrefs, saveAmbientPrefs } = await loadTs('src/lib/focusAudio.ts');
    const { getKeepScreenOnPref, setKeepScreenOnPref } = await loadTs('src/lib/wakeLock.ts');

    assert.ok(AMBIENT_OPTIONS.length >= 5);
    assert.deepEqual(loadAmbientPrefs(), { mode: 'silent', volume: 0.35 });
    saveAmbientPrefs({ mode: 'rain', volume: 0.65 });
    assert.deepEqual(loadAmbientPrefs(), { mode: 'rain', volume: 0.65 });

    assert.equal(getKeepScreenOnPref(), true);
    setKeepScreenOnPref(false);
    assert.equal(getKeepScreenOnPref(), false);
  } finally {
    env.restore();
  }
});

test('restoreExact preserves device-local appearance & clock prefs unless includeDevicePrefs=true', async () => {
  const env = withMockStorage({
    'nursetrack-clock-mode': 'minimal',
    'rj_antigem_theme_v1': JSON.stringify({ themeId: 'device-local' }),
    'nursing-settings-v2': JSON.stringify({
      theme: 'ocean',
      themeMode: 'bitchorddark',
      fontScale: 1.15,
      studentMode: 'nursing',
    }),
  });
  try {
    const { restoreExact } = await loadTs('src/platform/backupRestore.ts');
    const backupDoc = {
      _backupVersion: 'v8.1',
      raw: {
        'nursetrack-clock-mode': 'flip',
        'rj_antigem_theme_v1': JSON.stringify({ themeId: 'cloud-other' }),
        'nursing-settings-v2': JSON.stringify({
          theme: 'sunset',
          themeMode: 'bitchord',
          fontScale: 0.9,
          studentMode: 'nursing',
          dailyGoalHours: 7,
        }),
      },
    };

    const rDefault = await restoreExact(backupDoc, { includeDevicePrefs: false });
    assert.ok(rDefault.skipped.includes('nursetrack-clock-mode'));
    assert.equal(env.store.get('nursetrack-clock-mode'), 'minimal');
    assert.equal(JSON.parse(env.store.get('rj_antigem_theme_v1')).themeId, 'device-local');
    const mergedSettings = JSON.parse(env.store.get('nursing-settings-v2'));
    assert.equal(mergedSettings.theme, 'ocean');
    assert.equal(mergedSettings.fontScale, 1.15);
    assert.equal(mergedSettings.dailyGoalHours, 7);

    await restoreExact(backupDoc, { includeDevicePrefs: true });
    assert.equal(env.store.get('nursetrack-clock-mode'), 'flip');
    assert.equal(JSON.parse(env.store.get('nursing-settings-v2')).theme, 'sunset');
  } finally {
    env.restore();
  }
});

test.after(async () => {
  await closeLoader();
});
