import { createClient } from "@supabase/supabase-js";

let supabase;
let serverSupabase;

export function getDB() {
  if (!supabase) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    
    console.log(`[DB] Initializing Supabase client. NEXT_PUBLIC_SUPABASE_URL: ${url ? 'LOADED' : 'MISSING'}, NEXT_PUBLIC_SUPABASE_ANON_KEY: ${key ? 'LOADED' : 'MISSING'}`);
    
    supabase = createClient(url || '', key || '');
  }
  return supabase;
}

/**
 * Server-only Supabase client. Uses SUPABASE_SERVICE_ROLE_KEY when configured
 * (bypassing RLS safely on authenticated API routes), falling back to anon key.
 * Never import this in client components.
 */
export function getServerDB() {
  if (!serverSupabase) {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    serverSupabase = createClient(url || '', serviceKey || anonKey || '', {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  }
  return serverSupabase;
}
