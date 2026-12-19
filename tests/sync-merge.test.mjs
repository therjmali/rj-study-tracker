/**
 * Sync merge — scenario + randomized two-device simulation.
 *
 * A fake Supabase (same rules as supabase/schema.sql: base-version check, 409-style conflict, per-section hash,
 * incremental pull) and devices that run the SAME decision function as the app (mergeSections). The invariant that
 * matters to a student: NOTHING recorded on a device is ever lost, whatever mix of offline days, second devices and
 * retries happens — and every device converges to the same data.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { loadTs, closeLoader } from './_load.mjs';

after(closeLoader);
const M = await loadTs('src/platform/cloud/mergeSections.ts');
const { stableStringify, deepEqual } = await loadTs('src/platform/cloud/merge3.ts');
const clone = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const hash = v => stableStringify(v);

/* ── fake server ── */
function makeServer() { return { version: 0, sections: {} }; }
const hashes = srv => Object.fromEntries(Object.entries(srv.sections).map(([k, s]) => [k, { hash: s.hash }]));
function pull(srv, have) {
  const data = {}, changed = [];
  for (const [k, s] of Object.entries(srv.sections)) if (!have || have[k] !== s.hash) { data[k] = clone(s.value); changed.push(k); }
  const gone = have ? Object.keys(have).filter(k => !(k in srv.sections)) : [];
  return { version: srv.version, data, changedKeys: have ? [...changed, ...gone] : [], sections: hashes(srv) };
}
function push(srv, { baseVersion, sections, deletions }) {
  if (baseVersion !== srv.version) return { conflict: true, ...pull(srv, null) };
  const applied = [];
  for (const [k, { value }] of Object.entries(sections)) {
    const h = hash(value);
    if (srv.sections[k]?.hash === h) continue;
    srv.sections[k] = { value: clone(value), hash: h }; applied.push(k);
  }
  for (const k of deletions) if (srv.sections[k]) { delete srv.sections[k]; applied.push('-' + k); }
  if (!applied.length) return { version: srv.version, sections: hashes(srv), applied: [] };
  srv.version++;
  return { version: srv.version, sections: hashes(srv), applied };
}

/* ── a device: same flow as performSync ── */
const TRACKER = 'nursing-tracker-v6', SESS = 'nursing-dbsessions-v1', PREFS = 'nursing-settings-v2';
const isPref = k => k === PREFS;
function makeDevice(name) {
  return { name, local: {}, base: {}, meta: { version: 0, serverHashes: {}, userId: null, lastSyncAt: null }, offline: false, unreadable: new Set() };
}
function sync(dev, srv) {
  if (dev.offline) return { offline: true };
  const have = Object.keys(dev.meta.serverHashes).length ? { ...dev.meta.serverHashes } : null;
  const doc = pull(srv, have);
  const remote = { ...clone(dev.base), ...doc.data };
  for (const k of doc.changedKeys) if (!(k in doc.data)) delete remote[k];
  const local = clone(dev.local);
  const firstContact = !dev.meta.userId || !dev.meta.lastSyncAt;
  const decision = Object.keys(remote).length === 0 ? 'device' : 'merge';
  const opts = { base: dev.base, local, remote, preferRemote: k => firstContact && decision === 'merge' && isPref(k), unreadable: dev.unreadable };
  let merged = decision === 'device' ? { ...local } : M.mergeSections(opts).merged;
  const plan = (m, r) => {
    const sections = {};
    for (const [k, v] of Object.entries(m)) if (decision === 'device' || r[k] === undefined || hash(v) !== hash(r[k])) sections[k] = { value: v };
    return { sections, deletions: Object.keys(r).filter(k => m[k] === undefined) };
  };
  let { sections, deletions } = plan(merged, remote);
  let version = doc.version, res;
  for (let attempt = 0; attempt < 4; attempt++) {
    res = push(srv, { baseVersion: version, sections, deletions });
    if (!res.conflict) break;
    version = res.version;
    merged = M.mergeSections({ ...opts, remote: res.data }).merged;
    ({ sections, deletions } = plan(merged, res.data));
  }
  assert.ok(!res.conflict, 'sync must settle within 4 attempts');
  dev.local = clone(merged); dev.base = clone(merged);
  dev.meta = { version: res.version, serverHashes: Object.fromEntries(Object.entries(res.sections).map(([k, v]) => [k, v.hash])), userId: 'u1', lastSyncAt: 'x' };
  return { ok: true };
}

/* ── data builders ── */
const doc0 = () => ({
  subjects: [{ id: 's1', name: 'MSN', units: [{ id: 'u1', name: 'Immune', timeSpent: 0, timeEntries: [], subTopics: [
    { id: 't1', name: 'A', completed: false, timeSpent: 0, timeEntries: [] }, { id: 't2', name: 'B', completed: false, timeSpent: 0, timeEntries: [] }] }] }],
  dailyLogs: [], lastUpdated: '2026-12-01T00:00:00.000Z',
});
const topicOf = (d, id = 't1') => d.local[TRACKER].subjects[0].units[0].subTopics.find(t => t.id === id);
const addEntry = (dev, tid, date, minutes, extra = {}) => {
  const t = topicOf(dev, tid); t.timeEntries.push({ date, minutes, status: 'in_process', ...extra }); t.timeSpent += minutes;
  dev.local[TRACKER].lastUpdated = new Date(Date.now() + Math.random() * 1e6).toISOString();
};
const addSession = (dev, id, date = '2026-12-04', minutes = 30) => { (dev.local[SESS] ||= []).push({ id, date, minutes, type: 'Other', description: '[MCQ] x' }); };
const entriesKey = t => t.timeEntries.map(e => `${e.date}|${e.minutes}|${e.time || ''}`).sort();

const key = (tid, d, m, tm) => `${tid}|${d}|${m}|${tm}`;
function seeded(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }

/* ═══════════════════════ scenarios ═══════════════════════ */

test('THE REPORTED CASE: 3 Dec synced, 2 days offline (time, sessions, mood), internet returns → nothing is lost', () => {
  const srv = makeServer(), dev = makeDevice('phone');
  dev.local[TRACKER] = doc0(); dev.local[SESS] = []; dev.local[PREFS] = { theme: 'light' };
  addEntry(dev, 't1', '2026-12-03', 180); addSession(dev, 'a1', '2026-12-03', 60);
  sync(dev, srv);                                              // 3 Dec: uploaded
  dev.offline = true;                                          // internet gone for 2 days
  addEntry(dev, 't1', '2026-12-04', 45, { time: '09:00' }); addEntry(dev, 't2', '2026-12-05', 30);
  addEntry(dev, 't1', '2026-12-05', 30); addEntry(dev, 't1', '2026-12-05', 30);           // two identical entries
  addSession(dev, 'b1', '2026-12-04', 25); addSession(dev, 'b2', '2026-12-05', 40);
  dev.local[TRACKER].dailyLogs.push({ date: '2026-12-05', mood: 'Happy', notes: 'good day', hoursStudied: 1.2 });
  dev.local[PREFS].theme = 'dark';
  assert.equal(sync(dev, srv).offline, true);
  dev.offline = false;                                         // back online → app opens → sync
  sync(dev, srv);
  const cloud = pull(srv, null).data;
  assert.deepEqual(entriesKey(cloud[TRACKER].subjects[0].units[0].subTopics[0]), ['2026-12-03|180|', '2026-12-04|45|09:00', '2026-12-05|30|', '2026-12-05|30|']);
  assert.equal(cloud[TRACKER].subjects[0].units[0].subTopics[0].timeSpent, 285);
  assert.deepEqual(cloud[SESS].map(s => s.id).sort(), ['a1', 'b1', 'b2']);
  assert.equal(cloud[TRACKER].dailyLogs[0].mood, 'Happy');
  assert.equal(cloud[PREFS].theme, 'dark');
  assert.deepEqual(dev.local, cloud, 'device and cloud are identical');
});

test('offline phone + tablet edited the same topic meanwhile: both days of work survive, totals add up', () => {
  const srv = makeServer(), phone = makeDevice('phone'), tab = makeDevice('tablet');
  phone.local[TRACKER] = doc0(); phone.local[SESS] = []; phone.local[PREFS] = { theme: 'light' };
  sync(phone, srv); tab.local = {}; sync(tab, srv);
  phone.offline = true;
  addEntry(phone, 't1', '2026-12-05', 30); addEntry(phone, 't1', '2026-12-04', 20); addSession(phone, 'p1');
  addEntry(tab, 't1', '2026-12-05', 20); addEntry(tab, 't1', '2026-12-05', 30); addSession(tab, 'tb1');   // same date, same minutes as phone's
  sync(tab, srv);
  phone.offline = false; sync(phone, srv); sync(tab, srv);
  const t = topicOf(phone);
  assert.deepEqual(entriesKey(t), ['2026-12-04|20|', '2026-12-05|20|', '2026-12-05|30|', '2026-12-05|30|']);   // 30 added by BOTH is two entries
  assert.equal(t.timeSpent, 100);
  assert.deepEqual(phone.local[SESS].map(s => s.id).sort(), ['p1', 'tb1']);
  assert.deepEqual(phone.local, tab.local);
});

test('device whose sync bookkeeping was lost (no common ancestor) still keeps every local record', () => {
  const srv = makeServer(), dev = makeDevice('phone');
  dev.local[TRACKER] = doc0(); dev.local[SESS] = []; dev.local[PREFS] = { theme: 'light' };
  addEntry(dev, 't1', '2026-12-03', 60); sync(dev, srv);
  dev.base = {}; dev.meta.serverHashes = {};                    // IndexedDB was cleared
  addEntry(dev, 't1', '2026-12-05', 40); addSession(dev, 'n1'); topicOf(dev).completed = true;
  sync(dev, srv);
  const t = topicOf(dev);
  assert.deepEqual(entriesKey(t), ['2026-12-03|60|', '2026-12-05|40|']);
  assert.equal(t.completed, true, 'local edit wins over the stale cloud copy');
  assert.deepEqual(dev.local[SESS].map(s => s.id), ['n1']);
});

test('signed back in on a device with real data: study data keeps THIS device, settings follow the account', () => {
  const srv = makeServer(), other = makeDevice('tablet');
  other.local[TRACKER] = doc0(); other.local[SESS] = []; other.local[PREFS] = { theme: 'dark', goal: 5 };
  addEntry(other, 't1', '2026-12-01', 50); sync(other, srv);
  const phone = makeDevice('phone');                            // fresh bookkeeping (signed out → in)
  phone.local[TRACKER] = clone(other.local[TRACKER]); phone.local[SESS] = []; phone.local[PREFS] = { theme: 'light', goal: 2 };
  topicOf(phone).timeEntries = []; topicOf(phone).timeSpent = 0;       // the phone has NOT got the 50m but has newer offline work:
  addEntry(phone, 't2', '2026-12-05', 35); topicOf(phone, 't1').completed = true; addSession(phone, 'ph1');
  sync(phone, srv);
  assert.equal(phone.local[PREFS].theme, 'dark', 'settings: the account wins');
  assert.equal(topicOf(phone, 't2').timeEntries.length, 1, 'offline work kept');
  assert.equal(topicOf(phone, 't1').completed, true, 'local study edit wins');
  assert.equal(topicOf(phone, 't1').timeEntries.length, 1, 'cloud time kept too');
  assert.deepEqual(phone.local[SESS].map(s => s.id), ['ph1']);
});

test('a section deleted in the cloud but edited here is kept; deleted here and untouched there is deleted', () => {
  const r = M.mergeSections({ base: { a: { x: 1 }, b: { y: 1 } }, local: { a: { x: 2 } }, remote: { b: { y: 1 } } });
  assert.deepEqual(r.merged, { a: { x: 2 } });
  const edited = M.mergeSections({ base: { a: { x: 1 } }, local: {}, remote: { a: { x: 9 } } });
  assert.deepEqual(edited.merged, { a: { x: 9 } });
});

test('an unreadable local section never deletes the cloud copy', () => {
  const r = M.mergeSections({ base: { a: { x: 1 } }, local: {}, remote: { a: { x: 1 } }, unreadable: new Set(['a']) });
  assert.deepEqual(r.merged, { a: { x: 1 } });
});

test('core study sections (nursing-tracker-v6 & sessions) are NEVER silently wiped by a missing, blank, or undecoded copy', () => {
  const real = doc0();
  const sess = [{ id: 's1', date: '2026-12-03', minutes: 45, type: 'Other', description: 'Study' }];
  // Missing in remote even when base == local → local survives!
  const r1 = M.mergeSections({ base: { [TRACKER]: real, [SESS]: sess }, local: { [TRACKER]: real, [SESS]: sess }, remote: {} });
  assert.equal(r1.merged[TRACKER].subjects.length, 1);
  assert.equal(r1.merged[SESS].length, 1);
  assert.ok(r1.conflicts.length >= 2);
  // Missing in local even when base == remote → remote survives!
  const r2 = M.mergeSections({ base: { [TRACKER]: real, [SESS]: sess }, local: {}, remote: { [TRACKER]: real, [SESS]: sess } });
  assert.equal(r2.merged[TRACKER].subjects.length, 1);
  assert.equal(r2.merged[SESS].length, 1);
  // Blank startup default on remote cannot wipe populated local tracker.
  const blank = { subjects: [], dailyLogs: [], folders: [] };
  const r3 = M.mergeSections({ base: { [TRACKER]: real }, local: { [TRACKER]: real }, remote: { [TRACKER]: blank } });
  assert.equal(r3.merged[TRACKER].subjects.length, 1);
  // Undecoded gzip envelope (from an older client) cannot wipe populated local tracker.
  const r4 = M.mergeSections({ base: { [TRACKER]: real }, local: { [TRACKER]: real }, remote: { [TRACKER]: { __rjCodec: 'gzip-b64-v1', sha: 'x', data: 'abc' } } });
  assert.equal(r4.merged[TRACKER].subjects.length, 1);
});

test('records deleted on one device (untouched elsewhere) are deleted everywhere, and stay deleted', () => {
  const srv = makeServer(), a = makeDevice('a'), b = makeDevice('b');
  a.local[TRACKER] = doc0(); a.local[SESS] = []; a.local[PREFS] = {};
  addSession(a, 'x1'); addSession(a, 'x2'); sync(a, srv); sync(b, srv);
  a.local[SESS] = a.local[SESS].filter(s => s.id !== 'x1'); sync(a, srv); sync(b, srv); sync(a, srv);
  assert.deepEqual(a.local[SESS].map(s => s.id), ['x2']); assert.deepEqual(b.local[SESS].map(s => s.id), ['x2']);
});

/* ═══════════════════════ randomized two-device fuzz ═══════════════════════ */

function fuzz(seed) {
  const log = process.env.SEED ? (...a) => console.log(...a) : () => {};
  const rnd = seeded(seed), pick = a => a[Math.floor(rnd() * a.length)];
  const srv = makeServer(), devs = [makeDevice('A'), makeDevice('B')];
  devs[0].local[TRACKER] = doc0(); devs[0].local[SESS] = []; devs[0].local[PREFS] = { theme: 'light' };
  sync(devs[0], srv); sync(devs[1], srv);
  const sessions = new Set(), entries = new Map();          // what MUST exist at the end
  let n = 0;
  for (let step = 0; step < 40; step++) {
    const dev = pick(devs), r = rnd();
    log(`#${step} ${dev.name}${dev.offline ? '(off)' : ''} r=${r.toFixed(2)}`);
    if (r < 0.2) dev.offline = !dev.offline;
    else if (r < 0.45) { const tid = pick(['t1', 't2']), d = pick(['2026-12-03', '2026-12-04', '2026-12-05']), m = pick([10, 30, 30, 45]), tm = `T${++n}`; addEntry(dev, tid, d, m, { time: tm }); entries.set(key(tid, d, m, tm), 1); }   // real entries carry their start time
    else if (r < 0.6) { const id = `s${++n}`; addSession(dev, id); sessions.add(id); }
    else if (r < 0.68) { const list = dev.local[SESS]; if (list?.length) { const s = pick(list); dev.local[SESS] = list.filter(x => x.id !== s.id); sessions.delete(s.id); } }
    else if (r < 0.76) { const tid = pick(['t1', 't2']), t = topicOf(dev, tid); if (t.timeEntries.length) { const i = Math.floor(rnd() * t.timeEntries.length), e = t.timeEntries.splice(i, 1)[0]; t.timeSpent -= e.minutes; entries.set(key(tid, e.date, e.minutes, e.time), 0); } }
    else if (r < 0.84) { const d = pick(['2026-12-03', '2026-12-04']), logs = dev.local[TRACKER].dailyLogs; const l = logs.find(x => x.date === d); const mood = pick(['Happy', 'Tired', 'Okay']); if (l) l.mood = mood; else logs.push({ date: d, mood, notes: '', hoursStudied: 0 }); }
    else if (r < 0.9) { const t = topicOf(dev, pick(['t1', 't2'])); t.completed = !t.completed; }
    else { log('   sync', dev.name); sync(dev, srv); }
    if (process.env.SEED) log('   ', dev.name, 't2 entries', JSON.stringify(topicOf(dev,'t2').timeEntries.map(e=>e.date.slice(5)+':'+e.minutes)), 'srv', JSON.stringify((srv.sections[TRACKER]?.value.subjects[0].units[0].subTopics[1].timeEntries||[]).map(e=>e.date.slice(5)+':'+e.minutes)));
  }
  for (const d of devs) d.offline = false;
  for (let i = 0; i < 3; i++) for (const d of devs) sync(d, srv);
  return { devs, srv, sessions, entries };
}

test('fuzz: 400 random two-device histories — no record lost, no deleted record back, devices converge, totals match entries', () => {
  for (let seed = process.env.SEED ? +process.env.SEED : 1; seed <= (process.env.SEED ? +process.env.SEED : +(process.env.FUZZ || 400)); seed++) {
    const { devs, srv, sessions, entries } = fuzz(seed);
    const [a, b] = devs, cloud = pull(srv, null).data;
    const why = `seed ${seed}`;
    assert.ok(deepEqual(a.local, b.local), `${why}: devices differ`);
    assert.ok(deepEqual(a.local, cloud), `${why}: device differs from cloud`);
    assert.deepEqual((a.local[SESS] || []).map(s => s.id).sort(), [...sessions].sort(), `${why}: sessions`);
    for (const tid of ['t1', 't2']) {
      const t = topicOf(a, tid);
      const got = new Map(); for (const e of t.timeEntries) { const k = key(tid, e.date, e.minutes, e.time); got.set(k, (got.get(k) || 0) + 1); }
      for (const [k, want] of entries) if (k.startsWith(tid + '|')) assert.equal(got.get(k) || 0, want, `${why}: entries ${k}`);
      for (const k of got.keys()) assert.ok(entries.has(k), `${why}: unexpected entry ${k}`);
      assert.equal(t.timeSpent, t.timeEntries.reduce((s, e) => s + e.minutes, 0), `${why}: ${tid} total vs entries`);
    }
  }
});
