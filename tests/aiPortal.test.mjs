import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_PORTAL_SETTINGS,
  OFFICIAL_PACKAGES,
  PORTAL_SETTINGS_KEY,
  QUICK_PROMPTS,
  SHARE_TARGETS,
  buildContextFileName,
  formatLocalDate,
  getStarterPrompt,
  normalizePortalSettings,
} from '../src/platform/aiPortal/portalLogic.mjs';
import { containsSecretPattern, redactValue, scrubText } from '../src/platform/aiPortal/redactionLogic.mjs';
import { COMPACT_MAX_BYTES, SMART_MAX_BYTES, buildPortalContext, utf8Bytes } from '../src/platform/aiPortal/contextLogic.mjs';
import { buildRequest } from '../src/platform/aiProviders.mjs';
import { loadTs, closeLoader } from './_load.mjs';

const root = path.resolve(import.meta.dirname, '..');

function makeHugeSubjects(subjectCount = 8, unitsPerSubject = 6, topicsPerUnit = 18) {
  const subjects = [];
  for (let s = 0; s < subjectCount; s++) {
    const units = [];
    for (let u = 0; u < unitsPerSubject; u++) {
      const subTopics = [];
      for (let t = 0; t < topicsPerUnit; t++) {
        subTopics.push({
          id: `s${s}-u${u}-t${t}`,
          name: `Clinical Nursing Topic ${s}-${u}-${t} Comprehensive Management & High-Yield Care Protocol`,
          completed: t % 3 === 0,
          difficulty: t % 3 === 1 ? 'Hard' : t % 2 === 0 ? 'Easy' : 'Medium',
          important: t % 4 === 0,
          norcetRelevance: t % 5 === 0 ? 'High' : 'Med',
          timeSpent: 25,
          notes: `Long personal study note ${s}-${u}-${t} explaining pathophysiology, drugs, and nursing interventions in detail.`,
          attachments: [{ id: `att-${t}`, name: 'scan.png', size: 99999, type: 'image/png', url: 'data:image/png;base64,' + 'A'.repeat(120) }],
          revisions: t % 3 === 0 ? { R1: { status: 'complete', timeSpent: 10, timeEntries: [] } } : {},
        });
      }
      units.push({ id: `u${s}-${u}`, name: `Unit ${u + 1}: Core Module`, subTopics });
    }
    subjects.push({ id: `s${s}`, name: `Subject ${s + 1} Nursing`, shortName: `SUB${s + 1}`, examDate: '2027-02-15', units });
  }
  return subjects;
}

test('share target registry, defaults, & quick prompts match spec', () => {
  assert.deepEqual(SHARE_TARGETS.map(p => p.id), ['claude', 'gemini', 'system']);
  assert.equal(OFFICIAL_PACKAGES.claude, 'com.anthropic.claude');
  assert.equal(OFFICIAL_PACKAGES.gemini, 'com.google.android.apps.bard');
  assert.equal(DEFAULT_PORTAL_SETTINGS.includeNotes, true);
  assert.equal(QUICK_PROMPTS.length, 6);
  assert.deepEqual(
    QUICK_PROMPTS.map(q => q.label),
    ['Plan my week', 'Weak topics', 'Revision schedule', 'NORCET readiness', "Explain today's topics", 'Motivate me with my streak'],
  );
  assert.match(getStarterPrompt('smart', 'RJ-Tracker-Context-2026-12-20.md', ['Streak']), /Smart Digest/);
});

test('settings migration handles empty, legacy, and malformed inputs', () => {
  assert.deepEqual(normalizePortalSettings(null), DEFAULT_PORTAL_SETTINGS);
  assert.deepEqual(normalizePortalSettings({ defaultEngine: 'claude', tier: 'compact', includeNotes: false, includeName: false }), {
    version: 1,
    contextTier: 'compact',
    includeName: false,
    includeNotes: false,
    includeMood: true,
    includeTimeLogs: true,
    includeDeadlines: true,
  });
  const bad = normalizePortalSettings({ provider: 'myspace', contextTier: 'huge', includeMood: 'yes' });
  assert.equal(bad.contextTier, 'smart');
  assert.equal(bad.includeNotes, true);
  assert.equal(bad.includeMood, true);
});

test('context filenames use local date, never UTC', () => {
  const localJustAfterMidnight = new Date(2026, 11, 20, 0, 15, 0);
  assert.equal(formatLocalDate(localJustAfterMidnight), '2026-12-20');
  assert.equal(buildContextFileName('smart', localJustAfterMidnight), 'RJ-Tracker-Context-2026-12-20.md');
  assert.equal(buildContextFileName('compact', localJustAfterMidnight), 'RJ-Tracker-Context-2026-12-20.md');
  assert.equal(buildContextFileName('full', localJustAfterMidnight), 'RJ-Tracker-Context-2026-12-20.json');
});

test('redaction strips passwords, tokens, Supabase keys, all AI API keys, emails, device IDs, and attachments', () => {
  const customCohere = 'CohereCustomSecretKey9876543210XYZ';
  const fixture = {
    name: 'Ravi Kumar',
    email: 'ravi.nurse@example.com',
    password: 'superSecretPassword123',
    supabaseKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiJ9.signatureHere123456',
    apiKeys: { gemini: 'AIzaSyD1234567890abcdefghijklmnop', anthropic: 'sk-ant-api03-1234567890abcdefghij', groq: 'gsk_1234567890abcdefghij' },
    deviceId: 'android-9988776655',
    userAgent: 'Mozilla/5.0 Android',
    attachments: [{ id: '1', url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAUA' }],
    notes: [
      'My gemini key is AIzaSyFAKE9876543210abcdefghijklmnop',
      'OpenAI sk-proj-ABCDEFGHIJKLMNOPQRSTUVWXYZ123456',
      'Anthropic sk-ant-FAKE1234567890abcdefghij',
      'Groq gsk_FAKE1234567890abcdefghij',
      'GitHub github_pat_11ABCDEFGH_1234567890abcdef',
      'Custom cohere ' + customCohere,
      'Email student@hospital.org',
      'password=myPlainPassword!',
      'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.abcdef123456.xyz789',
      'Img data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/',
    ].join('\n'),
  };

  const res = redactValue(fixture, { extraSecrets: [customCohere] });
  const serialized = JSON.stringify(res.value);
  assert.ok(res.redactedCount >= 10);
  assert.equal(res.value.name, 'Ravi Kumar');
  for (const forbidden of [
    'ravi.nurse@example.com',
    'student@hospital.org',
    'superSecretPassword123',
    'myPlainPassword!',
    'AIzaSyD1234567890abcdefghijklmnop',
    'AIzaSyFAKE9876543210abcdefghijklmnop',
    'sk-ant-api03-1234567890abcdefghij',
    'sk-ant-FAKE1234567890abcdefghij',
    'sk-proj-ABCDEFGHIJKLMNOPQRSTUVWXYZ123456',
    'gsk_FAKE1234567890abcdefghij',
    'github_pat_11ABCDEFGH_1234567890abcdef',
    customCohere,
    'android-9988776655',
    'Mozilla/5.0',
    'data:image/png;base64',
    'data:image/jpeg;base64',
    'signatureHere123456',
  ]) {
    assert.ok(!serialized.includes(forbidden), `LEAKED secret: ${forbidden}`);
  }
  assert.equal(containsSecretPattern('Clean nursing note on APGAR scoring.', [customCohere]), false);
  assert.equal(scrubText('Normal heart rate 60-100 bpm').redactedCount, 0);
});

test('context builder enforces size caps, deterministic ordering, R1–R4, privacy toggles, and zero secret leaks across all 3 tiers', () => {
  const huge = makeHugeSubjects(10, 6, 15);
  // Inject a secret & email inside a topic name to verify scrubbing even in non-note fields
  huge[0].units[0].subTopics[0].name = 'Pre-eclampsia AIzaSyLEAKTEST1234567890abcdefg nurse@test.com';
  const now = new Date(2026, 11, 20, 9, 30, 0);
  const dayMinutes30 = Array.from({ length: 30 }, (_, i) => ({
    date: `2026-11-${String((i % 28) + 1).padStart(2, '0')}`,
    minutes: 45 + (i % 5) * 15,
    topicsCompleted: i % 3,
    mood: i === 29 ? 'Motivated' : 'Happy',
  }));
  const shared = {
    now,
    appVersion: 'v23.5.0',
    userName: 'Priya',
    subjects: huge,
    dailyLogs: [{ date: '2026-12-20', hoursStudied: 2, topicsCompleted: 3, mood: 'Motivated', notes: 'Secret note password=abc12345' }],
    exams: [{ id: 'e1', label: 'NORCET 10', date: '2027-01-19', subjects: ['s0'], color: '#000', emoji: '🎯' }],
    settings: { studyGoals: { dailyHours: 4, dailyTopics: 6, weeklyHours: 24, weeklyTopics: 35, monthlyHours: 96, monthlyTopics: 140 } },
    metrics: { streak: 12, totalMinutes: 1850, todayMinutes: 120, todayTopicsDone: 3, xp: 1420, level: { level: 7, title: 'Clinical Learner' }, dayMinutes30, mcq: { total: 50, correct: 40 } },
    extraSecrets: ['MyCustomTopSecretToken42'],
  };

  const smart1 = buildPortalContext({ ...shared, tier: 'smart', options: { includeName: true, includeNotes: false, includeMood: true, includeTimeLogs: true, includeDeadlines: true } });
  const smart2 = buildPortalContext({ ...shared, tier: 'smart', options: { includeName: true, includeNotes: false, includeMood: true, includeTimeLogs: true, includeDeadlines: true } });
  assert.equal(smart1.content, smart2.content, 'Smart Digest must be deterministic');
  assert.ok(utf8Bytes(smart1.content) <= SMART_MAX_BYTES, `Smart exceeded 60 KB: ${smart1.bytes}`);
  assert.equal(smart1.fileName, 'RJ-Tracker-Context-2026-12-20.md');
  assert.ok(smart1.content.includes('Priya'));
  assert.ok(smart1.content.includes('Streak: **12 days**'));
  assert.ok(smart1.content.includes('Revision Status (R1–R4)'));
  assert.ok(smart1.content.includes('Last 14d pace:'));
  assert.ok(smart1.content.includes('Best recent day:'));
  assert.ok(smart1.content.includes('NORCET 10'));
  assert.ok(smart1.content.includes('…+'), 'Huge syllabus should include truncation marker');
  assert.ok(!smart1.content.includes('AIzaSyLEAKTEST1234567890abcdefg'));
  assert.ok(!smart1.content.includes('nurse@test.com'));
  assert.ok(!smart1.content.includes('Long personal study note'), 'Notes excluded when includeNotes=false');

  const compact = buildPortalContext({ ...shared, tier: 'compact', options: { includeName: false, includeNotes: false, includeMood: false, includeTimeLogs: false, includeDeadlines: false } });
  assert.ok(utf8Bytes(compact.content) <= COMPACT_MAX_BYTES, `Compact exceeded 15 KB: ${compact.bytes}`);
  assert.ok(!compact.content.includes('Priya'), 'Name excluded when includeName=false');
  assert.ok(!compact.content.includes('NORCET 10'), 'Deadlines excluded when includeDeadlines=false');
  assert.ok(!compact.content.includes('## Study Time'), 'Time logs excluded when includeTimeLogs=false');
  assert.ok(!compact.content.includes('## Mood'), 'Mood excluded when includeMood=false');

  const full = buildPortalContext({ ...shared, tier: 'full', options: { includeName: true, includeNotes: true, includeMood: true, includeTimeLogs: true, includeDeadlines: true } });
  assert.equal(full.fileName, 'RJ-Tracker-Context-2026-12-20.json');
  const parsed = JSON.parse(full.content);
  assert.equal(parsed._attachmentsExcluded, true);
  assert.ok(!full.content.includes('data:image/png;base64'));
  assert.ok(!full.content.includes('AIzaSyLEAKTEST1234567890abcdefg'));
  assert.ok(!full.content.includes('nurse@test.com'));
  assert.ok(!full.content.includes('abc12345'));
  assert.equal(parsed.subjects[0].units[0].subTopics[0].attachments, undefined);
});

test('Anthropic request uses ephemeral prompt caching when contextBlock is passed', () => {
  const cached = buildRequest('anthropic', {
    key: 'sk-ant-test',
    model: 'claude-sonnet-5-5',
    system: 'BASE',
    contextBlock: 'STUDY_DIGEST',
    messages: [{ role: 'user', content: 'hi' }],
    maxTokens: 500,
  });
  const body = JSON.parse(cached.init.body);
  assert.ok(Array.isArray(body.system));
  assert.equal(body.system[0].text, 'BASE');
  assert.deepEqual(body.system[1], { type: 'text', text: 'STUDY_DIGEST', cache_control: { type: 'ephemeral' } });

  const plain = buildRequest('anthropic', {
    key: 'sk-ant-test',
    model: 'claude-sonnet-5-5',
    system: 'BASE',
    messages: [{ role: 'user', content: 'hi' }],
    maxTokens: 500,
  });
  assert.equal(JSON.parse(plain.init.body).system, 'BASE');
});

test('sync, backup, crash recovery, settings search index, and Android native contracts match spec', async () => {
  try {
    const { SYNC_SECTIONS } = await loadTs('src/platform/cloud/sections.ts');
    const syncKeys = SYNC_SECTIONS.map(s => s.key);
    assert.ok(syncKeys.includes(PORTAL_SETTINGS_KEY), 'AI Tutor context settings must sync');

    const { DATA_CATALOG } = await loadTs('src/platform/dataCatalog.ts');
    const catalogKeys = DATA_CATALOG.map(e => e.key);
    assert.ok(catalogKeys.includes(PORTAL_SETTINGS_KEY), 'AI Tutor context settings included in backups');

    const { SETTINGS_CATEGORIES } = await loadTs('src/lib/settingsSearchCatalog.ts');
    const ids = SETTINGS_CATEGORIES.flatMap(c => c.items.map(i => i.id));
    assert.ok(ids.includes('aiPortalContext'), 'missing settings search item: aiPortalContext');
    assert.ok(!ids.includes('aiPortalEngine'), 'obsolete WebView engine setting must be removed');
    assert.ok(!ids.includes('aiPortalSessions'), 'obsolete WebView sessions setting must be removed');

    const crash = fs.readFileSync(path.join(root, 'src/lib/crashRecovery.ts'), 'utf8');
    assert.ok(crash.includes('rj-ai-portal-consent-v1'), 'legacy consent key excluded from crash dumps');

    assert.equal(fs.existsSync(path.join(root, 'android-res/java/AiPortalManager.java')), false, 'embedded WebView AiPortalManager must be deleted');

    const mainJava = fs.readFileSync(path.join(root, 'android-res/MainActivity.java'), 'utf8');
    assert.ok(mainJava.includes('controller.hide(WindowInsetsCompat.Type.statusBars())'), 'Android status bar (clock/network/battery) must be hidden');
    assert.ok(mainJava.includes('BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE'), 'transient status bar swipe behavior must be enabled');
    assert.ok(mainJava.includes('aiPortalShareToApp('), 'native file share to Claude/Gemini must exist');
    assert.ok(mainJava.includes('com.anthropic.claude') && mainJava.includes('com.google.android.apps.bard'), 'Claude & Gemini share packages must be configured');
    assert.ok(!mainJava.includes('aiPortalShow('), 'embedded WebView aiPortalShow must be removed');
  } finally {
    await closeLoader();
  }
});
