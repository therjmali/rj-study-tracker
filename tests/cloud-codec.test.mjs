/**
 * Tests for the cloud payload codec, Postgres jsonb size estimator,
 * gzip-inline / gzip-chunked transparent envelopes, checksum verification,
 * device-only attachment stripping, image collection/compaction, and diagnostics.
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { loadTs, closeLoader } from './_load.mjs';

after(closeLoader);

const C = await import('../src/platform/cloud/payloadCodec.mjs');
const { toCloudError } = await loadTs('src/platform/cloud/http.ts');

test('estimateJsonbBytes accounts for Postgres spacing and UTF-8 multibyte chars', () => {
  const obj = { a: 1, b: '🩺', c: [true, false, null], nested: { x: 'hi', y: 42 } };
  const pgText = '{"a": 1, "b": "🩺", "c": [true, false, null], "nested": {"x": "hi", "y": 42}}';
  assert.equal(C.estimateJsonbBytes(obj), Buffer.byteLength(pgText, 'utf8'));
});

test('chunkKey matches Postgres key regex for every synced section and index', () => {
  const keys = [
    'nursing-tracker-v6',
    'nursing-settings-v2',
    'nursetrack-excluded-subjects',
    'nursetrack-cover-gradient',
  ];
  for (const k of keys) {
    const ck = C.chunkKey(k, 12);
    assert.match(ck, C.KEY_REGEX);
    assert.equal(C.isChunkKey(ck), true);
    assert.equal(C.parentKeyOfChunk(ck), k);
  }
  assert.equal(C.isChunkKey('nursing-tracker-v6'), false);
  assert.equal(C.parentKeyOfChunk('nursing-tracker-v6'), null);
});

test('normal-size sections stay plain JSON for backward compatibility with older app versions', () => {
  const data = { subjects: [{ id: 's1', name: 'MSN', units: [] }], dailyLogs: [] };
  const enc = C.encodeSectionForUpload('nursing-tracker-v6', data, { limits: C.DEFAULT_SERVER_LIMITS });
  assert.equal(enc.mode, 'plain');
  assert.equal(enc.manifest, data);
  assert.deepEqual(enc.chunks, {});
});

test('4.5 MB JSON section automatically compresses into a single gzip-inline row with exact round-trip', async () => {
  const topics = Array.from({ length: 1800 }, (_, i) => ({
    id: `t-${i}`,
    name: `Nursing Pharmacology Topic ${i} 💊`,
    completed: i % 2 === 0,
    difficulty: 'Medium',
    notes: 'Repeated high-yield NORCET clinical pearls and drug mechanisms. '.repeat(35),
    timeSpent: 30,
    timeEntries: [{ date: '2026-12-10', minutes: 30 }],
  }));
  const huge = { subjects: [{ id: 's1', name: 'Pharm', units: [{ id: 'u1', name: 'U1', subTopics: topics }] }], dailyLogs: [] };
  const rawBytes = C.estimateJsonbBytes(huge);
  assert.ok(rawBytes > 4 * 1024 * 1024, `expected > 4 MB, got ${rawBytes}`);

  const enc = C.encodeSectionForUpload('nursing-tracker-v6', huge, { limits: C.DEFAULT_SERVER_LIMITS });
  assert.equal(enc.mode, 'gzip-inline');
  assert.ok(enc.wireBytes < 4 * 1024 * 1024, 'compressed row must easily fit under 4 MB');
  assert.ok(enc.savingsPct >= 75, `expected huge savings, got ${enc.savingsPct}%`);
  assert.deepEqual(enc.chunks, {});

  const decoded = await C.decodeSectionEnvelope('nursing-tracker-v6', enc.manifest);
  assert.deepEqual(decoded, huge);
});

test('large incompressible payload splits into safe gzip-chunked rows and reassembles cleanly', async () => {
  // Pseudo-random base64 string cannot compress meaningfully — forces multi-chunk mode.
  const noise = crypto.randomBytes(3_200_000).toString('base64');
  const blobObj = { subjects: [{ id: 's1', name: 'Noise', image: `data:image/jpeg;base64,${noise}`, units: [] }], dailyLogs: [] };

  const enc = C.encodeSectionForUpload('nursing-tracker-v6', blobObj, {
    limits: C.DEFAULT_SERVER_LIMITS,
    chunkTargetBytes: 1_000_000,
  });
  assert.equal(enc.mode, 'gzip-chunked');
  assert.ok(enc.manifest.chunkCount >= 2);
  assert.equal(Object.keys(enc.chunks).length, enc.manifest.chunkCount);
  for (const [ck, row] of Object.entries(enc.chunks)) {
    assert.match(ck, C.KEY_REGEX);
    assert.ok(C.estimateJsonbBytes(row) < 1_050_000);
  }

  const decoded = await C.decodeSectionEnvelope('nursing-tracker-v6', enc.manifest, async needed => {
    const out = {};
    for (const k of needed) out[k] = enc.chunks[k];
    return out;
  });
  assert.deepEqual(decoded, blobObj);

  // Missing chunk must throw instead of silently returning corrupt/empty data.
  await assert.rejects(
    () => C.decodeSectionEnvelope('nursing-tracker-v6', enc.manifest, async () => ({})),
    /incomplete_chunked_section/,
  );

  // Checksum mismatch must throw.
  await assert.rejects(
    () => C.decodeSectionEnvelope(
      'nursing-tracker-v6',
      { ...enc.manifest, sha: 'badhash' },
      async needed => Object.fromEntries(needed.map(k => [k, enc.chunks[k]])),
    ),
    /checksum mismatch/,
  );
});

test('auto-uncompress hysteresis returns compressed section to plain JSON once safely under limit', () => {
  const small = { subjects: [{ id: 's1', name: 'MSN', units: [] }], dailyLogs: [] };
  const enc = C.encodeSectionForUpload('nursing-tracker-v6', small, {
    limits: { maxSectionBytes: 16 * 1024 * 1024, maxAccountBytes: 64 * 1024 * 1024, maxSections: 200, supportsChunks: true },
    wasCompressed: true,
  });
  assert.equal(enc.mode, 'plain');
});

test('multi-MB JSON compresses via gzip-inline even on a 16 MB server (prevents Free-tier statement_timeout)', async () => {
  const big = {
    subjects: [{
      id: 's1',
      name: 'MSN',
      units: [{
        id: 'u1',
        name: 'U1',
        subTopics: Array.from({ length: 600 }, (_, i) => ({
          id: `t-${i}`,
          name: `Topic ${i}`,
          notes: 'High yield nursing notes repeated for realistic compression testing. '.repeat(25),
        })),
      }],
    }],
    dailyLogs: [],
  };
  const rawBytes = C.estimateJsonbBytes(big);
  assert.ok(rawBytes > 1_000_000 && rawBytes < 4_000_000, `expected 1-4 MB, got ${rawBytes}`);

  const enc = C.encodeSectionForUpload('nursing-tracker-v6', big, {
    limits: { maxSectionBytes: 16 * 1024 * 1024, maxAccountBytes: 64 * 1024 * 1024, maxSections: 200, supportsChunks: true },
  });
  assert.equal(enc.mode, 'gzip-inline');
  assert.ok(enc.wireBytes < 200_000, `expected compact gzip payload, got ${enc.wireBytes}`);
  const decoded = await C.decodeSectionEnvelope('nursing-tracker-v6', enc.manifest);
  assert.deepEqual(decoded, big);
});

test('device-only data: attachment URLs are stripped from wire copy and restored locally without mutation', () => {
  const pdfUrl = `data:application/pdf;base64,${'A'.repeat(10000)}`;
  const tracker = {
    subjects: [{
      id: 's1',
      name: 'Anatomy',
      image: 'data:image/jpeg;base64,COVER',
      units: [{
        id: 'u1',
        name: 'Bones',
        subTopics: [{
          id: 't1',
          name: 'Femur',
          attachments: [
            { id: 'att-1', name: 'notes.pdf', size: 7500, type: 'application/pdf', uploadedAt: '2026-12-19', url: pdfUrl },
            { id: 'att-2', name: 'img.jpg', size: 120, type: 'image/jpeg', uploadedAt: '2026-12-19', url: '/__files/f_abc' },
          ],
        }],
      }],
    }],
    dailyLogs: [],
  };

  const urlMap = C.extractLocalAttachmentUrls(tracker);
  assert.equal(urlMap.size, 1);
  assert.equal(urlMap.get('att-1'), pdfUrl);

  const wire = C.toWireSection('nursing-tracker-v6', tracker);
  assert.equal(wire.subjects[0].units[0].subTopics[0].attachments[0].url, '');
  assert.equal(wire.subjects[0].units[0].subTopics[0].attachments[1].url, '/__files/f_abc');
  assert.equal(wire.subjects[0].image, 'data:image/jpeg;base64,COVER');
  // Original untouched!
  assert.equal(tracker.subjects[0].units[0].subTopics[0].attachments[0].url, pdfUrl);

  const restored = C.restoreLocalAttachmentUrls(wire, urlMap);
  assert.equal(restored.subjects[0].units[0].subTopics[0].attachments[0].url, pdfUrl);
});

test('analyzeAllSections & compactDataUrlMap exclude attachments and find heavy embedded images', () => {
  const bigImg = `data:image/png;base64,${'B'.repeat(150_000)}`;
  const bigPdf = `data:application/pdf;base64,${'C'.repeat(200_000)}`;
  const sections = {
    'nursing-tracker-v6': {
      subjects: [{
        id: 's1',
        name: 'OBG',
        image: bigImg,
        units: [{
          id: 'u1',
          name: 'U1',
          subTopics: [{
            id: 't1',
            name: 'T1',
            attachments: [{ id: 'a1', name: 'p.pdf', size: 150000, type: 'application/pdf', uploadedAt: '', url: bigPdf }],
          }],
        }],
      }],
      dailyLogs: [],
    },
  };

  const report = C.analyzeAllSections(sections);
  assert.equal(report.totalInlineImageBytes, bigImg.length);
  assert.equal(report.totalInlineAttachmentBytes, bigPdf.length);
  assert.equal(report.items[0].topSubjects[0].name, 'OBG');
  assert.ok(report.totalWireCandidateBytes < report.totalRawBytes);

  const urls = C.collectOptimizableImageUrls(sections, 120_000);
  assert.deepEqual(urls, [bigImg]);

  const compacted = C.compactDataUrlMap(sections, new Map([[bigImg, 'data:image/webp;base64,TINY']]));
  assert.equal(compacted['nursing-tracker-v6'].subjects[0].image, 'data:image/webp;base64,TINY');
  assert.equal(compacted['nursing-tracker-v6'].subjects[0].units[0].subTopics[0].attachments[0].url, bigPdf);
});

test('humanRejectionMessage and toCloudError produce accurate, actionable errors', () => {
  const msg = C.humanRejectionMessage('nursing-tracker-v6', 'section_too_large', { bytes: 4_500_000, limit: 4_194_304 });
  assert.match(msg, /nursing-tracker-v6/);
  assert.match(msg, /4\.29 MB/);
  assert.match(msg, /4\.00 MB/);

  const abortErr = toCloudError({ name: 'AbortError', message: 'The operation was aborted.', status: 0 });
  assert.equal(abortErr.code, 'timeout');

  const stmtTimeout = toCloudError({ code: '57014', message: 'canceling statement due to statement timeout' });
  assert.equal(stmtTimeout.code, 'timeout');
  assert.equal(stmtTimeout.status, 504);

  const tooBig = toCloudError({ status: 413, message: 'Payload Too Large' });
  assert.equal(tooBig.code, 'payload_too_large');
  assert.equal(tooBig.status, 413);
});

test('lone UTF-16 surrogates compress/decode cleanly and legacy mismatch self-heals on repairLegacyChecksum', async () => {
  const { gzipSync, strToU8 } = await import('fflate');
  // Truncated surrogate pair (half of 🎉 '\uD83C\uDF89') simulating string slicing in notes.
  const lonePayload = {
    subjects: [{
      id: 's-surr',
      name: 'Surgery \uD83C',
      units: [],
    }],
    dailyLogs: [],
  };

  // Fresh upload with forceCompress produces canonical UTF-8 hash that round-trips cleanly.
  // JSON.stringify escapes lone surrogates (`\ud83c`), and raw non-escaped surrogate strings decode cleanly too.
  const enc = C.encodeSectionForUpload('nursing-tracker-v6', lonePayload, { forceCompress: true });
  const dec = await C.decodeSectionEnvelope('nursing-tracker-v6', enc.manifest);
  assert.equal(dec.subjects[0].name, 'Surgery \uD83C');

  // Legacy manifest bug simulation: old client hashed raw JSON (containing unescaped surrogate)
  // BEFORE strToU8 replaced lone surrogates with U+FFFD, leaving crc valid and sha mismatched.
  const rawOldJson = '{"subjects":[{"id":"s-surr","name":"Surgery \uD83C","units":[]}],"dailyLogs":[]}';
  const gz = gzipSync(strToU8(rawOldJson), { level: 6 });
  const legacyManifest = {
    __rjCodec: 'gzip-b64-v1',
    rawBytes: strToU8(rawOldJson).length,
    gzBytes: gz.length,
    sha: 'legacy00deadbeef',
    data: Buffer.from(gz).toString('base64'),
  };
  let repairedKey = null;
  const repaired = await C.decodeSectionEnvelope('nursing-tracker-v6', legacyManifest, undefined, {
    repairLegacyChecksum: true,
    onChecksumMismatch: k => { repairedKey = k; },
  });
  assert.equal(repairedKey, 'nursing-tracker-v6');
  assert.equal(repaired.subjects[0].name, 'Surgery \uFFFD');

  // analyzeAllSections reflects compressed wire estimate cleanly.
  const rep = C.analyzeAllSections(
    {
      'nursing-tracker-v6': {
        subjects: [{ id: 's1', name: 'MSN', units: [{ id: 'u1', name: 'U1', subTopics: Array.from({ length: 700 }, (_, i) => ({ id: `t${i}`, name: `T${i}`, notes: 'High yield pharmacology note '.repeat(45) })) }] }],
        dailyLogs: [],
      },
    },
    { maxSectionBytes: 4 * 1024 * 1024, maxAccountBytes: 12 * 1024 * 1024, maxSections: 40, supportsChunks: false },
  );
  assert.equal(rep.items[0].willCompress, true);
  assert.ok(rep.items[0].estimatedCloudBytes < rep.items[0].wireCandidateBytes / 4);
  assert.ok(rep.accountPct < 20);
});

test('toWireSection strips device-only appearance/sound fields from nursing-settings-v2 while preserving essential study goals', () => {
  const fullSettings = {
    theme: 'rose',
    themeMode: 'dark',
    glassTone: 'dark',
    fontScale: 'large',
    highContrast: true,
    pomodoroAmbient: 'rain',
    textSizes: { unit: 18, module: 16, topic: 15 },
    density: 'compact',
    universalFontSizes: { unitFontSize: '18px' },
    lastBackupDate: '2027-01-01',
    pomodoroSettings: { focusMin: 30, shortBreakMin: 5, longBreakMin: 15, autoStartBreaks: true, soundEnabled: false },
    studyGoals: { dailyHours: 6, dailyTopics: 8, weeklyHours: 35, weeklyTopics: 50, monthlyHours: 140, monthlyTopics: 180 },
    studentMode: 'nursing',
  };
  const wire = C.toWireSection('nursing-settings-v2', fullSettings);
  assert.equal('theme' in wire, false);
  assert.equal('themeMode' in wire, false);
  assert.equal('fontScale' in wire, false);
  assert.equal('density' in wire, false);
  assert.equal('textSizes' in wire, false);
  assert.equal('soundEnabled' in wire.pomodoroSettings, false);
  assert.equal(wire.pomodoroSettings.focusMin, 30);
  assert.deepEqual(wire.studyGoals, fullSettings.studyGoals);

  const localPrefs = C.extractLocalDeviceSettings({
    theme: 'amber',
    themeMode: 'light',
    density: 'spacious',
    pomodoroSettings: { focusMin: 25, soundEnabled: true },
  });
  const restored = C.restoreLocalDeviceSettings(
    { theme: 'emerald', fontScale: 'small', pomodoroSettings: { focusMin: 45, soundEnabled: false }, studyGoals: { dailyTopics: 12 } },
    localPrefs,
  );
  assert.equal(restored.theme, 'amber', 'remote legacy theme must never overwrite device theme');
  assert.equal(restored.themeMode, 'light');
  assert.equal(restored.density, 'spacious');
  assert.equal('fontScale' in restored, false, 'unowned remote device-only fields must never leak onto another device');
  assert.equal(restored.pomodoroSettings.focusMin, 45);
  assert.equal(restored.pomodoroSettings.soundEnabled, true);
  assert.equal(restored.studyGoals.dailyTopics, 12);
});
