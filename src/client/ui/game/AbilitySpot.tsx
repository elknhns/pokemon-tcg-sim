"use client";
/**
 * The spotlight for a card's effect: the board dims, the card comes up large
 * with its effect's name on a band over it, then the effect plays. An Ability's plays
 * before its prompt opens (for its owner) and before its cards fly (for both), so
 * the opponent sees why Energy suddenly moves. A Tool's (Punk Helmet) plays in
 * the attack, between the hit and the damage it strikes back with.
 *
 * The pulse is a CSS animation (compositor-run), so it keeps going while the
 * page is busy; only the short fade in and out is motion's.
 */
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";
import type { PlayerId, PlayerView } from "@/engine";
import { card, pokemonForm } from "@/engine/catalog";
import { idName, nameOf, RulesText, textOf } from "../card-text";
import { MegaCall } from "../MegaText";
import { CardFace } from "./CardFace";
import { findMon } from "./CardZoom";
import { SPIN_EASE } from "./flights";
import { monData } from "./model";
import { sfxLater } from "@/client/audio/sfx";

/** How long an Ability's spotlight holds the effect back: longer for the opponent, who needs it to follow. */
export const spotMs = (mine: boolean) => (mine ? 1100 : 1600);
/** How long a Tool's spotlight shows in an attack (AttackFx). */
export const TOOL_SPOT_MS = 1500;

/** The card turning over as it comes up (s). */
const SPIN_S = 0.5;

/** The large card, its effect's name on a band over its foot, and what the effect says under that. */
function SpotCard({ cardKey, owner, mine, kind, tab, name, text }: { cardKey: string | null; owner: PlayerId; mine: boolean; kind: "ability" | "tool"; tab: string; name: string; text?: string }) {
  const reduce = useReducedMotion();
  return (
    <motion.div className="flex w-full flex-col items-center" initial={{ scale: 0.7, y: 24 }} animate={{ scale: 1, y: 0 }}
      transition={{ type: "spring", stiffness: 380, damping: 26 }}>
      <div className="[animation:spot-pulse_0.9s_ease-in-out_infinite_alternate]">
        {/* It turns over once as it comes up (front, back, front); its name stays still, to be read. */}
        <motion.div className="relative" style={{ transformStyle: "preserve-3d", transformPerspective: 1000 }}
          initial={reduce ? false : { rotateY: -360 }} animate={{ rotateY: 0 }} transition={{ duration: SPIN_S, ease: SPIN_EASE }}>
          <CardFace cardKey={cardKey} width="min(60vw, 34dvh, 270px)" big style={{ backfaceVisibility: "hidden" }} />
          <div className={`card-back back-p${owner} absolute inset-0 rounded-[5%]`} style={{ backfaceVisibility: "hidden", transform: "rotateY(180deg)" }} />
        </motion.div>
      </div>
      <motion.div className="relative -mt-8" initial={reduce ? false : { scaleX: 0.3 }} animate={{ scaleX: 1 }} transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}>
        <MegaCall text={name} tab={tab} kind={kind} mine={mine} />
      </motion.div>
      {/* Drawn from the card data rather than cropped from the scan. */}
      {text && <RulesText text={text} className="relative mt-4 w-[min(88vw,400px)] text-center text-[13px] leading-snug text-balance text-[#EEF1F8] [text-shadow:0_1px_6px_#000]" />}
    </motion.div>
  );
}

const SHADE = "over-arena fixed inset-0 z-[60] flex flex-col items-center justify-center gap-3 overflow-hidden bg-black/80 pl-4 pr-board";

/**
 * Up for `ms`, on a CSS animation (`spot-life`) that ends it: it starts when it's first painted, so a page
 * that stalls right after the move still shows it in full (a timer from mount would cut it short).
 */
export function AbilitySpot({ v, before, pokemon, name, tool, handKey, owner, mine, who, ms, note, onSkip, onEnd }: {
  v: PlayerView; pokemon: string; name: string; owner: PlayerId; mine: boolean; who: string; ms: number;
  /** The board as the Ability was used: the Pokémon may have left play by now (shuffled into the deck, Knocked Out…). */
  before?: PlayerView;
  /** A Pokémon Tool's own effect (its card key), shown instead of the Pokémon's Ability. */
  tool?: string;
  /** The card in the hand whose Ability it was (Vibrava): it never was in play. */
  handKey?: string;
  /** The Ability did nothing, and why ("tidak ada kartu yang bisa diambil di deck"). */
  note?: string;
  onSkip: () => void; onEnd: () => void;
}) {
  useEffect(() => sfxLater("ability", 0), []);
  const at = findMon(v, pokemon) ? v : before && findMon(before, pokemon) ? before : null;
  const mon = at && findMon(at, pokemon);
  // Nothing to show it on: end at once rather than hold the board until the backstop timer.
  useEffect(() => { if (!mon && !tool && !handKey) onEnd(); }, [mon, tool, handKey, onEnd]);
  if (!mon && !tool && !handKey) return null;
  const top = mon?.stack.at(-1);
  const key = top && at ? at.cards[top] ?? null : handKey ?? null;
  const data = mon && at ? monData(at, mon) : handKey ? pokemonForm(card(handKey)) : null;
  const ab = data ? data.abilities.find((a) => a.name === name) : undefined;
  return (
    <div role="status" aria-live="polite" onClick={onSkip} className={SHADE} style={{ animation: `spot-life ${ms}ms both` }}
      onAnimationEnd={(e) => { if (e.target === e.currentTarget && e.animationName === "spot-life") onEnd(); }}>
      {tool ? (() => {
        const c = card(tool);
        return <SpotCard owner={owner} mine={mine} cardKey={tool} kind="tool" tab={`Alat ${mine ? "kamu" : who} aktif`} name={c.nameId} text={c.category === "Trainer" ? textOf(c) : undefined} />;
      })() : (
        <SpotCard owner={owner} mine={mine} cardKey={key} kind="ability" name={ab ? nameOf(ab) : idName(name)} text={ab ? textOf(ab) : undefined}
          tab={`${mine ? "Kamu" : who} memakai Kemampuan`} />
      )}
      {note && (
        <motion.span className="rounded-lg border border-amber-300/60 bg-[#1A1404]/90 px-3 py-1.5 text-center text-sm font-semibold text-amber-100"
          initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.35 }}>
          Tidak terjadi apa-apa: {note}
        </motion.span>
      )}
      <span className="text-[11px] text-slate-400">Ketuk untuk lanjut</span>
    </div>
  );
}

/**
 * A card striking back inside an attack (a Tool, or an Ability like it): its spotlight comes up `delay` (s)
 * into the attack and shows for `TOOL_SPOT_MS`, on the attack's clock (no skip: the damage lands on it too).
 */
export function StrikeSpot({ cardKey, owner, mine, ability, delay }: { cardKey: string; owner: PlayerId; mine: boolean; ability?: string; delay: number }) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setOn(true), delay * 1000);
    return () => clearTimeout(t);
  }, [delay]);
  if (!on) return null;
  const c = card(cardKey);
  const ab = ability ? pokemonForm(c)?.abilities.find((a) => a.name === ability) : undefined;
  const show = TOOL_SPOT_MS / 1000;
  return (
    <motion.div role="status" aria-live="polite" className={`${SHADE} pointer-events-none`} style={{ opacity: 0 }}
      animate={{ opacity: [0, 1, 1, 0] }} transition={{ duration: show, times: [0, 0.12, 0.85, 1] }}>
      {ability
        ? <SpotCard owner={owner} mine={mine} cardKey={cardKey} kind="ability" tab="Kemampuan aktif" name={ab ? nameOf(ab) : idName(ability)} text={ab ? textOf(ab) : undefined} />
        : <SpotCard owner={owner} mine={mine} cardKey={cardKey} kind="tool" tab="Alat aktif" name={c.nameId} text={c.category === "Trainer" ? textOf(c) : undefined} />}
    </motion.div>
  );
}
