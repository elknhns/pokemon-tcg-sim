/**
 * Who is signed in (A1), for useSyncExternalStore. The session itself is an
 * HttpOnly cookie set by /api/auth/* (proxied to the Worker), so the page
 * never sees the token: it only asks /api/auth/me who it is.
 */
import { setDeckSync } from "@/client/ui/builder/saved-decks";
import type { MatchEntry, ReplayData } from "@/server/replay";
import type { DeckStats } from "@/server/stats";
import { savedName, saveName } from "./room-client";

export interface AccountState {
  /** "unknown" until the first /me answer (or failure). */
  status: "unknown" | "guest" | "user";
  username: string | null;
}

let state: AccountState = { status: "unknown", username: null };
const listeners = new Set<() => void>();
let asked = false;

function set(next: AccountState) {
  state = next;
  setDeckSync(next.status === "user");
  listeners.forEach((l) => l());
}

const SERVER: AccountState = { status: "unknown", username: null };
export const account = {
  subscribe(l: () => void) {
    listeners.add(l);
    if (!asked) {
      asked = true;
      void refreshAccount();
    }
    return () => listeners.delete(l);
  },
  get: () => state,
  getServer: () => SERVER,
};

async function post(path: string, body?: unknown): Promise<{ ok: boolean; data: { user?: { username: string } | null; error?: string } }> {
  const res = await fetch(path, { method: body ? "POST" : "GET", headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  return { ok: res.ok, data: await res.json().catch(() => ({ error: "Server tidak menjawab." })) };
}

export async function refreshAccount() {
  try {
    const { data } = await post("/api/auth/me");
    set(data.user ? { status: "user", username: data.user.username } : { status: "guest", username: null });
  } catch {
    set({ status: "guest", username: null });
  }
}

/** Sign in, or create the account first. Returns an error to show, or null. */
export async function signIn(mode: "login" | "register", username: string, password: string): Promise<string | null> {
  try {
    const { ok, data } = await post(`/api/auth/${mode}`, { username, password });
    if (!ok || !data.user) return data.error ?? "Gagal masuk.";
    // The room name defaults to the account name.
    if (!savedName()) saveName(data.user.username);
    set({ status: "user", username: data.user.username });
    return null;
  } catch {
    return "Tidak bisa terhubung ke server.";
  }
}

/** A one-time ticket that tells a room who is playing (match history); null when nobody is signed in. */
export async function roomTicket(): Promise<string | null> {
  if (state.status === "unknown") await refreshAccount();
  if (state.status !== "user") return null;
  const res = await fetch("/api/ticket", { method: "POST" });
  return res.ok ? ((await res.json()) as { ticket: string }).ticket : null;
}

async function load<T>(path: string): Promise<T> {
  const res = await fetch(path);
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new Error(data?.error ?? "Server tidak menjawab.");
  return data as T;
}
/** Your latest games, newest first. */
export const loadMatches = async () => (await load<{ matches: MatchEntry[] }>("/api/matches")).matches;
/** How each deck does: in your games, or in everyone's. */
export const loadStats = (whose: "mine" | "all") => load<DeckStats>(whose === "mine" ? "/api/stats/mine" : "/api/stats");
export const loadReplay = (id: string) => load<ReplayData>(`/api/matches/${id}`);

export async function signOut() {
  try {
    await post("/api/auth/logout", {});
  } finally {
    set({ status: "guest", username: null });
  }
}
