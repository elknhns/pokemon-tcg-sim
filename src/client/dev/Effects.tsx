"use client";
/** Attack effects and Mega auras on demand, on a bare board: to compare colours and strengths side by side. Dev only (app/dev/efek). */
import { useRef, useState } from "react";
import packJson from "@/data/generated/cardpack.json";
import type { EnergyType, PokemonData } from "@/data/card-data";
import { registerCards } from "@/engine/catalog";
import type { CardPack } from "@/engine/platform/cardpack";
import { AttackCall, type CallBatch } from "@/client/ui/game/AttackCall";
import { AttackFx, type AttackBatch } from "@/client/ui/game/AttackFx";
import { cureAt, type CheckBatch } from "@/client/ui/game/checkup";
import { ConditionFx } from "@/client/ui/game/ConditionFx";
import { COND } from "@/client/ui/game/MonSlot";
import { DECKLISTS } from "@/data/decklists";
import type { SpecialCondition } from "@/engine";
import { CardFace } from "@/client/ui/game/CardFace";
import { auraOf, FIRE_FPS, megaPulse } from "@/client/ui/game/mega-aura";
import { registerArt, TYPE_ID } from "@/client/ui/game/model";

const cards = (packJson as unknown as CardPack).cards;
registerCards(cards.filter((c) => !c.builtin).map((c) => c.data));
registerArt(Object.fromEntries(cards.flatMap((c) => (c.art && !c.builtin ? [[c.data.key, c.art]] : []))));
const MEGAS = cards.map((c) => c.data).filter((c): c is PokemonData => c.category === "Pokemon" && !!c.mega).sort((a, b) => a.nameId.localeCompare(b.nameId));
const TYPES = Object.keys(TYPE_ID) as EnergyType[];
const DAMAGE = [0, 30, 90, 170, 280];
const FPS = [8, 12, 15, 60];

export function Effects() {
  const [mega, setMega] = useState("mega-gardevoir-ex");
  const [fromMega, setFromMega] = useState(true);
  const [damage, setDamage] = useState(90);
  const [fps, setFps] = useState(FIRE_FPS);
  const [hit, setHit] = useState<AttackBatch | null>(null);
  const [call, setCall] = useState<CallBatch | null>(null);
  const [check, setCheck] = useState<CheckBatch | null>(null);
  const [cure, setCure] = useState(false);
  const n = useRef(0);
  const condition = (cond: SpecialCondition) => {
    const coin = cond === "Burned" || cond === "Asleep";
    const beat = { mon: "b", player: 0 as const, cond, at: 0, ms: 0, cured: cure, ...(coin ? { heads: cure } : {}) };
    setCheck({ at: ++n.current, beats: [{ ...beat, ms: cureAt(beat) + 550 }], hits: [], before: {}, ms: 0 });
  };
  // The card shown is a Mega of that type; "Bukan Mega" plays the attack as any other Pokémon's.
  const attack = (type: EnergyType) => {
    setMega(MEGAS.find((c) => c.types[0] === type)!.key);
    setHit({ at: ++n.current, from: "a", type, targets: ["b"], blocked: damage ? [] : ["b"], delay: 0, counters: [], took: { b: damage }, amount: damage, weak: false, mega: fromMega });
  };
  const pulse = (key: string, size: "small" | "big") => {
    const r = document.querySelector('[data-mon="a"]')!.getBoundingClientRect();
    megaPulse(key, { x: r.left, y: r.top, w: r.width, h: r.height }, size, 0, fps);
  };
  const btn = "rounded bg-white/10 px-2 py-1 hover:bg-white/20";
  return (
    <main data-shake className="flex min-h-dvh flex-col items-center gap-8 bg-[#0B1020] p-4 text-xs text-[#EEF1F8]">
      <div className="mt-24 flex items-center gap-6">
        <CardFace cardKey="ralts" width={52} /><CardFace cardKey="kirlia" width={52} />
        <div data-mon="b" className="relative"><CardFace cardKey="mega-dragonite-ex" width={120} big /></div>
        <CardFace cardKey="dratini" width={52} /><CardFace cardKey="dragonair" width={52} />
      </div>
      <div className="flex items-center gap-6">
        <CardFace cardKey="charmander" width={52} />
        <div data-mon="a"><CardFace cardKey={mega} width={120} big /></div>
        <CardFace cardKey="charmeleon" width={52} />
      </div>
      <div className="mt-16 flex flex-wrap justify-center gap-1">
        {TYPES.map((t) => <button key={t} className={btn} onClick={() => attack(t)}>{TYPE_ID[t]}</button>)}
        {DAMAGE.map((d) => <button key={d} className={`${btn} ${d === damage ? "outline" : ""}`} onClick={() => setDamage(d)}>{d}</button>)}
        <button className={`${btn} ${fromMega ? "" : "outline"}`} onClick={() => setFromMega(!fromMega)}>Bukan Mega</button>
        {FPS.map((f) => <button key={f} className={`${btn} ${f === fps ? "outline" : ""}`} onClick={() => setFps(f)}>{f} fps</button>)}
        {(Object.keys(COND) as SpecialCondition[]).map((c) => <button key={c} className={btn} onClick={() => condition(c)}>{COND[c].label}</button>)}
        <button className={`${btn} ${cure ? "outline" : ""}`} onClick={() => setCure(!cure)}>Pulih</button>
        <button className={btn} onClick={() => pulse(mega, "big")}>Aura evolusi</button>
        <button className={btn} onClick={() => setCall({ at: ++n.current, player: 0, pokemon: "a", name: "Tackle", key: mega })}>Panggilan serangan</button>
      </div>
      <div className="flex max-w-5xl flex-wrap justify-center gap-1">
        {MEGAS.map((c) => {
          const [a, b] = auraOf(c.key)!;
          return (
            <button key={c.key} className={btn} onClick={() => { setMega(c.key); pulse(c.key, "big"); }}>
              <span className="mr-1 inline-block h-2 w-5 rounded-full" style={{ background: `linear-gradient(90deg, ${a} 50%, ${b} 50%)` }} />{c.nameId}
            </button>
          );
        })}
      </div>
      {hit && <AttackFx key={`h${hit.at}`} b={hit} />}
      {check && <ConditionFx key={`k${check.at}`} b={check} coins={[DECKLISTS[0].coin, DECKLISTS[0].coin]} />}
      {call && <AttackCall key={`c${call.at}`} b={call} mine who="" onEnd={() => setCall(null)} />}
    </main>
  );
}
