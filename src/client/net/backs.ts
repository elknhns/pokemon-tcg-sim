/** The card back pictures the signed-in player uploaded, for useSyncExternalStore. */
import { useEffect, useSyncExternalStore } from "react";
import { account } from "./account";

let state: { user: string | null; ids: string[] } = { user: null, ids: [] };
const NONE: string[] = [];
const listeners = new Set<() => void>();
const set = (user: string | null, ids: string[]) => { state = { user, ids }; listeners.forEach((l) => l()); };
const store = {
  subscribe(l: () => void) {
    listeners.add(l);
    return () => { listeners.delete(l); };
  },
  get: () => state.ids,
  getServer: () => NONE,
};

type Answer = { id?: string; backs?: string[]; error?: string };
async function ask(path: string, init?: RequestInit): Promise<Answer> {
  try {
    const res = await fetch(path, init);
    const data = (await res.json().catch(() => ({}))) as Answer;
    if (!res.ok) return { error: data.error ?? "Server tidak menjawab." };
    if (data.backs) set(account.get().username, data.backs);
    return data;
  } catch {
    return { error: "Tidak bisa terhubung ke server." };
  }
}

/** Who is signed in, and their pictures (empty until they've loaded, and for guests). */
export function useMyBacks(): { user: string | null; ids: string[] } {
  const me = useSyncExternalStore(account.subscribe, account.get, account.getServer);
  const ids = useSyncExternalStore(store.subscribe, store.get, store.getServer);
  const user = me.status === "user" ? me.username : null;
  useEffect(() => {
    if (me.status === "unknown" || user === state.user) return;
    set(user, []); // also so two of these on one page ask once
    if (user) void ask("/api/backs");
  }, [me.status, user]);
  return { user, ids: user ? ids : NONE };
}

/** Store a cropped picture. Its id, or what went wrong. */
export async function uploadBack(picture: Blob): Promise<{ id: string } | { error: string }> {
  const bytes = new Uint8Array(await picture.arrayBuffer());
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const r = await ask("/api/backs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ image: btoa(text) }) });
  return r.id ? { id: r.id } : { error: r.error ?? "Gagal mengunggah." };
}

/** Delete one of your pictures for good. An error to show, or null. */
export const deleteBack = async (id: string) => (await ask(`/api/backs/${id}`, { method: "DELETE" })).error ?? null;

/** Report someone's picture, signed in or not. False when it didn't get through. */
export const reportBack = async (id: string) => !(await ask(`/api/backs/${id}/report`, { method: "POST" })).error;
