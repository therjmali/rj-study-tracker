/**
 * AI Tutor file-share targets, quick prompts, and context preference normalization.
 * Pure ES module (no DOM, no React) so Node unit tests import it directly.
 */

export const PORTAL_SETTINGS_VERSION = 1;
export const PORTAL_SETTINGS_KEY = 'rj-ai-portal-settings-v1';

export const OFFICIAL_PACKAGES = {
  claude: 'com.anthropic.claude',
  gemini: 'com.google.android.apps.bard',
};

export const SHARE_TARGETS = [
  {
    id: 'claude',
    label: 'Claude',
    color: '#D97757',
    description: 'Share study file & prompt directly into the Claude app',
    officialPackage: OFFICIAL_PACKAGES.claude,
  },
  {
    id: 'gemini',
    label: 'Gemini',
    color: '#4285F4',
    description: 'Share study file & prompt directly into the Gemini app',
    officialPackage: OFFICIAL_PACKAGES.gemini,
  },
  {
    id: 'system',
    label: 'Other AI app',
    color: '#6366F1',
    description: 'Open Android / system share sheet for any AI or notes app',
    officialPackage: null,
  },
];

export const QUICK_PROMPTS = [
  {
    id: 'plan-week',
    label: 'Plan my week',
    prompt: 'Using my RJ Tracker study data, build a realistic 7-day study plan prioritized by my weak topics, lowest-completion subjects, pending revisions, and upcoming exam deadlines.',
  },
  {
    id: 'weak-topics',
    label: 'Weak topics',
    prompt: 'Identify my top weak and high-priority pending topics from my RJ Tracker data, explain why each matters for my exam, and give me a focused attack order.',
  },
  {
    id: 'revision-schedule',
    label: 'Revision schedule',
    prompt: 'Analyze my R1–R4 revision status and SRS due counts from my RJ Tracker data, then design a concise revision schedule for the next 7 days.',
  },
  {
    id: 'norcet-readiness',
    label: 'NORCET readiness',
    prompt: 'Evaluate my NORCET readiness strictly from my RJ Tracker completion percentages, study pace, exam countdown, difficulty breakdown, and MCQ accuracy. Be honest about gaps and give concrete next steps.',
  },
  {
    id: 'todays-topics',
    label: "Explain today's topics",
    prompt: "Based on my RJ Tracker data, pick today's highest-priority pending or recently studied topics and give clear, exam-focused explanations with mnemonics and key points.",
  },
  {
    id: 'motivate-streak',
    label: 'Motivate me with my streak',
    prompt: 'Look at my real RJ Tracker streak, recent study time, and progress milestones. Give me an honest, energizing pep talk grounded in my actual numbers and one concrete win I can hit today.',
  },
];

export const DEFAULT_PORTAL_SETTINGS = {
  version: PORTAL_SETTINGS_VERSION,
  contextTier: 'smart',
  includeName: true,
  includeNotes: true,
  includeMood: true,
  includeTimeLogs: true,
  includeDeadlines: true,
};

const VALID_TIERS = new Set(['smart', 'compact', 'full']);

/** Normalize and migrate persisted AI Tutor context settings from older or malformed shapes. */
export function normalizePortalSettings(raw) {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_PORTAL_SETTINGS };

  const candidateTier = typeof raw.contextTier === 'string'
    ? raw.contextTier
    : (typeof raw.tier === 'string' ? raw.tier : DEFAULT_PORTAL_SETTINGS.contextTier);
  const contextTier = VALID_TIERS.has(candidateTier) ? candidateTier : DEFAULT_PORTAL_SETTINGS.contextTier;

  const bool = (val, fallback) => (typeof val === 'boolean' ? val : fallback);

  return {
    version: PORTAL_SETTINGS_VERSION,
    contextTier,
    includeName: bool(raw.includeName, DEFAULT_PORTAL_SETTINGS.includeName),
    includeNotes: bool(raw.includeNotes, DEFAULT_PORTAL_SETTINGS.includeNotes),
    includeMood: bool(raw.includeMood, DEFAULT_PORTAL_SETTINGS.includeMood),
    includeTimeLogs: bool(raw.includeTimeLogs, DEFAULT_PORTAL_SETTINGS.includeTimeLogs),
    includeDeadlines: bool(raw.includeDeadlines, DEFAULT_PORTAL_SETTINGS.includeDeadlines),
  };
}

export function getStarterPrompt(tier = 'smart', fileName = '', includedSections = []) {
  const tierLabel = tier === 'compact' ? 'Compact Digest' : tier === 'full' ? 'Full Study Data (JSON)' : 'Smart Digest';
  const sectionsLine = includedSections.length > 0 ? ` Included sections: ${includedSections.join(', ')}.` : '';
  const fileLine = fileName ? ` (${fileName})` : '';
  return `I've attached my RJ Tracker Pro study data — ${tierLabel}${fileLine}.${sectionsLine} Please read it carefully and use my exact numbers (never invent missing metrics) to personalize your answers for my exam preparation. Confirm briefly what you see and suggest my top 3 priorities today.`;
}

/** Local calendar date YYYY-MM-DD (never UTC). */
export function formatLocalDate(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function buildContextFileName(tier = 'smart', date = new Date()) {
  const ext = tier === 'full' ? 'json' : 'md';
  return `RJ-Tracker-Context-${formatLocalDate(date)}.${ext}`;
}
