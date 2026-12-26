/** Give a deck its link. The path, or what went wrong. */
import type { DeckList } from "@/engine/deck";

export async function shareDeck({ name, cards, cover, coin, back }: DeckList): Promise<{ path: string } | { error: string }> {
  try {
    const res = await fetch("/api/shares", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ list: { name, cards, cover, coin, back } }) });
    const data = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
    return res.ok && data.id ? { path: `/d/${data.id}` } : { error: data.error ?? "Server tidak menjawab." };
  } catch {
    return { error: "Tidak bisa terhubung ke server." };
  }
}
