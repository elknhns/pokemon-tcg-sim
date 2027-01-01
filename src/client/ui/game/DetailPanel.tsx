"use client";
/**
 * Pokémon detail laid out like the card: Abilities, then attacks (cost left,
 * name, damage right, effect text below), then Weakness / Resistance on the
 * left and Retreat bottom right. Attacks are buttons only on your own Active
 * Pokémon; one you can't pay keeps its met cost pips lit and the rest dashed.
 */
import { Pic } from "@/client/ui/Pic";
import { useState } from "react";
import { markDown } from "../preload";
import { artOf } from "./card-art";
import { nameOf, RulesText, textOf } from "../card-text";
import type { Action, InPlay, PlayerId, PlayerView } from "@/engine";
import { card } from "@/engine/catalog";
import { costPips, flipNote, damagePreview, energyIcon, hpLeft, maxHpOf, monAttacks, monData, monUnits, retreatEnergy, TYPE_COLOR, TYPE_ID } from "./model";
import { useUi } from "./ui-store";

const STAGE: Record<string, string> = { Basic: "Dasar", Stage1: "Tahap 1", Stage2: "Tahap 2" };

/** `art`: headed by the card's picture (the side panel; the zoomed card is its own picture). */
export function DetailPanel({ v, m, legal, act, art }: { v: PlayerView; m: InPlay; legal: Action[]; act: (a: Action) => void; art?: boolean }) {
  const retreat = useUi((s) => s.retreat);
  const set = useUi((s) => s.set);
  const d = monData(v, m);
  const me = v.players[v.you];
  const mine = me.active?.id === m.id || me.bench.some((b) => b.id === m.id);
  const isMyActive = me.active?.id === m.id;
  const owner: PlayerId = mine ? v.you : ((1 - v.you) as PlayerId);
  const foe = v.players[1 - owner].active;
  const defender = foe ? monData(v, foe) : null;
  const provides = monUnits(v, m);
  const off = v.abilitiesOff?.[m.id];
  const retreats = isMyActive ? legal.filter((a): a is Extract<Action, { type: "retreat" }> => a.type === "retreat") : [];
  const discard = mine ? legal.find((a) => a.type === "discardFossil" && a.pokemon === m.id) : undefined;
  const retreatCost = retreats[0]?.energy.length ?? d.retreat;

  return (
    <div className="flex flex-col gap-2.5">
      {art ? <Head v={v} m={m} /> : <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-base font-bold">{d.nameId}</h3>
        <span className="shrink-0 text-xs text-slate-400">
          {STAGE[d.stage]}{d.mega ? " · Mega ex" : d.suffix === "ex" ? " · ex" : ""} · HP {hpLeft(v, m)}/{maxHpOf(v, m)}
          {maxHpOf(v, m) > d.hp && <span className="text-emerald-300"> (+{maxHpOf(v, m) - d.hp})</span>}
        </span>
      </div>}

      {d.abilities.map((ab, i) => {
        const a = mine && legal.find((x) => x.type === "useAbility" && x.pokemon === m.id && x.ability === i && !x.picks);
        return (
          <div key={ab.name} className="flex flex-col gap-1 rounded-xl border border-rose-400/40 bg-rose-950/30 px-3 py-2.5">
            <span className="flex items-center gap-2">
              <span className="rounded bg-rose-600 px-1.5 text-[10px] font-bold">Kemampuan</span>
              <span className="flex-1 text-sm font-bold">{nameOf(ab)}</span>
              {a && <button type="button" className="h-8 rounded-lg btn-gold px-3.5 text-xs font-bold" onClick={() => act(a)}>Pakai</button>}
            </span>
            {off && <span className="text-xs font-semibold text-amber-200">Tidak berfungsi: dimatikan oleh {card(off).nameId}</span>}
            <RulesText text={textOf(ab)} className={`text-xs leading-snug text-slate-300 ${off ? "opacity-50" : ""}`} />
          </div>
        );
      })}

      {monAttacks(v, m).map((atk, i) => {
        const a = isMyActive ? legal.find((x) => x.type === "attack" && x.index === i) : undefined;
        const pips = costPips(atk.cost, provides);
        // The server's own damage calculation against the opposing Active (bonuses, Weakness, Resistance, reductions).
        const pv = v.attackPreview?.[m.id]?.[i];
        const dmg = pv ? `${pv.damage}${pv.more ? "+" : ""}` : damagePreview(atk.damage, d, defender, v.effects, owner, v.turn);
        const tone = !pv ? "" : pv.damage > pv.base ? "text-emerald-400" : pv.damage < pv.base ? "text-rose-400" : "";
        const body = (
          <>
            <span className="flex items-center gap-1">
              {atk.cost.map((t, j) => pips[j]
                // eslint-disable-next-line @next/next/no-img-element -- small static icon
                ? <img key={j} src={energyIcon(t)} alt={`${TYPE_ID[t]}, terpenuhi`} className="size-5" />
                : <span key={j} role="img" aria-label={`${TYPE_ID[t]}, belum terpenuhi`} className="inline-block size-4 rounded-full border-2 border-dashed border-slate-400" />)}
              <span className={`ml-1 flex-1 text-left text-sm font-bold ${a ? "" : "text-slate-400"}`}>{nameOf(atk)}{atk.tool && <span className="ml-1.5 text-[11px] font-normal text-slate-400">dari {atk.tool}</span>}</span>
              <span title={pv && pv.damage !== pv.base ? `Normal ${pv.base}` : undefined}
                className={`font-[family-name:var(--font-dmg)] text-lg font-bold ${tone || (a ? "text-[#F5C443]" : "text-slate-400")}`}>{dmg}</span>
            </span>
            {pv?.flip !== undefined && <span className="text-left text-xs font-semibold text-amber-200">{flipNote(pv.flip)}</span>}
            {textOf(atk) && <RulesText text={textOf(atk)} className={`text-left text-xs leading-snug ${a ? "text-slate-300" : "text-slate-400"}`} />}
          </>
        );
        return a ? (
          <button key={i} type="button" onClick={() => act(a)}
            className="flex flex-col gap-1.5 rounded-xl bg-linear-to-b from-[#2E3C6B] to-[#1B2547] px-3 pt-2.5 pb-3 shadow-[inset_0_0_0_2px_#F5C443,inset_0_-5px_0_#8A6420] transition-[filter,transform] duration-100 hover:brightness-115 active:translate-y-px">
            {body}
          </button>
        ) : (
          <div key={i} aria-disabled className="flex flex-col gap-1.5 rounded-xl border border-[#2A3350] bg-[#121829] px-3 py-2.5">{body}</div>
        );
      })}

      <div className="flex items-end justify-between gap-2 border-t border-[#2A3350] pt-2.5">
        <div className="flex gap-4 text-[11px] text-slate-400">
          <Wr label="Kelemahan" list={d.weaknesses} />
          <Wr label="Resistansi" list={d.resistances} />
        </div>
        {retreats.length > 0 ? (
          <button type="button" onClick={() => set({ zoom: null, retreat: retreat ? null : { energy: retreatEnergy(v.cards, m.energy, retreatCost) ?? [] } })}
            className={`flex h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold ${retreat ? "bg-sky-900/60 shadow-[inset_0_0_0_2px_#7DD3FC]" : "btn-line"}`}>
            {retreat ? "Batal mundur" : "Mundur"}
            {Array.from({ length: retreatCost }, (_, i) => (
              // eslint-disable-next-line @next/next/no-img-element -- small static icon
              <img key={i} src={energyIcon("Colorless")} alt="" className="size-4" />
            ))}
          </button>
        ) : (
          <span className="flex items-center gap-1 text-[11px] text-slate-400">Mundur
            {Array.from({ length: d.retreat }, (_, i) => (
              // eslint-disable-next-line @next/next/no-img-element -- small static icon
              <img key={i} src={energyIcon("Colorless")} alt="" className="size-4 opacity-70" />
            ))}
            {d.retreat === 0 && "—"}
          </span>
        )}
      </div>

      {discard && (
        <button type="button" onClick={() => act(discard)} className="min-h-11 rounded-xl border-[1.5px] border-rose-400/60 px-3 text-sm font-bold text-rose-200 hover:bg-rose-950/40">
          Buang dari arena
        </button>
      )}
      {retreat && isMyActive && <p className="rounded-xl bg-sky-950/50 p-2.5 text-xs font-semibold text-sky-100">Seret Pokémon di Bangku ke Arena.</p>}
    </div>
  );
}

/** The Pokémon itself: its picture, name and what's left of its HP. */
function Head({ v, m }: { v: PlayerView; m: InPlay }) {
  const d = monData(v, m), hp = hpLeft(v, m), max = maxHpOf(v, m), key = v.cards[m.stack[m.stack.length - 1]];
  const [, setFailed] = useState("");
  const src = key ? artOf(key, true) : null;
  const share = max ? hp / max : 0;
  return (
    <div className="relative -mx-4 -mt-4 mb-1 flex h-[124px] flex-col justify-end overflow-hidden rounded-t-2xl" style={{ background: TYPE_COLOR[d.types[0]] }}>
      {/* A card's picture is its upper half, under the name line. */}
      {src && <Pic key={src} src={src} alt="" fill sizes="360px" draggable={false} onError={() => { markDown(src); setFailed(src); }} className="object-cover object-[50%_24%] select-none" />}
      <span aria-hidden className="absolute inset-0 bg-linear-to-t from-[#151B2E] via-[#151B2E]/45 via-45% to-transparent" />
      <div className="relative flex items-end justify-between gap-3 px-4 [text-shadow:0_1px_4px_#0B1020,0_0_10px_#0B1020]">
        <span className="flex min-w-0 flex-col">
          <span className="text-xs font-semibold text-[#DCE3F2]">{STAGE[d.stage]}{d.mega ? ", Mega ex" : d.suffix === "ex" ? ", ex" : ""}</span>
          <h3 className="m-0 font-[family-name:var(--font-dmg)] text-lg leading-tight font-bold text-white">{d.nameId}</h3>
        </span>
        <span className="shrink-0 text-right leading-none text-white" title={max > d.hp ? `+${max - d.hp} dari efek` : undefined}>
          <span className="text-[34px]" style={{ fontFamily: "var(--font-num)", fontWeight: 500 }}>{hp}</span><span className={`text-sm ${max > d.hp ? "text-emerald-300" : "text-[#C9D0E0]"}`}>/{max} HP</span>
        </span>
      </div>
      <span aria-hidden className="relative mx-4 mt-1.5 mb-0.5 h-1.5 overflow-hidden rounded-full bg-black/55">
        <span className={`block h-full rounded-full transition-[width] duration-500 ${share > 0.5 ? "bg-[#4ADE80]" : share > 0.25 ? "bg-[#F5C443]" : "bg-[#F87171]"}`} style={{ width: `${share * 100}%` }} />
      </span>
    </div>
  );
}

function Wr({ label, list }: { label: string; list: { type: Parameters<typeof energyIcon>[0]; value: string }[] }) {
  return (
    <span className="flex flex-col gap-1">{label}
      <span className="flex items-center gap-1 text-[13px] text-slate-100">
        {list.length ? list.map((w) => (
          <span key={w.type} className="flex items-center gap-0.5">
            {/* eslint-disable-next-line @next/next/no-img-element -- small static icon */}
            <img src={energyIcon(w.type)} alt={TYPE_ID[w.type]} className="size-4" />{w.value}
          </span>
        )) : "—"}
      </span>
    </span>
  );
}
