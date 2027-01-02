/**
 * Pure, zero-DOM cloud payload codec, Postgres jsonb size estimator,
 * transparent gzip + chunking envelope, device-only attachment stripper,
 * and section size analyzer.
 *
 * Uses `fflate` (already bundled) so large JSON payloads (e.g. nursing-tracker-v6
 * at 4–20 MB) compress 8–12× into a single row on the existing 4 MB Supabase
 * schema — and automatically split into `.__c.<i>` chunk rows if even the
 * compressed payload exceeds the per-section limit.
 */
import { gzipSync, gunzipSync, strFromU8, strToU8 } from 'fflate';

export const CODEC_TAG = 'gzip-b64-v1';
export const CHUNK_MARKER = '.__c.';
export const TRACKER_KEY = 'nursing-tracker-v6';
export const SETTINGS_KEY = 'nursing-settings-v2';

/** Visual / device-only fields inside `nursing-settings-v2` that stay on each device. */
export const DEVICE_ONLY_SETTINGS_FIELDS = new Set([
  'theme',
  'themeMode',
  'glassTone',
  'fontScale',
  'highContrast',
  'pomodoroAmbient',
  'textSizes',
  'density',
  'universalFontSizes',
  'lastBackupDate',
]);
export const KEY_REGEX = /^[A-Za-z0-9._:-]{1,80}$/;

/** Conservative defaults matching the pre-migration supabase/schema.sql. */
export const DEFAULT_SERVER_LIMITS = Object.freeze({
  maxSectionBytes: 4 * 1024 * 1024,
  maxAccountBytes: 12 * 1024 * 1024,
  maxSections: 40,
  supportsChunks: false,
});

export const PLAIN_SAFE_RATIO = 0.88;
export const UNCOMPRESS_HYSTERESIS_RATIO = 0.80;
/** Cap plain JSON even on 16 MB servers so multi-MB sections stay fast over mobile networks & Free-tier CPUs. */
export const MAX_PLAIN_JSON_BYTES = 750_000;
export const UNCOMPRESS_HYSTERESIS_BYTES = 600_000;
export const SINGLE_GZIP_MAX_BYTES = 1_500_000;
export const DEFAULT_CHUNK_TARGET_BYTES = 1_000_000;
const B64_SLICE_BYTES = 0x8000;

const utf8Encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

export function utf8Bytes(str) {
  if (!str) return 0;
  if (utf8Encoder) return utf8Encoder.encode(str).length;
  return strToU8(str).length;
}

/** Fast 53-bit content hash (same cyrb53 algorithm used by sections.ts). */
export function cyrb53(str) {
  let h1 = 0xdeadbeef ^ str.length;
  let h2 = 0x41c6ce57 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

export function normalizeServerLimits(raw) {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_SERVER_LIMITS };
  const num = (v, fallback) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
  };
  return {
    maxSectionBytes: num(raw.maxSectionBytes, DEFAULT_SERVER_LIMITS.maxSectionBytes),
    maxAccountBytes: num(raw.maxAccountBytes, DEFAULT_SERVER_LIMITS.maxAccountBytes),
    maxSections: num(raw.maxSections, DEFAULT_SERVER_LIMITS.maxSections),
    supportsChunks: Boolean(raw.supportsChunks),
  };
}

/**
 * Estimates Postgres `octet_length(val::text)` closely without duplicating a giant string.
 * Postgres prints `": "` after object keys and `", "` after separators (unlike JSON.stringify).
 */
export function estimateJsonbBytes(value) {
  if (value === undefined || value === null) return 4;
  const t = typeof value;
  if (t === 'string') return utf8Bytes(JSON.stringify(value));
  if (t === 'boolean') return value ? 4 : 5;
  if (t === 'number') return Number.isFinite(value) ? String(value).length : 4;
  if (t !== 'object') return 4;

  if (Array.isArray(value)) {
    if (value.length === 0) return 2;
    let total = 2 + (value.length - 1) * 2; // [] + ", "
    for (let i = 0; i < value.length; i++) {
      const item = value[i];
      total += (item === undefined || typeof item === 'function' || typeof item === 'symbol')
        ? 4
        : estimateJsonbBytes(item);
    }
    return total;
  }

  const keys = Object.keys(value);
  let total = 2; // {}
  let count = 0;
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const v = value[k];
    if (v === undefined || typeof v === 'function' || typeof v === 'symbol') continue;
    if (count > 0) total += 2; // ", "
    total += utf8Bytes(JSON.stringify(k)) + 2 + estimateJsonbBytes(v); // ": "
    count++;
  }
  return total;
}

export function bytesToBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += B64_SLICE_BYTES) {
    const slice = bytes.subarray(i, Math.min(i + B64_SLICE_BYTES, bytes.length));
    binary += String.fromCharCode.apply(null, slice);
  }
  return btoa(binary);
}

export function base64ToBytes(b64) {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export function isChunkKey(key) {
  return typeof key === 'string' && /\.__c\.\d+$/.test(key);
}

export function chunkKey(parentKey, index) {
  const k = `${parentKey}${CHUNK_MARKER}${index}`;
  if (!KEY_REGEX.test(k)) {
    throw new Error(`Chunk key "${k}" exceeds database key format limits.`);
  }
  return k;
}

export function parentKeyOfChunk(key) {
  if (typeof key !== 'string') return null;
  const m = /\.__c\.\d+$/.exec(key);
  return m ? key.slice(0, m.index) : null;
}

export function isCodecEnvelope(value) {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    value.__rjCodec === CODEC_TAG &&
    typeof value.sha === 'string'
  );
}

export function isChunkRow(value) {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    value.__rjChunk === 1 &&
    typeof value.data === 'string'
  );
}

/**
 * Encodes a logical section value for upload:
 *   • 'plain'        — raw JSON (when within safe headroom of maxSectionBytes)
 *   • 'gzip-inline'  — single row containing gzip+base64 envelope (handles ~15–25 MB JSON)
 *   • 'gzip-chunked' — manifest row + `.__c.<i>` chunk rows (handles large incompressible blobs)
 */
export function encodeSectionForUpload(key, value, opts = {}) {
  const limits = normalizeServerLimits(opts.limits);
  const forceCompress = Boolean(opts.forceCompress);
  const wasCompressed = Boolean(opts.wasCompressed);
  const rawEstBytes = estimateJsonbBytes(value);
  const serverPlainLimit = Math.floor(limits.maxSectionBytes * (wasCompressed ? UNCOMPRESS_HYSTERESIS_RATIO : PLAIN_SAFE_RATIO));
  const plainLimit = Math.min(serverPlainLimit, wasCompressed ? UNCOMPRESS_HYSTERESIS_BYTES : MAX_PLAIN_JSON_BYTES);

  if (!forceCompress && rawEstBytes <= plainLimit) {
    return {
      mode: 'plain',
      manifest: value,
      chunks: {},
      rawEstBytes,
      wireBytes: rawEstBytes,
      savingsPct: 0,
    };
  }

  const rawJson = JSON.stringify(value);
  const rawUtf8 = strToU8(rawJson);
  // Hash the exact UTF-8 round-tripped string so lone UTF-16 surrogates never break decode checksums.
  const canonicalJson = strFromU8(rawUtf8);
  const sha = cyrb53(canonicalJson);
  const gz = gzipSync(rawUtf8, { level: 6 });
  const b64 = bytesToBase64(gz);

  const singleLimit = Math.min(SINGLE_GZIP_MAX_BYTES, Math.floor(limits.maxSectionBytes * 0.78));
  if (b64.length + 256 <= singleLimit) {
    const manifest = {
      __rjCodec: CODEC_TAG,
      rawBytes: rawUtf8.length,
      gzBytes: gz.length,
      sha,
      data: b64,
    };
    const wireBytes = estimateJsonbBytes(manifest);
    // If compression didn't help AND plain fits safely under the server limit, stay plain.
    if (!forceCompress && wireBytes >= rawEstBytes && rawEstBytes <= serverPlainLimit) {
      return {
        mode: 'plain',
        manifest: value,
        chunks: {},
        rawEstBytes,
        wireBytes: rawEstBytes,
        savingsPct: 0,
      };
    }
    return {
      mode: 'gzip-inline',
      manifest,
      chunks: {},
      rawEstBytes,
      wireBytes,
      savingsPct: rawEstBytes > 0 ? Math.max(0, Math.round((1 - wireBytes / rawEstBytes) * 100)) : 0,
    };
  }

  // Split base64 payload across safe chunk rows (aligned to 4 chars).
  const rawTarget = opts.chunkTargetBytes ?? Math.min(DEFAULT_CHUNK_TARGET_BYTES, Math.floor(limits.maxSectionBytes * 0.65));
  const sliceLen = Math.max(1024, Math.floor((rawTarget - 256) / 4) * 4);
  const chunks = {};
  const chunkKeys = [];
  let wireBytes = 0;

  for (let offset = 0, idx = 0; offset < b64.length; offset += sliceLen, idx++) {
    const ck = chunkKey(key, idx);
    const row = {
      __rjChunk: 1,
      parent: key,
      index: idx,
      data: b64.slice(offset, offset + sliceLen),
    };
    chunks[ck] = row;
    chunkKeys.push(ck);
    wireBytes += estimateJsonbBytes(row);
  }

  const manifest = {
    __rjCodec: CODEC_TAG,
    rawBytes: rawUtf8.length,
    gzBytes: gz.length,
    sha,
    chunkCount: chunkKeys.length,
    chunks: chunkKeys,
  };
  wireBytes += estimateJsonbBytes(manifest);

  return {
    mode: 'gzip-chunked',
    manifest,
    chunks,
    rawEstBytes,
    wireBytes,
    savingsPct: rawEstBytes > 0 ? Math.max(0, Math.round((1 - wireBytes / rawEstBytes) * 100)) : 0,
  };
}

/**
 * Decodes a single section value. Plain values pass straight through.
 * Compressed/chunked envelopes are gunzipped, checksum-verified, and JSON-parsed.
 */
export async function decodeSectionEnvelope(key, value, fetchChunks, opts = {}) {
  if (!isCodecEnvelope(value)) return value;

  let b64 = '';
  if (typeof value.data === 'string') {
    b64 = value.data;
  } else if (Array.isArray(value.chunks) && value.chunks.length > 0) {
    const keys = value.chunks;
    const rows = fetchChunks ? await fetchChunks(keys) : {};
    const parts = [];
    for (let i = 0; i < keys.length; i++) {
      const ck = keys[i];
      const row = rows?.[ck];
      if (!isChunkRow(row)) {
        throw new Error(`incomplete_chunked_section: missing chunk "${ck}" for "${key}"`);
      }
      parts.push(row.data);
    }
    b64 = parts.join('');
  } else {
    throw new Error(`corrupt_compressed_section: "${key}" has neither inline data nor chunks`);
  }

  let gz;
  let rawUtf8;
  let rawJson;
  try {
    gz = base64ToBytes(b64);
    rawUtf8 = gunzipSync(gz);
    rawJson = strFromU8(rawUtf8);
  } catch (err) {
    throw new Error(`corrupt_compressed_section: failed to decompress "${key}" (${err?.message || err})`);
  }

  let checksumRepaired = false;
  if (value.sha && cyrb53(rawJson) !== value.sha) {
    // Legacy builds (<= v23.5.0) hashed UTF-16 BEFORE strToU8 normalized lone surrogates into U+FFFD.
    // Because gzip validates CRC32 + ISIZE and the manifest records gzBytes/rawBytes, exact-length
    // CRC-valid payloads with U+FFFD or caller-requested repair can be safely healed instead of bricking sync.
    const sizesMatch =
      (typeof value.gzBytes !== 'number' || gz.length === value.gzBytes) &&
      (typeof value.rawBytes !== 'number' || rawUtf8.length === value.rawBytes);
    const hasReplacement = rawJson.includes('\uFFFD');
    if (sizesMatch && (hasReplacement || opts?.repairLegacyChecksum)) {
      checksumRepaired = true;
    } else {
      throw new Error(`corrupt_compressed_section: checksum mismatch for "${key}"`);
    }
  }

  try {
    const parsed = JSON.parse(rawJson);
    if (checksumRepaired) opts?.onChecksumMismatch?.(key);
    return parsed;
  } catch (err) {
    throw new Error(`corrupt_compressed_section: invalid JSON inside "${key}" (${err?.message || err})`);
  }
}

/* ── device-only attachment URL stripping (never uploads base64 PDFs/photos) ── */

function isDataUrl(url) {
  return typeof url === 'string' && /^data:/i.test(url);
}

/**
 * Extracts `{ attachmentId -> dataUrl }` from `nursing-tracker-v6` so local
 * device-only attachment payloads survive every cloud merge without being uploaded.
 */
export function extractLocalAttachmentUrls(tracker) {
  const map = new Map();
  if (!tracker || typeof tracker !== 'object' || !Array.isArray(tracker.subjects)) return map;
  for (const s of tracker.subjects) {
    if (!s || !Array.isArray(s.units)) continue;
    for (const u of s.units) {
      if (!u || !Array.isArray(u.subTopics)) continue;
      for (const t of u.subTopics) {
        if (!t || !Array.isArray(t.attachments)) continue;
        for (const att of t.attachments) {
          if (att && typeof att.id === 'string' && isDataUrl(att.url)) {
            map.set(att.id, att.url);
          }
        }
      }
    }
  }
  return map;
}

function stripSettingsDeviceFields(settings) {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return settings;
  let changed = false;
  const out = {};
  for (const [k, v] of Object.entries(settings)) {
    if (DEVICE_ONLY_SETTINGS_FIELDS.has(k)) {
      changed = true;
      continue;
    }
    if (k === 'pomodoroSettings' && v && typeof v === 'object' && !Array.isArray(v) && 'soundEnabled' in v) {
      const { soundEnabled: _sound, ...restPomo } = v;
      out[k] = restPomo;
      changed = true;
      continue;
    }
    out[k] = v;
  }
  return changed ? out : settings;
}

/** Captures local device-only appearance/sound prefs from `nursing-settings-v2` before applying cloud changes. */
export function extractLocalDeviceSettings(settings) {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return null;
  const captured = {};
  let hasAny = false;
  for (const key of DEVICE_ONLY_SETTINGS_FIELDS) {
    if (key in settings && settings[key] !== undefined) {
      captured[key] = settings[key];
      hasAny = true;
    }
  }
  if (
    settings.pomodoroSettings &&
    typeof settings.pomodoroSettings === 'object' &&
    !Array.isArray(settings.pomodoroSettings) &&
    'soundEnabled' in settings.pomodoroSettings
  ) {
    captured.__pomodoroSoundEnabled = settings.pomodoroSettings.soundEnabled;
    hasAny = true;
  }
  return hasAny ? captured : null;
}

/** Applies cloud/merged essential settings while preserving only this device's local appearance/sound prefs. */
export function restoreLocalDeviceSettings(settings, localPrefs) {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return settings;
  const cleaned = stripSettingsDeviceFields(settings);
  if (!localPrefs || typeof localPrefs !== 'object') return cleaned;
  const out = { ...cleaned };
  for (const key of DEVICE_ONLY_SETTINGS_FIELDS) {
    if (key in localPrefs && localPrefs[key] !== undefined) {
      out[key] = localPrefs[key];
    }
  }
  if ('__pomodoroSoundEnabled' in localPrefs) {
    const basePomo = out.pomodoroSettings && typeof out.pomodoroSettings === 'object' && !Array.isArray(out.pomodoroSettings)
      ? out.pomodoroSettings
      : {};
    out.pomodoroSettings = { ...basePomo, soundEnabled: localPrefs.__pomodoroSoundEnabled };
  }
  return out;
}

/**
 * Returns a wire-safe copy of a section where device-only `data:` URLs inside
 * `topic.attachments` and device-only UI/appearance prefs inside `nursing-settings-v2`
 * are stripped (essential study settings/metadata stay synced). Returns the original
 * reference unchanged when nothing needed stripping.
 */
export function toWireSection(key, value) {
  if (key === SETTINGS_KEY) {
    return stripSettingsDeviceFields(value);
  }
  if (key !== TRACKER_KEY || !value || typeof value !== 'object' || !Array.isArray(value.subjects)) {
    return value;
  }
  let changed = false;
  const subjects = value.subjects.map(s => {
    if (!s || !Array.isArray(s.units)) return s;
    let sChanged = false;
    const units = s.units.map(u => {
      if (!u || !Array.isArray(u.subTopics)) return u;
      let uChanged = false;
      const subTopics = u.subTopics.map(t => {
        if (!t || !Array.isArray(t.attachments) || t.attachments.length === 0) return t;
        let tChanged = false;
        const attachments = t.attachments.map(att => {
          if (att && isDataUrl(att.url)) {
            tChanged = true;
            return { ...att, url: '' };
          }
          return att;
        });
        if (!tChanged) return t;
        uChanged = true;
        return { ...t, attachments };
      });
      if (!uChanged) return u;
      sChanged = true;
      return { ...u, subTopics };
    });
    if (!sChanged) return s;
    changed = true;
    return { ...s, units };
  });
  return changed ? { ...value, subjects } : value;
}

/** Restores device-only `data:` attachment URLs onto a merged tracker object. */
export function restoreLocalAttachmentUrls(tracker, urlMap) {
  if (!urlMap || urlMap.size === 0 || !tracker || typeof tracker !== 'object' || !Array.isArray(tracker.subjects)) {
    return tracker;
  }
  let changed = false;
  const subjects = tracker.subjects.map(s => {
    if (!s || !Array.isArray(s.units)) return s;
    let sChanged = false;
    const units = s.units.map(u => {
      if (!u || !Array.isArray(u.subTopics)) return u;
      let uChanged = false;
      const subTopics = u.subTopics.map(t => {
        if (!t || !Array.isArray(t.attachments) || t.attachments.length === 0) return t;
        let tChanged = false;
        const attachments = t.attachments.map(att => {
          if (att && typeof att.id === 'string' && (!att.url || att.url === '') && urlMap.has(att.id)) {
            tChanged = true;
            return { ...att, url: urlMap.get(att.id) };
          }
          return att;
        });
        if (!tChanged) return t;
        uChanged = true;
        return { ...t, attachments };
      });
      if (!uChanged) return u;
      sChanged = true;
      return { ...u, subTopics };
    });
    if (!sChanged) return s;
    changed = true;
    return { ...s, units };
  });
  return changed ? { ...tracker, subjects } : tracker;
}

/* ── inline image collection / replacement (for one-tap media optimizer) ── */

const RASTER_DATA_URL_RE = /^data:image\/(jpeg|jpg|png|webp);base64,/i;

export function collectOptimizableImageUrls(sections, minChars = 120_000) {
  const found = new Set();
  const visit = (node, inAttachments) => {
    if (typeof node === 'string') {
      if (!inAttachments && node.length >= minChars && RASTER_DATA_URL_RE.test(node)) {
        found.add(node);
      }
      return;
    }
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item, inAttachments);
      return;
    }
    for (const [k, v] of Object.entries(node)) {
      visit(v, inAttachments || k === 'attachments');
    }
  };
  visit(sections, false);
  return [...found];
}

export function compactDataUrlMap(sections, replacements) {
  if (!replacements || replacements.size === 0) return sections;
  const rewrite = (node, inAttachments) => {
    if (typeof node === 'string') {
      if (!inAttachments && replacements.has(node)) return replacements.get(node);
      return node;
    }
    if (!node || typeof node !== 'object') return node;
    if (Array.isArray(node)) {
      let changed = false;
      const out = node.map(item => {
        const next = rewrite(item, inAttachments);
        if (next !== item) changed = true;
        return next;
      });
      return changed ? out : node;
    }
    let changed = false;
    const out = {};
    for (const [k, v] of Object.entries(node)) {
      const next = rewrite(v, inAttachments || k === 'attachments');
      if (next !== v) changed = true;
      out[k] = next;
    }
    return changed ? out : node;
  };
  return rewrite(sections, false);
}

/* ── diagnostics & human-readable errors ──────────────────────────────── */

export function analyzeSectionSize(key, value, limits = DEFAULT_SERVER_LIMITS) {
  const lim = normalizeServerLimits(limits);
  const rawBytes = estimateJsonbBytes(value);
  let inlineAttachmentBytes = 0;
  let inlineAttachmentCount = 0;
  let inlineImageBytes = 0;
  let inlineImageCount = 0;
  let otherDataUrlBytes = 0;

  const scan = (node, inAttachments) => {
    if (typeof node === 'string') {
      if (isDataUrl(node)) {
        const b = utf8Bytes(node);
        if (inAttachments) {
          inlineAttachmentBytes += b;
          inlineAttachmentCount++;
        } else if (/^data:image\//i.test(node)) {
          inlineImageBytes += b;
          inlineImageCount++;
        } else {
          otherDataUrlBytes += b;
        }
      }
      return;
    }
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) scan(item, inAttachments);
      return;
    }
    for (const [k, v] of Object.entries(node)) {
      scan(v, inAttachments || k === 'attachments');
    }
  };
  scan(value, false);

  const topSubjects = [];
  let dailyLogsBytes = 0;
  if (key === TRACKER_KEY && value && typeof value === 'object') {
    if (Array.isArray(value.dailyLogs)) dailyLogsBytes = estimateJsonbBytes(value.dailyLogs);
    if (Array.isArray(value.subjects)) {
      for (const s of value.subjects) {
        if (!s || typeof s !== 'object') continue;
        const sBytes = estimateJsonbBytes(s);
        let mediaBytes = 0;
        const scanSub = (node, inAtt) => {
          if (typeof node === 'string' && isDataUrl(node)) { mediaBytes += utf8Bytes(node); return; }
          if (!node || typeof node !== 'object') return;
          if (Array.isArray(node)) { for (const i of node) scanSub(i, inAtt); return; }
          for (const [k, v] of Object.entries(node)) scanSub(v, inAtt || k === 'attachments');
        };
        scanSub(s, false);
        const topicCount = Array.isArray(s.units)
          ? s.units.reduce((acc, u) => acc + (Array.isArray(u?.subTopics) ? u.subTopics.length : 0), 0)
          : 0;
        topSubjects.push({
          id: String(s.id || ''),
          name: String(s.name || 'Untitled'),
          bytes: sBytes,
          mediaBytes,
          topicCount,
        });
      }
      topSubjects.sort((a, b) => b.bytes - a.bytes);
    }
  }

  const wireCandidateValue = key === TRACKER_KEY ? toWireSection(key, value) : value;
  const wireCandidateBytes = key === TRACKER_KEY ? estimateJsonbBytes(wireCandidateValue) : rawBytes;
  const plainThreshold = Math.min(Math.floor(lim.maxSectionBytes * PLAIN_SAFE_RATIO), MAX_PLAIN_JSON_BYTES);
  let estimatedCloudBytes = wireCandidateBytes;
  let willCompress = false;
  if (wireCandidateBytes > plainThreshold) {
    try {
      const enc = encodeSectionForUpload(key, wireCandidateValue, { limits: lim });
      estimatedCloudBytes = enc.wireBytes;
      willCompress = enc.mode !== 'plain';
    } catch { /* fallback to wireCandidateBytes */ }
  }

  return {
    key,
    rawBytes,
    wireCandidateBytes,
    estimatedCloudBytes,
    willCompress,
    limitBytes: lim.maxSectionBytes,
    pctOfLimit: lim.maxSectionBytes > 0 ? Math.round((estimatedCloudBytes / lim.maxSectionBytes) * 1000) / 10 : 0,
    inlineAttachmentBytes,
    inlineAttachmentCount,
    inlineImageBytes,
    inlineImageCount,
    otherDataUrlBytes,
    dailyLogsBytes,
    topSubjects: topSubjects.slice(0, 5),
  };
}

export function analyzeAllSections(sections, limits = DEFAULT_SERVER_LIMITS) {
  const lim = normalizeServerLimits(limits);
  const items = [];
  let totalRawBytes = 0;
  let totalWireCandidateBytes = 0;
  let totalEstimatedCloudBytes = 0;
  let totalInlineAttachmentBytes = 0;
  let totalInlineImageBytes = 0;

  for (const [key, value] of Object.entries(sections || {})) {
    if (value === undefined) continue;
    const info = analyzeSectionSize(key, value, lim);
    items.push(info);
    totalRawBytes += info.rawBytes;
    totalWireCandidateBytes += info.wireCandidateBytes;
    totalEstimatedCloudBytes += info.estimatedCloudBytes;
    totalInlineAttachmentBytes += info.inlineAttachmentBytes;
    totalInlineImageBytes += info.inlineImageBytes;
  }
  items.sort((a, b) => b.rawBytes - a.rawBytes);
  return {
    items,
    totalRawBytes,
    totalWireCandidateBytes,
    totalEstimatedCloudBytes,
    totalInlineAttachmentBytes,
    totalInlineImageBytes,
    accountLimitBytes: lim.maxAccountBytes,
    sectionLimitBytes: lim.maxSectionBytes,
    maxSections: lim.maxSections,
    accountPct: lim.maxAccountBytes > 0 ? Math.round((totalEstimatedCloudBytes / lim.maxAccountBytes) * 1000) / 10 : 0,
  };
}

export function formatSyncBytes(bytes) {
  const n = Math.max(0, Number(bytes) || 0);
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export function humanRejectionMessage(key, reason, details = {}) {
  const sz = details.bytes ? ` (${formatSyncBytes(details.bytes)}${details.limit ? ` / ${formatSyncBytes(details.limit)} limit` : ''})` : '';
  switch (reason) {
    case 'section_too_large':
      return `"${key}" is larger than the cloud limit${sz}. Compress or optimize embedded images to sync.`;
    case 'account_quota_exceeded':
      return `Your cloud storage quota is full${sz}. Optimize embedded images or upgrade the server limits.`;
    case 'too_many_sections':
      return `Cloud sync reached the maximum section count${details.limit ? ` (${details.limit})` : ''}. Run the latest Supabase migration to increase it.`;
    case 'invalid_key':
      return `"${key}" has an unsupported section name and could not be synced.`;
    case 'missing_value':
      return `"${key}" was sent without data and was skipped by the server.`;
    default:
      return `The server rejected "${key}" (${reason})${sz}.`;
  }
}
