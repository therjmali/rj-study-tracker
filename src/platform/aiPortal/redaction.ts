/**
 * Runtime secret collector + redaction exports for AI Portal digests.
 * Pulls live API keys from `src/platform/ai.ts` so even non-standard key formats are stripped if pasted into notes.
 */
import { getAiSettings } from '@/platform/ai';
import { containsSecretPattern, redactValue, scrubText } from './redactionLogic.mjs';

export { containsSecretPattern, redactValue, scrubText };

export function getRuntimeSecrets(): string[] {
  const out: string[] = [];
  try {
    const keys = getAiSettings().keys ?? {};
    for (const v of Object.values(keys)) {
      if (typeof v === 'string' && v.trim().length >= 6) out.push(v.trim());
    }
  } catch { /* ignore */ }
  return out;
}
