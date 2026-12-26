import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTs, closeLoader } from './_load.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const utilsMod = await loadTs('src/lib/utils.ts');
after(closeLoader);

test('formatCalendarRoundedHours & formatCompactCalendarMinutes format cleanly without silent zeroing', () => {
  const { formatCalendarRoundedHours, formatCompactCalendarMinutes, formatDate } = utilsMod;
  assert.equal(formatCompactCalendarMinutes(0), '0m');
  assert.equal(formatCompactCalendarMinutes(45), '45m');
  assert.equal(formatCompactCalendarMinutes(60), '1h');
  assert.equal(formatCompactCalendarMinutes(90), '1h30');
  assert.equal(formatCompactCalendarMinutes(105), '1h45');
  assert.equal(formatCompactCalendarMinutes(120), '2h');

  assert.equal(formatCalendarRoundedHours(0), '0m');
  assert.equal(formatCalendarRoundedHours(20), '20m');
  assert.equal(formatCalendarRoundedHours(45), '1h');
  assert.equal(formatCalendarRoundedHours(90), '2h');
  assert.equal(formatCalendarRoundedHours(150), '3h');
  assert.equal(formatCalendarRoundedHours(226), '4h');
  assert.equal(formatDate('2026-12-13'), '13/12/2026');
});

test('diffCalendarDays computes exact whole-day deltas without UTC shift', () => {
  const { diffCalendarDays } = utilsMod;
  assert.equal(diffCalendarDays('2026-12-25', '2026-12-25'), 0);
  assert.equal(diffCalendarDays('2026-12-01', '2026-12-31'), 30);
  assert.equal(diffCalendarDays('2024-02-28', '2024-03-01'), 2);
});

test('ProgressCalendar, Graphs, Date math, and BottomNav safe-area regressions stay fixed', () => {
  const cal = read('src/components/charts/ProgressCalendar.tsx');
  assert.doesNotMatch(cal, /Math\.floor\(effectiveMins \/ 60\)/, 'Calendar cells must not silently drop 59 minutes');
  assert.match(cal, /formatCalendarRoundedHours/, 'Calendar cells use clean rounded hour format');
  assert.doesNotMatch(cal, /formatDate\(insights\.bestDate\)\.replace\(/, 'Best day card must never strip year into trailing slash');
  assert.match(cal, /rj-cal-split/, 'Calendar uses responsive landscape split pane layout');
  assert.match(cal, /rj-cal-day/, 'Calendar uses larger current date boxes');
  assert.match(cal, /aria-pressed=\{isSelected\}/, 'Selected date exposes clear active selection state');
  assert.match(cal, /Filter linked/, 'Calendar filter link badge stays distinct from Cloud Sync');
  assert.doesNotMatch(cal, />\s*Synced\s*</, 'ProgressCalendar badge must not impersonate Cloud Sync');
  assert.match(cal, /if \(!cd\.dateStr \|\| !cd\.isCurrentMonth\) return;/, 'Weekly summary rows sum only current month days to match Month Study total');

  const analysis = read('src/components/charts/CalendarAnalysis.tsx');
  assert.doesNotMatch(analysis, /new Date\(rangeFrom\)\.getTime\(\)/, 'CalendarAnalysis must avoid UTC-midnight string Date parsing');
  assert.match(analysis, /diffCalendarDays/, 'CalendarAnalysis uses diffCalendarDays');

  const charts = read('src/components/ChartsView.tsx');
  assert.doesNotMatch(charts, /new Date\(range\.to\)\.getTime\(\)/, 'ChartsView uses diffCalendarDays instead of UTC string parsing');

  const dash = read('src/components/Dashboard.tsx');
  assert.doesNotMatch(dash, /new Date\(range\.to\)\.getTime\(\)/, 'Dashboard uses diffCalendarDays instead of UTC string parsing');

  const appTsx = read('src/App.tsx');
  assert.doesNotMatch(appTsx, /new Date\(today\)\.getTime\(\)/, 'Exam countdown uses diffCalendarDays');

  const graphs = read('src/components/charts/ChartsGraphs.tsx');
  assert.match(graphs, /width=\{68\}/, 'SubjectComparisonBarChart YAxis is wide enough for subject short names');
  assert.match(graphs, /diffDist\.map\(d =>/, 'Difficulty donut chart renders an explicit legend below the chart');

  const css = read('src/index.css');
  assert.match(css, /\.udv-float-nav\s*\{[\s\S]*env\(safe-area-inset-bottom/, 'UnitDetailView float nav clears BottomNav safe area');
});

test('v26.0.0 Studying auto-date, timer start time, calendar selection contrast, HeroClock & category settings stay fixed', () => {
  const tds = read('src/components/syllabus/TopicDetailSheet.tsx');
  assert.match(tds, /completedDate:\s*d\.completedDate\s*\|\|\s*todayStr/, 'Setting topic status to Studying auto-populates completedDate');

  const appTsx = read('src/App.tsx');
  assert.match(appTsx, /time:\s*startTimeStr/, 'Topic Focus/Stopwatch completion stamps time onto topic timeEntries');
  assert.match(appTsx, /prevTopic\?\.status === 'incomplete' \? 'in_process'/, 'Logging live timer promotes unstarted topic to Studying with start date');

  const focusTimer = read('src/components/FocusTimer.tsx');
  const timerPanel = read('src/components/shared/StudyTimerPanel.tsx');
  assert.match(focusTimer, /Started at \$\{atClock\(detectedStartMs\)\}/, 'Focus & Stopwatch display auto-detected start time');
  assert.match(timerPanel, /Started at \{fmtClockAt\(startedMs\)\}/, 'Unified StudyTimerPanel shows live auto-detected start time');

  const hero = read('src/components/dashboard/HeroClock.tsx');
  assert.doesNotMatch(hero, /tap to change/i, 'HeroClock does not render floating hint over date display');

  const cal = read('src/components/charts/ProgressCalendar.tsx');
  const calMonth = read('src/components/shared/CalendarMonth.tsx');
  const dayPanel = read('src/components/charts/DayDetailPanel.tsx');
  assert.match(cal, /from-indigo-600/, 'Selected calendar cell uses a distinct contrasting color');
  assert.match(calMonth, /from-indigo-600/, 'Monthly calendar selected cell uses contrasting color');
  assert.doesNotMatch(cal, /isToday[\s\S]{0,220}>\s*Today\s*<\/span>/, 'Calendar day cells avoid noisy Today text badges');
  assert.doesNotMatch(dayPanel, /Today · Active|'Selected'/, 'DayDetailPanel avoids redundant Today/Selected pill text');

  const settingsHub = read('src/components/settings/SettingsHub.tsx');
  assert.match(settingsHub, /enterCategory/, 'SettingsHub uses single-level category navigation cards');
  assert.match(settingsHub, /leaveCategory/, 'SettingsHub sub-view provides Back button to category list');
  assert.match(settingsHub, /settings-cat-/, 'SettingsHub exposes stable category card test ids');
});
