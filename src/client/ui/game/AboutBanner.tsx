"use client";
/** "For this Pokémon / this card": what the pick below goes to (or which card is being placed), so the player knows. */
import type { PlayerView } from "@/engine";
import { card, isEnergy } from "@/engine/catalog";
import { monData, topUid } from "./model";
import { ReadCard } from "./read-card";

export function AboutBanner({ v, id }: { v: PlayerView; id: string }) {
  let key: string | null = v.cards[id] ?? null;
  let label = key && isEnergy(card(key)) ? "Untuk Energi" : "Untuk kartu";
  let name = key ? card(key).nameId : "?";
  v.players.forEach((p, i) => {
    for (const m of [p.active, ...p.bench]) {
      if (m?.id !== id) continue;
      key = v.cards[topUid(m)] ?? null;
      label = "Untuk Pokémon";
      name = `${monData(v, m).nameId}${m === p.active ? " (Arena)" : " (Bangku)"}${i !== v.you ? " (lawan)" : ""}`;
    }
  });
  return (
    <div className="flex shrink-0 items-center gap-3 rounded-2xl bg-[#0B1020]/60 p-2 ring-1 ring-[#7DD3FC]/50">
      <ReadCard cardKey={key} width={72} />
      <div className="flex flex-col text-sm">
        <span className="text-xs text-slate-400">{label}</span>
        <span className="font-bold text-[#7DD3FC]">{name}</span>
      </div>
    </div>
  );
}
