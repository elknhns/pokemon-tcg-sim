"use client";
/**
 * Pokémon detail laid out like the card: Abilities, then attacks (cost left,
 * name, damage right, effect text below), then Weakness / Resistance on the
 * left and Retreat bottom right. Attacks are buttons only on your own Active
 * Pokémon; one you can't pay keeps its met cost pips lit and the rest dashed.
 */
import { nameOf, RulesText, textOf } from "../card-text";
import type { Action, InPlay, PlayerId, PlayerView } from "@/engine";
import { card } from "@/engine/catalog";
import { costPips, damagePreview, energyIcon, hpLeft, maxHpOf, monAttacks, monData, monProvides, retreatEnergy, TYPE_ID } from "./model";
import { useUi } from "./ui-store";

const STAGE: Record<string, string> = { Basic: "Dasar", Stage1: "Tahap 1", Stage2: "Tahap 2" };

export function DetailPanel({ v, m, legal, act }: { v: PlayerView; m: InPlay; legal: Action[]; act: (a: Action) => void }) {
  const retreat = useUi((s) => s.retreat);
  const set = useUi((s) => s.set);
  const d = monData(v, m);
  const me = v.players[v.you];
  const mine = me.active?.id === m.id || me.bench.some((b) => b.id === m.id);
  const isMyActive = me.active?.id === m.id;
  const owner: PlayerId = mine ? v.you : ((1 - v.you) as PlayerId);
  const foe = v.players[1 - owner].active;
  const defender = foe ? monData(v, foe) : null;
  const provides = monProvides(v, m);
  const retreats = isMyActive ? legal.filter((a): a is Extract<Action, { type: "retreat" }> => a.type === "retreat") : [];
  const retreatCost = retreats[0]?.energy.length ?? d.retreat;

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-base font-bold">{d.nameId}</h3>
        <span className="shrink-0 text-xs text-slate-400">
          {STAGE[d.stage]}{d.mega ? " · Mega ex" : d.suffix === "ex" ? " · ex" : ""} · HP {hpLeft(v, m)}/{maxHpOf(v, m)}
          {maxHpOf(v, m) > d.hp && <span className="text-emerald-300"> (+{maxHpOf(v, m) - d.hp})</span>}
        </span>
      </div>

      {d.abilities.map((ab, i) => {
        const a = mine && legal.find((x) => x.type === "useAbility" && x.pokemon === m.id && x.ability === i && !x.picks);
        return (
          <div key={ab.name} className="flex flex-col gap-1 rounded-xl border border-rose-400/40 bg-rose-950/30 px-3 py-2.5">
            <span className="flex items-center gap-2">
              <span className="rounded bg-rose-600 px-1.5 text-[10px] font-bold">Kemampuan</span>
              <span className="flex-1 text-sm font-bold">{nameOf(ab)}</span>
              {a && <button type="button" className="rounded-lg bg-[#F5C443] px-3 py-1 text-xs font-bold text-slate-950" onClick={() => act(a)}>Pakai</button>}
            </span>
            <RulesText text={textOf(ab)} className="text-xs leading-snug text-slate-300" />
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
            {textOf(atk) && <RulesText text={textOf(atk)} className={`text-left text-xs leading-snug ${a ? "text-slate-300" : "text-slate-400"}`} />}
          </>
        );
        return a ? (
          <button key={i} type="button" onClick={() => act(a)}
            className="flex flex-col gap-1.5 rounded-xl border-2 border-[#F5C443] bg-[#1E2945] px-3 py-2.5 hover:bg-[#25335a]">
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
          <button type="button" onClick={() => set({ retreat: retreat ? null : { energy: retreatEnergy(v.cards, m.energy, retreatCost) ?? [] } })}
            className={`flex h-11 items-center gap-1.5 rounded-xl border-[1.5px] px-3 text-sm font-semibold ${retreat ? "border-sky-300 bg-sky-900/40" : "border-[#2A3350]"}`}>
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

      {retreat && isMyActive && <RetreatPicker v={v} m={m} cost={retreatCost} act={act} />}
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

/**
 * Pick which Energy to discard (only when there's a choice). Then either tap a
 * Benched Pokémon, or, when the Active was already dragged onto one (`to`),
 * confirm here.
 */
function RetreatPicker({ v, m, cost, act }: { v: PlayerView; m: InPlay; cost: number; act: (a: Action) => void }) {
  const retreat = useUi((s) => s.retreat)!;
  const set = useUi((s) => s.set);
  const choose = retreatEnergy(v.cards, m.energy, cost) === null;
  const to = retreat.to === undefined ? null : v.players[v.you].bench[retreat.to];
  const done = retreat.energy.length === cost;
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-sky-950/50 p-2.5 text-xs text-sky-100">
      {choose && (
        <>
          <span>Pilih {cost} Energi untuk dibuang ({retreat.energy.length}/{cost}):</span>
          <span className="flex flex-wrap gap-1.5">
            {m.energy.map((u) => {
              const on = retreat.energy.includes(u);
              return (
                <button key={u} type="button" aria-pressed={on}
                  className={`rounded-lg border px-2 py-1 ${on ? "border-[#F5C443] bg-[#F5C443]/20" : "border-slate-600"}`}
                  onClick={() => set({ retreat: { ...retreat, energy: on ? retreat.energy.filter((x) => x !== u) : retreat.energy.length < cost ? [...retreat.energy, u] : retreat.energy } })}>
                  {card(v.cards[u]).nameId}
                </button>
              );
            })}
          </span>
        </>
      )}
      {to ? (
        <button type="button" disabled={!done} onClick={() => act({ type: "retreat", benchIndex: retreat.to!, energy: retreat.energy })}
          className="h-10 rounded-xl bg-[#F5C443] px-3 text-sm font-bold text-slate-950 disabled:opacity-40">
          Mundur, {monData(v, to).nameId} maju ke Arena
        </button>
      ) : done && <span className="font-semibold">Ketuk Pokémon di Bangku untuk maju ke Arena.</span>}
    </div>
  );
}
