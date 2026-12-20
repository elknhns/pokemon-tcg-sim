"use client";
/**
 * Knock Outs, played out instead of the Pokémon just vanishing: the server's
 * update already has it in the Trash (and maybe a promote prompt), so for a
 * couple of seconds the board shows a "ghost" of it from the view before the
 * update. The ghost's HP drains to 0, it gets a KO stamp, then every card it
 * had (stack, Energy, Tool) flies to its owner's Trash. Prompts wait for it.
 */
import { toolsOf } from "@/engine/core";
import { motion } from "motion/react";
import { useEffect } from "react";
import { sfxLater } from "@/client/audio/sfx";
import type { LogEntry } from "@/client/net/room-client";
import type { InPlay, PlayerId, PlayerView } from "@/engine";
import { CardFace } from "./CardFace";
import { tossMs } from "./CoinTossHost";
import { rectOf, type Rect } from "./ui-store";
import { maxHpOf } from "./model";

export interface KoBatch {
  at: number;
  prev: PlayerView;
  /** Knocked Out Pokémon as they were before the update, with their owner. */
  mons: { p: PlayerId; m: InPlay }[];
  /** Coin flips in the same update play first. Counted from the end of the attack's call (GameScreen holds it until then). */
  delay: number;
}

/** Steps: 0 old HP · 1 HP drains (+ damage number) · 2 KO stamp · 3 cards fly to the Trash. */
export const KO_STEPS = [450, 1250, 2050] as const;
export const flightMs = (n: number) => 550 + 70 * (n - 1) + 150;
/** Whole sequence, from its start (after any attack call) to the board showing the real state again. */
export const koMs = (kb: KoBatch) => kb.delay + KO_STEPS[2] + flightMs(kb.mons.reduce((n, x) => n + cardsOf(x.m).length, 0));

export function koBatch(log: LogEntry[], version: number): KoBatch | null {
  const here = log.filter((x) => x.v.version === version);
  const prev = here[0]?.prev;
  if (!prev) return null;
  const mons: KoBatch["mons"] = [];
  for (const { e } of here) {
    if (e.t !== "ko") continue;
    const pl = prev.players[e.player];
    const m = [pl.active, ...pl.bench].find((x) => x?.id === e.pokemon);
    if (m) mons.push({ p: e.player, m });
  }
  if (!mons.length) return null;
  const flips = here.filter((x) => x.e.t === "coin" && x.e.reason !== "firstPlayer").length;
  return { at: version, prev, mons, delay: flips ? tossMs(flips) : 0 };
}

export const cardsOf = (m: InPlay) => [...[...m.stack].reverse(), ...m.energy, ...toolsOf(m)];

/** `v` with the knocked-out Pokémon put back where they were (HP drained from step 1), and their cards not yet in the Trash. */
export function ghostView(v: PlayerView, kb: KoBatch, step: number): PlayerView {
  const cards = { ...kb.prev.cards, ...v.cards };
  const players = v.players.map((pl, p) => {
    const ko = kb.mons.filter((x) => x.p === p);
    if (!ko.length) return pl;
    const before = kb.prev.players[p];
    const ghost = (m: InPlay): InPlay => (step >= 1 ? { ...m, damage: maxHpOf({ ...v, cards, maxHp: kb.prev.maxHp }, m) } : m);
    const ids = new Set(ko.map((x) => x.m.id));
    const flying = new Set(ko.flatMap((x) => cardsOf(x.m)));
    const now = new Map(pl.bench.map((m) => [m.id, m]));
    const bench = before.bench.flatMap((m) => (ids.has(m.id) ? [ghost(m)] : now.has(m.id) ? [now.get(m.id)!] : []));
    for (const m of pl.bench) if (!bench.some((b) => b.id === m.id)) bench.push(m);
    const active = before.active && ids.has(before.active.id) ? ghost(before.active) : pl.active;
    return { ...pl, active, bench, benchCount: bench.length, discard: pl.discard.filter((u) => !flying.has(u)) };
  }) as PlayerView["players"];
  return { ...v, cards, maxHp: { ...kb.prev.maxHp, ...v.maxHp }, players };
}

export interface Flight { key: string; from: Rect; to: Rect }

/** Measured when step 3 starts (in a timer, not during render). */
export function measureFlights(kb: KoBatch): Flight[] {
  const keys = kb.prev.cards;
  return kb.mons.flatMap(({ p, m }) => {
    const a = document.querySelector<HTMLElement>(`[data-mon="${m.id}"]`);
    const b = document.querySelector<HTMLElement>(`[data-trash="${p}"]`);
    if (!a || !b) return [];
    const from = rectOf(a), to = rectOf(b);
    return cardsOf(m).filter((u) => keys[u]).map((u) => ({ key: keys[u], from, to }));
  });
}

export function KoFlights({ flights }: { flights: Flight[] }) {
  const n = flights.length;
  useEffect(() => {
    const stops = Array.from({ length: Math.min(n, 6) }, (_, i) => sfxLater("discard", 420 + i * 70));
    return () => stops.forEach((f) => f());
  }, [n]);
  return (
    <div className="pointer-events-none fixed inset-0 z-[63]" aria-hidden>
      {flights.map((f, i) => (
        <motion.div key={i} className="absolute top-0 left-0 origin-top-left"
          style={{ width: f.from.w }}
          initial={{ x: f.from.x + i * 3, y: f.from.y + i * 3, scale: 1, rotate: 0, opacity: 1 }}
          animate={{ x: f.to.x, y: f.to.y, scale: f.to.w / f.from.w, rotate: i % 2 ? 8 : -8, opacity: [1, 1, 0.9] }}
          transition={{ delay: i * 0.07, duration: 0.55, ease: [0.5, 0, 0.75, 0.6] }}>
          <CardFace cardKey={f.key} width="100%" className="shadow-[0_6px_16px_rgba(0,0,0,.55)]" />
        </motion.div>
      ))}
    </div>
  );
}
