/**
 * The REAL sync engine (pull → merge → push → apply) against a fake cloud that follows supabase/schema.sql
 * (base-version check, per-section hash, incremental pull). Only the network edge is faked.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const cloud = vi.hoisted(() => ({
  version: 0, offline: false, interleave: null as null | (() => void),
  sections: {} as Record<string, { value: any; hash: string; updatedAt: string }>,
  safety: [] as any[],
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
  saveSafetyCopy: async (_u: string, reason: string, sections: Record<string, unknown>) => { cloud.safety.push({ reason, sections }); },
}));

import { syncNow, getLocalPendingKeys } from '../../src/platform/cloud/syncEngine';
import { SYNC_SECTIONS, clearBase, clearMeta } from '../../src/platform/cloud/sections';
import { registerFlusher } from '../../src/platform/cloud/changeBus';

const TRACKER = 'nursing-tracker-v6', SESS = 'nursing-dbsessions-v1', SETTINGS = 'nursing-settings-v2';
const read = (k: string) => JSON.parse(localStorage.getItem(k) || 'null');
const write = (k: string, v: unknown) => localStorage.setItem(k, JSON.stringify(v));
const tracker0 = () => ({ subjects: [{ id: 's1', name: 'MSN', units: [{ id: 'u1', name: 'Immune', timeSpent: 0, timeEntries: [], subTopics: [{ id: 't1', name: 'A', completed: false, timeSpent: 0, timeEntries: [] }] }] }], dailyLogs: [], lastUpdated: '2026-12-01T00:00:00.000Z' });
const addEntry = (st: any, date: string, minutes: number, time: string) => { const t = st.subjects[0].units[0].subTopics[0]; t.timeEntries.push({ date, minutes, time }); t.timeSpent += minutes; return st; };
const ok = (r: { ok: boolean; error?: string; reason?: string }) => expect(r.error ?? 'ok', `sync of reason ${r.reason}`).toBe('ok');
const cloudTopic = () => cloud.sections[TRACKER].value.subjects[0].units[0].subTopics[0];

beforeEach(() => { clearBase(); clearMeta(); localStorage.clear(); cloud.version = 0; cloud.offline = false; cloud.interleave = null; cloud.sections = {}; cloud.safety.length = 0; });

describe('real sync engine', () => {
  it('YOUR CASE: synced on 3 Dec, two offline days of work, internet returns → everything reaches the cloud, nothing is lost', async () => {
    write(TRACKER, addEntry(tracker0(), '2026-12-03', 180, '09:00')); write(SESS, [{ id: 'a1', date: '2026-12-03', minutes: 60, type: 'Other', description: '[MCQ] x' }]); write(SETTINGS, { theme: 'light' });
    ok(await syncNow('boot'));
    expect(cloudTopic().timeEntries).toHaveLength(1);

    cloud.offline = true;                                           // internet gone for two days
    const st = read(TRACKER);
    addEntry(st, '2026-12-04', 45, '09:00'); addEntry(st, '2026-12-05', 30, '08:00'); addEntry(st, '2026-12-05', 30, '08:00');
    st.dailyLogs.push({ date: '2026-12-05', hoursStudied: 1, topicsCompleted: 0, mood: 'Happy', notes: 'went well', sessions: [] });
    write(TRACKER, st); write(SESS, [...read(SESS), { id: 'b1', date: '2026-12-04', minutes: 25, type: 'Other', description: '[MCQ] y' }, { id: 'b2', date: '2026-12-05', minutes: 40, type: 'Other', description: '[MCQ] z' }]);
    const failed = await syncNow('timer');
    expect(failed.ok).toBe(false);                                  // offline: reported, nothing thrown
    expect(read(SESS)).toHaveLength(3);                             // local data untouched

    cloud.offline = false;                                          // internet is back, app opens
    const applied = vi.fn(); window.addEventListener('rj:cloud-data-applied', applied);
    ok(await syncNow('boot'));
    expect(cloudTopic().timeEntries).toHaveLength(4);
    expect(cloudTopic().timeSpent).toBe(285);
    expect(cloud.sections[SESS].value.map((s: any) => s.id).sort()).toEqual(['a1', 'b1', 'b2']);
    expect(cloud.sections[TRACKER].value.dailyLogs[0].mood).toBe('Happy');
    expect(read(TRACKER).subjects[0].units[0].subTopics[0].timeEntries).toHaveLength(4);   // device still has everything
    expect(read(SESS)).toHaveLength(3);
    expect(applied).not.toHaveBeenCalled();                         // nothing came down, so no reload and no overwrite
    window.removeEventListener('rj:cloud-data-applied', applied);
  });

  it('a second device changed the cloud meanwhile: both devices\' work is merged on this device and pushed back', async () => {
    write(TRACKER, tracker0()); write(SESS, []); write(SETTINGS, { theme: 'light' });
    await syncNow('boot');
    // the other device (tablet) pushes its own work directly to the cloud
    const other = JSON.parse(JSON.stringify(cloud.sections[TRACKER].value)); addEntry(other, '2026-12-05', 20, '20:00');
    cloud.sections[TRACKER] = { value: other, hash: 'tablet1', updatedAt: new Date().toISOString() };
    cloud.sections[SESS] = { value: [{ id: 'tab1', date: '2026-12-05', minutes: 15, type: 'Other', description: '[MCQ] t' }], hash: 'tablet2', updatedAt: new Date().toISOString() }; cloud.version++;
    // this phone, offline, did its own work
    const st = read(TRACKER); addEntry(st, '2026-12-05', 45, '09:00'); write(TRACKER, st);
    write(SESS, [{ id: 'ph1', date: '2026-12-05', minutes: 30, type: 'Other', description: '[MCQ] p' }]);

    const applied = vi.fn(); window.addEventListener('rj:cloud-data-applied', applied);
    ok(await syncNow('online'));
    expect(cloudTopic().timeEntries.map((e: any) => e.time).sort()).toEqual(['09:00', '20:00']);
    expect(cloudTopic().timeSpent).toBe(65);
    expect(cloud.sections[SESS].value.map((s: any) => s.id).sort()).toEqual(['ph1', 'tab1']);
    expect(read(SESS).map((s: any) => s.id).sort()).toEqual(['ph1', 'tab1']);               // the phone got the tablet's session too
    expect(read(TRACKER).subjects[0].units[0].subTopics[0].timeEntries).toHaveLength(2);
    expect(applied).toHaveBeenCalledTimes(1);                                                // new data came down → app refreshes
    expect(cloud.safety.length, 'unsynced work that was about to be rewritten got a safety copy').toBe(1);
    expect(Object.keys(cloud.safety[0].sections).sort()).toEqual([SESS, TRACKER].sort());
    window.removeEventListener('rj:cloud-data-applied', applied);
  });

  it('another device pushes in the middle of our sync (409): the engine merges again and still loses nothing', async () => {
    write(TRACKER, tracker0()); write(SESS, []);
    await syncNow('boot');
    const st = read(TRACKER); addEntry(st, '2026-12-05', 45, '09:00'); write(TRACKER, st);
    cloud.interleave = () => {                                       // lands between our pull and our push
      const other = JSON.parse(JSON.stringify(cloud.sections[TRACKER].value)); addEntry(other, '2026-12-05', 20, '20:00');
      cloud.sections[TRACKER] = { value: other, hash: 'late', updatedAt: new Date().toISOString() }; cloud.version++;
    };
    ok(await syncNow('timer'));
    expect(cloudTopic().timeEntries.map((e: any) => e.time).sort()).toEqual(['09:00', '20:00']);
    expect(cloudTopic().timeSpent).toBe(65);
  });

  it('a corrupted local section never wipes the cloud copy', async () => {
    write(TRACKER, addEntry(tracker0(), '2026-12-03', 60, '09:00')); write(SESS, [{ id: 'a1', date: '2026-12-03', minutes: 30, type: 'Other', description: '[MCQ] x' }]);
    await syncNow('boot');
    localStorage.setItem(SESS, '{not json');                         // interrupted write
    write(TRACKER, addEntry(read(TRACKER), '2026-12-04', 30, '10:00'));
    ok(await syncNow('timer'));
    expect(cloud.sections[SESS].value.map((s: any) => s.id)).toEqual(['a1']);   // still there
    expect(cloudTopic().timeEntries).toHaveLength(2);                           // the rest synced normally
  });

  it('an edit still waiting in the app\'s save delay when cloud data arrives is merged, not dropped', async () => {
    write(TRACKER, tracker0()); write(SESS, []);
    ok(await syncNow('boot'));
    // the other device pushes its own work…
    const other = JSON.parse(JSON.stringify(cloud.sections[TRACKER].value)); addEntry(other, '2026-12-05', 20, '20:00');
    cloud.sections[TRACKER] = { value: other, hash: 'tablet1', updatedAt: new Date().toISOString() }; cloud.version++;
    // …while the student just added time here: it is still in memory (debounced), not yet on disk
    let pending: any = addEntry(read(TRACKER), '2026-12-05', 45, '09:00');
    const flush = vi.fn(() => { if (pending) { write(TRACKER, pending); pending = null; } });
    const unregister = registerFlusher(flush);
    ok(await syncNow('online'));
    unregister();
    expect(flush).toHaveBeenCalled();
    expect(cloudTopic().timeEntries.map((e: any) => e.time).sort()).toEqual(['09:00', '20:00']);
    expect(read(TRACKER).subjects[0].units[0].subTopics[0].timeEntries.map((e: any) => e.time).sort()).toEqual(['09:00', '20:00']);
  });

  it('keeps clock style, themes, widget customization, density & sound strictly on this device while syncing goals & subjects', async () => {
    const syncKeys = new Set(SYNC_SECTIONS.map(s => s.key));
    for (const localOnlyKey of [
      'nursetrack-clock-mode',
      'rj_antigem_theme_v1',
      'rj_app_skin_v1',
      'rj_skin_auto_rotate_v1',
      'nursetrack-widget-config-v1',
      'nursetrack-ticker-prefs',
      'rj-notify-v1',
      'nursetrack-onboarded-v7',
    ]) {
      expect(syncKeys.has(localOnlyKey)).toBe(false);
    }

    localStorage.setItem('nursetrack-clock-mode', 'flip');
    localStorage.setItem('rj_antigem_theme_v1', JSON.stringify({ mode: 'dark', darkId: 'nebula' }));
    localStorage.setItem('nursetrack-widget-config-v1', JSON.stringify({ theme: 'dark', fontScale: 120 }));
    write(TRACKER, tracker0());
    write(SETTINGS, {
      theme: 'rose',
      themeMode: 'dark',
      fontScale: 'large',
      density: 'compact',
      pomodoroSettings: { focusMin: 25, shortBreakMin: 5, longBreakMin: 15, autoStartBreaks: false, soundEnabled: false },
      studyGoals: { dailyHours: 4, dailyTopics: 6, weeklyHours: 28, weeklyTopics: 40, monthlyHours: 100, monthlyTopics: 150 },
    });
    ok(await syncNow('boot'));

    // Cloud never stores device-only keys or local appearance settings
    expect(cloud.sections['nursetrack-clock-mode']).toBeUndefined();
    expect(cloud.sections['rj_antigem_theme_v1']).toBeUndefined();
    expect(cloud.sections['nursetrack-widget-config-v1']).toBeUndefined();
    expect(cloud.sections[SETTINGS].value.theme).toBeUndefined();
    expect(cloud.sections[SETTINGS].value.density).toBeUndefined();
    expect(cloud.sections[SETTINGS].value.pomodoroSettings?.soundEnabled).toBeUndefined();
    expect(cloud.sections[SETTINGS].value.studyGoals.dailyTopics).toBe(6);

    // Changing only device appearance / sound creates zero pending sync uploads
    write(SETTINGS, {
      ...read(SETTINGS),
      theme: 'ocean',
      fontScale: 'small',
      density: 'spacious',
    });
    expect(getLocalPendingKeys()).toEqual([]);

    // Another device updates essential studyGoals (and even sends legacy theme/density fields) — local look & sound stay intact
    cloud.sections[SETTINGS] = {
      value: {
        theme: 'emerald',
        density: 'comfortable',
        pomodoroSettings: { focusMin: 50, soundEnabled: true },
        studyGoals: { dailyHours: 7, dailyTopics: 11, weeklyHours: 40, weeklyTopics: 60, monthlyHours: 160, monthlyTopics: 220 },
      },
      hash: 'tablet-goals',
      updatedAt: new Date().toISOString(),
    };
    cloud.version++;
    ok(await syncNow('poll'));

    expect(localStorage.getItem('nursetrack-clock-mode')).toBe('flip');
    expect(JSON.parse(localStorage.getItem('rj_antigem_theme_v1')!).darkId).toBe('nebula');
    expect(read(SETTINGS).theme).toBe('ocean');
    expect(read(SETTINGS).density).toBe('spacious');
    expect(read(SETTINGS).pomodoroSettings.soundEnabled).toBe(false);
    expect(read(SETTINGS).studyGoals.dailyTopics).toBe(11);
    expect(read(SETTINGS).pomodoroSettings.focusMin).toBe(50);
  });
});
