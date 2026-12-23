import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTs, closeLoader, topic } from './_load.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { computeUnitDateSpan, formatUnitDateSpan, computeUnitMasteryStats } = await loadTs('src/lib/unitStats.ts');

test.after(async () => {
  await closeLoader();
});

test('computeUnitDateSpan handles empty, invalid, single-day, same-year and cross-year spans', () => {
  const empty = computeUnitDateSpan({ id: 'u0', name: 'Empty', subTopics: [topic()] });
  assert.equal(empty.hasDates, false);
  assert.equal(empty.startDate, null);
  assert.equal(empty.endDate, null);
  assert.equal(empty.totalDays, 0);
  assert.equal(formatUnitDateSpan(empty), '—');

  const invalid = computeUnitDateSpan({
    id: 'u-bad',
    name: 'Invalid',
    subTopics: [topic({ completed: true, completedDate: '2026-02-30' }), topic({ completedDate: 'not-a-date' })],
    timeEntries: [{ date: '2026-13-01', minutes: 10 }],
  });
  assert.equal(invalid.hasDates, false);
  assert.equal(formatUnitDateSpan(invalid), '—');

  const single = computeUnitDateSpan({
    id: 'u1',
    name: 'Single',
    subTopics: [topic({ completed: true, completedDate: '2026-10-06' })],
  });
  assert.equal(single.hasDates, true);
  assert.equal(single.startDate, '2026-10-06');
  assert.equal(single.endDate, '2026-10-06');
  assert.equal(single.totalDays, 1);
  assert.equal(formatUnitDateSpan(single), '06/10/2026 (1d)');

  const multi = computeUnitDateSpan({
    id: 'u2',
    name: 'Multi',
    timeEntries: [{ date: '2026-10-03', minutes: 25 }],
    subTopics: [
      topic({
        completed: true,
        completedDate: '2026-10-04',
        revisions: { R1: { status: 'complete', startedDate: '2026-10-05', completedDate: '2026-10-06' } },
      }),
    ],
  });
  assert.equal(multi.startDate, '2026-10-03');
  assert.equal(multi.endDate, '2026-10-06');
  assert.equal(multi.totalDays, 4);
  assert.equal(multi.activeDaysCount, 4);
  assert.equal(formatUnitDateSpan(multi), '03/10 → 06/10 (4d)');

  const crossYear = computeUnitDateSpan({
    id: 'u3',
    name: 'CrossYear',
    subTopics: [
      topic({ completed: true, completedDate: '2025-12-29' }),
      topic({ completed: true, completedDate: '2026-01-03' }),
    ],
  });
  assert.equal(crossYear.totalDays, 6);
  assert.equal(formatUnitDateSpan(crossYear), '29/12/25 → 03/01/26 (6d)');
});

test('computeUnitMasteryStats tracks first-pass segments and R1..R4 unit revision progression', () => {
  const topics = [
    topic({ completed: true, status: 'complete', completedDate: '2026-10-01', revisions: { R1: { status: 'complete' }, R2: { status: 'complete' } } }),
    topic({ completed: true, status: 'complete', completedDate: '2026-10-02', revisions: { R1: { status: 'complete' }, R2: { status: 'in_process' } } }),
    topic({ completed: true, status: 'complete', completedDate: '2026-10-03', revisions: { R1: { status: 'complete' } } }),
    topic({ completed: false, status: 'in_process' }),
    topic({ completed: false, status: 'incomplete' }),
  ];
  const stats = computeUnitMasteryStats({ id: 'u-mix', name: 'Mixed', subTopics: topics });
  assert.equal(stats.total, 5);
  assert.equal(stats.completed, 3);
  assert.equal(stats.inProcess, 1);
  assert.equal(stats.remaining, 1);
  assert.equal(stats.completionPct, 60);
  assert.equal(stats.inProcessPct, 20);
  assert.equal(stats.anyRevisionStarted, true);
  assert.equal(stats.completedRoundsCount, 0);
  assert.equal(stats.activeRound, 'R1');
  assert.equal(stats.activeRoundStat.done, 3);
  assert.equal(stats.activeRoundStat.pct, 60);

  const r2 = stats.rounds.find(r => r.key === 'R2');
  assert.equal(r2.done, 1);
  assert.equal(r2.inProcess, 1);
  assert.equal(r2.pct, 20);
  assert.equal(r2.inProcessPct, 20);
  assert.equal(r2.ofCompletedPct, 33);

  // Unit with R1 100% done and R2 50% done -> activeRound advances cleanly to R2
  const r1DoneTopics = [
    topic({ completed: true, revisions: { R1: { status: 'complete' }, R2: { status: 'complete' } } }),
    topic({ completed: true, revisions: { R1: { status: 'complete' } } }),
  ];
  const r2Stats = computeUnitMasteryStats({ id: 'u-r2', name: 'R2', subTopics: r1DoneTopics });
  assert.equal(r2Stats.highestCompletedRound, 'R1');
  assert.equal(r2Stats.completedRoundsCount, 1);
  assert.equal(r2Stats.activeRound, 'R2');
  assert.equal(r2Stats.activeRoundStat.pct, 50);

  // All 4 rounds completed -> mastered
  const masteredTopics = [
    topic({ completed: true, revisions: { R1: { status: 'complete' }, R2: { status: 'complete' }, R3: { status: 'complete' }, R4: { status: 'complete' } } }),
  ];
  const mastered = computeUnitMasteryStats({ id: 'u-m', name: 'Mastered', subTopics: masteredTopics });
  assert.equal(mastered.allRevisionsComplete, true);
  assert.equal(mastered.completedRoundsCount, 4);
  assert.equal(mastered.overallRevisionPct, 100);
});

test('navigation & non-destructive search highlight contracts stay intact', () => {
  const udv = fs.readFileSync(path.join(root, 'src/components/syllabus/UnitDetailView.tsx'), 'utf8');
  const udvCode = udv.replace(/\/\/.*$/gm, '');
  assert.match(udvCode, /setHighlightQuery\(q\)/, 'UnitDetailView highlights redirect query');
  assert.match(udvCode, /setSearch\(''\)/, 'Redirect effect clears destructive list filter');
  assert.doesNotMatch(udvCode, /setHighlightQuery\(q\)[\s\S]{0,160}setSearch\(q\)/, 'Search redirect must not destructively filter list with setSearch(q)');
  assert.match(udvCode, /focusTopicId/, 'UnitDetailView supports focusTopicId');

  const app = fs.readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
  assert.match(app, /useBackGuard\(!!globalTopicDetail,\s*closeGlobalTopicToUnit\)/, 'Hardware Back uses closeGlobalTopicToUnit');
  assert.match(app, /onClose=\{closeGlobalTopicToUnit\}/, 'Sheet X close uses closeGlobalTopicToUnit');

  const syllabus = fs.readFileSync(path.join(root, 'src/components/SyllabusTracker.tsx'), 'utf8');
  assert.match(syllabus, /if \(pendingTopicDetail\)[\s\S]{0,500}setUnitDetailData\(\{/, 'pendingTopicDetail opens underlying parent unit page');
});
