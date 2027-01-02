/**
 * Real syncEngine integration tests against a strict Postgres-like fake cloud
 * enforcing exact `max_section` (4 MB), `max_account` (12 MB), `max_count` (40),
 * and `section_too_large` rejection — plus chunked upload/decode, device-only
 * attachment stripping, 409 deletion cleanup, circuit breaker, and restore.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import crypto from 'node:crypto';
import {
  DEFAULT_SERVER_LIMITS,
  decodeSectionEnvelope,
  estimateJsonbBytes,
  isChunkKey,
  isCodecEnvelope,
  parentKeyOfChunk,
} from '../../src/platform/cloud/payloadCodec.mjs';

const cloud = vi.hoisted(() => ({
  version: 0,
  limits: { maxSectionBytes: 4 * 1024 * 1024, maxAccountBytes: 12 * 1024 * 1024, maxSections: 40, supportsChunks: false },
  forceRejectOnce: null as null | { key: string; reason: string },
  sections: {} as Record<string, { value: any; hash: string; bytes: number; updatedAt: string }>,
  revisions: [] as Array<{ version: number; snapshot: Record<string, any> }>,
  pushCalls: 0,
  interleave: null as null | (() => void),
}));

vi.mock('../../src/platform/cloud/remote', async () => {
  const { CloudError } = await import('../../src/platform/cloud/http');
  const hash = (v: unknown) => {
    const s = JSON.stringify(v);
    let x = 5381;
    for (let i = 0; i < s.length; i++) x = ((x * 33) ^ s.charCodeAt(i)) >>> 0;
    return x.toString(16);
  };
  const metas = () => Object.fromEntries(
    Object.entries(cloud.sections).map(([k, s]) => [k, { hash: s.hash, updatedAt: s.updatedAt, bytes: s.bytes }]),
  );
  const ownedChunks = () => {
    const out: Record<string, string[]> = {};
    for (const k of Object.keys(cloud.sections)) {
      const p = parentKeyOfChunk(k);
      if (p) (out[p] ??= []).push(k);
    }
    return out;
  };
  const hydrateData = async (rawData: Record<string, unknown>) => {
    const data: Record<string, unknown> = {};
    const compressedKeys: string[] = [];
    const returnedKeys: string[] = [];
    const repairedKeys: string[] = [];
    const corruptKeys: string[] = [];
    for (const [k, v] of Object.entries(rawData)) {
      if (isChunkKey(k)) continue;
      returnedKeys.push(k);
      if (isCodecEnvelope(v)) {
        compressedKeys.push(k);
        try {
          data[k] = await decodeSectionEnvelope(
            k,
            v,
            async keys =>
              Object.fromEntries(keys.filter(ck => ck in cloud.sections).map(ck => [ck, JSON.parse(JSON.stringify(cloud.sections[ck].value))])),
            {
              repairLegacyChecksum: true,
              onChecksumMismatch: rk => repairedKeys.push(rk),
            },
          );
        } catch {
          corruptKeys.push(k);
        }
      } else {
        data[k] = JSON.parse(JSON.stringify(v));
      }
    }
    return { data, compressedKeys, returnedKeys, repairedKeys, corruptKeys };
  };
  const buildDoc = async (have: Record<string, string> | null) => {
    const rawData: Record<string, unknown> = {};
    const changed: string[] = [];
    for (const [k, s] of Object.entries(cloud.sections)) {
      if (!have || have[k] !== s.hash) {
        rawData[k] = JSON.parse(JSON.stringify(s.value));
        changed.push(k);
      }
    }
    const gone = have ? Object.keys(have).filter(k => !(k in cloud.sections)) : [];
    const { data, compressedKeys, returnedKeys, repairedKeys, corruptKeys } = await hydrateData(rawData);
    return {
      version: cloud.version,
      updatedAt: new Date().toISOString(),
      sections: metas(),
      data,
      changedKeys: (have ? [...changed, ...gone] : []).filter(k => !isChunkKey(k) && !corruptKeys.includes(k)),
      bytes: Object.values(cloud.sections).reduce((a, s) => a + s.bytes, 0),
      limits: { ...cloud.limits },
      compressedKeys,
      returnedKeys,
      repairedKeys,
      corruptKeys,
      ownedChunks: ownedChunks(),
    };
  };

  return {
    pullDoc: async (have: string) => {
      const parsed: Record<string, string> = {};
      for (const part of have.split(',')) {
        const i = part.lastIndexOf(':');
        if (i > 0) parsed[part.slice(0, i)] = part.slice(i + 1);
      }
      const doc = await buildDoc(Object.keys(parsed).length ? parsed : null);
      if (cloud.interleave) { const fn = cloud.interleave; cloud.interleave = null; fn(); }
      return doc;
    },
    pushDoc: async (body: { baseVersion: number; sections: Record<string, { value: unknown; updatedAt: string }>; deletions: string[] }) => {
      cloud.pushCalls++;
      if (body.baseVersion !== cloud.version) {
        const conflictDoc = await buildDoc(null);
        throw new CloudError('Conflict', 'version_conflict', 409, conflictDoc as unknown as Record<string, unknown>);
      }
      const applied: string[] = [];
      const rejected: Array<{ key: string; reason: string; bytes?: number; limit?: number }> = [];

      for (const del of body.deletions) {
        if (cloud.sections[del]) {
          delete cloud.sections[del];
          applied.push(`-${del}`);
        }
      }

      let total = Object.values(cloud.sections).reduce((a, s) => a + s.bytes, 0);
      let count = Object.keys(cloud.sections).length;

      for (const [k, incoming] of Object.entries(body.sections)) {
        if (cloud.forceRejectOnce && cloud.forceRejectOnce.key === k) {
          const reason = cloud.forceRejectOnce.reason;
          cloud.forceRejectOnce = null;
          rejected.push({ key: k, reason, bytes: estimateJsonbBytes(incoming.value), limit: cloud.limits.maxSectionBytes });
          continue;
        }
        const sz = estimateJsonbBytes(incoming.value);
        if (sz > cloud.limits.maxSectionBytes) {
          rejected.push({ key: k, reason: 'section_too_large', bytes: sz, limit: cloud.limits.maxSectionBytes });
          continue;
        }
        const h = hash(incoming.value);
        const existing = cloud.sections[k];
        if (existing?.hash === h) continue;
        if (!existing) {
          if (count >= cloud.limits.maxSections) {
            rejected.push({ key: k, reason: 'too_many_sections', bytes: sz, limit: cloud.limits.maxSections });
            continue;
          }
          if (total + sz > cloud.limits.maxAccountBytes) {
            rejected.push({ key: k, reason: 'account_quota_exceeded', bytes: total + sz, limit: cloud.limits.maxAccountBytes });
            continue;
          }
          count++;
          total += sz;
        } else {
          if (total - existing.bytes + sz > cloud.limits.maxAccountBytes) {
            rejected.push({ key: k, reason: 'account_quota_exceeded', bytes: total - existing.bytes + sz, limit: cloud.limits.maxAccountBytes });
            continue;
          }
          total = total - existing.bytes + sz;
        }
        cloud.sections[k] = { value: JSON.parse(JSON.stringify(incoming.value)), hash: h, bytes: sz, updatedAt: incoming.updatedAt };
        applied.push(k);
      }

      if (applied.length > 0) {
        cloud.version++;
        cloud.revisions.push({
          version: cloud.version,
          snapshot: Object.fromEntries(Object.entries(cloud.sections).map(([k, s]) => [k, JSON.parse(JSON.stringify(s.value))])),
        });
      }
      return {
        version: cloud.version,
        updatedAt: new Date().toISOString(),
        sections: metas(),
        applied,
        rejected,
        bytes: total,
        limits: { ...cloud.limits },
      };
    },
    listRevisions: async () => [],
    restoreRevisionRemote: async (ver: number) => {
      const rev = cloud.revisions.find(r => r.version === ver);
      if (!rev) throw new CloudError('Not found', 'revision_not_found', 404);
      cloud.sections = {};
      for (const [k, v] of Object.entries(rev.snapshot)) {
        cloud.sections[k] = { value: JSON.parse(JSON.stringify(v)), hash: hash(v), bytes: estimateJsonbBytes(v), updatedAt: new Date().toISOString() };
      }
      cloud.version++;
      return buildDoc(null);
    },
    wipeRemote: async () => { cloud.sections = {}; cloud.version++; },
    getServerLimits: () => ({ ...cloud.limits }),
    updateServerLimits: (raw: any) => ({ ...cloud.limits, ...raw }),
    resetServerLimits: () => {},
  };
});

vi.mock('../../src/platform/cloud/session', async (orig) => ({
  ...(await orig<any>()),
  getSession: () => ({ user: { id: 'u-scale', email: 'scale@example.com' }, endpoint: 'https://fake.supabase.co', accessToken: 't', refreshToken: 'r', expiresAt: Date.now() + 3_600_000 }),
}));
vi.mock('../../src/platform/cloud/config', async (orig) => ({
  ...(await orig<any>()),
  isCloudConfigured: () => true,
  getCloudEndpoint: () => 'https://fake.supabase.co',
}));
vi.mock('../../src/platform/cloud/migrate', async (orig) => ({
  ...(await orig<any>()),
  saveSafetyCopy: async () => {},
  createPreMigrationBackup: async () => {},
  markMigrationVerified: async () => {},
}));

import { syncNow, getSyncState, restoreRevision, pushDeviceOverCloud, pullCloudOverDevice } from '../../src/platform/cloud/syncEngine';
import { clearBase, clearMeta } from '../../src/platform/cloud/sections';

const TRACKER = 'nursing-tracker-v6';
const SETTINGS = 'nursing-settings-v2';
const read = (k: string) => JSON.parse(localStorage.getItem(k) || 'null');
const write = (k: string, v: unknown) => localStorage.setItem(k, JSON.stringify(v));

function makeBigTracker(count = 1800) {
  return {
    subjects: [{
      id: 's1',
      name: 'Medical Surgical Nursing',
      units: [{
        id: 'u1',
        name: 'Cardiology',
        subTopics: Array.from({ length: count }, (_, i) => ({
          id: `t-${i}`,
          name: `Topic ${i}`,
          completed: i % 3 === 0,
          difficulty: 'Medium',
          notes: 'Repeated high-yield nursing revision note content for NORCET preparation. '.repeat(35),
          timeSpent: 15,
          timeEntries: [{ date: '2026-12-10', minutes: 15 }],
        })),
      }],
    }],
    dailyLogs: [],
    lastUpdated: '2026-12-19T10:00:00.000Z',
  };
}

beforeEach(() => {
  clearBase();
  clearMeta();
  localStorage.clear();
  cloud.version = 0;
  cloud.limits = { ...DEFAULT_SERVER_LIMITS };
  cloud.forceRejectOnce = null;
  cloud.sections = {};
  cloud.revisions = [];
  cloud.pushCalls = 0;
  cloud.interleave = null;
});

describe('sync scale & section_too_large immunity', () => {
  it('uploads a >4.5 MB nursing-tracker-v6 seamlessly via automatic gzip-inline on a strict 4 MB server', async () => {
    const big = makeBigTracker(1800);
    expect(estimateJsonbBytes(big)).toBeGreaterThan(4 * 1024 * 1024);
    write(TRACKER, big);
    write(SETTINGS, { theme: 'dark' });

    const res = await syncNow('boot');
    expect(res.ok, res.error).toBe(true);
    expect(isCodecEnvelope(cloud.sections[TRACKER].value)).toBe(true);
    expect(cloud.sections[TRACKER].bytes).toBeLessThan(1_000_000);
    expect(getSyncState().compressedKeys).toContain(TRACKER);
    expect(getSyncState().rejectedSections).toHaveLength(0);

    // Restoring that compressed revision round-trips back cleanly.
    const revRes = await restoreRevision(cloud.version);
    expect(revRes.ok).toBe(true);
    expect(read(TRACKER).subjects[0].units[0].subTopics).toHaveLength(1800);
  });

  it('keeps multi-MB device-only data: attachment PDFs off the cloud while preserving them locally', async () => {
    const bigPdf = `data:application/pdf;base64,${'A'.repeat(4_800_000)}`;
    const tracker = {
      subjects: [{
        id: 's1',
        name: 'Anatomy',
        units: [{
          id: 'u1',
          name: 'Skull',
          subTopics: [{
            id: 't1',
            name: 'Cranial bones',
            completed: false,
            notes: 'ok',
            timeSpent: 0,
            attachments: [{ id: 'att-big', name: 'atlas.pdf', size: 3_600_000, type: 'application/pdf', uploadedAt: '2026-12-19', url: bigPdf }],
          }],
        }],
      }],
      dailyLogs: [],
      lastUpdated: '2026-12-19T10:00:00.000Z',
    };
    write(TRACKER, tracker);

    const res = await syncNow('boot');
    expect(res.ok, res.error).toBe(true);
    // Stored as plain tiny JSON on the server (url stripped, metadata preserved).
    expect(isCodecEnvelope(cloud.sections[TRACKER].value)).toBe(false);
    expect(cloud.sections[TRACKER].bytes).toBeLessThan(2000);
    expect(cloud.sections[TRACKER].value.subjects[0].units[0].subTopics[0].attachments[0].url).toBe('');
    expect(cloud.sections[TRACKER].value.subjects[0].units[0].subTopics[0].attachments[0].name).toBe('atlas.pdf');
    // Still 100% intact on this device!
    expect(read(TRACKER).subjects[0].units[0].subTopics[0].attachments[0].url).toBe(bigPdf);
    // And subsequent sync sees nothing pending (no perpetual dirty loop!).
    const again = await syncNow('poll');
    expect(again.ok).toBe(true);
    expect(again.pushed).toHaveLength(0);
  });

  it('auto-escalates to gzip compression when server unexpectedly rejects with section_too_large', async () => {
    write(TRACKER, { subjects: [{ id: 's1', name: 'MSN', units: [] }], dailyLogs: [] });
    cloud.forceRejectOnce = { key: TRACKER, reason: 'section_too_large' };

    const res = await syncNow('boot');
    expect(res.ok, res.error).toBe(true);
    expect(isCodecEnvelope(cloud.sections[TRACKER].value)).toBe(true);
  });

  it('uploads incompressible >4 MB payload one chunk per RPC and cleans up orphan chunks when shrunk', async () => {
    const noise = crypto.randomBytes(3_200_000).toString('base64');
    write(TRACKER, {
      subjects: [{ id: 's1', name: 'Cover', image: `data:image/jpeg;base64,${noise}`, units: [] }],
      dailyLogs: [],
    });

    const res = await syncNow('boot');
    expect(res.ok, res.error).toBe(true);
    const chunkKeys = Object.keys(cloud.sections).filter(isChunkKey);
    expect(chunkKeys.length).toBeGreaterThanOrEqual(2);
    expect(cloud.sections[TRACKER].value.chunkCount).toBe(chunkKeys.length);
    // One chunk per RPC + final manifest push = at least chunkKeys.length + 1 calls.
    expect(cloud.pushCalls).toBeGreaterThanOrEqual(chunkKeys.length + 1);

    // Shrink back below plain threshold → engine self-heals to plain JSON and deletes old chunks.
    write(TRACKER, { subjects: [{ id: 's1', name: 'Cover', units: [] }], dailyLogs: [] });
    const shrunk = await syncNow('local-change');
    expect(shrunk.ok, shrunk.error).toBe(true);
    expect(isCodecEnvelope(cloud.sections[TRACKER].value)).toBe(false);
    expect(Object.keys(cloud.sections).filter(isChunkKey)).toHaveLength(0);
  });

  it('commits healthy sections and blocks poll spam when one section permanently exceeds account quota', async () => {
    const noise = crypto.randomBytes(3_200_000).toString('base64');
    // Set tiny account quota so chunked tracker cannot fit, while tiny settings can.
    cloud.limits = { maxSectionBytes: 4 * 1024 * 1024, maxAccountBytes: 500_000, maxSections: 40, supportsChunks: true };
    write(TRACKER, { subjects: [{ id: 's1', name: 'Big', image: `data:image/jpeg;base64,${noise}`, units: [] }], dailyLogs: [] });
    write(SETTINGS, { theme: 'ocean', studentMode: 'agriculture', studyGoals: { dailyTopics: 9 } });

    const res = await syncNow('boot');
    expect(res.ok).toBe(false);
    expect(getSyncState().rejectedSections[0]?.key).toBe(TRACKER);
    // Healthy essential settings section was STILL saved cleanly, while local theme stayed off-cloud!
    expect(cloud.sections[SETTINGS]?.value.studentMode).toBe('agriculture');
    expect(cloud.sections[SETTINGS]?.value.theme).toBeUndefined();

    const callsAfterFirst = cloud.pushCalls;
    // Next background poll must NOT spam pushing the unchanged oversized tracker!
    await syncNow('poll');
    expect(cloud.pushCalls).toBe(callsAfterFirst + 1); // only empty/no-op check, never chunk storm
  });

  it('drops deleted sections from upload payload on 409 conflict retry', async () => {
    write(SETTINGS, { theme: 'light' });
    write(TRACKER, { subjects: [{ id: 's1', name: 'MSN', units: [] }], dailyLogs: [] });
    expect((await syncNow('boot')).ok).toBe(true);

    // Delete SETTINGS locally AND advance server with an updated TRACKER right between pull and push.
    localStorage.removeItem(SETTINGS);
    cloud.interleave = () => {
      cloud.sections[TRACKER] = {
        value: { subjects: [{ id: 's1', name: 'MSN Updated', units: [] }], dailyLogs: [] },
        hash: 'remote-v2',
        bytes: 80,
        updatedAt: new Date().toISOString(),
      };
      cloud.version++;
    };

    const res = await syncNow('local-change');
    expect(res.ok, res.error).toBe(true);
    expect(SETTINGS in cloud.sections).toBe(false);
    expect(cloud.sections[TRACKER].value.subjects[0].name).toBe('MSN Updated');
  });

  it('blocks empty device from wiping populated cloud AND blocks empty cloud from wiping populated device', async () => {
    const populated = { subjects: [{ id: 's1', name: 'MSN', units: [] }], dailyLogs: [] };
    cloud.sections[TRACKER] = { value: populated, hash: 'h1', bytes: 80, updatedAt: new Date().toISOString() };
    cloud.version = 1;
    // Empty device tries "Upload this device" → blocked!
    write(TRACKER, { subjects: [], dailyLogs: [] });
    const blockedUp = await pushDeviceOverCloud();
    expect(blockedUp.ok).toBe(false);
    expect(blockedUp.error).toMatch(/Blocked empty upload/);
    expect(cloud.sections[TRACKER].value.subjects).toHaveLength(1);

    // Populated device tries "Download cloud copy" when cloud is empty → blocked!
    cloud.sections = {};
    cloud.version = 2;
    write(TRACKER, populated);
    const blockedDown = await pullCloudOverDevice();
    expect(blockedDown.ok).toBe(false);
    expect(blockedDown.error).toMatch(/Blocked empty download/);
    expect(read(TRACKER).subjects).toHaveLength(1);
  });

  it('auto-heals corrupt remote envelope, keeps compressedKeys across quiet polls, and persists 64 MB limits', async () => {
    const big = makeBigTracker(1800);
    cloud.limits = { maxSectionBytes: 16 * 1024 * 1024, maxAccountBytes: 64 * 1024 * 1024, maxSections: 200, supportsChunks: true };
    // Simulate a broken/corrupt gzip envelope sitting on the server for nursing-tracker-v6.
    cloud.sections[TRACKER] = {
      value: { __rjCodec: 'gzip-b64-v1', rawBytes: 1234, gzBytes: 10, sha: 'bad', data: 'NOT_VALID_GZIP' },
      hash: 'corrupt-v1',
      bytes: 120,
      updatedAt: new Date().toISOString(),
    };
    cloud.version = 5;

    write(TRACKER, big);
    write(SETTINGS, { theme: 'midnight' });

    // Sync does NOT throw corrupt_compressed_section; it heals server & updates limits!
    const healed = await syncNow('boot');
    expect(healed.ok, healed.error).toBe(true);
    expect(getSyncState().serverLimits.maxAccountBytes).toBe(64 * 1024 * 1024);
    expect(getSyncState().serverLimits.maxSectionBytes).toBe(16 * 1024 * 1024);
    expect(isCodecEnvelope(cloud.sections[TRACKER].value)).toBe(true);
    const decoded = await decodeSectionEnvelope(TRACKER, cloud.sections[TRACKER].value);
    expect(decoded.subjects[0].units[0].subTopics).toHaveLength(1800);

    // Quiet poll must NOT lose compressedKeys or serverLimits!
    const quiet = await syncNow('poll');
    expect(quiet.ok).toBe(true);
    expect(getSyncState().compressedKeys).toContain(TRACKER);
    expect(getSyncState().serverLimits.maxAccountBytes).toBe(64 * 1024 * 1024);
  });
});
