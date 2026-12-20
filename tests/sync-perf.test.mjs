/**
 * Sync performance guards. The background sync used to parse + hash ~3 MB several times per run (after every edit,
 * every 45 s poll and every return to the app), which froze the screen on phones. These tests pin the cheap paths.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { loadTs, closeLoader } from './_load.mjs';

after(closeLoader);
const store = new Map();
globalThis.localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: k => { store.delete(k); }, key: i => [...store.keys()][i], get length() { return store.size; }, clear() { store.clear(); },
};
const { deepEqual, stableStringify } = await loadTs('src/platform/cloud/merge3.ts');
const S = await loadTs('src/platform/cloud/sections.ts');

// deterministic PRNG so a failure is reproducible
let seed = 20261219;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const pick = arr => arr[Math.floor(rnd() * arr.length)];
function gen(depth = 0) {
  const t = depth > 3 ? pick(['n', 's', 'b', 'z', 'u']) : pick(['n', 's', 'b', 'z', 'u', 'a', 'o', 'a', 'o']);
  switch (t) {
    case 'n': return pick([0, 1, -1, 2.5, 1e21, NaN, Infinity, -0]);
    case 's': return pick(['', 'a', 'b', 'null', '1']);
    case 'b': return rnd() < 0.5;
    case 'z': return null;
    case 'u': return undefined;
    case 'a': return Array.from({ length: Math.floor(rnd() * 4) }, () => gen(depth + 1));
    default: { const o = {}; const n = Math.floor(rnd() * 4); for (let i = 0; i < n; i++) o[pick(['a', 'b', 'c', 'd', 'id'])] = gen(depth + 1); return o; }
  }
}
const oldDeepEqual = (a, b) => (a === b ? true : a === undefined || b === undefined ? false : stableStringify(a) === stableStringify(b));
const shuffleKeys = v => (Array.isArray(v) ? v.map(shuffleKeys) : v && typeof v === 'object'
  ? Object.fromEntries(Object.entries(v).sort(() => rnd() - 0.5).map(([k, x]) => [k, shuffleKeys(x)])) : v);
const clone = v => (Array.isArray(v) ? v.map(clone) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clone(x)])) : v);

test('the allocation-free deepEqual agrees with the old string-compare version on 40,000 random pairs', () => {
  let equalPairs = 0;
  for (let i = 0; i < 40_000; i++) {
    const a = gen();
    // half the pairs are deliberate near-misses or key-order shuffles of the same value
    const b = i % 3 === 0 ? shuffleKeys(clone(a)) : i % 3 === 1 ? gen() : (() => { const c = clone(a); return Array.isArray(c) && c.length ? (c[0] = gen(), c) : c; })();
    const expected = oldDeepEqual(a, b);
    if (expected) equalPairs++;
    assert.equal(deepEqual(a, b), expected, `mismatch for ${stableStringify(a)} vs ${stableStringify(b)}`);
  }
  assert.ok(equalPairs > 1000, 'the fuzz must exercise plenty of equal pairs too');
});

test('deepEqual keeps JSON semantics: key order is ignored, undefined ≡ null, ids matter', () => {
  assert.equal(deepEqual({ a: 1, b: [1, 2] }, { b: [1, 2], a: 1 }), true);
  assert.equal(deepEqual({ a: undefined }, { a: null }), true);
  assert.equal(deepEqual({ a: 1 }, { a: 1, b: 1 }), false);
  assert.equal(deepEqual([{ id: 'x' }], [{ id: 'y' }]), false);
  assert.equal(deepEqual(undefined, null), false);
  assert.equal(deepEqual(new Date(5), new Date(5)), true);
});

test('a stored section is hashed once; unchanged text is never parsed again, changed text is', () => {
  const def = S.SYNC_SECTIONS.find(d => d.type === 'json');
  store.clear();
  assert.equal(S.localFingerprint(def), undefined, 'missing section');
  localStorage.setItem(def.key, JSON.stringify({ a: [1, 2, 3] }));
  const first = S.localFingerprint(def);
  assert.equal(first, S.fingerprint({ a: [1, 2, 3] }), 'same value the engine stores in its meta');

  const realParse = JSON.parse; let parses = 0;
  JSON.parse = (...args) => { parses++; return realParse(...args); };
  try {
    for (let i = 0; i < 50; i++) assert.equal(S.localFingerprint(def), first);
    assert.equal(parses, 0, '50 pending-checks of unchanged data parse nothing');
    localStorage.setItem(def.key, JSON.stringify({ a: [1, 2, 3, 4] }));
    assert.notEqual(S.localFingerprint(def), first);
    assert.equal(parses, 1, 'a changed section is parsed exactly once');
    localStorage.setItem(def.key, '{not json');
    assert.equal(S.localFingerprint(def), undefined, 'unreadable → treated like missing, never like "deleted"');
  } finally { JSON.parse = realParse; }
});

test('the pending-change check on a ~2.5 MB account is far cheaper than parsing + hashing it', () => {
  store.clear();
  const subjects = Array.from({ length: 14 }, (_, s) => ({ id: 's' + s, units: Array.from({ length: 9 }, (_, u) => ({ id: `u${s}${u}`, topics: Array.from({ length: 14 }, (_, t) => ({ id: `t${s}${u}${t}`, notes: 'lorem ipsum dolor sit amet '.repeat(40), timeSpent: t })) })) }));
  const def = S.SYNC_SECTIONS.find(d => d.key === 'nursing-tracker-v6');
  localStorage.setItem(def.key, JSON.stringify({ subjects, lastUpdated: 'x' }));
  const cold0 = performance.now(); S.localFingerprint(def); const cold = performance.now() - cold0;
  let warm = Infinity;
  for (let i = 0; i < 5; i++) { const t0 = performance.now(); S.localFingerprint(def); warm = Math.min(warm, performance.now() - t0); }
  assert.ok(warm < cold / 5, `warm ${warm.toFixed(2)} ms should be far below cold ${cold.toFixed(2)} ms`);
  assert.ok(warm < 15, `warm pending-check must stay under 15 ms (was ${warm.toFixed(2)} ms)`);
});
