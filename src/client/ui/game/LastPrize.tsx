"use client";
/**
 * The Knock Out that takes the last Prize cards: nothing is left to choose, so
 * the cards fly from their places to the centre and turn over, big, for both
 * players to see before the result comes up. The update that wins the game already
 * has them in the winner's hand: until then the board keeps them where they
 * were (`beforePrizes`), so nothing gives the ending (or the cards) away.
 */
import { motion } from "motion/react";
import { useEffect, useLayoutEffect, useRef } from "react";
import { sfxLater } from "@/client/audio/sfx";
import type { LogEntry } from "@/client/net/room-client";
import type { PlayerId, PlayerView } from "@/engine";
import { CardFace } from "./CardFace";
import { rectOf } from "./ui-store";

export interface LastPrizeBatch {
  at: number;
  player: PlayerId;
  keys: string[];
  /** Where each lay. */
  slots: number[];
  /** Every Prize card this update took (both players', when both Active Pokémon faint). */
  taken: PrizeTaken[];
}
type PrizeTaken = Extract<LogEntry["e"], { t: "prizeTaken" }>;

/** The Prize cards taken by the update that ended the game, `version`, if it was one: the winner's are the ones shown. */
export function lastPrizeBatch(log: LogEntry[], version: number): LastPrizeBatch | null {
  const here = log.filter((x) => x.v.version === version).map((x) => x.e);
  const over = here.find((e) => e.t === "gameOver");
  if (!over || over.t !== "gameOver") return null;
  const taken = here.filter((e) => e.t === "prizeTaken");
  const player = (taken.find((e) => e.player === over.winner) ?? taken[0])?.player;
  if (player === undefined) return null;
  const shown = taken.filter((e) => e.player === player).flatMap((e) => (e.keys ?? []).map((key, i) => ({ key, slot: e.slots?.[i] ?? -1 }))).filter((x) => x.key !== "?");
  return shown.length ? { at: version, player, keys: shown.map((x) => x.key), slots: shown.map((x) => x.slot), taken } : null;
}

/** `v` with those Prize cards not in a hand yet, and (`lying`) still in their places. */
export function beforePrizes(v: PlayerView, taken: PrizeTaken[], lying: boolean): PlayerView {
  return {
    ...v,
    players: v.players.map((pl, p) => {
      const mine = taken.filter((e) => e.player === p);
      if (!mine.length) return pl;
      const n = mine.reduce((k, e) => k + e.count, 0), cards = new Set(mine.flatMap((e) => e.cards ?? []));
      const held = { ...pl, hand: pl.hand && pl.hand.filter((u) => !cards.has(u)), handCount: pl.handCount - n };
      if (!lying) return held;
      const up = mine.flatMap((e) => (e.cards ?? []).flatMap((u, i) => (e.faceUp?.includes(u) && e.slots ? [{ slot: e.slots[i], card: u }] : [])));
      return {
        ...held, prizeCount: pl.prizeCount + n, prizeSlots: [...pl.prizeSlots, ...mine.flatMap((e) => e.slots ?? [])].sort((a, b) => a - b),
        ...(up.length ? { prizesUp: [...(pl.prizesUp ?? []), ...up] } : {}),
      };
    }) as PlayerView["players"],
  };
}

/** From their places to the centre, face down; then they turn over. */
const FLY = 0.5;
const ENTER = 0.45;
const STAGGER = 0.12;
const HOLD_MS = 1600;
/** On screen from the first card taking off until the result may show. */
export const lastPrizeMs = (n: number) => Math.round((FLY + ENTER + STAGGER * Math.max(0, n - 1)) * 1000) + HOLD_MS;

export function LastPrize({ b, mine, name }: { b: LastPrizeBatch; mine: boolean; name: string }) {
  const many = b.keys.length > 1;
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const stops = [sfxLater("prize", 0), sfxLater("lastPrize", FLY * 1000)];
    return () => stops.forEach((f) => f());
  }, []);
  useLayoutEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const moves = [...(row.current?.children ?? [])].flatMap((el, i) => {
      const place = document.querySelector<HTMLElement>(`[data-prize="${b.player}:${b.slots[i]}"]`);
      if (!place) return [];
      const from = rectOf(place), to = rectOf(el as HTMLElement);
      const x = from.x + from.w / 2 - to.x - to.w / 2, y = from.y + from.h / 2 - to.y - to.h / 2;
      return [el.animate([{ transform: `translate(${x}px, ${y}px) scale(${from.w / to.w})` }, { transform: "none" }], { duration: FLY * 1000, delay: STAGGER * 1000 * i, easing: "cubic-bezier(.3,.7,.3,1)", fill: "backwards" })];
    });
    return () => moves.forEach((m) => m.cancel());
  }, [b]);
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.2 }}
      className="over-arena pointer-events-none fixed inset-0 z-[65] flex bg-[#060914]/60 p-4 pr-board" role="status" aria-live="polite">
      <div className="m-auto flex flex-col items-center gap-4 text-center text-[#EEF1F8]">
        <span className="text-xs font-semibold tracking-[.12em] text-[#F5C443] uppercase">Kartu Hadiah terakhir</span>
        <p className="m-0 text-base font-bold">{mine ? "Kamu" : name} mengambil {many ? `${b.keys.length} kartu Hadiah terakhir` : "kartu Hadiah terakhir"}</p>
        <div ref={row} className="flex flex-wrap justify-center gap-3">
          {b.keys.map((k, i) => (
            <div key={i} className="[perspective:900px]">
            <motion.div className="relative [transform-style:preserve-3d]"
              initial={{ rotateY: 180 }} animate={{ rotateY: 0 }}
              transition={{ delay: FLY + STAGGER * i, duration: ENTER, ease: "easeOut" }}>
              <div className="[backface-visibility:hidden]">
                <CardFace cardKey={k} big width={many ? "clamp(96px, 26vw, 168px)" : "clamp(140px, 42vw, 220px)"}
                  className="shadow-[0_0_40px_rgba(245,196,67,.45),0_12px_28px_rgba(0,0,0,.55)]" />
              </div>
              <div className={`card-back back-p${b.player} absolute inset-0 rounded-[5%] [backface-visibility:hidden] [transform:rotateY(180deg)]`} />
            </motion.div>
            </div>
          ))}
        </div>
      </div>
    </motion.div>
  );
}
