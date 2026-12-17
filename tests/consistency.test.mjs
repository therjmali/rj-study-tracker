import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { loadTs, closeLoader, daysAgo, topic, subject } from './_load.mjs';

after(closeLoader);
const today = daysAgo(0);
const entry = (n, minutes = 30) => ({ date: daysAgo(n), minutes, time: '10:00' });
const world = (topicEntries = [], unitEntries = []) => {
  const t = topic({ id: 't1', timeSpent: topicEntries.reduce((a, e) => a + e.minutes, 0), timeEntries: topicEntries });
  return [{ ...subject([t]), units: [{ id: 'u1', name: 'U', timeSpent: unitEntries.reduce((a, e) => a + e.minutes, 0), timeEntries: unitEntries, subTopics: [t] }] }];
};

test('consistency is over the last 30 CALENDAR days, not the last 30 saved logs', async () => {
  const c = await loadTs('src/lib/consistency.ts');
  // 3 logged days spread over 3 months: the old score divided by the 3 logs and showed 100%
  const sess = n => ({ id: 's' + n, date: daysAgo(n), minutes: 60, type: 'Other', description: '[MCQ] x' });
  const old = [92, 60, 35].map(sess);
  assert.equal(c.consistencyPercent([], [], old), 0);                               // none inside the last 30 days
  assert.equal(c.consistencyPercent([], [], [...old, ...[1, 2, 3].map(sess)]), 10); // 3 / 30
});

test('a day with only manually added topic time or unit time counts as a study day', async () => {
  const c = await loadTs('src/lib/consistency.ts');
  const subs = world([entry(1), entry(2, 45)], [entry(3, 60)]);
  assert.equal(c.consistencyPercent(subs, [], []), 10);                             // days 1, 2 (topic) and 3 (unit)
  assert.deepEqual(c.recentDays(subs, [], [], 5).map(d => d.active), [false, true, true, true, false]);
});

test('the profile calendar always shows 42 consecutive days ending today', async () => {
  const c = await loadTs('src/lib/consistency.ts');
  const days = c.recentDays([], [], [], 42);
  assert.equal(days.length, 42);
  assert.equal(days[41].date, today);
  assert.equal(days[0].date, daysAgo(41));
  for (let i = 1; i < days.length; i++) assert.ok(days[i].date > days[i - 1].date);
});

test('personal records consider days that only have timed entries', async () => {
  const u = await loadTs('src/components/daily/compare/utils.ts');
  const subs = world([entry(4, 240)]);                                              // one 4-hour day, no log, no completion
  const r = u.computeRecords(subs, [], []);
  assert.deepEqual([r.bestDay.date, r.bestDay.minutes], [daysAgo(4), 240], 'the 4h day is the best day');
  assert.equal(r.longestStreak.days, 1);
});

test('M3: Home and Stats share one monthly topic goal while separating pro-rata on-track pace', async () => {
  const g = await loadTs('src/lib/goalTargets.ts');
  const goals = { dailyHours: 6, dailyTopics: 10, weeklyHours: 30, weeklyTopics: 50, monthlyHours: 120, monthlyTopics: 150 };
  assert.equal(g.getMonthlyTopicGoal(goals), 150);
  const m = g.computePeriodGoalTargets(goals, 17, { isMonthPeriod: true });
  assert.equal(m.topicsGoal, 150, 'monthly goal stays 150 on day 17');
  assert.equal(m.onTrackTopics, 170, 'pro-rata on-track target on day 17 is 170');
  assert.equal(m.isMonthlyGoal, true);
});
