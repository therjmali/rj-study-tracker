/**
 * LIVE REFRESH — cloud data arrives while the app is open.
 *
 * The real sync engine + the real storage hook, against a fake cloud. The screen must take the new data in place
 * (no reload, no write-back, no upload echo), and an edit typed in the very instant the merge lands must be merged
 * back in and uploaded rather than dropped.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const cloud = vi.hoisted(() => ({
  version: 0, offline: false, interleave: null as null | (() => void),
  sections: {} as Record<string, { value: any; hash: string; updatedAt: string }>,
  safety: [] as any[], duringSafety: null as null | (() => void),
}));

vi.mock('../../src/platform/cloud/remote', async () => {
  const { CloudError } = await import('../../src/platform/cloud/http');
  const h = (v: unknown) => { const s = JSON.stringify(v); let x = 5381; for (let i = 0; i < s.length; i++) x = ((x * 33) ^ s.charCodeAt(i)) >>> 0; return x.toString(16); };
  const metas = () => Object.fromEntries(Object.entries(cloud.sections).map(([k, s]) => [k, { hash: s.hash, updatedAt: s.updatedAt }]));
  const doc = (have: Record<string, string> | null) => {
    const data: Record<string, unknown> = {}, changed: string[] = [];
    for (const [k, s] of Object.entries(cloud.sections)) if (!have || have[k] !== s.hash) { data[k] = JSON.parse(JSON.stringify(s.value)); changed.push(k); }
    const gone = have ? Object.keys(have).filter(k => !(k in cloud.sections)) : [];
    return { version: cloud.version, updatedAt: new Date().toISOString(), sections: metas(), data, changedKeys: have ? [...changed, ...gone] : [] };
  };
  const guard = () => { if (cloud.offline) throw new CloudError('You are offline.', 'offline', 0); };
  return {
    pullDoc: async (have: string) => {
      guard();
      const parsed: Record<string, string> = {};
      for (const part of have.split(',')) { const i = part.lastIndexOf(':'); if (i > 0) parsed[part.slice(0, i)] = part.slice(i + 1); }
      const out = doc(Object.keys(parsed).length ? parsed : null);
      if (cloud.interleave) { const f = cloud.interleave; cloud.interleave = null; f(); }   // another device pushes right after our pull
      return out;
    },
    pushDoc: async (body: any) => {
      guard();
      if (body.baseVersion !== cloud.version) throw new CloudError('Another device saved changes first. Merging…', 'version_conflict', 409, doc(null) as any);
      const applied: string[] = [];
      for (const [k, s] of Object.entries<any>(body.sections)) { const hh = h(s.value); if (cloud.sections[k]?.hash !== hh) { cloud.sections[k] = { value: JSON.parse(JSON.stringify(s.value)), hash: hh, updatedAt: s.updatedAt }; applied.push(k); } }
      for (const k of body.deletions as string[]) if (cloud.sections[k]) { delete cloud.sections[k]; applied.push('-' + k); }
      if (applied.length) cloud.version++;
      return { version: cloud.version, updatedAt: new Date().toISOString(), sections: metas(), applied };
    },
    listRevisions: async () => [], restoreRevisionRemote: async () => doc(null), wipeRemote: async () => {},
    getServerLimits: () => ({ maxSectionBytes: 4 * 1024 * 1024, maxAccountBytes: 12 * 1024 * 1024, maxSections: 40, supportsChunks: false }),
    updateServerLimits: (raw: any) => raw,
    resetServerLimits: () => {},
    __h: h,
  };
});
vi.mock('../../src/platform/cloud/session', async (orig) => ({
  ...(await orig<any>()),
  getSession: () => ({ user: { id: 'user-1', email: 'rana@example.com' }, endpoint: 'https://fake.supabase.co', accessToken: 't', refreshToken: 'r', expiresAt: Date.now() + 3_600_000 }),
}));
vi.mock('../../src/platform/cloud/config', async (orig) => ({
  ...(await orig<any>()), isCloudConfigured: () => true, getCloudEndpoint: () => 'https://fake.supabase.co',
}));
vi.mock('../../src/platform/cloud/migrate', async (orig) => ({
  ...(await orig<any>()),
  saveSafetyCopy: async (_u: string, reason: string, sections: Record<string, unknown>) => { cloud.safety.push({ reason, sections }); cloud.duringSafety?.(); },
}));

import { syncNow, getSyncState } from '../../src/platform/cloud/syncEngine';
import { clearBase, clearMeta } from '../../src/platform/cloud/sections';
import { onLocalChange } from '../../src/platform/cloud/changeBus';
import { useLocalStorage } from '../../src/hooks/useLocalStorage';
import { renderHook, act } from '@testing-library/react';

const REM = 'nursing-reminders-v1';
const read = (k: string) => JSON.parse(localStorage.getItem(k) || 'null');
const write = (k: string, v: unknown) => localStorage.setItem(k, JSON.stringify(v));
const rem = (id: string) => ({ id, time: '08:00', label: id, enabled: true });
const ids = (list: Array<{ id: string }>) => list.map(r => r.id).sort();
const ok = (r: { ok: boolean; error?: string; reason?: string }) => expect(r.error ?? 'ok', `sync of reason ${r.reason}`).toBe('ok');

beforeEach(() => { clearBase(); clearMeta(); localStorage.clear(); cloud.version = 0; cloud.offline = false; cloud.interleave = null; cloud.duringSafety = null; cloud.sections = {}; cloud.safety.length = 0; });

describe('live refresh (no reload)', () => {
  it('cloud data merged while the app is open appears on screen in place, with no write-back and no upload echo', async () => {
    write(REM, [rem('r1')]);
    const hook = renderHook(() => useLocalStorage<Array<ReturnType<typeof rem>>>(REM, []));
    ok(await syncNow('boot'));
    expect(ids(hook.result.current[0])).toEqual(['r1']);

    // the tablet adds a reminder in the cloud
    cloud.sections[REM] = { value: [rem('r1'), rem('r2')], hash: 'tablet', updatedAt: new Date().toISOString() }; cloud.version++;
    const echoes = vi.fn(); const off = onLocalChange(echoes);
    const applied = vi.fn(); window.addEventListener('rj:cloud-data-applied', applied);

    await act(async () => { ok(await syncNow('online')); });

    expect(ids(hook.result.current[0])).toEqual(['r1', 'r2']);          // the open screen shows it — nothing reloaded
    expect(ids(read(REM))).toEqual(['r1', 'r2']);
    expect(applied).toHaveBeenCalledTimes(1);
    expect(getSyncState().appliedKeys).toContain(REM);
    await act(async () => { await new Promise(r => setTimeout(r, 60)); });  // let any debounced save fire
    expect(echoes, 'swapping cloud data in is not a user edit: nothing is re-saved or re-uploaded').not.toHaveBeenCalled();
    off(); window.removeEventListener('rj:cloud-data-applied', applied);
  });

  it('an edit typed in the very instant the merge lands is merged back in and uploaded, never dropped', async () => {
    write(REM, [rem('r1')]);
    ok(await syncNow('boot'));
    // this device has unsynced work, and the tablet changed the same section: the merge will rewrite it
    write(REM, [rem('r1'), rem('local')]);
    cloud.sections[REM] = { value: [rem('r1'), rem('remote')], hash: 'tablet', updatedAt: new Date().toISOString() }; cloud.version++;
    const hook = renderHook(() => useLocalStorage<Array<ReturnType<typeof rem>>>(REM, []));
    expect(ids(hook.result.current[0])).toEqual(['local', 'r1']);

    // …and while the safety copy is being written (after the last save-flush, before the data lands) she types one more
    cloud.duringSafety = () => { act(() => { hook.result.current[1](prev => [...prev, rem('typed')]); }); };
    await act(async () => { ok(await syncNow('online')); });
    cloud.duringSafety = null;

    expect(ids(hook.result.current[0]), 'the screen has the merge AND the last keystroke').toEqual(['local', 'r1', 'remote', 'typed']);
    expect(ids(read(REM))).toEqual(['local', 'r1', 'remote', 'typed']);

    await act(async () => { ok(await syncNow('settle')); });            // the follow-up upload
    expect(ids(cloud.sections[REM].value)).toEqual(['local', 'r1', 'remote', 'typed']);
  });

  it('same, when the edit had already rendered but was still waiting in the save delay (not on disk)', async () => {
    write(REM, [rem('r1')]);
    ok(await syncNow('boot'));
    write(REM, [rem('r1'), rem('local')]);
    cloud.sections[REM] = { value: [rem('r1'), rem('remote')], hash: 'tablet', updatedAt: new Date().toISOString() }; cloud.version++;
    const hook = renderHook(() => useLocalStorage<Array<ReturnType<typeof rem>>>(REM, []));

    // no surrounding act(): the edit renders immediately, exactly like a tap in the real app
    cloud.duringSafety = () => { act(() => { hook.result.current[1](prev => [...prev, rem('typed')]); }); };
    ok(await syncNow('online'));
    cloud.duringSafety = null;
    await act(async () => { await new Promise(r => setTimeout(r, 30)); });

    expect(ids(hook.result.current[0])).toEqual(['local', 'r1', 'remote', 'typed']);
    expect(ids(read(REM))).toEqual(['local', 'r1', 'remote', 'typed']);
    ok(await syncNow('settle'));
    expect(ids(cloud.sections[REM].value)).toEqual(['local', 'r1', 'remote', 'typed']);
  });

  it('an idle background sync (nothing new in the cloud, nothing edited here) does almost no work', async () => {
    const bigTracker = { subjects: Array.from({ length: 30 }, (_, i) => ({ id: 's' + i, name: 'Subject ' + i, notes: 'lorem ipsum '.repeat(400) })), lastUpdated: 'x' };
    write('nursing-tracker-v6', bigTracker);
    write(REM, [rem('r1')]);
    ok(await syncNow('boot'));                                   // first sync uploads everything
    ok(await syncNow('poll'));                                   // warm-up: the remembered fingerprints are now filled in
    const versionBefore = cloud.version;

    const realParse = JSON.parse; let bigParses = 0;
    JSON.parse = ((text: string, ...rest: any[]) => { if (typeof text === 'string' && text.length > 20_000) bigParses++; return (realParse as any)(text, ...rest); }) as typeof JSON.parse;
    const realSet = Storage.prototype.setItem; const writes: string[] = [];
    Storage.prototype.setItem = function (k: string, v: string) { writes.push(k); return realSet.call(this, k, v); };
    const applied = vi.fn(); window.addEventListener('rj:cloud-data-applied', applied);
    try {
      const result = await syncNow('poll');
      expect(result.ok).toBe(true);
      expect(result.pushed).toEqual([]);
      expect(result.pulled).toEqual([]);
    } finally { JSON.parse = realParse; Storage.prototype.setItem = realSet; window.removeEventListener('rj:cloud-data-applied', applied); }

    expect(bigParses, 'the big sections are not parsed again when nothing changed').toBe(0);
    expect(writes.filter(k => k === 'nursing-tracker-v6' || k === REM), 'no study data is rewritten').toEqual([]);
    expect(cloud.version, 'nothing uploaded').toBe(versionBefore);
    expect(applied).not.toHaveBeenCalled();
    expect(getSyncState().phase).toBe('synced');
  });

  it('a real change is still picked up after idle syncs (the fast path never hides new work)', async () => {
    write(REM, [rem('r1')]);
    ok(await syncNow('boot'));
    ok(await syncNow('poll'));
    write(REM, [rem('r1'), rem('r2')]);                          // an edit on this device
    ok(await syncNow('poll'));
    expect(ids(cloud.sections[REM].value)).toEqual(['r1', 'r2']);
    cloud.sections[REM] = { value: [rem('r1'), rem('r2'), rem('r3')], hash: 'tablet', updatedAt: new Date().toISOString() }; cloud.version++;
    ok(await syncNow('poll'));                                   // …and a change from another device
    expect(ids(read(REM))).toEqual(['r1', 'r2', 'r3']);
  });
});
