/**
 * The single Supabase client.
 *
 * supabase-js stores the session, refreshes the access token before it expires
 * and attaches it to every request. We only customise *where* the session is kept
 * so the existing “Keep me signed in” switch (sessionStorage vs localStorage) still works.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { CloudConfigError, getSupabaseAnonKey, getSupabaseUrl, isCloudConfigured } from './config';
import { isEphemeral } from './session';

const authStorage = {
  getItem(key: string): string | null {
    try { return sessionStorage.getItem(key) ?? localStorage.getItem(key); } catch { return null; }
  },
  setItem(key: string, value: string): void {
    try {
      if (isEphemeral()) { localStorage.removeItem(key); sessionStorage.setItem(key, value); }
      else { sessionStorage.removeItem(key); localStorage.setItem(key, value); }
    } catch { /* storage full / blocked — the in-memory session still works */ }
  },
  removeItem(key: string): void {
    try { sessionStorage.removeItem(key); localStorage.removeItem(key); } catch { /* ignore */ }
  },
};

export const SUPABASE_AUTH_STORAGE_KEY = 'rj-supabase-auth-v1';
const STORAGE_KEY = SUPABASE_AUTH_STORAGE_KEY;

/**
 * Remove the saved Supabase session from this device no matter what.
 * supabase-js keeps the session when its server-side sign-out call fails (offline, timeout, 5xx),
 * which would silently sign the user back in after a reload — so logging out never relies on it.
 */
export function clearSupabaseSession(): void {
  for (const key of [STORAGE_KEY, `${STORAGE_KEY}-code-verifier`, `${STORAGE_KEY}-user`]) authStorage.removeItem(key);
}

let client: SupabaseClient | null = null;
let clientPromise: Promise<SupabaseClient> | null = null;

/** Lazily loads `@supabase/supabase-js` on first actual cloud call so cold boot skips parsing ~220 KB of SDK JS. */
export async function getSupabase(): Promise<SupabaseClient> {
  if (client) return client;
  if (!isCloudConfigured()) throw new CloudConfigError('Cloud sync is not set up in this build.');
  if (!clientPromise) {
    clientPromise = import('@supabase/supabase-js').then(({ createClient }) => {
      client = createClient(getSupabaseUrl(), getSupabaseAnonKey(), {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: false,
          storageKey: STORAGE_KEY,
          storage: authStorage,
        },
      });
      return client;
    }).catch(err => {
      clientPromise = null;
      throw err;
    });
  }
  return clientPromise;
}
