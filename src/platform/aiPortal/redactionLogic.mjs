/**
 * Mandatory secret & PII redaction for every AI Portal context digest and full JSON export.
 * Pure ES module (no DOM, no React) so unit tests exercise secret-bearing fixtures directly.
 */

const SECRET_KEY_EXACT = new Set([
  'password',
  'passwd',
  'passphrase',
  'secret',
  'secrets',
  'token',
  'accesstoken',
  'refreshtoken',
  'idtoken',
  'sessiontoken',
  'authtoken',
  'pushtoken',
  'fcmtoken',
  'apikey',
  'apikeys',
  'keys',
  'key',
  'supabasekey',
  'supabaseurl',
  'anonkey',
  'servicerole',
  'servicerolekey',
  'authorization',
  'auth',
  'cookie',
  'cookies',
  'session',
  'sessions_auth',
  'jwt',
  'bearer',
  'credential',
  'credentials',
  'email',
  'useremail',
  'deviceid',
  'deviceinfo',
  'useragent',
  'androidid',
  'installationid',
  'raw',
  'files',
  'attachments',
  'avatar',
  'coverimage',
  'backgroundimage',
  'iconurl',
  'image',
  'rjaisettingsv1',
  'rjaiportalconsentv1',
  'consent',
]);

const SECRET_KEY_PATTERN = /(password|passwd|passphrase|secret|access[_-]?token|refresh[_-]?token|id[_-]?token|session[_-]?token|auth[_-]?token|push[_-]?token|fcm[_-]?token|api[_-]?key|supabase[_-]?(?:key|url|anon|service)|service[_-]?role|authorization|cookie|credential|device[_-]?id|device[_-]?info|user[_-]?agent|android[_-]?id|installation[_-]?id|rj-ai-settings|rj-ai-portal-consent|sb-auth-token)/i;

const TEXT_RULES = [
  { category: 'api-key', re: /\bAIza[0-9A-Za-z_-]{20,}\b/g },
  { category: 'api-key', re: /\bsk-ant-[0-9A-Za-z_-]{16,}\b/g },
  { category: 'api-key', re: /\bsk-(?:proj-|live-|test-)?[0-9A-Za-z_-]{20,}\b/g },
  { category: 'api-key', re: /\bgsk_[0-9A-Za-z_-]{16,}\b/g },
  { category: 'token', re: /\b(?:gh[pousr]_|github_pat_)[0-9A-Za-z_]{16,}\b/g },
  { category: 'token', re: /\bsb_(?:publishable|secret)_[0-9A-Za-z_-]{12,}\b/g },
  { category: 'token', re: /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}\b/gi },
  { category: 'token', re: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g },
  { category: 'credential', re: /\b((?:password|passwd|passphrase|api[_-]?key|secret|access[_-]?token|refresh[_-]?token|session[_-]?token|supabase[_-]?key|anon[_-]?key)\s*[:=]\s*["']?)([^\s"',;}\n]{4,})/gi, keepGroup1: true },
  { category: 'email', re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
  { category: 'attachment', re: /data:[a-zA-Z0-9.+/-]+;base64,[A-Za-z0-9+/=]{16,}/g },
];

const REDACTED = '[REDACTED]';

function normalizeKey(k) {
  return String(k || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildExtraMatchers(extraSecrets) {
  if (!Array.isArray(extraSecrets)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of extraSecrets) {
    if (typeof raw !== 'string') continue;
    const s = raw.trim();
    if (s.length < 6 || seen.has(s)) continue;
    seen.add(s);
    out.push(new RegExp(escapeRegExp(s), 'g'));
  }
  return out;
}

/** Scrub secrets, tokens, emails, and inline base64 payloads from any string. */
export function scrubText(text, extraSecrets = []) {
  if (typeof text !== 'string' || !text) {
    return { text: '', redactedCount: 0, strippedCategories: [] };
  }
  let out = text;
  let count = 0;
  const cats = new Set();

  for (const matcher of buildExtraMatchers(extraSecrets)) {
    out = out.replace(matcher, () => {
      count++;
      cats.add('known-secret');
      return REDACTED;
    });
  }

  for (const rule of TEXT_RULES) {
    if (rule.keepGroup1) {
      out = out.replace(rule.re, (_m, prefix) => {
        count++;
        cats.add(rule.category);
        return `${prefix}${REDACTED}`;
      });
    } else {
      out = out.replace(rule.re, () => {
        count++;
        cats.add(rule.category);
        return REDACTED;
      });
    }
  }

  return { text: out, redactedCount: count, strippedCategories: [...cats].sort() };
}

function isDeniedKey(key) {
  const raw = String(key || '');
  if (SECRET_KEY_PATTERN.test(raw)) return true;
  if (SECRET_KEY_EXACT.has(normalizeKey(raw))) return true;
  return false;
}

/**
 * Recursively clone and redact any JSON-like value.
 * Drops secret/PII/device-id/attachment keys and scrubs all nested strings.
 */
export function redactValue(input, opts = {}) {
  const extraSecrets = Array.isArray(opts.extraSecrets) ? opts.extraSecrets : [];
  let redactedCount = 0;
  const cats = new Set();
  const seen = new WeakSet();

  const walk = (val, depth) => {
    if (depth > 20 || val === null || val === undefined) return val;
    if (typeof val === 'string') {
      const s = scrubText(val, extraSecrets);
      redactedCount += s.redactedCount;
      for (const c of s.strippedCategories) cats.add(c);
      return s.text;
    }
    if (typeof val !== 'object') return val;
    if (seen.has(val)) return undefined;
    seen.add(val);

    if (Array.isArray(val)) {
      return val.map(item => walk(item, depth + 1)).filter(v => v !== undefined);
    }

    const out = {};
    for (const [k, v] of Object.entries(val)) {
      if (k === 'email' || k === 'userEmail') {
        redactedCount++;
        cats.add('email');
        continue;
      }
      if (k === 'attachments' || k === 'files') {
        if (Array.isArray(v) && v.length > 0) {
          redactedCount += v.length;
          cats.add('attachment');
        }
        continue;
      }
      if (isDeniedKey(k)) {
        if (v !== undefined && v !== null && v !== '') {
          redactedCount++;
          cats.add(/device|agent|android|install/i.test(k) ? 'device-id' : /key|secret|token|pass|auth|cookie|session|supabase/i.test(k) ? 'secret-field' : 'binary-or-private');
        }
        continue;
      }
      if (typeof v === 'string' && /^data:[a-zA-Z0-9.+/-]+;base64,/i.test(v)) {
        redactedCount++;
        cats.add('attachment');
        continue;
      }
      const next = walk(v, depth + 1);
      if (next !== undefined) out[k] = next;
    }
    return out;
  };

  const value = walk(input, 0);
  return { value, redactedCount, strippedCategories: [...cats].sort() };
}

/** Convenience helper returning true if no known secret patterns remain in serialized text. */
export function containsSecretPattern(text, extraSecrets = []) {
  if (typeof text !== 'string' || !text) return false;
  return scrubText(text, extraSecrets).redactedCount > 0;
}
