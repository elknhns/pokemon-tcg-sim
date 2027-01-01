"use client";
/**
 * The M4 board (design: canvas "UI screens", DesktopGame / MobileGame).
 * Opponent on top, you at the bottom, hand running off the bottom edge.
 * Everything you can do comes from the server's `legal` list: hand cards that
 * some action uses glow, and while one is dragged only the places it can go
 * light up. Dragging is how everything is played and picked; a tap on any card
 * reads it, and its detail has the same moves as buttons.
 */
import Link from "next/link";
import {
  DndContext, DragOverlay, PointerSensor, TouchSensor, pointerWithin, rectIntersection, useDraggable, useDroppable, useSensor, useSensors,
  type CollisionDetection, type DragEndEvent, type DragStartEvent,
} from "@dnd-kit/core";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Children, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { RoomClient, RoomSnapshot } from "@/client/net/room-client";
import { DECK_IDS } from "@/engine";
import type { Action, InPlay, PlayerId, PlayerView, Prompt } from "@/engine";
import { card, deck, isBasicPokemon, isPokemon } from "@/engine/catalog";
import { abilitiesOffText, nothingText } from "../describe";
import { idName } from "../card-text";
import { useInGame } from "@/client/site";
import { Confirm } from "../kit";
import { Buffs } from "./Buffs";
import { ReportBack } from "./ReportBack";
import { Result, type Exit } from "./Result";
import { CardFace } from "./CardFace";
import { warmCards } from "./card-art";
import { CardZoom, findMon, type ZoomPlay } from "./CardZoom";
import { DetailPanel } from "./DetailPanel";
import { AceBadge } from "./seat-deck";
import { GameLog } from "./GameLog";
import { Hand } from "./Hand";
import { MonSlot } from "./MonSlot";
import { actionForDrop, playsFor, retreatEnergy, targetId, type DropTarget } from "./model";
import { PromptHost } from "./PromptHost";
import { RevealHost, revealMs } from "./RevealHost";
import { BoardShuffle } from "./Shuffle";
import { useBoardBacks } from "../card-backs";
import { AbilitySpot, spotMs } from "./AbilitySpot";
import { debutOf, revealPlan, stageOf } from "./debut";
import { EVO_MS, EvoFx, evoBatch, evoMs, type EvoBatch } from "./EvoFx";
import { CoinTossHost, lastToss } from "./CoinTossHost";
import { seatCoin } from "../lobby/coins";
import { KO_STEPS, KoFlights, cardsOf, ghostViews, koBatches, koKey, koMs, measureFlights, type Flight } from "./knockout";
import { MulliganHost, openingBatch } from "./MulliganHost";
import { ChatBubbles, ChatButton, useChat } from "./Chat";
import { Clock } from "./Clock";
import { AttackFx, IMPACT_MS, attackBatch, attackFxMs, counterHitMs } from "./AttackFx";
import { ConditionFx } from "./ConditionFx";
import { beforeDraw, checkMarks, checkView, checkupBatch, heldCoin, HIT_SHOW, isToss, type CheckTime } from "./checkup";
import { AUTO_MS } from "./FlickCoin";
import { laterHeld, makeGate } from "./flick";
import { ArenaCentre, ArenaFloor } from "./Arena";
import { AttackCall, CALL_MS, callBatch } from "./AttackCall";
import { LastPrize, beforePrizes, lastPrizeBatch, lastPrizeMs } from "./LastPrize";
import { TurnBanner, BANNER_DRAW_MS, BANNER_MS, TURN_READY_MS } from "./TurnBanner";
import { enterStage, shuffleMs, timeline, useCardFlights } from "./flights";
import { HandCount } from "./HandCount";
import { useHandCount } from "./hand-count";
import { toggleSide, useSideHidden } from "./side-panel";
import { tossMs } from "./CoinTossHost";
import { dragRect, dropRect, isTap } from "./read-card";
import { rectOf, useUi, type Rect } from "./ui-store";
import { gameOver, setMood } from "@/client/audio/music";
import { sfx, sfxLater } from "@/client/audio/sfx";
import { updateSfx } from "@/client/audio/events";
import { SoundButton } from "@/client/audio/SoundSettings";
import { cry, preloadCries } from "@/client/audio/cries";

/** A Trainer that needed no choice stays on the field this long after it lands (ms), so it can be read. */
const PLAYED_LINGER_MS = 2200;
const NOT_STARTED: CheckTime = [-1, -1];
/** How long "nothing found" stays up on its own; and the extra an Ability's spotlight gets to show it. */
const NOTHING_MS = 2600;
const NOTE_EXTRA_MS = 1100;

// Specific beats general: a Pokémon inside the bench zone wins over the bench, which wins over the open mat.
const PRIORITY = (id: string) => (id.startsWith("mon:") ? 0 : id === "active" ? 1 : id === "bench" ? 2 : 3);
const collide: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  return (hits.length ? hits : rectIntersection(args)).sort((a, b) => PRIORITY(String(a.id)) - PRIORITY(String(b.id)));
};
const parseTarget = (id: string): DropTarget | "active" | "hand" | null =>
  id.startsWith("mon:") ? { kind: "mon", id: id.slice(4) } : id === "bench" ? { kind: "bench" } : id === "play" ? { kind: "play" } : id === "active" || id === "hand" ? id : null;

export function GameScreen({ snap, client, code, onSettled, ending, exit }: {
  snap: RoomSnapshot; client: RoomClient; code: string;
  /** This version's cinematics (attack, Knock Out, banner…) have played out: a replay goes on from here. */
  onSettled?: (version: number) => void;
  /** The tutorial: what the result offers instead of a rematch (and there is no giving up). */
  ending?: ReactNode;
  exit?: Exit;
}) {
  useInGame();
  const { view: live, legal: liveLegal, version } = snap.game!;
  const ui = useUi();
  const chat = useChat(snap.chat, live.you);
  const sideHidden = useSideHidden();
  // The board changes width: whoever measured where its cards are measures again once they've moved there.
  useEffect(() => {
    const t = setTimeout(() => window.dispatchEvent(new Event("resize")), 450);
    return () => clearTimeout(t);
  }, [sideHidden]);

  // ── Cinematics: a Knock Out or the opening mulligans play out before anything else can happen ──
  const [mountAt] = useState(version);
  // Animations only run off events that arrived live; history restored after a refresh is log text.
  const fresh = useMemo(() => snap.log.filter((x) => !x.replayed), [snap.log]);
  // An attack is called first: its Pokémon lifts to the centre with the attack's name and slams back (AttackCall).
  const call = useMemo(() => callBatch(fresh, version), [fresh, version]);
  const [callDone, setCallDone] = useState(-1);
  const callLive = !!call && call.at > mountAt && callDone !== call.at;
  // It ends with its own animation; this is only a backstop for a tab hidden while it plays.
  useEffect(() => {
    if (!callLive || !call) return;
    const at = call.at;
    const t = setTimeout(() => setCallDone(at), CALL_MS + 6000);
    return () => clearTimeout(t);
  }, [callLive, call]);
  // The update still playing its call: its coins, hit and Knock Outs start only when the call ends (onEnd),
  // not after a fixed CALL_MS, so a page that stalls mid-call can't play them over it.
  const byHand = !snap.spectator && !snap.replay;
  useBoardBacks([snap.room?.seats[0]?.back, snap.room?.seats[1]?.back], snap.seat);
  // Your own coins: you throw the first one. Until you do, the board stays as it was before this update, so
  // nothing on it (HP, conditions, cards, the log) gives the result away, and everything else in it waits.
  const toss = useMemo(() => lastToss(fresh), [fresh]);
  const [tossThrown, setTossThrown] = useState(-1);
  const [tossDone, setTossDone] = useState(-1);
  const tossLive = !!toss && toss.at === version && toss.at > mountAt && tossDone !== toss.at;
  const tossPrev = tossLive ? fresh.find((x) => x.v.version === version)?.prev ?? null : null;
  const tossHeld = !!tossPrev && byHand && toss?.player === live.you && tossThrown !== version;
  const callWait = tossHeld ? version : callLive && call ? call.at : -1;

  const nowEvents = useMemo(() => fresh.filter((x) => x.v.version === version).map((x) => x.e), [fresh, version]);

  // Pokémon Checkup, if this update ends a turn: after the attack and its Knock Outs, before its own Knock Outs.
  const ck = useMemo(() => checkupBatch(fresh, version), [fresh, version]);
  const [ckDone, setCkDone] = useState(-1);
  // How far into the checkup the board shows (ms): moves on as each hit lands and each condition is cured.
  const [ckRun, setCkRun] = useState<{ at: number; t: CheckTime }>({ at: -1, t: NOT_STARTED });
  const ckLive = !!ck && ck.at > mountAt && ck.at > ckDone;
  const ckT = ckLive && ckRun.at === ck.at ? ckRun.t : NOT_STARTED;
  // A coin of yours in it: you throw that too. Your side of the checkup, and all that follows it, waits for it.
  const ckHeld = useMemo(() => (ck && byHand ? heldCoin(ck, live.you) : null), [ck, byHand, live.you]);
  const ckGate = useMemo(() => (ck && ckHeld ? makeGate() : null), [ck, ckHeld]);
  const [ckThrown, setCkThrown] = useState(-1);
  const ckWaits = ckLive && !!ckHeld && ckThrown !== ck.at;

  const kbs = useMemo(() => koBatches(fresh, version), [fresh, version]);
  const [koDone, setKoDone] = useState(-1);
  const kb = kbs.find((x) => koKey(x) > koDone) ?? null;
  const [koRun, setKoRun] = useState<{ at: number; step: number; flights: Flight[] }>({ at: -1, step: 0, flights: [] });
  const koLive = !!kb && kb.at > mountAt;
  const koWait = !!kb?.late && ckLive;
  const koStep = koLive && koRun.at === koKey(kb) ? koRun.step : 0;
  useEffect(() => {
    if (!koLive || !kb || kb.at === callWait || koWait) return;
    const at = koKey(kb), d = kb.delay;
    const t = [
      setTimeout(() => setKoRun({ at, step: 1, flights: [] }), d + KO_STEPS[0]),
      setTimeout(() => setKoRun({ at, step: 2, flights: [] }), d + KO_STEPS[1]),
      setTimeout(() => setKoRun({ at, step: 3, flights: measureFlights(kb) }), d + KO_STEPS[2]),
      setTimeout(() => setKoDone(at), koMs(kb)),
    ];
    const koSound = sfxLater("ko", d + KO_STEPS[1]); // with the KO stamp
    // Each fainting Pokémon's cry, slowed and lowered, as it goes grey (a step before the stamp).
    const cries = kb.mons.map(({ m }, i) => {
      const id = setTimeout(() => cry(kb.prev.cards[m.stack[m.stack.length - 1]], { ko: true }), d + KO_STEPS[0] + i * 350);
      return () => clearTimeout(id);
    });
    return () => { t.forEach(clearTimeout); koSound(); cries.forEach((c) => c()); };
  }, [koLive, kb, callWait, koWait]);
  const fainting = useMemo(() => new Set(koLive ? kb.mons.map((x) => x.m.id) : []), [koLive, kb]);
  // Those whose damage only shows as they faint (at a checkup it has landed by then).
  const ghosts = useMemo(() => (kb?.late ? new Set<string>() : fainting), [fainting, kb]);
  const staged = useMemo(() => {
    if (tossHeld && tossPrev) return { ...tossPrev, cards: { ...tossPrev.cards, ...live.cards }, pending: [] };
    // The next turn's draw is in the same update: it's made once the checkup is through.
    const now = ckWaits ? beforeDraw(live, nowEvents) : live;
    const ghosted = koLive ? ghostViews(now, kbs, kb, koStep) : now;
    return ckLive ? checkView(ghosted, ck, ckT) : ghosted;
  }, [koLive, live, kbs, kb, koStep, ckLive, ck, ckT, tossHeld, tossPrev, ckWaits, nowEvents]);

  // Both sides ready: the opponent's face-down Pokémon flip over before the game goes on.
  // Each ex among them then makes its entrance, one by one (debut.ts); until its turn it stays face down.
  const reduce = !!useReducedMotion();
  const readyView = useMemo(() => fresh.find((x) => x.e.t === "prizesSet")?.v ?? null, [fresh]);
  const revealAt = readyView?.version ?? -1;
  const reveal = useMemo(() => readyView && revealPlan(readyView, { all: !byHand, alone: client.solo, still: reduce }), [readyView, byHand, client.solo, reduce]);
  const [debut, setDebut] = useState({ at: -1, i: -1, over: true });
  const debutAt = debut.at === revealAt ? debut.i : -1;
  const [revealDone, setRevealDone] = useState(-1);
  const revealLive = revealAt > mountAt && revealAt > revealDone;
  useEffect(() => {
    if (!revealLive || !reveal) return;
    const { at, list } = reveal;
    const t = [
      ...list.map((b, i) => setTimeout(() => {
        enterStage(document.querySelector<HTMLElement>(`[data-mon="${b.card}"]`), b.key, b.player, stageOf(b), { faceDown: b.player !== readyView!.you });
        setDebut({ at, i, over: false });
      }, reveal.from + i * EVO_MS)),
      setTimeout(() => setDebut({ at, i: list.length, over: true }), reveal.mine),
      setTimeout(() => setRevealDone(at), reveal.total),
    ];
    return () => t.forEach(clearTimeout);
  }, [revealLive, reveal, readyView]);
  const debutNow = revealLive && !debut.over ? reveal?.list[debutAt] : undefined;
  const unseen = (id: string) => revealLive && (reveal?.list.findIndex((b) => b.card === id) ?? -1) > debutAt;
  // Your own ex makes its entrance as you put it down, on your screen only.
  const [placedEx, setPlacedEx] = useState<{ b: EvoBatch; from?: Rect; over: boolean } | null>(null);
  const placedB = placedEx?.b, placedFrom = placedEx?.from;
  useLayoutEffect(() => {
    if (placedB) enterStage(document.querySelector<HTMLElement>(`[data-placed="${placedB.card}"]`), placedB.key, placedB.player, stageOf(placedB), { from: placedFrom });
  }, [placedB, placedFrom]);
  const placedOver = () => setPlacedEx((x) => x && { ...x, over: true });

  // Opening hands: mulligans, shuffle and deal on each screen at its own pace (any later update keeps it going).
  const ob = useMemo(() => openingBatch(fresh), [fresh]);
  const [openDealt, setOpenDealt] = useState(-1);
  const [openDone, setOpenDone] = useState(-1);
  const openLive = !!ob && ob.at > openDone;
  const handHeld = openLive && ob.at > openDealt;

  // An attack's hit on the board, after any coin flips of that attack.
  const ab = useMemo(() => attackBatch(fresh, version), [fresh, version]);
  // Prompts (e.g. "discard 2 Energy" after the damage) wait until the hit has landed.
  const [fxDone, setFxDone] = useState(-1);
  const fxLive = !!ab && ab.at > mountAt && ab.at > fxDone;
  useEffect(() => {
    if (!fxLive || !ab || ab.at === callWait) return;
    const at = ab.at;
    const t = setTimeout(() => setFxDone(at), attackFxMs(ab));
    return () => clearTimeout(t);
  }, [fxLive, ab, callWait]);

  // A new turn: "Your Turn" / "<name>'s Turn", after whatever the same update shows first.
  const turnAt = useMemo(() => {
    for (let i = fresh.length - 1; i >= 0; i--) {
      const e = fresh[i].e;
      if (e.t === "turnStart") return { at: fresh[i].v.version, player: e.player, turn: e.turn };
    }
    return null;
  }, [fresh]);
  const turnWait = useMemo(() => {
    // A checkup holds the banner back itself (`turnGate`), and has already waited for all this.
    if (!turnAt || ck) return 0;
    const here = fresh.filter((x) => x.v.version === turnAt.at);
    const coins = here.filter((x) => isToss(x.e)).length;
    const hit = ab && ab.at === turnAt.at ? attackFxMs(ab) : 0;
    return Math.max(hit, coins ? tossMs(coins) : 0);
  }, [fresh, turnAt, ab, ck]);
  // This update's own coin flips, which a checkup waits for.
  const tossWait = useMemo(() => {
    const coins = fresh.filter((x) => x.v.version === version && isToss(x.e)).length;
    return coins ? tossMs(coins) : 0;
  }, [fresh, version]);
  const [turnStage, setTurnStage] = useState({ at: -1, show: false, done: false });
  const turnGate = !!turnAt && turnAt.at > mountAt && !(turnStage.at === turnAt.at && turnStage.done) && !ckLive && !koLive && !openLive && !revealLive;
  useEffect(() => {
    // Counted from the end of the attack's call, if this update has one.
    if (!turnGate || !turnAt || turnAt.at === callWait) return;
    const at = turnAt.at;
    const t = [
      setTimeout(() => setTurnStage({ at, show: true, done: false }), turnWait),
      setTimeout(() => setTurnStage({ at, show: false, done: false }), turnWait + BANNER_MS),
      // Moves light up once the turn's draw has landed in the hand.
      setTimeout(() => setTurnStage({ at, show: false, done: true }), turnWait + TURN_READY_MS),
    ];
    return () => t.forEach(clearTimeout);
  }, [turnGate, turnAt, turnWait, callWait]);
  const bannerOn = turnGate && turnStage.at === turnAt?.at && turnStage.show;

  // An Ability's spotlight plays first: its prompt and its cards' flights wait behind it.
  const spotNow = useMemo(() => {
    for (let i = fresh.length - 1; i >= 0; i--) {
      const { e, v: after, prev } = fresh[i];
      // `before`: the board as the Ability was used (Dudunsparce's Run Away Draw shuffles itself away in the same update).
      if (e.t === "ability") return { at: after.version, player: e.player, pokemon: e.pokemon, name: e.name, tool: e.tool, handKey: e.key, before: prev };
    }
    return null;
  }, [fresh]);
  const [spotDone, setSpotDone] = useState(-1);
  const spotLive = !!spotNow && spotNow.at > mountAt && spotDone !== spotNow.at;
  // An effect that looked in a deck or Trash and found nothing it could take: both players are told.
  const nothing = useMemo(() => {
    for (let i = fresh.length - 1; i >= 0; i--) {
      const { e, v: after } = fresh[i];
      if (e.t === "trainerFailed") return { at: after.version, text: `${card(e.key).nameId} gagal dipakai (sisi belakang) dan dibuang`, player: e.player };
      if (e.t === "retreatFailed") return { at: after.version, text: "gagal Mundur (sisi belakang)", player: e.player };
      if (e.t === "copySupporter") return { at: after.version, text: `memakai efek ${card(e.key).nameId}`, player: e.player };
      if (e.t === "nothingFound") return { at: after.version, text: nothingText(live, e), player: e.player };
      // Your Pokémon came into play with its Abilities turned off: say why nothing is offered.
      if ((e.t === "playBasic" || e.t === "evolve") && e.player === after.you && !after.spectator) {
        const text = abilitiesOffText(after, e.card);
        if (text) return { at: after.version, text, player: null };
      }
    }
    return null;
  }, [fresh, live]);
  // An Ability that found nothing says so in its own spotlight, which stays up a little longer to be read.
  const spotNote = spotNow && nothing?.at === spotNow.at && nothing.player !== null ? nothing.text : undefined;
  const spotFor = spotNow ? spotMs(spotNow.player === live.you) + (spotNote ? NOTE_EXTRA_MS : 0) : 0;
  useEffect(() => {
    if (!spotLive || !spotNow) return;
    const at = spotNow.at;
    const t = setTimeout(() => setSpotDone(at), spotFor + 6000); // backstop only: AbilitySpot ends itself (onEnd)
    return () => clearTimeout(t);
  }, [spotLive, spotNow, spotFor]);

  // The Knock Out that took the last Prize cards: they stay in their places, and out of the hand, until the
  // coins, the hit and the KO have played; then they're shown, then the result.
  const lp = useMemo(() => lastPrizeBatch(fresh, version), [fresh, version]);
  const [lpDone, setLpDone] = useState(-1);
  const lpLive = !!lp && lp.at > mountAt && lp.at > lpDone;
  const lpShow = lpLive && !koLive && !fxLive && !ckLive && !tossLive && !spotLive && lp.at !== callWait;
  useEffect(() => {
    if (!lpShow || !lp) return;
    const at = lp.at;
    const t = setTimeout(() => setLpDone(at), lastPrizeMs(lp.keys.length));
    return () => clearTimeout(t);
  }, [lpShow, lp]);

  const v = useMemo(() => (lpLive ? beforePrizes(staged, lp.taken, !lpShow) : staged), [staged, lp, lpLive, lpShow]);
  useEffect(() => { if (lp) warmCards(lp.keys, { big: true, soon: true }); }, [lp]);

  // The checkup's turn: the attack has hit (or its coins have been seen), and who it Knocked Out is gone.
  const ckGo = ckLive && ck.at !== callWait && !fxLive && !spotLive && (!koLive || kb.late);
  const ckDelay = ck && !ab && !kbs.some((x) => !x.late) ? tossWait : 0;
  const [ckShow, setCkShow] = useState(-1);
  useEffect(() => {
    if (!ckGo || !ck) return;
    const at = ck.at, stops: (() => void)[] = [];
    // Its clock starts when it does; your side's stops at your coin until it's thrown.
    const start = () => {
      setCkShow(at);
      setCkRun({ at, t: [0, 0] });
      const wait = ckHeld && ckGate ? { from: ckHeld.from, gate: ckGate } : undefined;
      for (const p of [0, 1] as PlayerId[]) {
        // A damage number that came before the coin goes on time, it doesn't hang there with it.
        const goes = (x: number) => !!wait && ck.hits.some((h) => h.player === p && h.at < wait.from && h.at + HIT_SHOW === x);
        for (const x of checkMarks(ck, p)) stops.push(laterHeld(() => setCkRun((r) => ({ at, t: (p ? [r.t[0], x] : [x, r.t[1]]) })), x, p === live.you && wait && x >= wait.from && !goes(x) ? wait : undefined));
      }
      stops.push(laterHeld(() => setCkDone(at), ck.ms, wait));
      if (!wait) return;
      stops.push(wait.gate.on(() => setCkThrown(at)));
      // The coin throws itself in time; this is only a backstop.
      stops.push(laterHeld(wait.gate.open, wait.from + AUTO_MS + 3000));
    };
    stops.push(laterHeld(start, ckDelay));
    return () => stops.forEach((f) => f());
  }, [ckGo, ck, ckDelay, ckHeld, ckGate, live.you]);

  // A Pokémon ex coming into play (as a Basic or an evolution) is a big moment: it plays first, at the centre of the screen.
  const evo = useMemo(() => evoBatch(fresh), [fresh]);
  const [evoDone, setEvoDone] = useState(-1);
  const evoLive = !!evo && evo.at > mountAt && evoDone !== evo.at;
  // One that an Ability or an attack brings (Talonflame ex's Excited Dive) comes after that has been announced.
  const evoWaits = evoLive && ((spotLive && spotNow?.at === evo.at) || (callLive && call?.at === evo.at));
  // It ends with its own animation (EvoFx onEnd). This is only a backstop, for a tab hidden
  // while it plays (no animation events there) — generous, so a stalled page still shows it all.
  useEffect(() => {
    if (!evoLive || evoWaits || !evo) return;
    const at = evo.at;
    const t = setTimeout(() => setEvoDone(at), evoMs(evo) + 6000);
    return () => clearTimeout(t);
  }, [evoLive, evoWaits, evo]);

  const [nothingDone, setNothingDone] = useState(-1);
  const nothingLive = !!nothing && nothing.at > mountAt && nothingDone !== nothing.at && !spotNote;

  const evoHere = evoLive && evo?.at === version ? evo : null;
  const holdMs = Math.max(spotLive && spotNow?.at === version ? spotFor : 0, callLive && call?.at === version ? CALL_MS : 0) + evoMs(evoHere);

  // Last deck shuffle per player (version), and how long it should wait: for the cards going into the deck, which
  // themselves wait for `holdMs`, and for an opponent's reveal in the same update.
  const shuffles = useMemo(() => {
    const out: [DeckRiffle, DeckRiffle] = [{ at: -1, delay: 0, sound: true }, { at: -1, delay: 0, sound: true }];
    for (const at of new Set(fresh.filter((x) => x.e.t === "shuffle").map((x) => x.v.version))) {
      const here = fresh.filter((x) => x.v.version === at).map((x) => x.e);
      const shown = here.reduce((n, e) => n + (e.t === "move" && e.reveal && e.player !== v.you ? e.keys.length : 0), 0);
      const starts = timeline(here).at;
      const first = ([0, 1] as const).map((p) => here.findIndex((e) => e.t === "shuffle" && e.player === p));
      first.forEach((i, p) => {
        // Both decks at once (Judge): one riffle is enough to hear.
        if (i >= 0) out[p] = { at, delay: Math.max(shown ? revealMs(shown) : 0, starts[i] + (at === version ? holdMs : 0)), sound: p === v.you || first[v.you] < 0 };
      });
    }
    return out;
  }, [fresh, v.you, version, holdMs]);
  // While a deck is shuffled, and dealt from after it, neither player can act: each screen plays the same shuffle.
  // Its length is fixed as it starts, like the riffle's own; a later update doesn't cut it short.
  const shuffledAt = Math.max(shuffles[0].at, shuffles[1].at);
  const [riffle, setRiffle] = useState({ at: shuffledAt, ms: 0, done: true });
  if (riffle.at !== shuffledAt) {
    const here = fresh.filter((x) => x.v.version === shuffledAt).map((x) => x.e);
    const starts = shuffles.map((x) => (x.at === shuffledAt ? x.delay : null)) as [number | null, number | null];
    setRiffle({ at: shuffledAt, ms: shuffleMs(here, starts), done: reduce });
  }
  useEffect(() => {
    if (riffle.done) return;
    const t = setTimeout(() => setRiffle((x) => (x.at === riffle.at ? { ...x, done: true } : x)), riffle.ms);
    return () => clearTimeout(t);
  }, [riffle]);

  const busy = !riffle.done || koLive || openLive || revealLive || turnGate || fxLive || ckLive || lpLive || spotLive || evoLive || callLive || tossLive;
  const legal = useMemo(() => (busy ? [] : liveLegal), [busy, liveLegal]);
  useEffect(() => { if (!busy) onSettled?.(version); }, [busy, version, onSettled]);

  // Every other card that changes zone flies there (Knock Outs have their own flights; the opening deal has its own overlay).
  const koCards = useMemo(() => new Set(kbs.flatMap((k) => k.mons.flatMap((x) => cardsOf(x.m)))), [kbs]);
  // Card flights are planned when the update lands, so they count the call by its planned length.
  const callAhead = call && callLive && turnAt && call.at === turnAt.at ? CALL_MS : 0;
  const turnDrawAt = (revealLive && reveal ? reveal.total : 0) + callAhead + (koLive && kb ? koMs(kb) : 0) + (ckLive && ck ? (ckHeld ? ck.ms - ckHeld.from : (ab ? attackFxMs(ab) : tossWait) + ck.ms) : turnWait) + BANNER_DRAW_MS;
  // A played Trainer stays on the field while its effect resolves, so both players can open it and read what it does.
  // One that needs no choice resolves at once: it stays a moment anyway. Then it flies to the discard pile.
  const playedNow = useMemo(() => {
    for (let i = nowEvents.length - 1; i >= 0; i--) { const e = nowEvents[i]; if (e.t === "playTrainer") return e.card; }
    return null;
  }, [nowEvents]);
  const [lingerDone, setLingerDone] = useState(-1);
  const lingering = !!playedNow && version > mountAt && lingerDone !== version;
  useEffect(() => {
    if (!lingering) return;
    const at = version;
    const t = setTimeout(() => setLingerDone(at), PLAYED_LINGER_MS);
    return () => clearTimeout(t);
  }, [lingering, version]);
  const played = live.resolving.at(-1) ?? (lingering ? playedNow : null);
  const playedBy: PlayerId | null = played === null ? null : live.players[0].discard.includes(played) ? 0 : 1;
  // An Ability is announced before its effect plays: the Pokémon using it shows where a played Trainer
  // would, with the Ability's name. It stays while its owner makes the choices and a moment after,
  // so the opponent sees why Energy suddenly moves from the discard pile to the Bench.
  const abilityNow = spotNow;
  const abilityAt = abilityNow?.at ?? -1;
  const abilityWaiting = !!abilityNow && version === abilityAt && live.pending.some((p) => p.player === abilityNow.player);
  const [abilityDone, setAbilityDone] = useState(-1);
  useEffect(() => {
    if (abilityAt <= mountAt || abilityDone === abilityAt || abilityWaiting) return;
    const t = setTimeout(() => setAbilityDone(abilityAt), PLAYED_LINGER_MS);
    return () => clearTimeout(t);
  }, [abilityAt, abilityDone, abilityWaiting, mountAt]);
  const ability = abilityNow && abilityAt > mountAt && abilityDone !== abilityAt && !played && !spotLive ? abilityNow : null;
  const openMon = (id: string, from?: Rect) => ui.set({ zoom: { kind: "mon", id, from } });
  // The ex card flies hand → centre → board around EvoFx's burst; everything else in that update waits for it.
  const stage = useMemo(() => (evoHere ? { ...stageOf(evoHere), waits: evoWaits } : null), [evoHere, evoWaits]);
  // While a coin of yours is waiting, only what came before it moves; the rest flies once it's thrown.
  const flightEvents = useMemo(() => {
    if (tossHeld) return [];
    // The last Prize cards have their own flight (LastPrize).
    const here = lp ? nowEvents.filter((e) => e.t !== "prizeTaken") : nowEvents;
    const i = ckHeld ? here.findIndex((e) => e.t === "turnStart") : -1;
    return i < 0 ? here : ckWaits ? here.slice(0, i) : here.slice(i);
  }, [nowEvents, tossHeld, ckHeld, ckWaits, lp]);
  useCardFlights(v, flightEvents, koCards, { quiet: ob?.at === version || (!!lp && !lpLive), turnDrawAt, played, holdMs, stage });

  // Sound: the game's own music while the board is up, and the update's smaller moments (heal, retreat,
  // a Special Condition…) after whatever plays first. Marked played when it sounds, so a re-render or a
  // changed delay can't repeat it, and nothing from before this board mounted (a reconnect) sounds.
  // Once the result is up, the battle tune makes way for the jingle and then the closing tune (the result
  // can step aside for a late overlay: the music doesn't go back).
  useEffect(() => () => setMood("lobby"), []);
  const finished = v.phase === "finished", resultUp = finished && !busy;
  const endedLive = resultUp && snap.log.some((x) => !x.replayed && x.e.t === "gameOver");
  useEffect(() => {
    if (!finished) setMood("game");
    else if (resultUp) gameOver(endedLive);
  }, [finished, resultUp, endedLive]);
  // Cries of what's on the board and in your hand, decoded ahead so they sound with their card.
  useEffect(() => {
    const keys: (string | undefined)[] = [];
    for (const pl of live.players) for (const m of [pl.active, ...pl.bench]) if (m) keys.push(...m.stack.map((u) => live.cards[u]));
    for (const u of live.players[live.you]?.hand ?? []) keys.push(live.cards[u]);
    preloadCries(keys);
  }, [live]);
  // Card art ahead of need: what's in sight first (large for what may come to the front), then the rest of the decks we know.
  useEffect(() => {
    const front = [...(live.players[live.you]?.hand ?? []).map((u) => live.cards[u]), ...live.players.flatMap((pl) => [pl.active, ...pl.bench].flatMap((m) => (m ? [live.cards[m.stack.at(-1)!]] : [])))];
    // Each call goes ahead of the one before.
    warmCards(front.filter((k) => k && isPokemon(card(k))), { big: true, soon: true });
    warmCards(Object.values(live.cards), { soon: true });
    warmCards(front, { soon: true });
  }, [live.cards, live.players, live.you]);
  const deckIds = (snap.room?.seats ?? []).map((s) => (s?.custom ? "" : s?.deck ?? "")).join();
  useEffect(() => {
    for (const id of DECK_IDS) if (deckIds.split(",").includes(id)) {
      const keys = deck(id).entries.map((e) => e.cardKey);
      warmCards(keys);
      // An ex or Mega comes in through the centre of the screen.
      warmCards(keys.filter((k) => { const c = card(k); return isPokemon(c) && (c.suffix === "ex" || c.mega); }), { big: true });
    }
  }, [deckIds]);
  const sounded = useRef(new Set<string>());
  const updSounds = useMemo(() => (version > mountAt && !tossHeld ? updateSfx(nowEvents) : []), [nowEvents, version, mountAt, tossHeld]);
  useEffect(() => {
    const at = version;
    const ids = updSounds.map((n, i) => setTimeout(() => {
      const k = `${at}:${n}`;
      if (sounded.current.has(k)) return;
      sounded.current.add(k);
      sfx(n);
    }, holdMs + i * 120));
    return () => ids.forEach(clearTimeout);
  }, [updSounds, version, holdMs]);

  const opp = (1 - v.you) as PlayerId;
  const me = v.players[v.you];
  // A spectator decides nothing: no prompt, no board pick, even for the seat the view is drawn from.
  const myPrompt = snap.spectator ? undefined : v.pending.find((p) => p.player === v.you);
  const oppPrompt = v.pending.find((p) => p.player !== v.you);
  const settingUp = v.phase === "setup" && !me.setupDone && !myPrompt && !snap.spectator;
  const [setup, setSetup] = useState<{ active: string | null; bench: string[] }>({ active: null, bench: [] });
  const [pile, setPile] = useState<PlayerId | null>(null);

  // New server state: drop stale picks (the card may be gone, the panel may no longer apply).
  const resetUi = ui.reset;
  useEffect(() => { resetUi(); }, [version, resetUi]);

  // A zoom stays open across updates (the opponent acting shouldn't close what you're reading) until its card leaves.
  const zoom = ui.zoom;
  const zoomGone = !!zoom && (zoom.kind === "hand" ? !(me.hand ?? []).includes(zoom.uid) : zoom.kind === "mon" ? !findMon(v, zoom.id) : zoom.kind === "card" && !v.cards[zoom.uid]);
  const setUi = ui.set;
  useEffect(() => { if (zoomGone) setUi({ zoom: null }); }, [zoomGone, setUi]);

  // A tap while the previous action is still on its way is dropped; keep the selection so nothing seems lost.
  const act = (a: Action) => { if (client.act(a)) { ui.reset(); ui.set({ zoom: null }); } };

  // ── What can move where ──────────────────────────────────────────────────
  const basicsInHand = useMemo(
    () => new Set((me.hand ?? []).filter((u) => v.cards[u] && isBasicPokemon(card(v.cards[u])))),
    [me.hand, v.cards],
  );
  // The server's word on who may start in the Active Spot: every Basic, and Cinderace.
  const starters = useMemo(() => new Set([...basicsInHand, ...liveLegal.flatMap((a) => (a.type === "setup" ? [a.active] : []))]), [basicsInHand, liveLegal]);
  const playable = useMemo(() => {
    if (settingUp) return new Set([...(setup.active ? basicsInHand : starters)].filter((u) => u !== setup.active && !setup.bench.includes(u)));
    return new Set((me.hand ?? []).filter((u) => playsFor(legal, u).length));
  }, [settingUp, basicsInHand, starters, setup, me.hand, legal]);

  const moving = ui.dragging;
  const lit = useMemo(() => {
    const s = new Set<string>();
    if (!moving) return s;
    if (settingUp) {
      if (moving === setup.active) return s;
      // A Pokémon already on the Bench can trade places with the Active one.
      if (setup.bench.includes(moving)) return starters.has(moving) && basicsInHand.has(setup.active!) ? s.add("active") : s;
      s.add(setup.active ? "bench" : "active");
      if (setup.active && setup.bench.length < 5) s.add("bench");
      return s;
    }
    for (const p of playsFor(legal, moving)) s.add(targetId(p.target));
    return s;
  }, [moving, settingUp, setup, legal, starters, basicsInHand]);

  const closeZoom = useCallback(() => setUi({ zoom: null }), [setUi]);
  // Setup has no `legal` plays: the board places Basics locally until "Siap".
  // `from`: where it leaves from, if it's an ex (its entrance). One already on the board only changes places.
  const place = (uid: string, next: typeof setup, from?: Rect) => {
    const b = isPlaced(uid) || reduce ? null : debutOf(uid, v.cards[uid], v.you, (placedB?.at ?? 0) + 1);
    setSetup(next);
    if (b) setPlacedEx({ b, from, over: false });
  };
  const fromHand = (uid: string) => { const el = document.querySelector(`[data-card="${uid}"]`); return el ? rectOf(el) : undefined; };
  const setupPlays = (uid: string): ZoomPlay[] => {
    if (!playable.has(uid)) return [];
    const close = { zoom: null };
    if (!setup.active) return [{ label: "Taruh di Arena", primary: true, run: () => { place(uid, { ...setup, active: uid }, fromHand(uid)); ui.set(close); } }];
    if (setup.bench.length < 5) return [{ label: "Taruh di Bangku", primary: true, run: () => { place(uid, { ...setup, bench: [...setup.bench, uid] }, fromHand(uid)); ui.set(close); } }];
    return [];
  };

  const isPlaced = (uid: string) => settingUp && (uid === setup.active || setup.bench.includes(uid));
  const unplace = (uid: string) => setSetup(uid === setup.active ? { active: null, bench: [] } : { ...setup, bench: setup.bench.filter((x) => x !== uid) });
  const openPlaced = (uid: string, from?: Rect) => ui.set({ zoom: { kind: "card", uid, from, pick: { label: "Kembalikan ke tangan", run: () => unplace(uid) } } });
  const openHand = (uid: string, from?: Rect) => ui.set({ zoom: { kind: "hand", uid, from } });

  const drop = (uid: string, t: DropTarget | "active", from?: Rect) => {
    if (settingUp) {
      if (t === "active" && setup.active) setSetup({ active: uid, bench: setup.bench.map((x) => (x === uid ? setup.active! : x)) });
      else if (t === "active" && !setup.active) place(uid, { ...setup, active: uid }, from);
      else if (t !== "active" && t.kind === "bench" && setup.active && setup.bench.length < 5 && basicsInHand.has(uid)) place(uid, { ...setup, bench: [...setup.bench, uid] }, from);
      return;
    }
    if (t === "active") return;
    const a = actionForDrop(legal, uid, t);
    if (a) act(a);
  };

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 140, tolerance: 6 } }),
  );
  // Promoting: a Benched Pokémon dragged up into the empty Active Spot.
  const [promoting, setPromoting] = useState<string | null>(null);
  // Choosing Pokémon for an effect: the marker (or this many damage counters) dragged onto one.
  const [marking, setMarking] = useState<number | null>(null);
  const onDragStart = (e: DragStartEvent) => {
    const data = e.active.data.current as { uid?: string; retreat?: string; promote?: string; mark?: number };
    if (data.mark) return setMarking(data.mark);
    if (data.promote) { setPromoting(data.promote); return; }
    // Dragging your Active: the Bench lights up as retreat targets.
    if (data.retreat) ui.set({ draggingMon: data.retreat, retreat: ui.retreat ?? { energy: [] }, zoom: null });
    else ui.set({ dragging: data.uid ?? null });
  };
  const onDragEnd = (e: DragEndEvent) => {
    const uid = ui.dragging;
    const t = e.over ? parseTarget(String(e.over.id)) : null;
    const onMon = t && typeof t === "object" && t.kind === "mon" ? t.id : null;
    const tap = isTap(e);
    if (marking) {
      setMarking(null);
      if (!tap && onMon && pickable.has(onMon)) pickMon(onMon, marking);
      return;
    }
    if (promoting) {
      setPromoting(null);
      if (tap) return openMon(promoting, dragRect(e));
      if (t === "active" || (onMon && onMon === me.active?.id)) moveUp(promoting);
      return;
    }
    if (ui.draggingMon) {
      const id = ui.draggingMon;
      // Its Energy may already be chosen ("Mundur"): then only where it goes was left.
      const paid = retreatReady ? ui.retreat!.energy : null;
      ui.set({ draggingMon: null, ...(paid?.length || tap ? {} : { retreat: null }) });
      if (tap) { if (!paid?.length) ui.set({ retreat: null }); return openMon(id, dragRect(e)); }
      const i = onMon ? me.bench.findIndex((b) => b.id === onMon) : -1;
      if (i >= 0) { if (paid?.length) act({ type: "retreat", benchIndex: i, energy: paid }); else retreatTo(i); }
      return;
    }
    ui.set({ dragging: null });
    if (uid && tap) return isPlaced(uid) ? openPlaced(uid, dragRect(e)) : openHand(uid, dragRect(e));
    if (t === "hand") { if (uid && isPlaced(uid)) unplace(uid); return; }
    if (uid && t && lit.has(t === "active" ? "active" : targetId(t))) drop(uid, t, dropRect(e));
  };
  const onDragCancel = () => {
    setPromoting(null);
    setMarking(null);
    ui.set({ dragging: null, ...(ui.draggingMon ? { draggingMon: null, retreat: null } : {}) });
  };

  // Retreat: by dragging the Active onto a Benched Pokémon, or "Mundur" and then a Benched Pokémon to the Active Spot.
  const retreatCost = legal.find((a) => a.type === "retreat")?.energy.length ?? 0;
  const canRetreat = legal.some((a) => a.type === "retreat");
  const retreatReady = !!ui.retreat && ui.retreat.to === undefined && ui.retreat.energy.length === retreatCost;
  const retreatPicking = !!ui.retreat && ui.retreat.to === undefined;
  /** Finish a retreat onto Bench slot i; asks which Energy only when it matters. */
  const retreatTo = (i: number) => {
    const active = me.active;
    if (!active) return;
    const energy = retreatEnergy(v.cards, active.energy, retreatCost);
    if (energy) return act({ type: "retreat", benchIndex: i, energy });
    ui.set({ retreat: { energy: [], to: i }, zoom: null });
  };
  // Different kinds of Energy could pay: the same popup as an effect that discards Energy. The choice stays
  // here until the retreat itself is sent.
  const retreatPay: Prompt | null = ui.retreat && !ui.draggingMon && canRetreat && me.active && ui.retreat.energy.length < retreatCost
    ? {
      kind: "effectChoose", id: -1, player: v.you, frame: -1, zone: "energy", options: me.active.energy, min: retreatCost, max: retreatCost,
      label: `Buang ${retreatCost} Energi untuk mundur`,
    } : null;
  const payRetreat = (a: Action) => {
    if (!ui.retreat || a.type !== "resolvePrompt" || a.choice.kind !== "effectChoose") return;
    const energy = a.choice.picks;
    if (ui.retreat.to === undefined) return ui.set({ retreat: { energy } });
    ui.set({ retreat: null });
    act({ type: "retreat", benchIndex: ui.retreat.to, energy });
  };

  // Choosing Pokémon for an effect (or which one to promote) happens on the board itself, like TCG Live:
  // the ones you can pick light up, everything else fades, and their Energy and Tools stay in view.
  const boardPick = !busy && v.phase !== "finished" && myPrompt
    && (myPrompt.kind === "promote" || myPrompt.kind === "effectDistribute" || (myPrompt.kind === "effectChoose" && myPrompt.zone === "pokemon" && myPrompt.options.length > 0))
    ? myPrompt : null;
  const pickable = useMemo(() => new Set(!boardPick ? [] : boardPick.kind === "promote" ? me.bench.map((m) => m.id) : boardPick.options), [boardPick, me.bench]);
  // A zoom left open (e.g. the Ability was used from it) would cover the very Pokémon to pick.
  // So would a card being read to pick it, once that choice is over.
  const pickId = myPrompt?.id ?? -1;
  useEffect(() => { if (pickId >= 0 || useUi.getState().zoom?.pick) setUi({ zoom: null }); }, [pickId, setUi]);
  const [pickState, setPickState] = useState<{ id: number; picks: string[] }>({ id: -1, picks: [] });
  const picks = boardPick && pickState.id === boardPick.id ? pickState.picks : [];
  const pickMin = boardPick && boardPick.kind !== "promote" ? boardPick.min : 1;
  const pickMax = boardPick && boardPick.kind !== "promote" ? boardPick.max : 1;
  // Damage counters "in any way you like": one −10 or all that are left at a time; Reset starts over.
  const spreading = boardPick?.kind === "effectDistribute";
  const tally = (id: string) => (spreading ? picks.filter((x) => x === id).length : 0);
  const canAdd = (id: string) => boardPick?.kind === "effectDistribute" && picks.length < pickMax
    && (!boardPick.maxTargets || picks.includes(id) || new Set(picks).size < boardPick.maxTargets);
  const setPicks = (ps: string[]) => boardPick && setPickState({ id: boardPick.id, picks: ps });
  /** Pick a Pokémon, or put `n` more damage counters on it. The only one there is to pick needs no button after it. */
  const pickMon = (id: string, n = 1) => {
    if (!boardPick) return;
    if (spreading) { if (canAdd(id)) setPicks([...picks, ...Array<string>(Math.min(n, pickMax - picks.length)).fill(id)]); return; }
    if (pickMax === 1) return confirmPick([id]);
    if (!picks.includes(id) && picks.length < pickMax) setPicks([...picks, id]);
  };
  const unpick = (id: string) => setPicks(spreading ? picks.filter((_, i) => i !== picks.lastIndexOf(id)) : picks.filter((x) => x !== id));
  const resetPick = () => boardPick && setPickState({ id: boardPick.id, picks: [] });
  const confirmPick = (ps: string[]) => {
    if (boardPick && boardPick.kind !== "promote") act({ type: "resolvePrompt", promptId: boardPick.id, choice: { kind: boardPick.kind, picks: ps } });
  };
  /** A Benched Pokémon to the Active Spot: after a Knock Out, or to finish a retreat already paid for. */
  const canMoveUp = boardPick?.kind === "promote" || retreatReady;
  const moveUp = (id: string) => {
    const i = me.bench.findIndex((b) => b.id === id);
    if (i < 0) return;
    if (boardPick?.kind === "promote") act({ type: "resolvePrompt", promptId: boardPick.id, choice: { kind: "promote", benchIndex: i } });
    else if (retreatReady) act({ type: "retreat", benchIndex: i, energy: ui.retreat!.energy });
  };
  /** What a Pokémon's detail offers while one is being chosen. */
  const monChoice = (id: string): ReactNode => {
    if (canMoveUp && me.bench.some((b) => b.id === id)) return <button type="button" className={CHOICE} onClick={() => { closeZoom(); moveUp(id); }}>Majukan ke Arena</button>;
    if (!boardPick || boardPick.kind === "promote") return null;
    if (!pickable.has(id)) return <p className="m-0 text-sm text-slate-400">Pokémon ini tidak bisa dipilih sekarang.</p>;
    if (spreading) {
      const left = pickMax - picks.length;
      return (
        <div role="group" aria-label="Penghitung kerusakan" className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <button type="button" aria-label="Kurangi 10" disabled={!tally(id)} onClick={() => unpick(id)} className="size-12 rounded-xl bg-white/10 text-xl font-bold disabled:opacity-40">−</button>
            <span aria-live="polite" className="flex-1 text-center text-sm font-bold">{tally(id) * 10} kerusakan di sini</span>
            <button type="button" aria-label="Tambah 10" disabled={!canAdd(id)} onClick={() => pickMon(id)} className="size-12 rounded-xl btn-gold text-xl font-bold">+</button>
          </div>
          {left > 1 && canAdd(id) && <button type="button" className={CHOICE} onClick={() => { closeZoom(); pickMon(id, left); }}>Taruh semua sisanya ({left * 10})</button>}
        </div>
      );
    }
    if (picks.includes(id)) return <button type="button" className={CHOICE} onClick={() => { closeZoom(); unpick(id); }}>Batalkan pilihan</button>;
    if (pickMax > 1 && picks.length >= pickMax) return <p className="m-0 text-sm text-slate-400">Sudah {pickMax} terpilih. Batalkan satu dulu.</p>;
    return <button type="button" className={CHOICE} onClick={() => { closeZoom(); pickMon(id); }}>Pilih Pokémon ini</button>;
  };

  // Damage numbers from the latest update, shown for a moment.
  // An attack's numbers land with its hit (AttackFx).
  const hitDelay = ab ? ab.delay + IMPACT_MS : 0;
  const hits = useMemo(() => {
    const out = new Map<string, { id: string; amount: number; delay?: number }[]>();
    let ended = false;
    fresh.forEach(({ e, v: at }, i) => {
      // A checkup's land one by one, further down.
      if (e.t === "turnEnd" && at.version === version) ended = true;
      if (e.t === "damage" && at.version === version && !ended) {
        // Damage striking back (Punk Helmet) lands with its own, later hit.
        const delay = !ab ? 0 : e.source && ab.counters.length ? counterHitMs(ab) / 1000 : ab.targets.includes(e.target) ? hitDelay / 1000 : 0;
        out.set(e.target, [...(out.get(e.target) ?? []), { id: `${version}-${i}`, amount: e.amount, delay }]);
      }
    });
    return out;
  }, [fresh, version, ab, hitDelay]);
  const [hitsDone, setHitsDone] = useState(-1);
  // Damage numbers wait for the attack's call too: they mount (and their delays start) once it's over.
  const hitsWait = callWait === version;
  useEffect(() => {
    if (hitsWait) return;
    const t = setTimeout(() => setHitsDone(version), 1400 + (ab?.counters.length ? counterHitMs(ab) : hitDelay));
    return () => clearTimeout(t);
  }, [version, hitDelay, ab, hitsWait]);
  // How far this update's hits are (ms since the call ended): moves on as each one lands.
  const [landed, setLanded] = useState({ at: -1, ms: 0 });
  useEffect(() => {
    if (hitsWait) return;
    const marks = new Set([...hits.values()].flat().map((h) => (h.delay ?? 0) * 1000).filter((ms) => ms > 0));
    const t = [...marks].map((ms) => setTimeout(() => setLanded({ at: version, ms }), ms));
    return () => t.forEach(clearTimeout);
  }, [hits, hitsWait, version]);
  const inFlight = (h: { delay?: number }) => hitsWait || (h.delay ?? 0) * 1000 > (landed.at === version ? landed.ms : 0);
  // The log tells what an update did once its hits, coins and checkup have been seen, not before.
  const logHeld = revealLive || tossLive || ckLive || hitsWait || [...hits.values()].flat().some(inFlight);
  // How the game ended is told once everything before it has played.
  const endHeld = finished && busy;
  const shownLog = useMemo(() => (logHeld || endHeld ? snap.log.filter((x) => x.v.version !== version || x.replayed || (!logHeld && x.e.t !== "prizeTaken" && x.e.t !== "gameOver")) : snap.log), [logHeld, endHeld, snap.log, version]);
  // While the call plays, the damage hasn't landed yet: the HP shown stays where it was.
  const ckHits = (id: string, landed: boolean) => (ckLive ? ck.hits.filter((h) => h.target === id && h.at <= ckT[h.player] === landed) : []);
  const pendingFor = (id: string) => (tossHeld ? 0 : (hitsWait && !ghosts.has(id) ? (hits.get(id) ?? []).reduce((n, h) => n + h.amount, 0) : 0) + ckHits(id, false).reduce((n, h) => n + h.amount, 0));
  // Once the checkup runs, only its own numbers show, each for its beat.
  const hitsFor = (id: string) => (ckT[0] >= 0 ? ckHits(id, true).filter((h) => ckT[h.player] < h.at + HIT_SHOW).map((h) => ({ id: h.id, amount: h.amount })) : ghosts.has(id) ? (koStep === 1 ? (hits.get(id) ?? []).map((h) => ({ ...h, delay: 0 })) : []) : hitsDone === version || hitsWait ? [] : hits.get(id) ?? []);

  // The panel and a card being read have no hit of their own to wait for, as the slots do: they get the HP as it is on screen.
  const asSeen = (m: InPlay): InPlay => {
    const off = tossHeld ? 0 : (ghosts.has(m.id) ? 0 : (hits.get(m.id) ?? []).filter(inFlight).reduce((n, h) => n + h.amount, 0)) + ckHits(m.id, false).reduce((n, h) => n + h.amount, 0);
    return off ? { ...m, damage: Math.max(0, m.damage - off) } : m;
  };
  const seen: PlayerView = { ...v, players: v.players.map((p) => ({ ...p, active: p.active && asSeen(p.active), bench: p.bench.map(asSeen) })) as PlayerView["players"] };
  const detailMon = zoom?.kind === "mon" ? findMon(seen, zoom.id) : null;
  const panelMon = detailMon ?? (v.phase === "playing" ? seen.players[v.you].active : null);
  const endTurn = legal.find((a) => a.type === "endTurn");
  const oppSeat = snap.room?.seats[opp];
  const chatNames = [0, 1].map((p) => (p === v.you && !snap.spectator ? "Kamu" : snap.room?.seats[p]?.name || (snap.spectator ? `Pemain ${p + 1}` : "Lawan"))) as [string, string];
  const myTurn = (v.phase === "playing" || endHeld) && v.current === v.you && !v.pending.length;

  // Abilities on your turn: usable now (from `legal`) vs already used this turn (from the turn flags).
  const abilityState = (m: InPlay, mine: boolean) => {
    if (!mine || v.phase !== "playing" || v.current !== v.you) return null;
    if (legal.some((a) => a.type === "useAbility" && a.pokemon === m.id)) return "ready" as const;
    return v.flags.abilitiesUsed.some((k) => k.startsWith(`${m.id}:`)) ? ("used" as const) : null;
  };
  const slot = (m: InPlay, mine: boolean, size: "active" | "bench") => (
    <MonSlot key={m.id} v={v} m={m} size={size} reveal={revealLive && !mine && !unseen(m.id)} faceDown={!mine && unseen(m.id)} ko={fainting.has(m.id) ? (koStep >= 3 ? "gone" : koStep === 2 ? "ko" : undefined) : undefined}
      lit={lit.has(`mon:${m.id}`) || (retreatPicking && mine && (size === "bench" || (retreatReady && !!promoting))) || pickable.has(m.id)} ability={abilityState(m, mine)}
      chosen={picks.includes(m.id)} tally={tally(m.id)} dim={!!boardPick && !pickable.has(m.id)}
      drag={mine && size === "active" && canRetreat && !busy} promote={mine && size === "bench" && canMoveUp}
      picked={detailMon?.id === m.id} hits={hitsFor(m.id)} pending={pendingFor(m.id)} onClick={(from) => openMon(m.id, from)} />
  );

  return (
    <DndContext sensors={sensors} collisionDetection={collide} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={onDragCancel}>
      <div data-shake data-side-panel={sideHidden ? "off" : "on"} className="flex h-[calc(100dvh-var(--bar,0px))] w-full gap-4 overflow-clip bg-[#0B1020] text-[#EEF1F8] [--active-w:clamp(72px,calc((100dvh_-_var(--bar,0px)_-_443px)*0.357),132px)] [--bench-w:52px] [--hand-w:74px] [--pile-w:40px] [--prize-w:22px]
        md:[--active-w:clamp(84px,calc((100dvh_-_var(--bar,0px)_-_482px)*0.357),150px)] md:[--bench-w:66px] md:[--hand-w:90px] md:[--pile-w:50px] md:[--prize-w:24px]
        board-size [--bench-cap:var(--bench-w)] lg:px-4 lg:pt-3">

        <div className="relative flex min-w-0 flex-[999_1_0] flex-col">
          <TopBar held={endHeld} code={code} snap={snap} v={v} opp={opp} name={oppSeat?.name ?? "Lawan"} myTurn={myTurn} />

          {/* overflow-clip, not hidden: a focused hand card must not scroll the board. */}
          {/* @container: the wide layout (Prizes in a row, Deck/Trash side by side) follows the board's own width, not
              the screen's (from lg, once the board is 800 px wide). At 1024 px the side panel leaves the board 636 px: 180 px side columns squeezed the Bench into
              3 rows and pushed the hand off screen. */}
          <div className="@container relative flex min-h-0 flex-1 flex-col overflow-clip bg-[#0E4632] lg:rounded-[18px]">
            <ArenaFloor />
            <ChatBubbles chat={chat} />
            <TurnGlow side={v.phase !== "playing" ? null : v.current === v.you ? "me" : "opp"} />
            <AnimatePresence>
              {!busy && v.phase !== "finished" && !myPrompt && oppPrompt && oppPrompt.kind !== "chooseFirst" && (
                <OppWaiting key={`wait-${oppPrompt.id}`} text={`${oppSeat?.name || "Lawan"} ${waitingText(oppPrompt)}`} />
              )}
            </AnimatePresence>
            {/* Their screen still shows them your ex: both start together. */}
            <AnimatePresence>
              {revealLive && !!reveal && reveal.total > reveal.mine && debutAt >= reveal.list.length && (
                <OppWaiting key="debut" text={`${oppSeat?.name || "Lawan"} sedang melihat Pokémon ex-mu`} />
              )}
            </AnimatePresence>
            {/* Opponent's hand: card backs peeking from the top edge. */}
            <div className="relative flex h-6 shrink-0 justify-center overflow-hidden md:h-7" data-hand-anchor={opp}>
              <div className="flex -translate-y-1/2">
                <HandBacks p={opp} n={v.players[opp].handCount} />
              </div>
              <span className="num-outline absolute top-0.5 left-1/2 -translate-x-1/2 text-lg font-medium"><HandCount p={opp} n={v.players[opp].handCount} /></span>
            </div>

            <Mat v={v} veiled={!!v.players[opp].active && unseen(v.players[opp].active.id)}>
              {/* Opponent */}
              <Prizes v={v} who={opp} onOpen={(uid, from) => ui.set({ zoom: { kind: "card", uid, from } })} />
              <BenchRow>
                {v.players[opp].bench.map((m) => slot(m, false, "bench"))}
                {!v.players[opp].setupDone && v.players[opp].benchCount === 0 && <span className="self-center text-xs text-emerald-200/70">{snap.spectator ? oppSeat?.name ?? "Pemain 2" : "Lawan"} sedang menyiapkan…</span>}
                {v.players[opp].bench.length === 0 && v.players[opp].benchCount > 0 && Array.from({ length: v.players[opp].benchCount }, (_, i) => <PlacedBack key={i} p={opp} i={i + 1} width="var(--bench-w)" />)}
              </BenchRow>
              {/* Narrow board: right of the opponent's Active (like yours), so their Bench gets two columns. */}
              <Piles p={v.players[opp]} who={opp} v={v} shuffle={shuffles[opp]} onTrash={() => setPile(opp)} hide={played}
                className="col-start-3 row-start-2 lg:@min-[800px]:row-start-1" />

              {/* Left of the opponent's Active, low (toward the middle line): the Trainer they're playing. */}
              <div className="flex items-end justify-center self-stretch pb-3">
                {played && playedBy === opp ? <PlayedCard key={played} uid={played} v={v} resolving={live.resolving.includes(played)}
                  onOpen={(uid, from) => ui.set({ zoom: { kind: "card", uid, from } })} />
                  : ability?.player === opp && <AbilityNote key={ability.at} id={ability.pokemon} name={ability.name} v={v} waiting={abilityWaiting} onOpen={openMon} />}
              </div>
              <div className="flex justify-center pb-2">
                {v.players[opp].active ? slot(v.players[opp].active, false, "active")
                  // The opponent is ready but their Pokémon stay face down until you are: show them being placed.
                  : v.phase === "setup" && v.players[opp].setupDone ? <PlacedBack p={opp} i={0} width="var(--active-w)" />
                  : <div className="aspect-[63/88]" style={{ width: "var(--active-w)" }} />}
              </div>
              <div className="hidden lg:@min-[800px]:block" />

              {/* Middle line: actions, and the Stadium in play left of the Active Pokémon */}
              <div className="relative col-span-3 flex min-h-12 items-center justify-end gap-2 px-1">
                {v.stadium && v.cards[v.stadium] && (
                  <StadiumCard uid={v.stadium} half={v.stadiumHalf} v={v} usable={legal.some((a) => a.type === "useStadium")}
                    onUse={() => act({ type: "useStadium" })} onOpen={(uid, from) => ui.set({ zoom: { kind: "card", uid, from } })} />
                )}
                {boardPick ? (
                  <PickBar label={boardPick.kind === "promote" ? "Seret Pokémon dari Bangku ke Arena" : boardPick.label}
                    count={picks.length} min={pickMin} max={pickMax} onDone={() => confirmPick(picks)} onReset={resetPick} promote={boardPick.kind === "promote"} counters={spreading} />
                ) : <div className="mr-auto" style={v.stadium ? { marginLeft: v.stadiumHalf ? PAIR_CLEAR : STADIUM_CLEAR } : undefined}><Buffs v={v} legal={legal} /></div>}
                {retreatReady && (
                  <span className="flex items-center gap-2 rounded-2xl bg-sky-950/90 py-1.5 pr-1.5 pl-3 text-xs font-semibold text-sky-100 shadow-lg">
                    Seret Pokémon di Bangku ke Arena
                    <button type="button" onClick={() => ui.set({ retreat: null })} className="h-8 rounded-xl bg-white/10 px-3">Batal</button>
                  </span>
                )}
                {settingUp && (
                  <button type="button" disabled={!setup.active} onClick={() => setup.active && act({ type: "setup", active: setup.active, bench: setup.bench })}
                    className="h-12 rounded-2xl btn-gold px-6 text-base font-extrabold">
                    Siap
                  </button>
                )}
                {endTurn && (
                  <button type="button" onClick={() => act(endTurn)}
                    className="h-12 rounded-2xl btn-gold px-6 text-base font-extrabold md:h-[52px] md:px-8">
                    Selesai
                  </button>
                )}
              </div>

              {/* You. Chat sits left of your Active, low, keeping the middle line free (a Stadium goes there). */}
              {/* Above it, near the middle line, the Trainer you're playing. */}
              <div className="flex flex-col items-center justify-between gap-2 self-stretch pt-1 pb-2">
                {played && playedBy === v.you ? <PlayedCard key={played} uid={played} v={v} resolving={live.resolving.includes(played)}
                  onOpen={(uid, from) => ui.set({ zoom: { kind: "card", uid, from } })} />
                  : ability?.player === v.you ? <AbilityNote key={ability.at} id={ability.pokemon} name={ability.name} v={v} waiting={abilityWaiting} onOpen={openMon} />
                  : <span />}
                {!snap.replay && !client.solo && <ChatButton chat={chat} names={chatNames} say={snap.spectator ? undefined : (m) => client.say(m)} />}
              </div>
              <div className="flex justify-center pt-1 pb-2">
                {settingUp ? <SetupActive uid={setup.active} v={v} lit={lit.has("active")} onOpen={openPlaced} />
                  : me.active ? slot(me.active, true, "active")
                  : boardPick?.kind === "promote" ? <PromoteSpot dragging={!!promoting} />
                  : <div className="aspect-[63/88] rounded-[6%] border-[1.5px] border-dashed border-emerald-400/40" style={{ width: "var(--active-w)" }} />}
              </div>
              <Piles p={me} who={v.you} v={v} shuffle={shuffles[v.you]} onTrash={() => setPile(v.you)} hide={played} />

              <Prizes v={v} who={v.you} onOpen={(uid, from) => ui.set({ zoom: { kind: "card", uid, from } })} />
              <BenchZone lit={lit.has("bench")}>
                {settingUp
                  ? setup.bench.map((u) => (
                    <PlacedCard key={u} uid={u} v={v} width="var(--bench-w)" onOpen={openPlaced} />
                  ))
                  : me.bench.map((m) => slot(m, true, "bench"))}
              </BenchZone>
              <div className="hidden lg:@min-[800px]:block" />
            </Mat>

            {settingUp && !ending && (
              <p className="pointer-events-none absolute inset-x-0 bottom-[calc(var(--hand-w)*0.95)] z-10 text-center text-xs font-semibold text-emerald-100">
                {setup.active ? "Tambahkan Pokémon Dasar ke Bangku (opsional), lalu tekan Siap." : "Seret Pokémon Dasar ke Arena."}
              </p>
            )}

            <HandZone>
              {snap.spectator && !snap.replay ? (
                // Watching: player 1's hand as card backs, like the opponent strip. No Hand (no data-card): its cards fly
                // face down to and from this strip, like the opponent's.
                <div className="relative flex h-[calc(var(--hand-w)*0.6)] justify-center overflow-hidden" data-hand-anchor={v.you}>
                  <div className="flex translate-y-1/3">
                    <HandBacks p={v.you} n={me.handCount} />
                  </div>
                  <span className="num-outline absolute top-0.5 left-1/2 -translate-x-1/2 text-lg font-medium"><HandCount p={v.you} n={me.handCount} /></span>
                </div>
              ) : <Hand v={v} playable={playable} plain={snap.replay} hidden={handHeld ? new Set(me.hand ?? []) : settingUp ? new Set([setup.active, ...setup.bench].filter((x): x is string => !!x)) : undefined}
                onOpen={openHand} />}
            </HandZone>
          </div>
        </div>

        {/* Desktop side panel: detail + log. */}
        {!sideHidden && <aside className="hidden w-[340px] shrink-0 flex-col gap-3 pb-3 lg:flex">
          <div className="panel rounded-2xl p-4">
            {panelMon ? <DetailPanel art v={seen} m={panelMon} legal={legal} act={act} />
              : <p className="text-sm text-slate-400">Ketuk Pokémon untuk melihat serangan dan kemampuannya.</p>}
          </div>
          <div className="flex min-h-0 flex-1 flex-col gap-2 panel rounded-2xl p-4">
            <h3 className="text-sm font-bold">Log</h3>
            <GameLog log={shownLog} />
            {!client.solo && <ReportBack snap={snap} />}
            {exit && <Link href={exit.href} className="flex h-10 shrink-0 items-center justify-center rounded-xl btn-line text-[13px] font-semibold">{exit.label}</Link>}
            {!snap.spectator && !ending && <Concede act={act} />}
          </div>
        </aside>}
      </div>

      {/* Phone / tablet, or with the side panel hidden: log as a drawer. */}
      <AnimatePresence>
        {ui.logOpen && (
          <motion.div key="log" initial={{ x: "100%" }} animate={{ x: 0 }} exit={{ x: "100%" }}
            className={`fixed inset-y-0 right-0 z-[49] flex w-[85vw] max-w-sm flex-col gap-2 panel p-4 text-[#EEF1F8] ${sideHidden ? "" : "lg:hidden"}`}>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">Log</h3>
              <span className="flex items-center gap-3">
                <SoundButton label="Pengaturan" className="h-8 gap-1.5 rounded-lg bg-white/5 px-2.5 text-xs font-semibold sm:hidden" />
                <button type="button" className="text-sm text-slate-400" onClick={() => ui.set({ logOpen: false })}>Tutup</button>
              </span>
            </div>
            <GameLog log={shownLog} />
            {!client.solo && <ReportBack snap={snap} />}
            {exit && <Link href={exit.href} className="flex h-10 shrink-0 items-center justify-center rounded-xl btn-line text-[13px] font-semibold">{exit.label}</Link>}
            {!snap.spectator && !ending && <Concede act={act} />}
          </motion.div>
        )}
      </AnimatePresence>

      {pile !== null && <PileViewer v={v} p={pile} onClose={() => setPile(null)} onOpen={(uid, from) => ui.set({ zoom: { kind: "card", uid, from } })} />}
      {zoom && !zoomGone && (
        <CardZoom key={`zoom-${zoom.kind === "mon" ? zoom.id : zoom.kind === "key" ? zoom.key : zoom.uid}`} z={zoom} v={seen} legal={legal} act={act}
          setupPlays={settingUp && zoom.kind === "hand" ? setupPlays(zoom.uid) : undefined}
          choice={zoom.kind === "mon" ? monChoice(zoom.id) : undefined}
          onClose={closeZoom} />
      )}
      <RevealHost v={v} log={fresh} name={oppSeat?.name || "Lawan"} />
      <CoinTossHost v={v} toss={toss} ready={tossHeld && !callLive && !spotLive} onThrown={setTossThrown} onDone={setTossDone}
        names={[snap.room?.seats[0]?.name || "Pemain 1", snap.room?.seats[1]?.name || "Pemain 2"]}
        coins={[seatCoin(snap.room?.seats[0]), seatCoin(snap.room?.seats[1])]} wait={callWait} />
      {/* These overlays are siblings: each key needs its own prefix (an attack that Knocks Out has the same version as its KO,
          and a duplicate key leaves React unable to remove one of them: its cards stayed on screen for good). */}
      {koLive && koStep === 3 && <KoFlights key={`ko-${koKey(kb)}`} flights={koRun.flights} />}
      {openLive && <MulliganHost key={`open-${ob.at}`} batch={ob} v={v} names={[snap.room?.seats[0]?.name || "Pemain 1", snap.room?.seats[1]?.name || "Pemain 2"]}
        onDealt={() => setOpenDealt(ob.at)} onDone={() => setOpenDone(ob.at)} />}
      {callLive && call && (
        <AttackCall key={`call-${call.at}`} b={call} mine={call.player === v.you && !snap.spectator}
          who={snap.room?.seats[call.player]?.name || "Lawan"} onEnd={() => setCallDone(call.at)} />
      )}
      {ab && ab.at !== callWait && <AttackFx key={`fx-${ab.at}`} b={ab} you={snap.spectator ? undefined : v.you} />}
      {ckGo && ckShow === ck.at && <ConditionFx key={`check-${ck.at}`} b={ck} coins={[seatCoin(snap.room?.seats[0]), seatCoin(snap.room?.seats[1])]} held={ckHeld} gate={ckGate} />}
      {lpShow && lp && <LastPrize key={`prize-${lp.at}`} b={lp} mine={lp.player === v.you} name={snap.room?.seats[lp.player]?.name || "Lawan"} />}
      {bannerOn && turnAt && <TurnBanner key={`turn-${turnAt.at}`} mine={turnAt.player === v.you && !snap.spectator} name={snap.room?.seats[turnAt.player]?.name || "Lawan"} turn={turnAt.turn} />}
      {snap.stale && <StaleBanner />}
      {debutNow && (
        <EvoFx key={`debut-${debutNow.card}`} b={debutNow} mine={!snap.spectator && debutNow.player === v.you} who={snap.room?.seats[debutNow.player]?.name || "Lawan"}
          onSkip={() => setDebut((x) => ({ ...x, over: true }))} onEnd={() => setDebut((x) => (x.i === debutAt ? { ...x, over: true } : x))} />
      )}
      {settingUp && placedEx && !placedEx.over && <EvoFx key={`placed-${placedEx.b.at}`} b={placedEx.b} mine who="" onSkip={placedOver} onEnd={placedOver} />}
      {evoLive && !evoWaits && evo && (
        <EvoFx key={`evo-${evo.at}`} b={evo} mine={evo.player === v.you} who={oppSeat?.name || "Lawan"} onSkip={() => setEvoDone(evo.at)} onEnd={() => setEvoDone(evo.at)} />
      )}
      <AnimatePresence>
        {spotLive && spotNow && (
          <AbilitySpot key={`spot-${spotNow.at}`} v={v} before={spotNow.before ?? undefined} pokemon={spotNow.pokemon} name={spotNow.name} tool={spotNow.tool} handKey={spotNow.handKey} owner={spotNow.player} mine={spotNow.player === v.you && !snap.spectator}
            who={snap.room?.seats[spotNow.player]?.name || "Lawan"} ms={spotFor} note={spotNote} onSkip={() => setSpotDone(spotNow.at)} onEnd={() => setSpotDone(spotNow.at)} />
        )}
      </AnimatePresence>
      {nothingLive && nothing && !spotLive && !evoLive && (
        <NothingNote key={`nothing-${nothing.at}`} text={nothing.player === null ? nothing.text : `${nothing.player === v.you ? "Kamu" : oppSeat?.name || "Lawan"}: ${nothing.text}`}
          onEnd={() => setNothingDone(nothing.at)} />
      )}
      {!busy && myPrompt && !boardPick && v.phase !== "finished" && <PromptHost key={`prompt-${myPrompt.id}`} v={v} pr={myPrompt} act={act} />}
      {retreatPay && <PromptHost key="retreat" v={v} pr={retreatPay} act={payRetreat} onCancel={() => ui.set({ retreat: null })} />}
      {!busy && v.phase === "finished" && <Result v={v} snap={snap} client={client} ending={ending} exit={exit} />}

      <DragOverlay dropAnimation={null}>
        {ui.dragging ? <CardFace cardKey={v.cards[ui.dragging] ?? null} width="var(--hand-w)" className="rotate-3 shadow-2xl" />
          : marking ? <Token n={marking} counters={spreading} held />
          : promoting ? <MonDragCard v={v} id={promoting} />
          : ui.draggingMon && me.active ? <CardFace cardKey={v.cards[me.active.stack[me.active.stack.length - 1]] ?? null} width="var(--bench-w)" className="-rotate-3 shadow-2xl" />
          : null}
      </DragOverlay>
    </DndContext>
  );
}

// ── Layout pieces ───────────────────────────────────────────────────────────

/** What an on-board pick is for, how many are picked, and the button that confirms it. */
function PickBar({ label, count, min, max, onDone, counters, promote, onReset }: {
  label: string; count: number; min: number; max: number; onDone: () => void;
  /** Damage counters: the count shows as damage (30/60). */
  counters?: boolean;
  /** The Pokémon itself is dragged, to the Active Spot: no marker, and nothing to confirm. */
  promote?: boolean; onReset: () => void;
}) {
  const ok = count >= min && count <= max;
  const range = max === min ? `${counters ? max * 10 : max}` : counters ? `${min * 10}–${max * 10}` : `${min}–${max}`;
  return (
    <motion.div initial={{ y: 8, opacity: 0 }} animate={{ y: 0, opacity: 1 }} role="group" aria-label={label}
      className="relative z-30 mx-auto flex max-w-full items-center gap-x-3 gap-y-1.5 max-md:flex-wrap max-md:justify-end rounded-2xl bg-[#0B1020]/92 py-1.5 pr-1.5 pl-3.5 shadow-[0_8px_20px_rgba(0,0,0,.45)] ring-1 ring-[#F5C443]/70">
      {!promote && count < max && (
        <span className="-ml-1.5 flex shrink-0 gap-1.5 max-md:mr-auto">
          <Marker n={1} counters={counters} />
          {counters && max - count > 1 && <Marker n={max - count} counters />}
        </span>
      )}
      <div className="flex min-w-0 flex-col max-md:order-first max-md:basis-full">
        <span className="line-clamp-2 text-xs leading-tight font-semibold text-[#EEF1F8] md:text-sm">{label}</span>
        {!promote && <span className="text-[11px] text-[#F5C443]">
          {counters ? `Seret ke Pokémon · ${count * 10}/${range}` : `Seret penanda ke Pokémon yang menyala${max > 1 ? ` · ${count}/${range}` : ""}`}
        </span>}
      </div>
      {!promote && max > 1 && (
        <button type="button" disabled={count === 0} onClick={onReset}
          className="h-10 shrink-0 rounded-xl bg-white/10 px-3 text-sm font-bold text-[#EEF1F8] disabled:opacity-40">
          Reset
        </button>
      )}
      {!promote && (max > 1 || min === 0) && (
        <button type="button" disabled={!ok} onClick={onDone}
          className="h-10 shrink-0 rounded-xl btn-gold px-4 text-sm font-extrabold">
          {count === 0 && min === 0 ? "Lewati" : "Selesai"}
        </button>
      )}
    </motion.div>
  );
}

/** The button in a Pokémon's detail that picks it. */
const CHOICE = "min-h-12 rounded-xl btn-gold px-3 text-sm font-bold";

/** What's dragged onto a Pokémon to choose it: a target, or damage counters. */
function Token({ n, counters, held }: { n: number; counters: boolean; held?: boolean }) {
  return (
    <span className={`flex h-11 min-w-11 items-center justify-center rounded-full px-1.5 text-sm font-black text-white ring-2 ring-white ${counters ? "bg-[#B91C1C]" : "bg-[#0E7490]"} ${held ? "scale-110 shadow-[0_10px_24px_rgba(0,0,0,.6)]" : "shadow-[0_2px_8px_rgba(0,0,0,.5)]"}`}>
      {counters ? `−${n * 10}` : <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden><circle cx="12" cy="12" r="7" /><circle cx="12" cy="12" r="1.6" fill="currentColor" /><path d="M12 1.5v5M12 17.5v5M1.5 12h5M17.5 12h5" /></svg>}
    </span>
  );
}
function Marker({ n, counters = false }: { n: number; counters?: boolean }) {
  const { setNodeRef, attributes, listeners, isDragging } = useDraggable({ id: `mark:${n === 1 ? "one" : "rest"}`, data: { mark: n } });
  return (
    <button ref={setNodeRef} type="button" {...attributes} {...listeners} data-marker={n} aria-label={counters ? `Penghitung ${n * 10} kerusakan: seret ke Pokémon` : "Penanda: seret ke Pokémon"}
      className={`cursor-grab touch-none rounded-full ${isDragging ? "opacity-30" : ""}`}>
      <Token n={n} counters={counters} />
    </button>
  );
}

/** Your hand's strip: a Pokémon placed during setup goes back by dropping it here. */
function HandZone({ children }: { children: ReactNode }) {
  const { setNodeRef } = useDroppable({ id: "hand" });
  return <div ref={setNodeRef} className="relative z-20 mt-auto">{children}</div>;
}

/** A Pokémon you put down during setup: still yours to move. */
function PlacedCard({ uid, v, width, onOpen }: { uid: string; v: PlayerView; width: string; onOpen: (uid: string, from: Rect) => void }) {
  const { setNodeRef, attributes, listeners, isDragging } = useDraggable({ id: `placed:${uid}`, data: { uid } });
  return (
    <button ref={setNodeRef} type="button" {...attributes} {...listeners} data-placed={uid} onClick={(e) => onOpen(uid, rectOf(e.currentTarget))} aria-label={`Lihat ${card(v.cards[uid]).nameId}`}
      className={`block cursor-grab touch-none ${isDragging ? "opacity-30" : ""}`} style={{ width }}>
      <motion.div layoutId={uid}><CardFace cardKey={v.cards[uid]} width="100%" big={width === "100%"} /></motion.div>
    </button>
  );
}

/**
 * Whose turn it is, at a glance: the half of the mat of the player taking
 * their turn lights up (warm wash from their edge + a glowing rim).
 */
function TurnGlow({ side }: { side: "me" | "opp" | null }) {
  const half = (which: "me" | "opp") => (
    <motion.div aria-hidden initial={false} animate={{ opacity: side === which ? 1 : 0 }} transition={{ duration: 0.6 }}
      className={`pointer-events-none absolute inset-x-0 z-0 h-1/2 ${which === "me" ? "bottom-0" : "top-0"}`}
      style={{
        background: `linear-gradient(${which === "me" ? "to top" : "to bottom"}, rgba(245,196,67,.22), rgba(245,196,67,.06) 45%, transparent 75%)`,
        boxShadow: which === "me" ? "inset 0 -3px 0 #F5C443, inset 0 -18px 28px -18px rgba(245,196,67,.8)" : "inset 0 3px 0 #F5C443, inset 0 18px 28px -18px rgba(245,196,67,.8)",
      }} />
  );
  return <>{half("opp")}{half("me")}</>;
}

/** A face-down card the opponent just put on the board (setup): slides in from their hand. */
function PlacedBack({ p, i, width }: { p: PlayerId; i: number; width: string }) {
  return (
    <motion.div className={`back-p${p}`} initial={{ y: -160, opacity: 0, rotate: -8 }} animate={{ y: 0, opacity: 1, rotate: 0 }}
      transition={{ delay: i * 0.12, type: "spring", stiffness: 260, damping: 24 }}>
      <CardFace cardKey={null} width={width} className="shadow-[0_6px_16px_rgba(0,0,0,.5)]" />
    </motion.div>
  );
}

/** The playmat grid with the arena's centre behind it; your half is the "play" drop zone for Trainers. */
function Mat({ v, veiled, children }: { v: PlayerView; veiled?: boolean; children: ReactNode }) {
  const lit = useUi((s) => !!s.dragging);
  const { setNodeRef, isOver } = useDroppable({ id: "play" });
  return (
    <div ref={setNodeRef} className={`relative isolate my-auto grid grid-cols-[52px_minmax(0,1fr)_52px] items-center gap-x-1.5 [--side:58px] md:[--side:78px] gap-y-1.5 px-2 pt-1 transition md:grid-cols-[72px_minmax(0,1fr)_72px] lg:@min-[800px]:grid-cols-[180px_minmax(0,1fr)_180px] lg:@min-[800px]:gap-x-3 lg:@min-[800px]:px-4 ${isOver && lit ? "bg-white/5" : ""}`}>
      <ArenaCentre v={v} veiled={veiled} />
      {children}
    </div>
  );
}

const benchBox = "flex min-h-[calc(var(--bench-w)*1.4+20px)] w-full max-w-[max(460px,calc(var(--bench-w)*5+96px))] flex-wrap items-center justify-center gap-x-2 gap-y-3 rounded-[14px] border-[1.5px] px-1.5 pt-3 pb-3.5 transition md:gap-x-3 md:px-2.5";
/**
 * The Bench's cell: two columns wide on a narrow board (the Prizes keep the first), one on the wide board.
 * The Bench is always centred on the Active: on the narrow board the cell pads off that extra column (`--side`, the
 * column and its gap), whatever the number of cards. `100cqw` below is the width inside the padding.
 */
const benchCell = "@container col-span-2 flex justify-center pr-(--side) lg:@min-[800px]:col-span-1 lg:@min-[800px]:[--side:0px]";

/**
 * Bench cards stay on one row: never two rows of Bench a side, which made a phone's board taller than the screen.
 * They keep their size (`--bench-cap`) while `n` of them fit the cell, and shrink just enough when they don't
 * (5 on a phone). The numbers are the narrow box's: 8 px gaps, 6 px padding and 1.5 px border a side, 1 px slack.
 */
const benchFit = (children: ReactNode): CSSProperties => {
  const n = Math.max(1, Children.toArray(children).length);
  return {
    "--bench-w": `min(var(--bench-cap), calc((100cqw - 16px - ${(n - 1) * 8}px) / ${n}))`,
  } as CSSProperties;
};

function BenchRow({ children }: { children: ReactNode }) {
  return <div className={benchCell}><div className={`${benchBox} border-emerald-200/25 bg-[rgba(5,30,18,.45)]`} style={benchFit(children)}>{children}</div></div>;
}

function BenchZone({ lit, children }: { lit: boolean; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: "bench", disabled: !lit });
  return (
    <div className={benchCell}>
      <div ref={setNodeRef} data-bench-zone style={benchFit(children)}
        className={`${benchBox} ${isOver ? "border-white bg-white/10" : lit ? "border-[#F5C443] bg-[#F5C443]/10" : "border-emerald-200/35 bg-[rgba(5,30,18,.45)]"}`}>
        {children}
      </div>
    </div>
  );
}

/** The empty Active Spot while a new Active is chosen: drop a Benched Pokémon here. */
function PromoteSpot({ dragging }: { dragging: boolean }) {
  const { setNodeRef, isOver } = useDroppable({ id: "active" });
  return (
    <motion.div ref={setNodeRef} aria-label="Arena kosong: seret Pokémon dari Bangku ke sini"
      className={`flex aspect-[63/88] flex-col items-center justify-center gap-1 rounded-[6%] border-2 border-dashed px-1 text-center text-[10px] font-bold md:text-xs ${isOver ? "border-white bg-white/15 text-white" : "border-[#F5C443] bg-[#F5C443]/10 text-[#F5C443]"}`}
      style={{ width: "var(--active-w)" }}
      animate={{ scale: isOver ? 1.06 : dragging ? [1, 1.03, 1] : 1 }} transition={dragging && !isOver ? { duration: 0.9, repeat: Infinity } : { duration: 0.15 }}>
      <span className="text-lg leading-none">↑</span>
      Seret ke Arena
    </motion.div>
  );
}

function MonDragCard({ v, id }: { v: PlayerView; id: string }) {
  const m = findMon(v, id);
  const top = m?.stack.at(-1);
  return <CardFace cardKey={top ? v.cards[top] ?? null : null} width="var(--active-w)" className="-rotate-3 shadow-2xl" />;
}

function SetupActive({ uid, v, lit, onOpen }: { uid: string | null; v: PlayerView; lit: boolean; onOpen: (uid: string, from: Rect) => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: "active", disabled: !lit });
  return (
    <div ref={setNodeRef} data-setup-active={uid ? "filled" : "empty"}
      className={`flex aspect-[63/88] items-center justify-center rounded-[6%] border-[1.5px] border-dashed text-xs font-semibold ${isOver ? "border-white bg-white/10" : lit ? "border-[#F5C443] bg-[#F5C443]/10 text-[#F5C443]" : "border-emerald-300/50 text-emerald-200/80"}`}
      style={{ width: "var(--active-w)" }}>
      {uid ? <PlacedCard uid={uid} v={v} width="100%" onOpen={onOpen} /> : "Arena"}
    </div>
  );
}

/** Prize cards: 2×3 on phones, one row on desktop; taken ones are dashed slots (where they were picked). */
function Prizes({ v, who, onOpen }: { v: PlayerView; who: PlayerId; onOpen: (uid: string, from: Rect) => void }) {
  const { prizeSlots: slots, prizesUp } = v.players[who];
  const up = (i: number) => prizesUp?.find((x) => x.slot === i)?.card;
  return (
    <div className={`back-p${who} grid grid-cols-2 justify-center gap-[3px] justify-self-center lg:@min-[800px]:flex lg:@min-[800px]:gap-1`} aria-label={`${slots.length} kartu Hadiah tersisa`}>
      {Array.from({ length: 6 }, (_, i) => up(i) ? (
        // Turned face up by an effect: it stays so, and both players can read it.
        <button key={i} type="button" data-prize={`${who}:${i}`} onClick={(e) => onOpen(up(i)!, rectOf(e.currentTarget))}
          aria-label={`Kartu Hadiah terbuka: ${card(v.cards[up(i)!]).nameId}`} className="rounded-[3px] ring-1 ring-[#F5C443]" style={{ width: "var(--prize-w)" }}>
          <CardFace cardKey={v.cards[up(i)!]} width="100%" />
        </button>
      ) : (
        <div key={i} data-prize={`${who}:${i}`} className={`aspect-[24/34] rounded-[3px] ${slots.includes(i) ? "card-back" : "border border-dashed border-emerald-600/70"}`} style={{ width: "var(--prize-w)" }} />
      ))}
    </div>
  );
}

/**
 * The Stadium on the middle line (which spans the whole board, the Active Pokémon at its centre):
 * as wide as an Active where the space left of it allows, narrower on a phone so it never covers
 * the Active, and centred in that space.
 */
const STADIUM_FREE = "(50% - var(--active-w) / 2 - 10px)";
const STADIUM_W = `min(var(--active-w), calc(${STADIUM_FREE} - 4px))`;
const STADIUM_LEFT = `max(4px, calc((${STADIUM_FREE} - ${STADIUM_W}) / 2))`;
/** How far the line's badges (Buffs) move right so the Stadium doesn't cover them. */
const STADIUM_CLEAR = `calc(${STADIUM_LEFT} + ${STADIUM_W} + 8px)`;
/** A two-card Stadium: both halves side by side, as wide as the space allows. */
const PAIR_W = `min(calc(var(--active-w) * 1.5), calc(${STADIUM_FREE} - 4px))`;
const PAIR_LEFT = `max(4px, calc((${STADIUM_FREE} - ${PAIR_W}) / 2))`;
const PAIR_CLEAR = `calc(${PAIR_LEFT} + ${PAIR_W} + 8px)`;

/**
 * The Stadium in play: a card as big as an Active Pokémon, lying across the middle line (it belongs
 * to both sides), left of the Active. A soft pulse says it's in effect. Tap it for its text; "Pakai"
 * when its once-a-turn effect can be used now.
 */
function StadiumCard({ uid, half, v, usable, onUse, onOpen }: { uid: string; /** Its right half, for a two-card Stadium: the two make one picture. */ half?: string; v: PlayerView; usable: boolean; onUse: () => void; onOpen: (uid: string, from: Rect) => void }) {
  const key = v.cards[uid] ?? null;
  const reduce = useReducedMotion();
  const rest = "0 0 0 2px rgba(110,231,183,.75), 0 0 8px 2px rgba(110,231,183,.3), 0 6px 14px rgba(0,0,0,.45)";
  const glow = "0 0 0 2px rgba(110,231,183,.95), 0 0 22px 7px rgba(110,231,183,.55), 0 6px 14px rgba(0,0,0,.45)";
  return (
    <div className="absolute top-1/2 z-10 -translate-y-1/2" style={half ? { left: PAIR_LEFT, width: PAIR_W } : { left: STADIUM_LEFT, width: STADIUM_W }}>
      <button type="button" {...(half ? {} : { "data-stadium": uid })} onClick={(e) => onOpen(uid, rectOf(e.currentTarget))}
        aria-label={`Stadion ${key ? card(key).nameId : ""} aktif, lihat detail`} className="relative block w-full rounded-[6%]">
        <motion.span className="block rounded-[6%]"
          animate={reduce ? { boxShadow: rest } : { boxShadow: [rest, glow], scale: [1, 1.025] }}
          transition={reduce ? { duration: 0 } : { duration: 1.4, repeat: Infinity, repeatType: "reverse", ease: "easeInOut" }}>
          {half ? (
            <span className="flex">
              {[uid, half].map((u) => <span key={u} data-stadium={u} className="block w-1/2"><CardFace cardKey={v.cards[u] ?? null} width="100%" /></span>)}
            </span>
          ) : <CardFace cardKey={key} width="100%" />}
        </motion.span>
        <span className="absolute -top-2 left-1/2 -translate-x-1/2 rounded-full bg-emerald-300 px-1.5 py-px text-[9px] font-extrabold whitespace-nowrap text-emerald-950 shadow md:text-[10px]">
          Stadion
        </span>
      </button>
      {usable && (
        <button type="button" onClick={onUse}
          className="absolute -bottom-3 left-1/2 h-9 -translate-x-1/2 rounded-xl btn-gold px-3 text-xs font-extrabold">
          Pakai
        </button>
      )}
    </div>
  );
}

/** The Trainer being played, on the field until it's done: tap it for its text. Glows while it waits on a choice. */
function PlayedCard({ uid, v, resolving, onOpen }: { uid: string; v: PlayerView; resolving: boolean; onOpen: (uid: string, from: Rect) => void }) {
  const key = v.cards[uid] ?? null;
  return (
    <button type="button" data-played={uid} onClick={(e) => onOpen(uid, rectOf(e.currentTarget))}
      aria-label={`${key ? card(key).nameId : "Kartu"} sedang dimainkan, lihat detail`} className="relative block shrink-0 rounded-[6%]">
      <motion.span className="block rounded-[6%]"
        animate={{ boxShadow: resolving ? ["0 0 0 2px rgba(245,196,67,.9), 0 0 6px 1px rgba(245,196,67,.35)", "0 0 0 2px rgba(245,196,67,.9), 0 0 16px 5px rgba(245,196,67,.6)"] : "0 0 0 2px rgba(245,196,67,.9), 0 0 6px 1px rgba(245,196,67,.35)" }}
        transition={resolving ? { duration: 0.9, repeat: Infinity, repeatType: "reverse" } : { duration: 0.3 }}>
        <CardFace cardKey={key} width="var(--bench-w)" />
      </motion.span>
      <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-[#F5C443] px-1.5 py-px text-[9px] font-extrabold whitespace-nowrap text-[#1A1404] shadow md:text-[10px]">
        {resolving ? "Berlangsung" : "Dimainkan"}
      </span>
    </button>
  );
}

/** "Lawan: tidak ada kartu yang bisa diambil di deck" — on both screens, then gone (ended by its own CSS animation). */
function NothingNote({ text, onEnd }: { text: string; onEnd: () => void }) {
  return (
    <div role="status" aria-live="polite" className="pr-board pointer-events-none fixed inset-x-0 top-[38%] z-[59] flex justify-center pl-4"
      style={{ animation: `spot-life ${NOTHING_MS}ms both` }}
      onAnimationEnd={(e) => { if (e.target === e.currentTarget && e.animationName === "spot-life") onEnd(); }}>
      <span className="rounded-xl border border-amber-300/60 bg-[#1A1404]/90 px-4 py-2.5 text-center text-sm font-semibold text-amber-100 shadow-2xl">
        {text}
      </span>
    </div>
  );
}

/** A Pokémon's Ability being used, shown before (and while) its effect plays: tap it to read the Ability. */
function AbilityNote({ id, name, v, waiting, onOpen }: { id: string; name: string; v: PlayerView; waiting: boolean; onOpen: (id: string, from: Rect) => void }) {
  const mon = findMon(v, id);
  const top = mon?.stack.at(-1);
  const key = top ? v.cards[top] ?? null : null;
  const label = idName(name);
  if (!mon) return null;
  return (
    <motion.button type="button" data-ability={id} onClick={(e) => onOpen(id, rectOf(e.currentTarget))}
      aria-label={`${key ? card(key).nameId : "Pokémon"} memakai kemampuan ${label}, lihat detail`}
      className="relative block shrink-0 rounded-[6%]"
      initial={{ opacity: 0, scale: 0.85 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.25 }}>
      <span className="absolute -top-2 left-1/2 z-10 -translate-x-1/2 rounded-full bg-[#E11D48] px-1.5 py-px text-[9px] font-extrabold whitespace-nowrap text-white shadow md:text-[10px]">
        Kemampuan
      </span>
      <motion.span className="block rounded-[6%]"
        animate={{ boxShadow: waiting ? ["0 0 0 2px rgba(225,29,72,.9), 0 0 6px 1px rgba(225,29,72,.35)", "0 0 0 2px rgba(225,29,72,.9), 0 0 16px 5px rgba(225,29,72,.6)"] : "0 0 0 2px rgba(225,29,72,.9), 0 0 6px 1px rgba(225,29,72,.35)" }}
        transition={waiting ? { duration: 0.9, repeat: Infinity, repeatType: "reverse" } : { duration: 0.3 }}>
        <CardFace cardKey={key} width="var(--bench-w)" />
      </motion.span>
      <span className="absolute -bottom-2 left-1/2 max-w-[150%] -translate-x-1/2 truncate rounded-full bg-[#F5C443] px-1.5 py-px text-[9px] font-extrabold whitespace-nowrap text-[#1A1404] shadow md:text-[10px]">
        {label}
      </span>
    </motion.button>
  );
}

function Piles({ p, who, v, shuffle, onTrash, hide, className = "" }: { p: PlayerView["players"][number]; who: PlayerId; v: PlayerView; shuffle: DeckRiffle; onTrash: () => void; hide?: string | null; className?: string }) {
  // The Trainer on the field is already in the discard pile as far as the game goes: it shows there once it flies in.
  const discard = hide ? p.discard.filter((u) => u !== hide) : p.discard;
  const top = discard[discard.length - 1];
  return (
    <div className={`flex flex-col items-center gap-2 justify-self-center lg:@min-[800px]:flex-row lg:@min-[800px]:gap-3 ${className}`}>
      <DeckPile count={p.deckCount} shuffle={shuffle} who={who} mine={who === v.you} />
      <button type="button" onClick={onTrash} data-trash={who} aria-label={`Trash ${discard.length} kartu`}
        className="relative block aspect-[63/88] shrink-0 overflow-hidden rounded-[5px] border border-emerald-600/70 bg-[#0b1020]/35" style={{ width: "var(--pile-w)" }}>
        {/* CardFace is `relative` itself, so it sits in its own absolute box; the count is centred over it. */}
        {top && <span className="absolute inset-0 opacity-60"><CardFace cardKey={v.cards[top] ?? null} width="100%" /></span>}
        <span className="num-outline absolute inset-0 flex items-center justify-center text-xl font-medium">{discard.length}</span>
      </button>
    </div>
  );
}

/** A hand this view can't see: a row of card backs, one per card that's there by now. */
function HandBacks({ p, n }: { p: PlayerId; n: number }) {
  const count = useHandCount(p, n);
  return Array.from({ length: Math.min(count, 12) }, (_, i) => (
    <CardFace key={i} cardKey={null} className={`back-p${p}`} width="var(--pile-w)" style={{ marginLeft: i ? "calc(var(--pile-w) * -0.6)" : 0 }} />
  ));
}

/** A deck's last shuffle: the version it came with, how long it waits (ms), and whether it's heard. */
interface DeckRiffle { at: number; delay: number; sound: boolean }

/** The deck: a card-back stack with its count; riffles when it gets shuffled (not for shuffles before this board mounted). */
function DeckPile({ count, shuffle, who, mine }: { count: number; shuffle: DeckRiffle; who: PlayerId; mine: boolean }) {
  const [atMount] = useState(shuffle.at);
  const reduce = useReducedMotion();
  const play = shuffle.at !== atMount && !reduce;
  return (
    <div className={`card-back back-p${who} relative z-10 flex aspect-[63/88] items-center justify-center rounded-[5px] shadow-[2px_2px_0_#1E2A4C,4px_4px_0_#16203C]`} style={{ width: "var(--pile-w)" }} aria-label={`Deck ${count} kartu`} data-deck={who}>
      {play && <BoardShuffle key={shuffle.at} delay={shuffle.delay / 1000} who={who} mine={mine} sound={shuffle.sound} />}
      <span className="num-outline relative z-10 text-xl font-medium">{count}</span>
    </div>
  );
}

function TopBar({ code, snap, v, opp, name, myTurn, held }: { /** The game is over, but not on screen yet. */ held: boolean; code: string; snap: RoomSnapshot; v: PlayerView; opp: PlayerId; name: string; myTurn: boolean }) {
  const set = useUi((s) => s.set);
  const now = useNow();
  const sideHidden = useSideHidden();
  const forfeit = snap.room?.forfeitAt[opp];
  const oppDeciding = v.pending.some((p) => p.player !== v.you);
  const status = v.phase === "finished" && !held ? "Selesai" : snap.spectator ? (v.phase === "setup" ? "Persiapan" : v.pending.length && !snap.replay ? "Menunggu pilihan…" : `Giliran ${snap.room?.seats[v.current]?.name ?? "pemain"}`) : oppDeciding ? "Menunggu lawan…" : v.pending.length ? "Pilihanmu"
    : v.phase === "setup" ? (v.players[v.you].setupDone ? "Menunggu lawan siap…" : "Persiapan") : myTurn ? "Giliranmu" : "Giliran lawan";
  return (
    <div className="relative z-[48] flex h-9 shrink-0 items-center gap-2 bg-[#0B1020] px-2.5 sm:gap-2.5 lg:h-8 lg:px-0 lg:pb-1.5">
      {/* A phone's bar holds the name, both clocks and whose turn it is; the rest starts at `sm`. */}
      <span className="hidden sm:block"><AceBadge seat={snap.room?.seats[opp]} ring={false} className="size-6" /></span>
      <span className="truncate text-[13px] font-semibold lg:text-sm">{name}{snap.room?.seats[opp]?.connected === false && <span className="ml-1 text-amber-400">(terputus)</span>}</span>
      <Clock clock={snap.room?.clock} at={snap.roomAt ?? 0} player={opp} />
      <span className="flex-1" />
      {snap.spectator && <span className="rounded-md bg-sky-500/20 px-1.5 py-0.5 text-[11px] font-semibold text-sky-300">{snap.replay ? "Replay" : "Menonton"}</span>}
      {!!snap.room?.watchers && <span className="text-[11px] text-slate-400" title={`${snap.room.watchers} orang menonton`} aria-label={`${snap.room.watchers} penonton`}>👁 {snap.room.watchers}</span>}
      {/* Fades in only after 300 ms: on a normal link the answer beats it and nothing flashes. */}
      {snap.sending && <span className="animate-[appear_150ms_300ms_both] text-xs text-sky-300">Mengirim…</span>}
      {forfeit != null && <span className="text-xs text-amber-400">menang otomatis {fmt(Math.max(0, forfeit - now))}</span>}
      <span className="flex items-center gap-2 text-xs whitespace-nowrap text-slate-400">
        {!snap.replay && <span className="hidden sm:inline">Room {code}</span>}{v.phase === "playing" && <span className={snap.spectator ? "" : "hidden sm:inline"}>Giliran {v.turn}</span>}
        <span className={`rounded-md px-2 py-0.5 font-bold ${myTurn ? "bg-[#F5C443] text-[#1A1404]" : "bg-white/8 text-[#C9D0E0]"}`}>{status}</span>
      </span>
      <span className="flex items-center gap-1 text-[11px] text-slate-400">{snap.spectator ? snap.room?.seats[v.you]?.name : <span className="sr-only sm:not-sr-only">Kamu</span>}<Clock clock={snap.room?.clock} at={snap.roomAt ?? 0} player={v.you} /></span>
      {/* Phones: in the log drawer instead (the bar has no room left there). */}
      <SoundButton className="hidden size-[30px] rounded-lg bg-[#151B2E] sm:flex lg:size-7" />
      <span className={`size-2 shrink-0 rounded-full ${snap.status === "open" ? "bg-green-400" : "animate-pulse bg-amber-400"}`} title={snap.status === "open" ? "Tersambung" : "Menyambung ulang…"} />
      <button type="button" aria-label="Log pertandingan" onClick={() => set({ logOpen: true })}
        className={`flex size-[30px] shrink-0 items-center justify-center rounded-lg bg-[#151B2E] lg:size-7 ${sideHidden ? "" : "lg:hidden"}`}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M4 6h16M4 12h16M4 18h10" /></svg>
      </button>
      <button type="button" onClick={toggleSide} aria-pressed={!sideHidden} aria-label="Panel samping" title={sideHidden ? "Tampilkan panel samping" : "Sembunyikan panel samping"}
        className={`hidden size-7 shrink-0 items-center justify-center rounded-lg bg-[#151B2E] hover:text-white lg:flex ${sideHidden ? "text-slate-400" : ""}`}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden><rect x="3" y="4" width="18" height="16" rx="2.5" /><path d="M15 4v16" />{!sideHidden && <path d="M15 4h3.5A2.5 2.5 0 0 1 21 6.5v11a2.5 2.5 0 0 1-2.5 2.5H15z" fill="currentColor" />}</svg>
      </button>
    </div>
  );
}

/** The room's server is newer than this page: reload rather than play on a board that can't show its decisions. */
function StaleBanner() {
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-4" role="alertdialog" aria-label="Versi baru tersedia">
      <div className="flex w-full max-w-sm flex-col items-center gap-3 rounded-3xl panel p-6 text-center text-[#EEF1F8]">
        <p className="text-lg font-bold">Versi baru tersedia</p>
        <p className="text-sm text-slate-400">Game ini memakai versi terbaru. Muat ulang halaman untuk lanjut bermain; posisimu tetap tersimpan.</p>
        <button type="button" onClick={() => location.reload()} className="h-12 w-full rounded-2xl btn-gold font-bold">Muat ulang</button>
      </div>
    </div>
  );
}

function Concede({ act }: { act: (a: Action) => void }) {
  const [ask, setAsk] = useState(false);
  return (
    <>
      <button type="button" className="h-10 shrink-0 rounded-xl btn-line text-[13px] font-semibold" onClick={() => setAsk(true)}>Menyerah</button>
      {ask && <Confirm title="Yakin menyerah?" yes="Menyerah" no="Lanjut main" act={() => { setAsk(false); act({ type: "concede" }); }} close={() => setAsk(false)}>Game langsung berakhir dan lawanmu menang.</Confirm>}
    </>
  );
}

function PileViewer({ v, p, onClose, onOpen }: { v: PlayerView; p: PlayerId; onClose: () => void; onOpen: (uid: string, from: Rect) => void }) {
  const cards = [...v.players[p].discard].reverse();
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 pr-[var(--side)] md:items-center" onClick={onClose} role="dialog" aria-modal="true" aria-label="Isi Trash">
      <div className="max-h-[80vh] w-full overflow-y-auto rounded-t-3xl panel p-5 md:max-w-2xl md:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex justify-between">
          <h2 className="font-[family-name:var(--font-dmg)] text-lg font-bold">Trash {p === v.you ? "kamu" : "lawan"} · {cards.length}</h2>
          <button type="button" className="text-sm text-slate-400" onClick={onClose}>Tutup</button>
        </div>
        {cards.length === 0 ? <p className="text-sm text-slate-400">Kosong.</p> : (
          <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
            {cards.map((u) => (
              <button key={u} type="button" onClick={(e) => onOpen(u, rectOf(e.currentTarget))} aria-label={v.cards[u] ? card(v.cards[u]).nameId : "Kartu"} className="rounded-[5%]">
                <CardFace cardKey={v.cards[u] ?? null} width="100%" />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** What the opponent is busy deciding, after their name. */
function waitingText(pr: Prompt): string {
  switch (pr.kind) {
    case "takePrize": return pr.count > 1 ? `mengambil ${pr.count} kartu Hadiah…` : "mengambil kartu Hadiah…";
    case "promote": return "memilih Pokémon Arena baru…";
    case "mulliganDraw": return "memilih kartu tambahan…";
    case "chooseFirst": return "memilih urutan jalan…";
    case "keepHand": return "memutuskan mulligan…";
    case "effectPrize": return "memilih kartu Hadiah…";
    case "effectNumber": return "memilih jumlah…";
    case "effectConfirm": return "sedang memutuskan…";
    case "effectOption": return pr.attacks ? "memilih serangan…" : "sedang memilih…";
    case "effectDistribute": return "menaruh penanda kerusakan…";
    case "effectChoose":
      switch (pr.zone) {
        case "deck": return "mencari kartu di deck…";
        case "discard": return "memilih kartu dari Trash…";
        case "hand": return "memilih kartu dari tangan…";
        case "pokemon": return "memilih Pokémon…";
        case "energy": return "memilih Energi…";
      }
  }
}

/** Centre of the board while the opponent decides something: who's thinking and about what. */
function OppWaiting({ text }: { text: string }) {
  return (
    <motion.div role="status" aria-live="polite" className="pointer-events-none absolute inset-0 z-[35] flex items-center justify-center p-4"
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
      <motion.div initial={{ scale: 0.9, y: 6 }} animate={{ scale: 1, y: 0 }}
        className="flex max-w-[90%] items-center gap-3 rounded-full bg-[#0B1020]/85 py-2.5 pr-5 pl-4 text-sm font-semibold text-[#EEF1F8] shadow-[0_0_0_1px_rgba(245,196,67,.35),0_10px_30px_rgba(0,0,0,.5)] backdrop-blur-sm md:text-base">
        <span className="flex gap-1" aria-hidden>
          {[0, 1, 2].map((k) => (
            <motion.span key={k} className="size-1.5 rounded-full bg-[#F5C443]"
              animate={{ opacity: [0.25, 1, 0.25], y: [0, -3, 0] }} transition={{ duration: 0.9, repeat: Infinity, delay: k * 0.15 }} />
          ))}
        </span>
        <span>{text}</span>
      </motion.div>
    </motion.div>
  );
}

function useNow(every = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(id);
  }, [every]);
  return now;
}
const fmt = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;
