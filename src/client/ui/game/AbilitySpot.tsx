"use client";
/**
 * The spotlight for a card's effect: the board dims, the card comes up large
 * with its effect box pulsing over it, then the effect plays. An Ability's plays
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

/** The large card with its effect box ("Kemampuan" / "Alat") over its lower part. */
export function SpotCard({ cardKey, owner, tag, name, text, caption }: { cardKey: string | null; owner: PlayerId; tag: string; name: string; text?: string; caption: string }) {
  const reduce = useReducedMotion();
  return (
    <>
      <span className="text-sm font-semibold text-slate-200">{caption}</span>
      <motion.div className="flex flex-col items-center" initial={{ scale: 0.7, y: 24 }} animate={{ scale: 1, y: 0 }}
        transition={{ type: "spring", stiffness: 380, damping: 26 }}>
        <div className="[animation:spot-pulse_0.9s_ease-in-out_infinite_alternate]">
          {/* It turns over once as it comes up (front, back, front); its box stays still, to be read. */}
          <motion.div className="relative" style={{ transformStyle: "preserve-3d", transformPerspective: 1000 }}
            initial={reduce ? false : { rotateY: -360 }} animate={{ rotateY: 0 }} transition={{ duration: SPIN_S, ease: SPIN_EASE }}>
            <CardFace cardKey={cardKey} width="min(54vw, 30dvh, 240px)" style={{ backfaceVisibility: "hidden" }} />
            <div className={`card-back back-p${owner} absolute inset-0 rounded-[5%]`} style={{ backfaceVisibility: "hidden", transform: "rotateY(180deg)" }} />
          </motion.div>
        </div>
        {/* The effect's own box, drawn from the card data rather than cropped from the scan. */}
        <div className="relative -mt-12 w-[min(86vw,360px)] rounded-xl border border-rose-400/70 bg-[#2a0d16]/95 px-3 py-2.5 shadow-xl
          [animation:spot-glow_0.9s_ease-in-out_infinite_alternate]">
          <span className="flex items-center gap-2">
            <span className="rounded bg-rose-600 px-1.5 text-[11px] font-bold text-white">{tag}</span>
            <span className="flex-1 text-base font-extrabold text-[#F5C443]">{name}</span>
          </span>
          {text && <RulesText text={text} className="mt-1 text-xs leading-snug text-slate-200" />}
        </div>
      </motion.div>
    </>
  );
}

const SHADE = "fixed inset-0 z-[60] flex flex-col items-center justify-center gap-3 bg-black/75 pl-4 pr-board";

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
        return <SpotCard owner={owner} cardKey={tool} tag="Alat" name={c.nameId} text={c.category === "Trainer" ? textOf(c) : undefined} caption="Alat aktif" />;
      })() : (
        <SpotCard owner={owner} cardKey={key} tag="Kemampuan" name={ab ? nameOf(ab) : idName(name)} text={ab ? textOf(ab) : undefined}
          caption={`${mine ? "Kamu" : who} memakai Kemampuan`} />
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
export function StrikeSpot({ cardKey, owner, ability, delay }: { cardKey: string; owner: PlayerId; ability?: string; delay: number }) {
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
        ? <SpotCard owner={owner} cardKey={cardKey} tag="Kemampuan" name={ab ? nameOf(ab) : idName(ability)} text={ab ? textOf(ab) : undefined} caption="Kemampuan aktif" />
        : <SpotCard owner={owner} cardKey={cardKey} tag="Alat" name={c.nameId} text={c.category === "Trainer" ? textOf(c) : undefined} caption="Alat aktif" />}
    </motion.div>
  );
}
