"use client";
/**
 * Every engine decision rendered from `Prompt.kind`, with no per-card modals:
 * a bottom sheet on phones, a centred modal on desktop. The board can still
 * be inspected underneath ("Lihat papan" hides the sheet for a moment).
 */
import { motion } from "motion/react";
import { useState } from "react";
import type { Action, PlayerId, PlayerView, Prompt } from "@/engine";
import { card } from "@/engine/catalog";
import { idName, nameOf, RulesText, textOf } from "../card-text";
import { CardFace } from "./CardFace";
import { flipNote, monData, topUid } from "./model";
import { AboutBanner } from "./AboutBanner";
import { EnergyPick } from "./EnergyPick";
import { NumberWheel } from "./NumberWheel";
import { SlotPick } from "./SlotPick";

/** `onCancel`: for a choice the player opened themselves (paying a Retreat Cost), which can still be called off. */
export function PromptHost({ v, pr, act, onCancel }: { v: PlayerView; pr: Prompt; act: (a: Action) => void; onCancel?: () => void }) {
  const [peek, setPeek] = useState(false);
  const resolve = (choice: Extract<Action, { type: "resolvePrompt" }>["choice"]) => act({ type: "resolvePrompt", promptId: pr.id, choice });

  if (peek) {
    return (
      <button type="button" onClick={() => setPeek(false)}
        className="left-board fixed bottom-4 z-50 -translate-x-1/2 rounded-full bg-[#F5C443] px-5 py-3 text-sm font-bold text-slate-950 shadow-xl">
        Kembali ke pilihan
      </button>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 pr-[var(--side)] md:items-center" role="dialog" aria-modal="true" aria-label={title(v, pr)}>
      <motion.div initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }}
        // Capped to the visible height (dvh: a phone's browser bars excluded). Only a long list of cards scrolls,
        // so the button under it always stays on screen.
        className="flex max-h-[85dvh] w-full flex-col gap-4 overflow-y-auto rounded-t-3xl bg-[#151B2E] px-6 pt-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-slate-100 shadow-2xl md:max-w-xl md:rounded-3xl md:p-7">
        <div className="flex shrink-0 items-start justify-between gap-3">
          <h2 className="text-base font-bold">{title(v, pr)}</h2>
          <span className="flex shrink-0 gap-4">
            <button type="button" className="text-xs text-slate-400 underline" onClick={() => setPeek(true)}>Lihat papan</button>
            {onCancel && <button type="button" className="text-xs text-slate-400 underline" onClick={onCancel}>Batal</button>}
          </span>
        </div>
        <Body v={v} pr={pr} resolve={resolve} />
      </motion.div>
    </div>
  );
}

function title(v: PlayerView, pr: Prompt) {
  switch (pr.kind) {
    case "chooseFirst": return "Kamu menang lempar koin! Mau jalan duluan atau kedua?";
    case "mulliganDraw": return "Lawan melakukan mulligan. Ambil kartu tambahan?";
    case "keepHand": return "Tidak ada Pokémon Dasar di tanganmu";
    case "promote": return "Pilih Pokémon dari Bangku untuk maju ke Arena";
    case "takePrize": return pr.count > 1 ? `Knock Out! Ambil ${pr.count} kartu Hadiah` : "Knock Out! Ambil 1 kartu Hadiah";
    case "effectConfirm": return pr.use ? `Gunakan ${idName(pr.use, pr.source ? v.cards[pr.source] : undefined)}?` : pr.label;
    case "effectChoose": case "effectNumber": case "effectOption": case "effectPrize": return pr.kind === "effectChoose" && pr.about ? pr.label.replace(/ untuk Pokémon ini$/, "") : pr.label;
    default: return "Versi baru tersedia";
  }
}

const big = "h-12 flex-1 rounded-2xl text-sm font-bold";

function Body({ v, pr, resolve }: { v: PlayerView; pr: Prompt; resolve: (c: Extract<Action, { type: "resolvePrompt" }>["choice"]) => void }) {
  switch (pr.kind) {
    case "chooseFirst":
      return (
        <div className="flex gap-3">
          <button type="button" className={`${big} bg-[#F5C443] text-slate-950`} onClick={() => resolve({ kind: "chooseFirst", goFirst: true })}>Jalan duluan</button>
          <button type="button" className={`${big} border border-[#2A3350]`} onClick={() => resolve({ kind: "chooseFirst", goFirst: false })}>Jalan kedua</button>
        </div>
      );
    case "keepHand":
      // No Basic, but a Pokémon that may start in the Active Spot (Cinderace's Explosiveness).
      return (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-slate-300">Tapi ada Pokémon yang boleh langsung ditaruh di Arena. Pakai tangan ini, atau mulligan?</p>
          <div className="flex flex-wrap justify-center gap-2">
            {(v.players[v.you].hand ?? []).map((u) => <CardFace key={u} cardKey={v.cards[u]} width={72} />)}
          </div>
          <div className="flex gap-3">
            <button type="button" className={`${big} bg-[#F5C443] text-slate-950`} onClick={() => resolve({ kind: "keepHand", keep: true })}>Pakai tangan ini</button>
            <button type="button" className={`${big} border border-[#2A3350]`} onClick={() => resolve({ kind: "keepHand", keep: false })}>Mulligan</button>
          </div>
        </div>
      );
    case "mulliganDraw":
      return <NumberWheel min={0} max={pr.max} initial={pr.max} unit="kartu" onPick={(n) => resolve({ kind: "mulliganDraw", count: n })} />;
    case "effectNumber":
      return <NumberWheel min={pr.min} max={pr.max} step={pr.step} unit={pr.step ? "HP" : undefined} initial={pr.step ? Math.min(pr.max, pr.min + 9 * pr.step) : pr.max} onPick={(n) => resolve({ kind: "effectNumber", value: n })} />;
    case "effectOption":
      if (pr.attacks?.length === pr.options.length) return <AttackOptions pr={pr} resolve={resolve} />;
      return (
        <div className="flex w-full max-w-sm flex-col gap-2">
          {pr.options.map((o, index) => (
            <button key={o} type="button" className="h-12 rounded-2xl border border-[#2A3350] px-4 text-left text-sm font-bold hover:border-[#F5C443]" onClick={() => resolve({ kind: "effectOption", index })}>{o}</button>
          ))}
        </div>
      );
    case "effectConfirm": {
      // An Ability on offer: its card, big enough to read, above the answer.
      const face = pr.source ? v.cards[pr.source] : undefined;
      return (
        <div className="flex flex-col items-center gap-4">
          {face && <CardFace cardKey={face} width={180} big sizes="360px" />}
          {!!pr.show?.length && (
            <div className="flex justify-center gap-3">
              {pr.show.map((u) => v.cards[u] && (
                <span key={u} className="flex w-32 flex-col items-center gap-1 text-center text-xs"><CardFace cardKey={v.cards[u]} width="100%" big sizes="256px" />{card(v.cards[u]).nameId}</span>
              ))}
            </div>
          )}
          <div className="flex w-full gap-3">
          <button type="button" className={`${big} bg-[#F5C443] text-slate-950`} onClick={() => resolve({ kind: "effectConfirm", yes: true })}>Ya</button>
          <button type="button" className={`${big} border border-[#2A3350]`} onClick={() => resolve({ kind: "effectConfirm", yes: false })}>Tidak</button>
          </div>
        </div>
      );
    }
    case "promote": {
      const bench = v.players[v.you].bench;
      return (
        <div className="flex flex-wrap justify-center gap-3">
          {bench.map((m, i) => (
            <button key={m.id} type="button" className="flex flex-col items-center gap-1 rounded-xl p-1 hover:ring-2 hover:ring-[#F5C443]"
              onClick={() => resolve({ kind: "promote", benchIndex: i })}>
              <CardFace cardKey={v.cards[topUid(m)]} width={88} />
              <span className="text-xs">{monData(v, m).nameId}</span>
            </button>
          ))}
        </div>
      );
    }
    case "effectChoose":
      if (pr.zone === "energy" && pr.options.length) return <EnergyPick v={v} pr={pr} resolve={resolve} />;
      // "Up to X" cards (X > 1, more than one to choose from): slots to fill, so taking fewer is a visible choice.
      // An exact count (a discard cost, "choose 2") is a plain pick.
      if (pr.zone !== "pokemon" && pr.max > 1 && pr.min < pr.max && pr.options.length > 1 && !pr.about) return <SlotPick v={v} pr={pr} resolve={resolve} />;
      return <Choose v={v} pr={pr} resolve={resolve} />;
    case "takePrize":
      return <PrizePick pl={v.players[v.you]} v={v} slots={v.players[v.you].prizeSlots} who={v.you} count={pr.count} verb="Ambil" onPick={(slots) => resolve({ kind: "takePrize", slots })} />;
    case "effectPrize":
      return <PrizePick pl={v.players[pr.owner]} v={v} slots={pr.slots} who={pr.owner} count={1} verb="Pilih" onPick={([slot]) => resolve({ kind: "effectPrize", slot })} />;
    default:
      // A decision this page doesn't know (the server is newer): never leave an empty dialog.
      return (
        <button type="button" onClick={() => location.reload()} className={`${big} bg-[#F5C443] text-slate-950`}>
          Muat ulang halaman
        </button>
      );
  }
}

/**
 * Another Pokémon's attacks to use as this one's (N's Zoroark ex's Night Joker), shown like the attacks in a
 * Pokémon's panel: grouped under the Pokémon they belong to, each with the damage it would do (the server's own
 * calculation, Weakness and the attacker's bonuses included), green above its printed damage, red below.
 */
function AttackOptions({ pr, resolve }: {
  pr: Extract<Prompt, { kind: "effectOption" }>;
  resolve: (c: Extract<Action, { type: "resolvePrompt" }>["choice"]) => void;
}) {
  const rows = pr.attacks!.map((a, index) => ({ ...a, index, atkIndex: a.index }));
  const groups = [...new Set(rows.map((r) => r.key))].map((key) => ({ key, rows: rows.filter((r) => r.key === key) }));
  return (
    <div className="flex min-h-0 flex-col gap-3 overflow-y-auto">
      {groups.map(({ key, rows }) => {
        const c = card(key);
        return (
          <div key={key} className="flex gap-3">
            <div className="w-16 shrink-0"><CardFace cardKey={key} width="100%" /></div>
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <span className="text-xs font-semibold text-slate-400">{c.nameId}</span>
              {rows.map((r) => {
                const atk = c.category === "Pokemon" ? c.attacks[r.atkIndex] : undefined;
                if (!atk) return null;
                const known = r.damage !== undefined;
                const tone = !known ? "text-[#F5C443]" : r.damage! > r.base! ? "text-emerald-400" : r.damage! < r.base! ? "text-rose-400" : "text-[#F5C443]";
                const dmg = known ? (r.damage! > 0 || r.base! > 0 ? `${r.damage}${r.more ? "+" : ""}` : "") : atk.damage;
                return (
                  <button key={r.index} type="button" onClick={() => resolve({ kind: "effectOption", index: r.index })}
                    className="flex flex-col gap-1 rounded-xl border-2 border-[#F5C443] bg-[#1E2945] px-3 py-2.5 text-left hover:bg-[#25335a]">
                    <span className="flex items-center gap-2">
                      <span className="flex-1 text-sm font-bold">{nameOf(atk)}</span>
                      <span title={known && r.damage !== r.base ? `Normal ${r.base}` : undefined}
                        className={`font-[family-name:var(--font-dmg)] text-lg font-bold ${tone}`}>{dmg}</span>
                    </span>
                    {r.flip !== undefined && <span className="text-xs font-semibold text-amber-200">{flipNote(r.flip)}</span>}
                    {textOf(atk) && <RulesText text={textOf(atk)} className="text-xs leading-snug text-slate-300" />}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** The six Prize slots (a card turned up by an effect shows its face): tap `count` of those in `slots`, then the button. */
function PrizePick({ pl, v, who, slots, count, verb, onPick }: {
  pl: PlayerView["players"][number]; v: PlayerView; who: PlayerId; slots: number[]; count: number; verb: string; onPick: (slots: number[]) => void;
}) {
  const face = (i: number) => { const u = pl.prizesUp?.find((x) => x.slot === i)?.card; return u ? v.cards[u] : undefined; };
  const need = Math.min(count, slots.length);
  const [picks, setPicks] = useState<number[]>([]);
  const toggle = (i: number) => setPicks((ps) => ps.includes(i) ? ps.filter((x) => x !== i) : need === 1 ? [i] : ps.length < need ? [...ps, i] : ps);
  return (
    <>
      <p className="text-xs text-slate-400">Pilih {need} kartu Hadiah · terpilih {picks.length}</p>
      <div className="mx-auto grid grid-cols-3 gap-3">
        {Array.from({ length: 6 }, (_, i) => {
          const there = slots.includes(i);
          const on = picks.includes(i);
          const up = face(i);
          // Still a Prize card, but not one this can pick (already face up).
          if (!there && up) return <div key={i} className="w-20 opacity-50"><CardFace cardKey={up} width="100%" /></div>;
          if (!there) return <div key={i} className="aspect-[24/34] w-20 rounded-lg border border-dashed border-emerald-600/50" />;
          return (
            <motion.button key={i} type="button" aria-pressed={on} aria-label={`Hadiah ${i + 1}`} data-prize-pick={i}
              animate={{ y: on ? -8 : 0, scale: on ? 1.06 : 1 }} whileHover={{ y: on ? -8 : -3 }}
              onClick={() => toggle(i)}
              className={`aspect-[24/34] w-20 overflow-hidden rounded-lg shadow-lg ${up ? "" : `card-back back-p${who}`} ${on ? "ring-3 ring-[#F5C443]" : ""}`}>
              {up && <CardFace cardKey={up} width="100%" />}
            </motion.button>
          );
        })}
      </div>
      <button type="button" disabled={picks.length !== need} className="h-12 shrink-0 rounded-2xl bg-[#F5C443] text-sm font-bold text-slate-950 disabled:opacity-40"
        onClick={() => onPick(picks)}>
        {verb}
      </button>
    </>
  );
}

/** Toggle min..max cards (or Pokémon); "Selesai" only once the count fits. */
function Choose({ v, pr, resolve }: {
  v: PlayerView; pr: Extract<Prompt, { kind: "effectChoose" }>;
  resolve: (c: Extract<Action, { type: "resolvePrompt" }>["choice"]) => void;
}) {
  const [picks, setPicks] = useState<string[]>([]);
  const ok = picks.length >= pr.min && picks.length <= pr.max;
  const monFace = (id: string): { key: string | null; name: string; foe?: boolean } => {
    for (const p of v.players) for (const m of [p.active, ...p.bench]) {
      if (m?.id === id) return { key: v.cards[topUid(m)], name: `${monData(v, m).nameId}${m === p.active ? " (Arena)" : " (Bangku)"}`, foe: p !== v.players[v.you] };
    }
    return { key: null, name: "?" };
  };
  const face = (id: string) => (pr.zone === "pokemon" ? monFace(id) : { key: v.cards[id] ?? null, name: v.cards[id] ? card(v.cards[id]).nameId : "?" });
  const nameOf = (id: string) => (v.cards[id] ? card(v.cards[id]).nameEn : id);
  const clash = (ps: string[], id: string) => !!pr.distinct && ps.some((x) => x !== id && nameOf(x) === nameOf(id));
  const toggle = (id: string) => setPicks((ps) => ps.includes(id) ? ps.filter((x) => x !== id) : pr.max === 1 ? [id] : ps.length < pr.max && !clash(ps, id) ? [...ps, id] : ps);
  const all = pr.shown ?? pr.options;
  const none = pr.options.length === 0;
  const look = !none && pr.max === 0; // only looking at the cards: nothing to take
  return (
    <>
      {pr.about && <AboutBanner v={v} id={pr.about} />}
      <p className="shrink-0 text-xs text-slate-400">
        {none ? "Tidak ada kartu yang bisa diambil." : look ? "Lihat kartunya dulu." : pr.ordered ? <>Ketuk berurutan: nomor 1 paling atas · terpilih {picks.length} dari {pr.max}</> : <>Pilih {pr.min === pr.max ? pr.min : `${pr.min}–${pr.max}`} · terpilih {picks.length}</>}
      </p>
      {/* The one part that scrolls (a deck search can list dozens); padded so a picked card's ring isn't cut off. */}
      <div className="-mx-1.5 grid min-h-0 shrink grid-cols-3 gap-2.5 overflow-y-auto p-1.5 sm:grid-cols-4">
        {all.map((id) => {
          const f = face(id);
          const on = picks.includes(id);
          const can = pr.options.includes(id);
          return (
            <button key={id} type="button" aria-pressed={on} disabled={!can} onClick={() => toggle(id)}
              className={`flex flex-col items-center gap-1 rounded-xl p-1 transition ${on ? "bg-[#F5C443]/15 ring-2 ring-[#F5C443]" : can ? "opacity-85 hover:opacity-100" : none ? "cursor-default" : "cursor-default opacity-40 grayscale"}`}>
              <div className="relative w-full">
                <CardFace cardKey={f.key} width="100%" />
                {pr.ordered && on && <span className="absolute left-1 top-1 flex size-6 items-center justify-center rounded-full bg-[#F5C443] text-xs font-bold text-slate-950">{picks.indexOf(id) + 1}</span>}
              </div>
              <span className="line-clamp-2 text-[11px] leading-tight">{f.name}{f.foe ? " (lawan)" : ""}</span>
            </button>
          );
        })}
      </div>
      <button type="button" disabled={!ok} className="h-12 shrink-0 rounded-2xl bg-[#F5C443] text-sm font-bold text-slate-950 disabled:opacity-40"
        onClick={() => resolve({ kind: "effectChoose", picks })}>
        {none || look ? "OK" : picks.length === 0 && pr.min === 0 ? "Lewati" : "Selesai"}
      </button>
    </>
  );
}
