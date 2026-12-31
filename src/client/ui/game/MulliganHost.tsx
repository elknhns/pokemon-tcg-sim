"use client";
/**
 * The opening hands, on each player's own screen and at their own pace (the
 * two screens don't wait for each other; they meet again once both boards
 * are set up):
 *
 * 0. Who goes first: "Kamu jalan duluan" / "Kamu jalan kedua", and who chose it.
 * 1. Your mulligans, if any: the hand with no Basic Pokémon turns face up,
 *    then goes back into the deck.
 * 2. Always: both decks (theirs at the top, yours at the bottom) are
 *    shuffled and each deals its own player's opening hand.
 * 3. If the opponent mulliganed: every hand they revealed, face up, for as
 *    long as you like, until you press OK.
 *
 * The game screen hides your hand until the deal ends (`onDealt`) and holds
 * the board until `onDone`.
 */
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { LogEntry } from "@/client/net/room-client";
import type { PlayerId, PlayerView } from "@/engine";
import { CardFace } from "./CardFace";
import { ReadCard } from "./read-card";
import { DeckShuffle } from "./Shuffle";
import { sfx } from "@/client/audio/sfx";

export interface OpeningBatch {
  /** Version of the update that dealt the opening hands. */
  at: number;
  /** Card keys of each hand a player revealed, in order. */
  hands: [string[][], string[][]];
  /** Final opening hand sizes. */
  dealt: [number, number];
  /** Who goes first, and who won the coin toss and chose (null in an old log without them). */
  first: PlayerId | null;
  chooser: PlayerId | null;
}

/** The update that dealt the opening hands (the view enters setup with cards drawn), from anywhere in the log. */
export function openingBatch(log: LogEntry[]): OpeningBatch | null {
  const first = log.find((x) => x.e.t === "draw" && x.v.phase === "setup" && x.prev && x.prev.phase !== "setup");
  if (!first) return null;
  const at = first.v.version;
  const hands: OpeningBatch["hands"] = [[], []];
  const dealt: OpeningBatch["dealt"] = [0, 0];
  let goes: PlayerId | null = null, chooser: PlayerId | null = null;
  for (const { e } of log) {
    if (e.t === "firstPlayer") goes = e.player;
    if (e.t === "coin" && e.reason === "firstPlayer") chooser = e.heads ? 0 : 1; // heads: player 1 (seat 0) chooses
  }
  for (const { e, v } of log) {
    if (v.version !== at) continue;
    if (e.t === "mulligan") hands[e.player].push(e.keys);
    if (e.t === "draw") dealt[e.player] = e.cards.length;
  }
  return { at, hands, dealt, first: goes, chooser };
}

type Phase = "order" | "show" | "gather" | "shuffle" | "deal" | "review";
interface Seg { phase: Phase; ms: number; hand?: number }

/** s between dealt cards (both hands, alternating). */
const DEAL_STEP = 0.07;
const dealMs = (n: number) => 450 + 2 * n * DEAL_STEP * 1000 + 150;

/** How long "Kamu jalan duluan / kedua" is up before the deal. */
const ORDER_MS = 2000;

function timeline(mine: string[][], dealt: [number, number], reduce: boolean, order: boolean): Seg[] {
  const lead: Seg[] = order ? [{ phase: "order", ms: ORDER_MS }] : [];
  if (reduce) return [...lead, ...mine.map((_, hand): Seg => ({ phase: "show", ms: 1300, hand }))];
  return [
    ...lead,
    ...mine.flatMap((_, hand): Seg[] => [
      { phase: "show", ms: hand ? 1100 : 1700, hand },
      { phase: "gather", ms: 450, hand },
    ]),
    { phase: "shuffle", ms: 1000 },
    { phase: "deal", ms: dealMs(Math.max(...dealt)) },
  ];
}

export function MulliganHost({ batch, v, names, onDealt, onDone }: {
  batch: OpeningBatch; v: PlayerView; names: [string, string];
  onDealt: () => void; onDone: () => void;
}) {
  const reduce = !!useReducedMotion();
  const me = v.you, opp = (1 - me) as PlayerId;
  const mine = batch.hands[me], theirs = batch.hands[opp];
  const segs = useMemo(() => timeline(batch.hands[me], batch.dealt, reduce, batch.first !== null), [batch, me, reduce]);
  const [i, setI] = useState(0);
  const cb = useRef({ onDealt, onDone, review: theirs.length > 0 });
  useEffect(() => { cb.current = { onDealt, onDone, review: theirs.length > 0 }; });
  useEffect(() => {
    let at = 0;
    const t = segs.map((s, k) => { const id = setTimeout(() => { setI(k); segSound(s, batch.dealt); }, at); at += s.ms; return id; });
    t.push(setTimeout(() => {
      cb.current.onDealt();
      if (cb.current.review) setI(segs.length);
      else cb.current.onDone();
    }, at));
    return () => t.forEach(clearTimeout);
  }, [segs, batch.dealt]);

  const seg: Seg = segs[i] ?? { phase: "review", ms: 0 };

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}
      className={`fixed inset-0 z-[66] flex p-4 pr-board transition-colors duration-500 ${seg.phase === "review" ? "bg-[#060914]/55" : "bg-[#060914]/75"}`}
      role="status" aria-live="polite" aria-label="Tangan awal">
      <AnimatePresence mode="wait">
        {seg.phase === "review"
          ? <Review key="review" hands={theirs} name={names[opp]} bonus={theirs.length - mine.length} onOk={onDone} />
          : seg.phase === "order" && batch.first !== null
          ? <Order key="order" first={batch.first === me} chose={batch.chooser === null ? null : batch.chooser === me ? "Kamu" : names[opp]} />
          : <Deal key="deal" seg={seg} mine={mine} dealt={batch.dealt} me={me} names={names} />}
      </AnimatePresence>
    </motion.div>
  );
}

/** Each step of the opening's sound: the hand turning up, going back, every card dealt (the shuffle's packets sound in DeckShuffle). */
function segSound(s: Seg, dealt: [number, number]) {
  if (s.phase === "show") sfx("draw");
  else if (s.phase === "gather") sfx("discard");
  else if (s.phase === "deal") {
    const n = Math.max(...dealt);
    for (let k = 0; k < 2 * n; k++) if (dealt[k % 2] > k >> 1) sfx("deal", { delay: k * DEAL_STEP * 1000 });
  }
}

/** Where things sit in the overlay (top, as a share of its height): each player has their own deck. */
const OPP_DECK = "13%";
const MY_DECK = "60%";
const SHOW = "33%";

/**
 * Your mulligans, the shuffle and the deal. Each player has their own deck: the opponent's at the
 * top, yours at the bottom. Your mulligan hands come out of yours and go back into it; both decks are
 * shuffled at the same time and each deals its own player's hand.
 */
function Deal({ seg, mine, dealt, me, names }: { seg: Seg; mine: string[][]; dealt: [number, number]; me: PlayerId; names: [string, string] }) {
  const opp = (1 - me) as PlayerId;
  const keys = seg.hand !== undefined ? mine[seg.hand] : [];
  const mid = (keys.length - 1) / 2;
  const title = seg.phase === "show" ? `Kamu mulligan${mine.length > 1 ? ` (ke-${(seg.hand ?? 0) + 1})` : ""}`
    : seg.phase === "gather" ? "Kembali ke deck"
    : seg.phase === "shuffle" ? "Mengocok deck"
    : "Membagikan kartu";
  const fanned = seg.phase === "show";

  const deck = (p: PlayerId, top: string) => (
    <div className={`back-p${p} absolute left-1/2 flex -translate-x-1/2 flex-col items-center gap-2`} style={{ top }}>
      {/* The shuffle draws the deck itself (slanted): the pile at rest steps out for it. */}
      <div className={`relative aspect-[63/88] rounded-[6%] ${seg.phase === "shuffle" ? "" : "card-back shadow-[2px_2px_0_#1E2A4C,4px_4px_0_#16203C]"}`} style={{ width: "var(--mw)" }}>
        {seg.phase === "shuffle" && <DeckShuffle delay={p === me ? 0 : 0.08} sound={p === me} />}
      </div>
      <span className="text-xs font-semibold text-[#A7B0C6]">{p === me ? "Deck kamu" : `Deck ${names[p]}`}</span>
    </div>
  );

  return (
    <motion.div exit={{ opacity: 0 }} className="relative h-full w-full text-center text-[#EEF1F8] [--mw:min(15vw,104px,11vh)]">
      <div className="absolute inset-x-0 flex flex-col items-center gap-1" style={{ top: fanned ? "52%" : "37%" }}>
        <p className="m-0 font-[family-name:var(--font-dmg)] text-xl font-bold">{title}</p>
        <p className="m-0 h-5 text-sm text-[#A7B0C6]">{fanned ? "Tidak ada Pokémon Dasar di tangan" : ""}</p>
      </div>
      <div className="absolute inset-0" style={{ perspective: 900 }}>
        {deck(opp, OPP_DECK)}
        {deck(me, MY_DECK)}
        {(seg.phase === "show" || seg.phase === "gather") && keys.map((key, k) => (
          <motion.div key={`${seg.hand}-${k}`} className={`back-p${me} absolute left-1/2`} style={{ width: "var(--mw)", transformStyle: "preserve-3d" }}
            initial={{ x: "-50%", top: MY_DECK, rotate: 0, rotateY: 180 }}
            animate={fanned
              ? { x: `${-50 + (k - mid) * 72}%`, top: SHOW, rotate: (k - mid) * 4, rotateY: 0 }
              : { x: "-50%", top: MY_DECK, rotate: 0, rotateY: 180 }}
            transition={{ duration: 0.4, delay: fanned ? k * 0.05 : 0, ease: "easeInOut" }}>
            <CardFace cardKey={key} width="100%" style={{ backfaceVisibility: "hidden" }} className="shadow-[0_6px_18px_rgba(0,0,0,.5)]" />
            <CardFace cardKey={null} width="100%" style={{ position: "absolute", inset: 0, backfaceVisibility: "hidden", transform: "rotateY(180deg)" }} />
          </motion.div>
        ))}
        {/* Each deck deals its own player's hand, the two alternating: yours down toward your hand, theirs up toward theirs. */}
        {seg.phase === "deal" && ([me, opp] as PlayerId[]).flatMap((p) => Array.from({ length: dealt[p] }, (_, k) => (
          <motion.div key={`${p}-${k}`} className={`back-p${p} absolute left-1/2`} style={{ width: "var(--mw)", top: p === me ? MY_DECK : OPP_DECK }}
            initial={{ x: "-50%", y: "0%", opacity: 1, scale: 1 }}
            animate={{ x: `${-50 + (k - (dealt[p] - 1) / 2) * 40}%`, y: p === me ? "45vh" : "-25vh", opacity: [1, 1, 0], scale: p === me ? 0.9 : 0.5 }}
            transition={{ duration: 0.45, delay: (2 * k + (p === me ? 0 : 1)) * DEAL_STEP, ease: [0.3, 0.6, 0.4, 1] }}>
            <CardFace cardKey={null} width="100%" className="shadow-[0_6px_18px_rgba(0,0,0,.5)]" />
          </motion.div>
        )))}
      </div>
    </motion.div>
  );
}

/** Who goes first, big across the middle, with who chose it (the coin toss winner). */
function Order({ first, chose }: { first: boolean; chose: string | null }) {
  const color = first ? "#F5C443" : "#7DD3FC";
  return (
    <motion.div className="m-auto flex flex-col items-center gap-2 text-center" exit={{ opacity: 0, scale: 0.96 }}
      initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: "spring", stiffness: 320, damping: 22 }}>
      <span className="grid size-16 place-items-center rounded-full border-2 font-[family-name:var(--font-display)] text-3xl font-bold"
        style={{ borderColor: color, color, boxShadow: `0 0 24px ${color}66` }}>{first ? 1 : 2}</span>
      <p className="m-0 font-[family-name:var(--font-display)] text-4xl font-bold tracking-wide md:text-5xl"
        style={{ color, textShadow: `0 0 24px ${color}88, 0 3px 0 rgba(0,0,0,.6)` }}>
        {first ? "Kamu jalan duluan" : "Kamu jalan kedua"}
      </p>
      {chose && <p className="m-0 text-sm text-[#A7B0C6]">{chose} menang lempar koin dan memilih {(chose === "Kamu") === first ? "jalan duluan" : "jalan kedua"}</p>}
    </motion.div>
  );
}

/** Every hand the opponent revealed, face up, until OK. */
function Review({ hands, name, bonus, onOk }: { hands: string[][]; name: string; bonus: number; onOk: () => void }) {
  return (
    <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
      className="m-auto flex max-h-full w-full max-w-3xl flex-col gap-4 overflow-y-auto rounded-3xl bg-[#151B2E] p-5 text-[#EEF1F8] shadow-2xl"
      role="dialog" aria-modal="true" aria-label={`${name} mulligan`}>
      <div className="flex flex-col gap-1">
        <h2 className="m-0 text-lg font-bold">{name} mulligan{hands.length > 1 ? ` ${hands.length}×` : ""}</h2>
        <p className="m-0 text-sm text-[#A7B0C6]">
          Tangan yang dibuka, tanpa Pokémon Dasar.{bonus > 0 ? ` Setelah persiapan kamu boleh ambil hingga ${bonus} kartu tambahan.` : ""}
        </p>
      </div>
      {hands.map((keys, h) => (
        <div key={h} className="flex flex-col gap-1.5">
          {hands.length > 1 && <p className="m-0 text-xs font-semibold text-[#A7B0C6]">Mulligan ke-{h + 1}</p>}
          <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
            {keys.map((key, k) => (
              <motion.div key={k} initial={{ rotateY: 90, opacity: 0 }} animate={{ rotateY: 0, opacity: 1 }} transition={{ delay: h * 0.15 + k * 0.04 }}>
                <ReadCard cardKey={key} />
              </motion.div>
            ))}
          </div>
        </div>
      ))}
      <button type="button" autoFocus onClick={onOk} className="h-12 shrink-0 rounded-2xl bg-[#F5C443] font-bold text-slate-950">OK</button>
    </motion.div>
  );
}
