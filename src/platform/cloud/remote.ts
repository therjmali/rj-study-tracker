/**
 * Remote data access for the sync engine — every call is a Postgres function
 * (see supabase/schema.sql) that works only on the signed-in user's own rows.
 * Transparently decodes compressed (`gzip-b64-v1`) and chunked (`<key>.__c.<i>`)
 * sections so callers always work with logical section values.
 */
import { CloudError, toCloudError } from './http';
import { getSupabase } from './supabase';
import { getDeviceIdentity } from './device';
import {
  DEFAULT_SERVER_LIMITS,
  decodeSectionEnvelope,
  isChunkKey,
  isCodecEnvelope,
  normalizeServerLimits,
  parentKeyOfChunk,
  type ServerLimits,
} from './payloadCodec.mjs';

export type { ServerLimits } from './payloadCodec.mjs';

export interface RemoteSectionMeta { hash: string; updatedAt: string; deviceId?: string | null; bytes?: number }
export interface RemoteRejectedItem { key: string; reason: string; bytes?: number; limit?: number }
export interface RemoteDoc {
  version: number;
  updatedAt: string;
  sections: Record<string, RemoteSectionMeta>;
  data: Record<string, unknown>;
  changedKeys?: string[];
  bytes?: number;
  limits?: ServerLimits;
  /** Logical keys currently stored on the server in a compressed/chunked envelope. */
  compressedKeys?: string[];
  /** Logical keys whose row was actually included in `data` (as opposed to cached via `p_have`). */
  returnedKeys?: string[];
  /** Logical keys decoded cleanly via CRC32+size check whose server checksum needs canonical repair. */
  repairedKeys?: string[];
  /** Logical keys whose remote compressed payload was genuinely truncated/unreadable (never crash sync). */
  corruptKeys?: string[];
  /** Logical key → chunk keys currently present in `sections`. */
  ownedChunks?: Record<string, string[]>;
}
export interface PushResult {
  version: number;
  updatedAt: string;
  sections: Record<string, RemoteSectionMeta>;
  applied: string[];
  rejected?: RemoteRejectedItem[];
  unchanged?: boolean;
  bytes?: number;
  limits?: ServerLimits;
}
export interface RevisionRow { version: number; at: string; deviceId: string | null; keys: string[]; bytes: number }

const TIMEOUT_MS = 45_000;

let cachedLimits: ServerLimits = { ...DEFAULT_SERVER_LIMITS };

export function getServerLimits(): ServerLimits {
  return cachedLimits;
}

export function updateServerLimits(raw: unknown): ServerLimits {
  if (raw && typeof raw === 'object') {
    cachedLimits = normalizeServerLimits(raw);
  }
  return cachedLimits;
}

export function resetServerLimits(): void {
  cachedLimits = { ...DEFAULT_SERVER_LIMITS };
}

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const sb = await getSupabase();
    const { data, error } = await sb.rpc(fn, args).abortSignal(controller.signal);
    if (error) throw toCloudError(error);
    return data as T;
  } catch (err) {
    throw toCloudError(err);
  } finally {
    clearTimeout(timer);
  }
}

/** Fetch specific chunk rows directly (protected by RLS: `sync_sections: read own`). */
export async function fetchChunkRows(keys: string[]): Promise<Record<string, unknown>> {
  if (!keys.length) return {};
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const sb = await getSupabase();
    const out: Record<string, unknown> = {};
    // Batch `.in()` queries to avoid oversized PostgREST query URLs when sections split into many chunks.
    for (let i = 0; i < keys.length; i += 40) {
      const slice = keys.slice(i, i + 40);
      const { data, error } = await sb
        .from('sync_sections')
        .select('key, value')
        .in('key', slice)
        .abortSignal(controller.signal);
      if (error) throw toCloudError(error);
      for (const row of data ?? []) {
        if (row && typeof row.key === 'string') out[row.key] = row.value;
      }
    }
    return out;
  } catch (err) {
    throw toCloudError(err);
  } finally {
    clearTimeout(timer);
  }
}

/** Collects `logicalKey -> [chunkKeys...]` from server section metadata. */
export function mapOwnedChunks(sections: Record<string, RemoteSectionMeta> | undefined): Record<string, string[]> {
  const owned: Record<string, string[]> = {};
  if (!sections) return owned;
  for (const key of Object.keys(sections)) {
    const parent = parentKeyOfChunk(key);
    if (!parent) continue;
    (owned[parent] ??= []).push(key);
  }
  return owned;
}

/**
 * Decodes any compressed/chunked logical sections inside a raw RPC payload,
 * stripping internal `.__c.<i>` rows from `data` / `changedKeys` while keeping
 * `sections` untouched so incremental `p_have` stays exact.
 */
async function hydrateRemoteDoc(raw: RemoteDoc): Promise<RemoteDoc> {
  if (raw.limits) updateServerLimits(raw.limits);
  const rawData = raw.data ?? {};
  const ownedChunks = mapOwnedChunks(raw.sections);
  const decodedData: Record<string, unknown> = {};
  const compressedKeys: string[] = [];
  const returnedKeys: string[] = [];
  const repairedKeys: string[] = [];
  const corruptKeys: string[] = [];

  for (const [key, value] of Object.entries(rawData)) {
    if (isChunkKey(key)) continue;
    returnedKeys.push(key);
    if (isCodecEnvelope(value)) {
      compressedKeys.push(key);
      try {
        const decoded = await decodeSectionEnvelope(
          key,
          value,
          async neededKeys => {
            const rows: Record<string, unknown> = {};
            const missing: string[] = [];
            for (const ck of neededKeys) {
              if (ck in rawData) rows[ck] = rawData[ck];
              else missing.push(ck);
            }
            if (missing.length > 0) {
              const fetched = await fetchChunkRows(missing);
              Object.assign(rows, fetched);
            }
            return rows;
          },
          {
            repairLegacyChecksum: true,
            onChecksumMismatch: repairedKey => repairedKeys.push(repairedKey),
          },
        );
        decodedData[key] = decoded;
      } catch {
        // Isolate genuinely unreadable remote sections instead of bricking sync or blocking "Upload this device".
        corruptKeys.push(key);
      }
    } else {
      decodedData[key] = value;
    }
  }

  const changedKeys = (raw.changedKeys ?? []).filter(k => !isChunkKey(k) && !corruptKeys.includes(k));
  return {
    ...raw,
    data: decodedData,
    changedKeys,
    limits: raw.limits ? normalizeServerLimits(raw.limits) : cachedLimits,
    compressedKeys,
    returnedKeys,
    repairedKeys,
    corruptKeys,
    ownedChunks,
  };
}

/** "key:hash,key:hash" (the engine's format) → { key: hash } */
function parseHave(have: string): Record<string, string> | null {
  const out: Record<string, string> = {};
  for (const part of have.split(',')) {
    const i = part.lastIndexOf(':');
    if (i > 0) out[part.slice(0, i)] = part.slice(i + 1);
  }
  return Object.keys(out).length ? out : null;
}

export async function pullDoc(have: string): Promise<RemoteDoc> {
  const raw = await rpc<RemoteDoc>('sync_pull', { p_have: have ? parseHave(have) : null });
  return hydrateRemoteDoc(raw);
}

export async function pushDoc(body: {
  baseVersion: number;
  sections: Record<string, { value: unknown; updatedAt: string }>;
  deletions: string[];
}): Promise<PushResult> {
  const res = await rpc<PushResult & { conflict?: boolean; data?: Record<string, unknown>; changedKeys?: string[] }>('sync_push', {
    p_base_version: body.baseVersion,
    p_sections: body.sections,
    p_deletions: body.deletions,
    p_device_id: getDeviceIdentity().id,
  });
  if (res.limits) updateServerLimits(res.limits);
  if (res.conflict) {
    const conflictDoc = await hydrateRemoteDoc({
      version: res.version,
      updatedAt: res.updatedAt,
      sections: res.sections ?? {},
      data: res.data ?? {},
      changedKeys: res.changedKeys ?? [],
      bytes: res.bytes,
      limits: res.limits,
    });
    throw new CloudError(
      'Another device saved changes first. Merging…',
      'version_conflict',
      409,
      conflictDoc as unknown as Record<string, unknown>,
    );
  }
  return {
    ...res,
    limits: res.limits ? normalizeServerLimits(res.limits) : cachedLimits,
  };
}

export async function listRevisions(): Promise<RevisionRow[]> {
  const res = await rpc<{ revisions: RevisionRow[] }>('sync_revisions_list', {});
  return res.revisions ?? [];
}

export async function restoreRevisionRemote(version: number): Promise<RemoteDoc> {
  const raw = await rpc<RemoteDoc>('sync_restore', { p_version: version, p_device_id: getDeviceIdentity().id });
  return hydrateRemoteDoc(raw);
}

export async function wipeRemote(): Promise<void> {
  await rpc('sync_wipe', { p_device_id: getDeviceIdentity().id });
}
