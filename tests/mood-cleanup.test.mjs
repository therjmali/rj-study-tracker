import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { loadTs, closeLoader } from './_load.mjs';

after(closeLoader);

test('only an "Okay" mood on a day with no note is a cleanup candidate; real moods and noted days are kept', async () => {
  const m = await loadTs('src/lib/moodCleanup.ts');
  const logs = [
    { date: '2026-11-01', mood: 'Okay', notes: '' },            // looks automatic
    { date: '2026-11-02', mood: 'Okay' },                       // looks automatic
    { date: '2026-11-03', mood: 'Okay', notes: 'tired but did 3 topics' },   // the student wrote about this day
    { date: '2026-11-04', mood: 'Happy', notes: '' },           // a real, different mood
    { date: '2026-11-05', notes: '' },                          // never rated
  ];
  assert.deepEqual(m.findLikelyAutoMoods(logs).map(l => l.date), ['2026-11-01', '2026-11-02']);
  const { logs: next, cleared } = m.clearLikelyAutoMoods(logs);
  assert.equal(cleared, 2);
  assert.equal(next[0].mood, undefined); assert.equal(next[1].mood, undefined);
  assert.equal(next[2].mood, 'Okay'); assert.equal(next[3].mood, 'Happy');
  assert.equal(logs[0].mood, 'Okay', 'the input is not mutated (Undo restores it)');
  assert.equal(m.clearLikelyAutoMoods([{ date: 'x', mood: 'Happy' }]).cleared, 0);
});
