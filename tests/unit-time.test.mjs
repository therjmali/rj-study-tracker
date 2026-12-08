import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { loadTs, closeLoader, daysAgo, topic, subject } from './_load.mjs';

after(closeLoader);
const D0 = daysAgo(0), D1 = daysAgo(1);

const unitWorld = (entries = [{ date: D0, minutes: 60, time: '10:00', note: 'Unit study session' }]) => {
  const t = topic({ id: 'tA', timeSpent: 30, timeEntries: [{ date: D0, minutes: 30, time: '07:00' }] });
  const unit = { id: 'u1', name: 'Immune System', timeSpent: entries.reduce((a, e) => a + e.minutes, 0), timeEntries: entries, subTopics: [t] };
  return [{ ...subject([t]), units: [unit] }];
};
// what the old unit logger saved next to the unit entry
const mirror = (over = {}) => ({ id: 'm1', date: D0, minutes: 60, type: 'Unit', unitId: 'u1', subjectId: 's1', description: '[Immune System] Unit study session', startTime: '10:00', ...over });

test('a unit hour is counted ONCE (unit entry + its mirror session used to give 2h)', async () => {
  const u = await loadTs('src/lib/utils.ts');
  const subs = unitWorld();
  assert.equal(u.getEffectiveDayMinutes(subs, [], D0, [mirror()]), 90);          // 30 topic + 60 unit
  assert.equal(u.getEffectiveDayMinutes(subs, [], D0, []), 90);                   // same without the mirror
  const bd = u.getDayStudyBreakdown(subs, D0, [mirror()], []);
  assert.deepEqual(bd, { topicMins: 90, revisionMins: 0, sessionMins: 0, totalMins: 90 });
});

test('the screenshot case: 4h of topic/unit rows + 2h30 of sessions must be 4h30, not 6h30', async () => {
  const sl = await loadTs('src/lib/studySlices.ts');
  const topics = [30, 30, 60].map((m, i) => topic({ id: 't' + i, timeSpent: m, timeEntries: [{ date: D0, minutes: m }] }));
  const mk = (id, name, m) => ({ id, name, timeSpent: m, timeEntries: [{ date: D0, minutes: m }], subTopics: [] });
  const subs = [{ ...subject(topics), units: [{ id: 'u0', name: 'U', subTopics: topics }, mk('uI', 'Immune', 60), mk('uW', 'Wound', 60)] }];
  const sessions = [
    { id: 'a', date: D0, minutes: 30, type: 'Other', subjectId: 's1', description: '[MCQ] OBG' },
    { id: 'b', date: D0, minutes: 60, type: 'Unit', unitId: 'uI', subjectId: 's1', description: '[Immune] Unit study session' },
    { id: 'c', date: D0, minutes: 60, type: 'Unit', unitId: 'uW', subjectId: 's1', description: '[Wound] Unit study session' },
  ];
  const day = sl.indexStudyDays(subs, [], sessions, { slices: true }).get(D0);
  assert.equal(day.total, 30 + 30 + 60 + 60 + 60 + 30);   // 4h30
  assert.equal(day.sessionMin, 30);
  assert.equal(day.mirroredMin, 120);
  assert.deepEqual(day.slices.filter(s => s.kind === 'session').map(s => s.sessionId), ['a']);
});

test('a unit timer session ("[Stopwatch] …" with a unitId) is a mirror too', async () => {
  const sl = await loadTs('src/lib/studySlices.ts');
  const subs = unitWorld();
  const s = mirror({ type: 'Other', description: '[Stopwatch] Immune System' });
  assert.equal(sl.indexStudyDays(subs, [], [s]).get(D0).total, 90);
});

test('a hand-logged independent session is still counted; so is a unit session when the unit has no entries that day', async () => {
  const sl = await loadTs('src/lib/studySlices.ts');
  const subs = unitWorld();
  const mcq = { id: 'x', date: D0, minutes: 20, type: 'Other', unitId: 'u1', subjectId: 's1', description: '[MCQ] unit quiz' };
  assert.equal(sl.indexStudyDays(subs, [], [mirror(), mcq]).get(D0).total, 110);
  const yesterdayOnly = mirror({ id: 'old', date: D1 });
  assert.equal(sl.indexStudyDays(subs, [], [yesterdayOnly]).get(D1).total, 60);   // nothing mirrors it → real time
});

test('resetting the unit leaves no ghost time once its mirrors are purged', async () => {
  const sl = await loadTs('src/lib/studySlices.ts');
  const subs = unitWorld([]);
  assert.equal(sl.indexStudyDays(subs, [], []).get(D0).total, 30);
});

/* ── unit entry helpers (the unit window edits time exactly like a topic) ── */
test('add / edit / delete / total / reset keep entries and total consistent', async () => {
  const m = await loadTs('src/lib/unitTime.ts');
  let subs = [{ id: 's1', units: [{ id: 'u1', name: 'U', subTopics: [] }] }];
  subs = m.addUnitEntry(subs, 's1', 'u1', { date: D0, minutes: 60, time: '10:00', note: 'a' });
  subs = m.addUnitEntry(subs, 's1', 'u1', { date: D1, minutes: 30 });
  let u = subs[0].units[0];
  assert.equal(u.timeSpent, 90); assert.equal(u.timeEntries.length, 2);
  subs = m.editUnitEntry(subs, 's1', 'u1', 0, { minutes: 45, note: 'b', date: D0, time: '' });
  u = subs[0].units[0];
  assert.equal(u.timeSpent, 75); assert.equal(u.timeEntries[0].time, undefined); assert.equal(u.timeEntries[0].note, 'b');
  subs = m.deleteUnitEntry(subs, 's1', 'u1', 1);
  assert.equal(subs[0].units[0].timeSpent, 45);
  subs = m.setUnitTotal(subs, 's1', 'u1', 100);
  assert.equal(subs[0].units[0].timeSpent, 100); assert.equal(subs[0].units[0].timeEntries.length, 1);
  subs = m.resetUnitTime(subs, 's1', 'u1');
  assert.deepEqual([subs[0].units[0].timeSpent, subs[0].units[0].timeEntries], [0, []]);
});

test('invalid input never corrupts: zero minutes, unknown unit, past-the-end index', async () => {
  const m = await loadTs('src/lib/unitTime.ts');
  const subs = [{ id: 's1', units: [{ id: 'u1', name: 'U', subTopics: [] }] }];
  assert.equal(m.addUnitEntry(subs, 's1', 'u1', { date: D0, minutes: 0 }), subs);
  assert.equal(m.addUnitEntry(subs, 's1', 'nope', { date: D0, minutes: 5 }), subs);
  assert.equal(m.deleteUnitEntry(subs, 's1', 'u1', 4), subs);
});

test('mirror purge finds only the old logger/timer copies, never hand-logged sessions or topic sessions', async () => {
  const m = await loadTs('src/lib/unitTime.ts');
  const sessions = [
    mirror({ id: 'm1' }), mirror({ id: 'm2', date: D1 }),
    { id: 'x', date: D0, minutes: 20, type: 'Other', unitId: 'u1', description: '[MCQ] quiz' },
    { id: 'y', date: D0, minutes: 20, type: 'Topic', unitId: 'u1', topicId: 't1', description: '[Stopwatch] t' },
    { id: 'z', date: D0, minutes: 20, type: 'Unit', unitId: 'other', description: '[Other] x' },
    { id: 'w', date: D0, minutes: 10, type: 'Other', unitId: 'u1', description: '[Stopwatch] Immune' },
  ];
  assert.deepEqual(m.unitMirrorSessionIds(sessions, 'u1').sort(), ['m1', 'm2', 'w']);
  assert.deepEqual(m.unitMirrorSessionIds(sessions, 'u1', D0).sort(), ['m1', 'w']);
});

/* ── start-up overlay: the on-device mirror must never revert real data ── */
test('overlay: local sessions win (no revert of edits, no resurrected deletions); the mirror only refills a lost list', async () => {
  const m = await loadTs('src/lib/deviceDbMerge.ts');
  const local = [{ id: 'a', minutes: 90 }];                       // edited elsewhere: 60 → 90
  const mirror = [{ id: 'a', minutes: 60 }, { id: 'gone', minutes: 30 }];
  assert.deepEqual(m.mergeDbSessions(local, mirror), local);
  assert.deepEqual(m.mergeDbSessions([], mirror), mirror);
});

test('overlay: a real mood/note is never replaced by the mirror, and an unrated day stays unrated', async () => {
  const m = await loadTs('src/lib/deviceDbMerge.ts');
  const local = [{ date: '2026-12-02', mood: 'Happy', notes: 'felt great', hoursStudied: 2 }, { date: '2026-12-03', notes: '', hoursStudied: 1 }];
  const mirror = [{ date: '2026-12-02', mood: 'Okay', notes: 'old', hoursStudied: 1 }, { date: '2026-12-03', hoursStudied: 0.5 }, { date: '2026-12-01', mood: 'Tired', hoursStudied: 1 }];
  const out = m.mergeDailyLogs(local, mirror);
  assert.deepEqual(out.map(l => l.date), ['2026-12-01', '2026-12-02', '2026-12-03']);
  assert.equal(out[1].mood, 'Happy'); assert.equal(out[1].notes, 'felt great'); assert.equal(out[1].hoursStudied, 2);
  assert.equal(out[2].mood, undefined);
  assert.equal(out[0].mood, 'Tired');
  // a mood the student cleared stays cleared (the mirror still remembers the old value)
  const cleared = m.mergeDailyLogs([{ date: '2026-12-02', hoursStudied: 2 }], [{ date: '2026-12-02', mood: 'Okay', hoursStudied: 1 }]);
  assert.equal(cleared[0].mood, undefined);
});
