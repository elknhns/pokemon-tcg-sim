"use client";
/**
 * "Arena buffs": what is changing the rules on the board right now, as chips
 * on the middle line. Your Abilities that let you drag cards from your hand as
 * often as you like (Oricorio ex's Excited Turbo and any other "quick"
 * Ability) and lasting card effects for either side (damage boosts, Item lock,
 * a Pokémon that can't attack), and cards turning Abilities off (Team Rocket's Watchtower). The Stadium in play is a card on the middle line (StadiumCard).
 */
import { AnimatePresence, motion } from "motion/react";
import type { Action, ActiveEffect, PlayerView } from "@/engine";
import { card } from "@/engine/catalog";
import { UNTIL_LEAVES } from "@/engine/types";
import { nameOf, textOf } from "../card-text";
import { ReadCard } from "./read-card";
import { findMon } from "./CardZoom";
import { monData, TYPE_ID, topUid } from "./model";
import { OffSign } from "./OffBadge";

interface Chip { key: string; mine: boolean; /** For both players alike: Abilities turned off. */ off?: true; title: string; sub: string; art: string | null; help?: string }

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
  v.effects.forEach((e, i) => {
    const c = effectChip(v, e);
    if (c) chips.push({ key: `e${i}`, ...c });
  });

  chips.push(...offChips(v));

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <AnimatePresence>
        {chips.map((c) => (
          <motion.span key={c.key} title={c.help} layout
            initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.8 }}
            className={`flex items-center gap-1.5 rounded-xl py-1 pr-2.5 pl-1 text-left shadow-lg ring-1 ${c.off ? "bg-[#1B2136]/95 ring-[#DC2626]/80" : c.mine ? "bg-[#3B2A05]/90 ring-[#F5C443]/70" : "bg-[#3A0F17]/90 ring-rose-400/60"}`}>
            {c.off ? <span className="ml-0.5 block size-6 shrink-0 rounded-full bg-white"><OffSign /></span> : c.art ? <ReadCard cardKey={c.art} width={22} /> : <span className="w-1" />}
            <span className="flex flex-col leading-tight">
              <span className={`text-[11px] font-bold ${c.off ? "text-white" : c.mine ? "text-[#F5C443]" : "text-rose-200"}`}>{c.title}</span>
              <span className="text-[10px] text-slate-200/85">{c.sub}</span>
            </span>
          </motion.span>
        ))}
      </AnimatePresence>
    </div>
  );
}

/** One chip per card that turns Abilities off: the Stadium by its rule (there even when it reaches nobody yet; its card, right beside, has the name), a Pokémon by whom it reaches. */
export function offChips(v: PlayerView): Chip[] {
  const by = new Map<string, string[]>();
  if (v.abilityLock) by.set(v.abilityLock.card, []);
  for (const p of v.players) for (const m of [p.active, ...p.bench]) {
    const key = m && v.abilitiesOff?.[m.id];
    if (key) by.set(key, [...(by.get(key) ?? []), monData(v, m).nameId]);
  }
  return [...by].map(([key, names]) => {
    const d = card(key);
    const { type, stage } = (key === v.abilityLock?.card && v.abilityLock.on) || {};
    const rule = type ? `Pokémon ${type === "Colorless" ? "Bening" : TYPE_ID[type]}` : stage === "Evolution" ? "Pokémon Evolusi" : null;
    return { key: `off:${key}`, mine: false, off: true, title: "Ability mati", sub: rule ? `semua ${rule}` : `${[...new Set(names)].join(", ") || "sebagian Pokémon"} · oleh ${d.nameId}`, art: null, help: d.category === "Trainer" ? textOf(d) : undefined };
  });
}

function effectChip(v: PlayerView, e: ActiveEffect): Omit<Chip, "key"> | null {
  if (e.turn < v.turn) return null;
  // The Pokémon an effect is on, for its picture and name ("semua Pokémon" when it's on all of them).
  const on = (id: string | undefined) => {
    const m = id ? findMon(v, id) : null;
    return { art: m ? v.cards[topUid(m)] ?? null : null, name: m ? monData(v, m).nameId : "Pokémon" };
  };
  const when = e.turn === v.turn ? "giliran ini" : e.turn === UNTIL_LEAVES ? "selama di Arena" : "giliran berikutnya";
  const mine = e.player === v.you;
  const whose = mine ? "" : "Lawan: ";
  switch (e.kind) {
    case "damageBoost":
      return { mine, art: null, title: `${whose}+${e.amount} damage`, sub: e.vsEx ? "ke Pokémon ex giliran ini" : "serangan giliran ini" };
    case "trainerFlip":
      return { mine: !mine, art: null, title: `${whose}Kartu Trainer: lempar koin dulu`, sub: `sisi belakang: kartunya dibuang, ${when}` };
    case "itemLock":
      return { mine: !mine, art: null, title: `${whose}Kartu Barang terkunci`, sub: e.turn === v.turn ? "giliran ini" : "giliran berikutnya" };
    case "cantAttack": {
      const { art, name } = on(e.mon);
      const m = e.mon ? findMon(v, e.mon) : null;
      const atk = m && e.attack ? monData(v, m).attacks.find((a) => a.name === e.attack) : undefined;
      return { mine: !mine, art, title: `${whose}${name} tidak bisa ${e.attack ? `memakai ${atk ? nameOf(atk) : e.attack}` : "menyerang"}`, sub: e.flip ? `${when}, kecuali koin kepala` : when };
    }
    case "cantRetreat": {
      const { art, name } = on(e.mon);
      return { mine: !mine, art, title: `${whose}${name} tidak bisa Mundur`, sub: when };
    }
    case "damageShield": {
      const { art, name } = on(e.mon);
      return {
        mine, art,
        title: `${whose}${name} ${e.amount === undefined ? `kebal damage${e.upTo ? ` ${e.upTo} ke bawah` : ""}` : `−${e.amount} damage`}`,
        sub: `${e.from ? "dari sebagian Pokémon, " : ""}${e.effects ? "dan efek serangan, " : ""}${when}`,
      };
    }
    case "weakness": {
      const { art, name } = on(e.mon);
      return { mine: mine === (e.to === "none"), art, title: `${whose}${name}: ${e.to === "none" ? "tanpa Kelemahan" : "Kelemahan berubah"}`, sub: when };
    }
    case "retaliate": {
      const { art, name } = on(e.mon);
      return { mine, art, title: `${whose}${name} membalas serangan`, sub: e.counters === "damage" ? `sebesar damage yang diterima, ${when}` : `${e.counters} penanda kerusakan, ${when}` };
    }
    case "later":
      return { mine, art: v.cards[e.source] ?? null, title: `${whose}Efek tertunda`, sub: e.on === "endOfTurn" ? `di akhir ${when}` : `saat Energi dipasang, ${when}` };
    case "extraPrize":
      return { mine, art: on(e.mon).art, title: `${whose}+${e.amount} kartu Hadiah`, sub: `untuk KO, ${when}` };
    case "playLock":
      return { mine: !mine, art: null, title: `${whose}${e.cards.trainerType === "Stadium" ? "Kartu Stadion" : e.cards.trainerType === "Supporter" ? "Kartu Supporter" : e.evolve ? "Evolusi" : "Sebagian kartu"} terkunci`, sub: when };
    case "energyLock": {
      const { art, name } = on(e.mon);
      return { mine: !mine, art, title: `${whose}${name} tidak bisa dipasangi Energi`, sub: when };
    }
    case "costMore": {
      const { art, name } = on(e.mon);
      return { mine: !mine, art, title: `${whose}${name}: serangan dan Mundur lebih mahal`, sub: when };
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
