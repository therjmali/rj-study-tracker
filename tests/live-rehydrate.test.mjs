/**
 * Live refresh — cloud data lands while the app is open.
 *
 * The app used to reload itself after every background merge (losing the open screen). Now each state owner adopts
 * the merged data in place. These tests pin the contract of that mechanism: owners are asked only about the keys that
 * changed, an edit that was still unsaved comes back as a "pending edit", the write guard is on during the swap and
 * restored after, one failing owner never blocks the others, and listeners see exactly the applied keys.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { loadTs, closeLoader } from './_load.mjs';

after(closeLoader);
const bus = await loadTs('src/platform/cloud/changeBus.ts');
const { mergeSections } = await loadTs('src/platform/cloud/mergeSections.ts');
const { deepEqual } = await loadTs('src/platform/cloud/merge3.ts');

test('owners are only asked about keys that actually changed, and see the guard on', () => {
  const seen = [];
  const off = bus.registerRehydrator(keys => { seen.push({ keys: [...keys], guard: bus.isSyncWriteGuarded() }); });
  assert.equal(bus.isSyncWriteGuarded(), false);
  bus.rehydrateApp(['a', 'b']);
  assert.deepEqual(seen, [{ keys: ['a', 'b'], guard: true }]);
  assert.equal(bus.isSyncWriteGuarded(), false, 'guard is released afterwards');
  off();
  bus.rehydrateApp(['a']);
  assert.equal(seen.length, 1, 'an unregistered owner is no longer called');
});

test('nothing happens (and no owner is woken) when no key changed', () => {
  let calls = 0;
  const off = bus.registerRehydrator(() => { calls++; });
  assert.deepEqual(bus.rehydrateApp([]), []);
  assert.equal(calls, 0);
  off();
});

test('unsaved on-screen edits come back as pending edits', () => {
  const off1 = bus.registerRehydrator(keys => (keys.has('todos') ? [{ key: 'todos', value: ['typed a moment ago'] }] : undefined));
  const off2 = bus.registerRehydrator(() => undefined);
  const pending = bus.rehydrateApp(['todos', 'coins']);
  assert.deepEqual(pending, [{ key: 'todos', value: ['typed a moment ago'] }]);
  off1(); off2();
});

test('one owner throwing never blocks the others, and the guard is still released', () => {
  let reached = false;
  const offBad = bus.registerRehydrator(() => { throw new Error('boom'); });
  const offOk = bus.registerRehydrator(() => { reached = true; });
  bus.rehydrateApp(['x']);
  assert.equal(reached, true);
  assert.equal(bus.isSyncWriteGuarded(), false);
  offBad(); offOk();
});

test('listeners get the applied keys; a failing listener does not stop the next', () => {
  const heard = [];
  const offBad = bus.onRehydrated(() => { throw new Error('boom'); });
  const offOk = bus.onRehydrated(keys => heard.push([...keys].sort()));
  bus.rehydrateApp(['b', 'a']);
  assert.deepEqual(heard, [['a', 'b']]);
  offBad(); offOk();
});

test('the guard blocks local-change notifications during the swap only', () => {
  let notified = 0;
  const off = bus.onLocalChange(() => { notified++; });
  const offOwner = bus.registerRehydrator(() => { bus.notifyLocalChange('k'); });   // a stale write attempt mid-swap
  bus.rehydrateApp(['k']);
  assert.equal(notified, 0, 'nothing is pushed for the swap itself');
  bus.notifyLocalChange('k');
  assert.equal(notified, 1, 'normal edits afterwards are announced again');
  off(); offOwner();
});

test('an edit typed in the instant the merge landed is merged back in, not dropped', () => {
  // The device copy the sync started from, what the cloud merge produced, and what was on screen (unsaved).
  const startedFrom = { notes: { '2026-12-18': 'read ch.4' } };
  const merged = { notes: { '2026-12-18': 'read ch.4', '2026-12-19': 'from the tablet' } };
  const onScreen = { notes: { '2026-12-18': 'read ch.4 + revised', } };
  const res = mergeSections({ base: { notes: startedFrom.notes }, local: { notes: onScreen.notes }, remote: { notes: merged.notes } });
  assert.deepEqual(res.merged.notes, { '2026-12-18': 'read ch.4 + revised', '2026-12-19': 'from the tablet' });
  assert.equal(deepEqual(res.merged.notes, merged.notes), false, 'the recovered value differs from the cloud merge, so it is written and uploaded');
});

test('an on-screen edit identical to the merge is a no-op (nothing to upload)', () => {
  const base = { notes: { a: '1' } };
  const same = { notes: { a: '2' } };
  const res = mergeSections({ base, local: same, remote: same });
  assert.equal(deepEqual(res.merged.notes, same.notes), true);
});
