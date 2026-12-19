import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { loadTs, closeLoader } from './_load.mjs';

after(closeLoader);

function createMockStorage(initial = {}) {
  const m = new Map(Object.entries(initial));
  return {
    get length() { return m.size; },
    clear() { m.clear(); },
    getItem(k) { return m.has(String(k)) ? m.get(String(k)) : null; },
    key(i) { return Array.from(m.keys())[i] ?? null; },
    removeItem(k) { m.delete(String(k)); },
    setItem(k, v) { m.set(String(k), String(v)); },
    _raw: m,
  };
}

test('M1: failed IndexedDB read marks recovery state and blocks writes to real localStorage', async () => {
  const { createStorageEngine } = await loadTs('src/platform/storage.ts');
  // Simulate >5 MB tracker key absent from real localStorage (only present in IndexedDB)
  const realLS = createMockStorage({ 'nursing-settings-v2': '{"theme":"bitchord"}' });
  let shouldFail = true;
  const fullData = JSON.stringify({ subjects: [{ id: 's1', name: 'Anatomy', units: [] }] });

  const engine = createStorageEngine({
    getRealLocalStorage: () => realLS,
    idbAvailable: () => true,
    readMirror: async () => {
      if (shouldFail) throw new Error('IDB read failed');
      return [['nursing-tracker-v6', fullData]];
    },
    applyBatch: async () => undefined,
    installGlobal: () => undefined,
    addLifecycleListeners: () => undefined,
    requestPersistence: async () => true,
  });

  await engine.bootStorage(1000);
  const failure = engine.getStorageReadFailure();
  assert.equal(failure.failed, true);
  assert.equal(failure.writesLocked, true);
  assert.match(failure.error || '', /IDB read failed/);

  // Attempting to save an empty session must NOT overwrite real localStorage
  engine.storage.setItem('nursing-tracker-v6', '{"subjects":[]}');
  assert.equal(realLS.getItem('nursing-tracker-v6'), null, 'real localStorage must remain untouched while locked');

  // Once IndexedDB recovers, retry restores the full data and unlocks writes
  shouldFail = false;
  const ok = await engine.retryBootStorage(1000);
  assert.equal(ok, true);
  assert.equal(engine.getStorageReadFailure().failed, false);
  assert.equal(engine.storage.getItem('nursing-tracker-v6'), fullData);
});

test('M10: pickRecoverySnapshot prefers the newest pre-today snapshot and falls back safely', async () => {
  const { pickRecoverySnapshot } = await loadTs('src/lib/crashRecovery.ts');
  const snaps = [
    { id: '2026-12-17', date: '2026-12-17', createdAt: '2026-12-17T10:00:00Z', bytes: 100, subjects: 4, topics: 80 },
    { id: '2026-12-15', date: '2026-12-15', createdAt: '2026-12-15T10:00:00Z', bytes: 90, subjects: 4, topics: 75 },
    { id: '2026-12-16', date: '2026-12-16', createdAt: '2026-12-16T10:00:00Z', bytes: 95, subjects: 4, topics: 78 },
  ];
  assert.equal(pickRecoverySnapshot(snaps, '2026-12-17')?.id, '2026-12-16');
  assert.equal(pickRecoverySnapshot([snaps[0]], '2026-12-17')?.id, '2026-12-17');
  assert.equal(pickRecoverySnapshot([], '2026-12-17'), null);
});

test('H5: sharded per-subject storage rewrites only changed subjects and syncs nursing-tracker-v6', async () => {
  const {
    loadShardedAppState,
    syncShardedDiff,
    materializeMonolithicTracker,
    rebuildMonolithicFromShards,
    TRACKER_META_KEY,
    SUBJECT_KEY_PREFIX,
    MONOLITHIC_TRACKER_KEY,
  } = await loadTs('src/platform/subjectStore.ts');

  const s1 = { id: 'sub-1', name: 'Anatomy', shortName: 'ANAT', color: '#f00', examDate: '2026-06-01', units: [] };
  const s2 = { id: 'sub-2', name: 'Physiology', shortName: 'PHYS', color: '#0f0', examDate: '2026-06-01', units: [] };
  const initialState = {
    subjects: [s1, s2],
    dailyLogs: [],
    lastUpdated: '2026-12-17T08:00:00.000Z',
    semesterConfig: { startDate: '2026-01-01', endDate: '2026-12-31', exams: [] },
    folders: [],
  };

  const mock = createMockStorage({ [MONOLITHIC_TRACKER_KEY]: JSON.stringify(initialState) });
  const loaded = loadShardedAppState(initialState, mock);
  assert.equal(loaded.subjects.length, 2);
  assert.ok(mock.getItem(`${SUBJECT_KEY_PREFIX}sub-1`));
  assert.ok(mock.getItem(`${SUBJECT_KEY_PREFIX}sub-2`));

  // Track writes during a single-subject update: untouched subject key must NOT be rewritten
  const writes = [];
  const tracked = {
    ...mock,
    setItem(k, v) { writes.push(k); mock.setItem(k, v); },
    removeItem(k) { mock.removeItem(k); },
  };
  const s1Updated = { ...s1, name: 'Anatomy Updated' };
  const updatedState = {
    ...loaded,
    subjects: [s1Updated, loaded.subjects[1]],
    lastUpdated: '2026-12-17T08:05:00.000Z',
  };
  const metaBefore = JSON.parse(mock.getItem(TRACKER_META_KEY));
  syncShardedDiff(loaded.subjects, updatedState, { v6Len: metaBefore.v6Len, v6UpdatedAt: metaBefore.v6UpdatedAt }, tracked);

  assert.deepEqual(writes, [`${SUBJECT_KEY_PREFIX}sub-1`, TRACKER_META_KEY], 'only changed subject + meta written');

  // Un-flushed shard wins over stale nursing-tracker-v6 on reload
  const reloadedUnflushed = loadShardedAppState(initialState, mock);
  assert.equal(reloadedUnflushed.subjects[0].name, 'Anatomy Updated');

  // Materializing updates nursing-tracker-v6 so external readers see the edit
  materializeMonolithicTracker(updatedState, ['sub-1', 'sub-2'], mock);
  const v6Parsed = JSON.parse(mock.getItem(MONOLITHIC_TRACKER_KEY));
  assert.equal(v6Parsed.subjects[0].name, 'Anatomy Updated');

  // External overwrite of nursing-tracker-v6 (e.g. cloud merge or restore) overrides older shards
  const externalState = {
    ...initialState,
    subjects: [s2],
    lastUpdated: '2026-12-17T09:00:00.000Z',
  };
  mock.setItem(MONOLITHIC_TRACKER_KEY, JSON.stringify(externalState));
  const afterExternal = loadShardedAppState(initialState, mock);
  assert.equal(afterExternal.subjects.length, 1);
  assert.equal(afterExternal.subjects[0].id, 'sub-2');

  // Missing nursing-tracker-v6 with valid non-empty shards self-heals automatically.
  mock.removeItem(MONOLITHIC_TRACKER_KEY);
  const repaired = rebuildMonolithicFromShards(mock);
  assert.equal(repaired, true);
  const healed = JSON.parse(mock.getItem(MONOLITHIC_TRACKER_KEY));
  assert.equal(healed.subjects.length, 1);
  assert.equal(healed.subjects[0].id, 'sub-2');
});
