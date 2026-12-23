import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { AUTH_STORAGE_KEY, authStorage } from '../local/authStorage';
import type { KeyValueStore } from '../local/storage';
import { REQUEST_TIMEOUT_MS, timeoutFetch } from './timeoutFetch';

/**
 * null when the env vars are missing (e.g. not registered in Vercel; named in the console only) — the app then says it is
 * not set up instead of crashing at import time. PKCE keeps auth codes in the query string (the hash is the
 * router's); detectSessionInUrl is off because OwnerApp exchanges the code itself, exactly once.
 * Every request made through this client fails as `network` after REQUEST_TIMEOUT_MS.
 */
export function createSupabase(store: KeyValueStore): SupabaseClient | null {
  const url = import.meta.env.VITE_SUPABASE_URL;
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    console.error('VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY were not set when this build was made.');
    return null;
  }
  return createClient(url, key, {
    global: { fetch: timeoutFetch(REQUEST_TIMEOUT_MS) },
    auth: {
      flowType: 'pkce',
      detectSessionInUrl: false,
      persistSession: true,
      autoRefreshToken: true,
      storage: authStorage(store),
      storageKey: AUTH_STORAGE_KEY,
    },
  });
}
