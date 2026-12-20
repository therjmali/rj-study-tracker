/**
 * AI Portal provider registry, URL allowlist, quick prompts, and settings migration.
 * Pure ES module (no DOM, no React) so Node unit tests import it directly.
 */

export const PORTAL_SETTINGS_VERSION = 1;
export const PORTAL_SETTINGS_KEY = 'rj-ai-portal-settings-v1';
export const PORTAL_CONSENT_KEY = 'rj-ai-portal-consent-v1';

/** Strict HTTPS allowlist for in-app navigation inside the Claude & Gemini WebViews. */
export const ALLOWLIST_HOSTS = [
  'claude.ai',
  'anthropic.com',
  'gemini.google.com',
  'accounts.google.com',
  'google.com',
  'gstatic.com',
  'googleusercontent.com',
];

export const OFFICIAL_PACKAGES = {
  claude: 'com.anthropic.claude',
  gemini: 'com.google.android.apps.bard',
};

export const PORTAL_PROVIDERS = [
  {
    id: 'ai-in-app',
    label: 'AI in App',
    shortLabel: 'AI in App',
    kind: 'api',
    url: '',
    color: '#6366F1',
    description: 'Uses your own API key (Gemini, Groq, GPT, Claude, Cohere)',
    supportsWebView: false,
    supportsAutoAttach: true,
    officialPackage: null,
  },
  {
    id: 'claude',
    label: 'Claude',
    shortLabel: 'Claude',
    kind: 'web',
    url: 'https://claude.ai/new',
    color: '#D97757',
    description: 'Sign in to your Claude account (claude.ai)',
    supportsWebView: true,
    supportsAutoAttach: false,
    officialPackage: OFFICIAL_PACKAGES.claude,
  },
  {
    id: 'gemini',
    label: 'Gemini',
    shortLabel: 'Gemini',
    kind: 'web',
    url: 'https://gemini.google.com/app',
    color: '#4285F4',
    description: 'Sign in to your Gemini account (gemini.google.com)',
    supportsWebView: true,
    supportsAutoAttach: false,
    officialPackage: OFFICIAL_PACKAGES.gemini,
  },
];

export const PORTAL_PROVIDER_IDS = PORTAL_PROVIDERS.map(p => p.id);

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
  provider: 'ai-in-app',
  contextTier: 'smart',
  includeName: true,
  includeNotes: false,
  includeMood: true,
  includeTimeLogs: true,
  includeDeadlines: true,
};

const VALID_TIERS = new Set(['smart', 'compact', 'full']);

export function getPortalProvider(id, extraProviders = []) {
  return extraProviders.find(p => p.id === id)
    ?? PORTAL_PROVIDERS.find(p => p.id === id)
    ?? PORTAL_PROVIDERS[0];
}

export function isExternalProviderId(id) {
  return id === 'claude' || id === 'gemini';
}

/** Strict HTTPS allowlist check. Never allows HTTP, javascript:, data:, or suffix-spoofed hosts. */
export function isUrlAllowed(rawUrl, extraHosts = []) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (!host) return false;
  const list = extraHosts.length ? [...ALLOWLIST_HOSTS, ...extraHosts] : ALLOWLIST_HOSTS;
  return list.some(allowed => {
    const clean = String(allowed).toLowerCase().replace(/^\*\./, '').replace(/\.$/, '');
    return host === clean || host.endsWith(`.${clean}`);
  });
}

/** Normalize and migrate persisted portal settings from older or malformed shapes. */
export function normalizePortalSettings(raw) {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_PORTAL_SETTINGS };
  const candidateProvider = typeof raw.provider === 'string'
    ? raw.provider
    : (typeof raw.defaultEngine === 'string' ? raw.defaultEngine : DEFAULT_PORTAL_SETTINGS.provider);
  const provider = PORTAL_PROVIDER_IDS.includes(candidateProvider) ? candidateProvider : DEFAULT_PORTAL_SETTINGS.provider;

  const candidateTier = typeof raw.contextTier === 'string'
    ? raw.contextTier
    : (typeof raw.tier === 'string' ? raw.tier : DEFAULT_PORTAL_SETTINGS.contextTier);
  const contextTier = VALID_TIERS.has(candidateTier) ? candidateTier : DEFAULT_PORTAL_SETTINGS.contextTier;

  const bool = (val, fallback) => (typeof val === 'boolean' ? val : fallback);

  return {
    version: PORTAL_SETTINGS_VERSION,
    provider,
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
