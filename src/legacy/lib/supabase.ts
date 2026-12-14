"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

let client: SupabaseClient | null = null;

/** Online play is available only when Supabase Realtime is configured. */
export function isPvpEnabled(): boolean {
  return Boolean(url && anonKey);
}

/** Lazily create the shared Supabase client (Realtime only — no tables needed). */
export function getSupabase(): SupabaseClient | null {
  if (!url || !anonKey) return null;
  if (!client) {
    client = createClient(url, anonKey, {
      realtime: { params: { eventsPerSecond: 20 } },
    });
  }
  return client;
}
