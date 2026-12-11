import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

/** True when the Supabase project credentials are present at build time. */
export const isOnlineEnabled = Boolean(url && anonKey);

/**
 * Shared Supabase client. `null` when the project is not configured, so the
 * arcade still works offline with local-only play.
 */
export const supabase: SupabaseClient | null = url && anonKey
  ? createClient(url, anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    })
  : null;
