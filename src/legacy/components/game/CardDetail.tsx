"use client";

import type { EnergyType, PokemonCardDef } from "@/legacy/engine/types";
import { useUiStore } from "@/legacy/store/uiStore";
import { EnergyPips } from "./EnergyPips";

const PANEL_W = 300;
const PANEL_MAX_H = 520;

function Cost({ cost }: { cost: EnergyType[] }) {
  if (cost.length === 0) return <span className="text-slate-500">—</span>;
  return <EnergyPips types={cost} size="sm" />;
}

/**
 * Floating card detail anchored near the pointer: a zoomed card image with the
 * full text (HP, abilities, attacks, weakness/resistance/retreat) underneath.
 */
export function CardDetail() {
  const card = useUiStore((s) => s.hoveredCard);
  const pos = useUiStore((s) => s.hoverPos);
  if (!card || !pos) return null;

  // Keep the panel on-screen: flip left/up near the right/bottom edges.
  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const left = pos.x + 24 + PANEL_W > vw ? Math.max(8, pos.x - PANEL_W - 24) : pos.x + 24;
  const top = Math.min(Math.max(8, pos.y - 80), Math.max(8, vh - PANEL_MAX_H));

  const p = card.supertype === "Pokémon" ? (card as PokemonCardDef) : null;

  return (
    <div
      className="pointer-events-none fixed z-50 flex w-[300px] flex-col gap-2 rounded-xl border border-slate-700 bg-slate-900/95 p-3 text-xs shadow-2xl backdrop-blur"
      style={{ left, top, maxHeight: PANEL_MAX_H }}
    >
      <div className="flex gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={card.images.large || card.images.small}
          alt={card.name}
          className="h-44 w-32 shrink-0 rounded-md object-cover"
        />
        <div className="flex flex-col gap-1">
          <span className="font-semibold text-amber-300">{card.name}</span>
          {p && <span className="font-bold text-white">{p.hp} HP</span>}
          <span className="rounded bg-slate-800 px-1.5 py-0.5 text-center uppercase text-slate-300">
            {card.supertype === "Trainer"
              ? card.trainerType
              : card.supertype === "Energy"
                ? `${card.energyKind} Energy`
                : p!.stage}
          </span>
          {p && p.types.length > 0 && <Cost cost={p.types} />}
          {p?.evolvesFrom && <span className="text-slate-400">from {p.evolvesFrom}</span>}
        </div>
      </div>

      <div className="flex flex-col gap-1.5 overflow-y-auto">
        {p?.abilities.map((a) => (
          <div key={a.name} className="rounded bg-indigo-950/60 p-2">
            <div className="font-semibold text-indigo-300">
              <span className="mr-1 rounded bg-indigo-700 px-1 text-[9px] uppercase">{a.kind}</span>
              {a.name}
            </div>
            <p className="mt-0.5 text-slate-300">{a.text}</p>
          </div>
        ))}
        {p?.attacks.map((atk) => (
          <div key={atk.name} className="rounded bg-slate-800/60 p-2">
            <div className="flex items-center justify-between font-semibold text-slate-100">
              <span className="flex items-center gap-1">
                <Cost cost={atk.cost} /> {atk.name}
              </span>
              <span className="text-amber-300">{atk.damage}</span>
            </div>
            {atk.text && <p className="mt-0.5 text-slate-400">{atk.text}</p>}
          </div>
        ))}
        {p && (
          <div className="flex flex-wrap gap-3 border-t border-slate-700 pt-1 text-slate-400">
            <span>Weak: {p.weaknesses.map((w) => `${w.type} ${w.value}`).join(", ") || "—"}</span>
            <span>Resist: {p.resistances.map((r) => `${r.type} ${r.value}`).join(", ") || "—"}</span>
            <span>Retreat: {p.retreatCost}</span>
          </div>
        )}
        {(card.supertype === "Trainer" || card.supertype === "Energy") &&
          card.rules.map((r, i) => (
            <p key={i} className="text-slate-300">
              {r}
            </p>
          ))}
      </div>
    </div>
  );
}
