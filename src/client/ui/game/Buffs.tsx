"use client";
/**
 * "Arena buffs": what is changing the rules on the board right now, as chips
 * on the middle line. Your Abilities that let you drag cards from your hand as
 * often as you like (Oricorio ex's Excited Turbo and any other "quick"
 * Ability) and lasting card effects for either side (damage boosts, Item lock,
 * a Pokémon that can't attack), and the Stadium in play.
 */
import { AnimatePresence, motion } from "motion/react";
import type { Action, ActiveEffect, PlayerView } from "@/engine";
import { card } from "@/engine/catalog";
import { nameOf, textOf } from "../card-text";
import { CardFace } from "./CardFace";
import { findMon } from "./CardZoom";
import { monData, topUid } from "./model";

interface Chip { key: string; mine: boolean; title: string; sub: string; art: string | null; help?: string }

export function Buffs({ v, legal }: { v: PlayerView; legal: Action[] }) {
  const chips: Chip[] = [];
  const seen = new Set<string>();
  for (const a of legal) {
    if (a.type !== "useAbility" || !a.picks) continue;
    const k = `${a.pokemon}:${a.ability}`;
    const m = findMon(v, a.pokemon);
    if (seen.has(k) || !m) continue;
    seen.add(k);
    const ab = monData(v, m).abilities[a.ability];
    chips.push({
      key: k, mine: true, title: `✦ ${nameOf(ab)}`, sub: "Seret kartu dari tangan ke Pokémon yang menyala",
      art: v.cards[topUid(m)] ?? null, help: textOf(ab),
    });
  }
  if (v.stadium && v.cards[v.stadium]) {
    const key = v.cards[v.stadium];
    const c = card(key);
    const usable = legal.some((a) => a.type === "useStadium");
    chips.push({
      key: `stadium:${v.stadium}`, mine: true, title: `Stadion: ${c.nameId}`, sub: usable ? "bisa dipakai giliran ini" : "berlaku untuk kedua pemain",
      art: key, help: c.category === "Trainer" ? textOf(c) : undefined,
    });
  }
  v.effects.forEach((e, i) => {
    const c = effectChip(v, e);
    if (c) chips.push({ key: `e${i}`, ...c });
  });

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <AnimatePresence>
        {chips.map((c) => (
          <motion.span key={c.key} title={c.help} layout
            initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.8 }}
            className={`flex items-center gap-1.5 rounded-xl py-1 pr-2.5 pl-1 text-left shadow-lg ring-1 ${c.mine ? "bg-[#3B2A05]/90 ring-[#F5C443]/70" : "bg-[#3A0F17]/90 ring-rose-400/60"}`}>
            {c.art ? <CardFace cardKey={c.art} width={22} /> : <span className="w-1" />}
            <span className="flex flex-col leading-tight">
              <span className={`text-[11px] font-bold ${c.mine ? "text-[#F5C443]" : "text-rose-200"}`}>{c.title}</span>
              <span className="text-[10px] text-slate-200/85">{c.sub}</span>
            </span>
          </motion.span>
        ))}
      </AnimatePresence>
    </div>
  );
}

function effectChip(v: PlayerView, e: ActiveEffect): Omit<Chip, "key"> | null {
  if (e.turn < v.turn) return null;
  const mine = e.player === v.you;
  const whose = mine ? "" : "Lawan: ";
  switch (e.kind) {
    case "damageBoost":
      return { mine, art: null, title: `${whose}+${e.amount} damage`, sub: e.vsEx ? "ke Pokémon ex giliran ini" : "serangan giliran ini" };
    case "itemLock":
      return { mine: !mine, art: null, title: `${whose}Kartu Barang terkunci`, sub: e.turn === v.turn ? "giliran ini" : "giliran berikutnya" };
    case "cantAttack": {
      const m = findMon(v, e.mon);
      return { mine: !mine, art: m ? v.cards[topUid(m)] ?? null : null, title: `${whose}${m ? monData(v, m).nameId : "Pokémon"} tidak bisa menyerang`, sub: e.turn === v.turn ? "giliran ini" : "giliran berikutnya" };
    }
    case "cantRetreat": {
      const m = findMon(v, e.mon);
      return { mine: !mine, art: m ? v.cards[topUid(m)] ?? null : null, title: `${whose}${m ? monData(v, m).nameId : "Pokémon"} tidak bisa Mundur`, sub: e.turn === v.turn ? "giliran ini" : "giliran berikutnya" };
    }
    case "damageShield": {
      const m = findMon(v, e.mon);
      const name = m ? monData(v, m).nameId : "Pokémon";
      return {
        mine, art: m ? v.cards[topUid(m)] ?? null : null,
        title: `${whose}${name} ${e.amount === undefined ? "kebal damage" : `−${e.amount} damage`}`,
        sub: `${e.from ? "dari sebagian Pokémon, " : ""}${e.effects ? "dan efek serangan, " : ""}${e.turn === v.turn ? "giliran ini" : "giliran berikutnya"}`,
      };
    }
    case "weaken":
    case "vulnerable": {
      const m = findMon(v, e.mon);
      const name = m ? monData(v, m).nameId : "Pokémon";
      const title = e.kind === "weaken" ? `${name}: serangan −${e.amount}` : `${name}: menerima +${e.amount} damage`;
      return { mine: !mine, art: m ? v.cards[topUid(m)] ?? null : null, title: `${whose}${title}`, sub: e.turn === v.turn ? "giliran ini" : "giliran berikutnya" };
    }
  }
}
