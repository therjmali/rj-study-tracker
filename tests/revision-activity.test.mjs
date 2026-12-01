import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { loadTs, closeLoader, daysAgo, topic, subject } from './_load.mjs';

after(closeLoader);
const D0 = daysAgo(0), D1 = daysAgo(1);

const withRev = () => topic({
  id: 'tA', completed: true, completedDate: D1, timeSpent: 30,
  timeEntries: [{ date: D1, minutes: 30, status: 'complete' }],
  revisions: {
    R1: { status: 'complete', completedDate: D0, completedTime: '05:25', timeSpent: 25, timeEntries: [{ date: D0, minutes: 25 }] },
    R2: { status: 'in_process', timeSpent: 10, timeEntries: [{ date: D0, minutes: 10 }] },
  },
});

test('revision completions and minutes are first-class activity', async () => {
  const a = await loadTs('src/lib/topicActivity.ts');
  const t = withRev();
  assert.equal(a.completionsOn(t, D1), 1);            // main completion
  assert.equal(a.completionsOn(t, D0), 1);            // R1 done today
  assert.equal(a.revisionCompletionsOn(t, D0), 1);
  assert.equal(a.completionsInRange(t, D1, D0), 2);
  assert.equal(a.revisionMinutes(t), 35);
  assert.equal(a.revisionMinutesOn(t, D0), 35);
  assert.equal(a.completionsOn(topic(), D0), 0);       // tolerant of topics without revisions
});

test('day minutes = main study time + revision study time, topics include revision rounds', async () => {
  const u = await loadTs('src/lib/utils.ts');
  const subs = [subject([withRev()])];
  assert.equal(u.getEffectiveDayMinutes(subs, [], D0, []), 35);
  assert.equal(u.getEffectiveDayMinutes(subs, [], D1, []), 30);
  assert.equal(u.getDayStudyStats(subs, [], D0, []).topics, 1);
  assert.equal(u.getTotalTopicMinutes(subs), 65);
});

test('a revision timer session is not counted twice against its own db session', async () => {
  const u = await loadTs('src/lib/utils.ts');
  const subs = [subject([withRev()])];
  const sess = [{ id: 's', date: D0, minutes: 25, type: 'Topic', topicId: 'tA', subjectId: 's1' }];
  assert.equal(u.getEffectiveDayMinutes(subs, [], D0, sess), 35);
});

test('revision activity keeps the streak alive', async () => {
  const a = await loadTs('src/lib/topicActivity.ts');
  const dates = new Set();
  a.addActivityDates(withRev(), dates);
  assert.deepEqual([...dates].sort(), [D1, D0].sort());
});

test('last activity = newest completion / study / revision in the subject (widget deep link)', async () => {
  const a = await loadTs('src/lib/topicActivity.ts');
  const t1 = topic({ id: 'a', name: 'Old', completed: true, completedDate: D1, completedTime: '10:00', timeEntries: [] });
  const t2 = topic({ id: 'b', name: 'Revised today', completed: true, completedDate: D1, timeEntries: [],
    revisions: { R1: { status: 'complete', completedDate: D0, completedTime: '07:30', timeSpent: 10, timeEntries: [{ date: D0, minutes: 10, time: '07:00' }] } } });
  const t3 = topic({ id: 'c', name: 'Studied later today', completed: false, timeEntries: [{ date: D0, minutes: 20, time: '21:15' }] });
  const sub = { units: [{ id: 'u1', subTopics: [t1, t2] }, { id: 'u2', subTopics: [t3] }] };
  const last = a.getLastActivity(sub);
  assert.equal(last.topicId, 'c');
  assert.equal(last.unitId, 'u2');
  assert.equal(last.kind, 'studied');
  assert.equal(a.getLastActivity({ units: [{ id: 'u', subTopics: [topic({ id: 'x', name: 'None' })] }] }), undefined);
});

test('read-time sanitizers drop damage but keep real data (nothing is lost on re-save)', async () => {
  const z = await loadTs('src/lib/sanitize.ts');
  const ok = { id: 's1', date: D0, minutes: 30, type: 'Other' };
  const sessions = z.sanitizeSessions([ok, null, { id: 'x' }, { id: 'y', date: 'bad' }, { id: 'm', date: D0, minutes: '45' }, 7]);
  assert.equal(sessions.length, 2);
  assert.equal(sessions[1].minutes, 45);                           // minutes saved as text are repaired
  const entries = z.sanitizeTimeEntries([{ date: D0, minutes: 10, note: 'keep' }, null, { minutes: 5 }, { date: D0, minutes: 'x' }, { date: D0, minutes: 0 }]);
  assert.deepEqual(entries.map(e => [e.date, e.minutes]), [[D0, 10], [D0, 0], [D0, 0]]);
  assert.equal(entries[0].note, 'keep');
  const rev = z.sanitizeRevisions({ R1: null, R2: { status: 'complete', timeEntries: [null, { date: D0, minutes: 5 }] }, R9: {}, R3: 'x' });
  assert.deepEqual(Object.keys(rev), ['R2']);
  assert.equal(rev.R2.timeEntries.length, 1);
  const logs = z.sanitizeLogs([{ date: D0, hoursStudied: '2', sessions: [null, {}] }, null, { date: 'nope' }]);
  assert.equal(logs.length, 1);
  assert.equal(logs[0].hoursStudied, 2);
  assert.equal(logs[0].sessions.length, 1);
});

test('a failed storage write is surfaced once, with a backup hint (no more silent data loss)', async () => {
  const h = await loadTs('src/lib/storageHealth.ts');
  h._resetStorageHealth();
  const shown = [];
  const notify = (msg, opts) => shown.push([msg, opts]);
  const quota = Object.assign(new Error('full'), { name: 'QuotaExceededError' });
  assert.equal(h.isQuotaError(quota), true);
  assert.equal(h.isQuotaError(new Error('x')), false);
  assert.equal(h.reportStorageWriteFailure('k', quota, 1_000_000, notify), true);
  assert.match(shown[0][0], /storage is full/);
  assert.match(shown[0][1].description, /backup/);
  assert.equal(h.reportStorageWriteFailure('k', quota, 1_000_500, notify), false);     // rate-limited
  assert.equal(h.reportStorageWriteFailure('k', quota, 1_070_000, notify), true);      // again after the cooldown
});
