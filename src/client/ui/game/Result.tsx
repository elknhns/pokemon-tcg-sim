"use client";
/**
 * The end of a game. A win is a big moment: the winning deck's ace card rises
 * to the middle and glows; on the jingle's punches the screen flashes and the
 * deck's colour bursts outward in turning rays until it fills the screen, with
 * sparkles drifting over it. A loss is quiet: your own ace, greyed, under a
 * dark veil. Spectators see the winner's celebration. A draw shows no card.
 */
import Image from "next/image";
import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import { useEffect, type ReactNode } from "react";
import type { RoomClient, RoomSnapshot } from "@/client/net/room-client";
import type { PlayerId, PlayerView } from "@/engine";
import type { SeatView } from "@/server/protocol";
import { sfxLater } from "@/client/audio/sfx";
import { ChallengeFriend } from "../ChallengeFriend";
import { WIN_REASON } from "../describe";
import { FindAnother, useMatched } from "../find/matched";
import { DECK_META } from "../lobby/deck-meta";

/** When the burst goes off (s): with the jingle's first punch (its tune starts at TUNE_AT). */
const TUNE_AT = 0.15;
const BURST = TUNE_AT + 0.6;
/** When the title and button come in. */
const PANEL = BURST + 0.45;

/** Where leaving the game goes, when not to the home page. */
export interface Exit { href: string; label: string }

/** The deck a seat played, as shown: a custom deck keeps its own name and cover card. */
function deckOf(s: SeatView | null | undefined) {
  if (!s?.deck) return null;
  const d = DECK_META[s.deck];
  return s.custom ? { ...d, name: s.custom.name, ace: s.custom.cover ?? d.ace } : d;
}

/** Sparkles over the burst: fixed spots (no randomness, so a re-render doesn't move them). */
const SPARKS = Array.from({ length: 22 }, (_, i) => ({
  x: (i * 37 + 11) % 100,
  y: (i * 53 + 29) % 100,
  s: 4 + ((i * 7) % 6),
  d: (i % 7) * 0.23,
}));

/** The game end whose tune has played (the result can unmount and come back while a late overlay plays). */
let tunePlayed = "";

export function Result({ v, snap, client, ending, exit = { href: "/", label: "Ke beranda" } }: { v: PlayerView; snap: RoomSnapshot; client: RoomClient; /** Shown instead of the rematch button. */ ending?: ReactNode; exit?: Exit }) {
  const reduce = useReducedMotion();
  const matched = useMatched();
  const draw = v.winner === "draw" || v.winner == null;
  const won = v.winner === v.you;
  const celebrate = !draw && (won || snap.spectator);
  const voted = snap.seat !== null && snap.room?.rematch[snap.seat];
  // A fanfare (or not) for a game that ended just now, not for one that was already over on reconnect.
  const endedLive = snap.log.some((x) => !x.replayed && x.e.t === "gameOver");
  const tune = celebrate ? "win" : "lose";
  const endKey = `${snap.room?.code ?? ""}:${snap.game?.version ?? -1}`;
  useEffect(() => {
    if (!endedLive || tunePlayed === endKey) return;
    return sfxLater(tune, TUNE_AT * 1000, {}, () => { tunePlayed = endKey; });
  }, [endedLive, tune, endKey]);

  const seats = snap.room?.seats;
  // The winner's deck when celebrating; your own when you lost.
  const shownSeat: PlayerId | null = draw ? null : celebrate ? (v.winner as PlayerId) : v.you;
  const deck = shownSeat === null ? null : deckOf(seats?.[shownSeat]);
  const color = deck?.color ?? "#F5C443";
  // Already over when the page opened: show it settled, without the whole show.
  const calm = reduce || !endedLive;
  const at = (s: number) => (calm ? 0 : s);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden p-4" role="dialog" aria-modal="true"
      aria-label={draw ? "Seri" : snap.spectator ? "Pertandingan selesai" : won ? "Kamu menang" : "Kamu kalah"}>
      <motion.div className="absolute inset-0" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.4 }}
        style={{ background: celebrate ? "rgba(4,6,14,.78)" : "radial-gradient(circle at 50% 45%, rgba(10,14,28,.7), rgba(2,3,8,.94) 70%)" }} />

      {celebrate && deck && (
        <>
          {/* Sparkles drifting up. */}
          {!reduce && SPARKS.map((p, i) => (
            <motion.span key={i} aria-hidden className="absolute rounded-full bg-white"
              style={{ left: `${p.x}%`, top: `${p.y}%`, width: p.s, height: p.s, boxShadow: `0 0 ${p.s * 2}px ${p.s / 2}px ${color}` }}
              initial={{ opacity: 0, scale: 0 }} animate={{ opacity: [0, 1, 0], scale: [0, 1, 0.4], y: [0, -40] }}
              transition={{ duration: 1.8, delay: at(BURST + 0.2) + p.d, repeat: Infinity, repeatDelay: 0.6 + (i % 3) * 0.4, ease: "easeOut" }} />
          ))}
        </>
      )}

      {/* A phone on its side has no room for the panel under the card. */}
      <div className="relative flex w-full max-w-sm flex-col items-center gap-4 [@media(max-height:500px)]:max-w-xl [@media(max-height:500px)]:flex-row">
        {deck && (
          // The card's place stays put while the card springs into it: the light comes from behind the card, not from
          // the middle of the screen (below the card, where its pivot showed until the panel came up over it).
          <div className="relative">
            {celebrate && (
              <>
                {/* The deck's colour, bursting out from the card until it fills the screen. */}
                <motion.div aria-hidden className="absolute top-1/2 left-1/2 size-[60vmax] -translate-x-1/2 -translate-y-1/2 rounded-full"
                  style={{ background: `radial-gradient(circle, ${color} 0%, ${color}99 22%, ${color}33 48%, transparent 70%)` }}
                  initial={{ scale: calm ? 3.2 : 0, opacity: calm ? 0.55 : 0 }}
                  animate={{ scale: 3.2, opacity: calm ? 0.55 : [0, 1, 0.55] }}
                  transition={{ duration: 1.3, delay: at(BURST), ease: [0.16, 1, 0.3, 1] }} />
                {/* Light rays turning slowly behind the card. */}
                <motion.div aria-hidden className="absolute top-1/2 left-1/2 size-[220vmax] -translate-x-1/2 -translate-y-1/2"
                  style={{ background: `repeating-conic-gradient(from 0deg, ${color}00 0deg 9deg, rgba(255,255,255,.16) 11deg 13deg, ${color}00 15deg 24deg)`, maskImage: "radial-gradient(circle, #000 8%, transparent 46%)" }}
                  initial={{ scale: calm ? 1 : 0.1, opacity: calm ? 1 : 0, rotate: 0 }}
                  animate={{ scale: 1, opacity: 1, rotate: reduce ? 0 : 360 }}
                  transition={{ scale: { duration: 1, delay: at(BURST), ease: "easeOut" }, opacity: { duration: 0.4, delay: at(BURST) }, rotate: { duration: 40, repeat: Infinity, ease: "linear" } }} />
                {/* The flash on the first punch. */}
                {!calm && (
                  <motion.div aria-hidden className="fixed inset-0 bg-white" initial={{ opacity: 0 }} animate={{ opacity: [0, 0.85, 0] }}
                    transition={{ duration: 0.55, delay: BURST, times: [0, 0.15, 1] }} />
                )}
              </>
            )}
            {/* The ace: rises to the middle, then glows (a win) or stays greyed (a loss). */}
            <motion.div className="relative" style={{ width: "min(58vw, 240px, calc(44dvh * 63 / 88))" }}
              initial={calm ? false : { y: 140, scale: 0.5, rotate: celebrate ? -10 : 4, opacity: 0 }}
              animate={{ y: 0, scale: 1, rotate: 0, opacity: 1 }}
              transition={celebrate ? { type: "spring", stiffness: 140, damping: 13, delay: TUNE_AT } : { duration: 0.9, ease: "easeOut" }}>
              <motion.div className="relative overflow-hidden rounded-[5%]"
                style={{ filter: celebrate ? undefined : "grayscale(1) brightness(.6)" }}
                animate={celebrate && !reduce ? { boxShadow: [`0 0 0 3px ${color}, 0 0 30px 8px ${color}99`, `0 0 0 3px #fff, 0 0 70px 22px ${color}`] } : { boxShadow: celebrate ? `0 0 0 3px ${color}, 0 0 50px 14px ${color}` : "0 10px 30px rgba(0,0,0,.6)" }}
                transition={{ duration: 1.1, delay: at(BURST), repeat: Infinity, repeatType: "reverse", ease: "easeInOut" }}>
                <Image src={deck.ace.image} alt={deck.name} width={315} height={440} priority className="block h-auto w-full select-none" draggable={false} />
                {/* A shine sweeping across the card. */}
                {celebrate && !reduce && (
                  <motion.span aria-hidden className="pointer-events-none absolute inset-0"
                    style={{ background: "linear-gradient(115deg, transparent 35%, rgba(255,255,255,.55) 50%, transparent 65%)" }}
                    initial={{ x: "-120%" }} animate={{ x: "120%" }}
                    transition={{ duration: 1.1, delay: at(BURST + 0.1), repeat: Infinity, repeatDelay: 1.6, ease: "easeInOut" }} />
                )}
              </motion.div>
            </motion.div>
          </div>
        )}

        <motion.div initial={calm ? false : { y: 16, opacity: 0 }} animate={{ y: 0, opacity: 1 }}
          transition={{ duration: 0.4, delay: celebrate ? PANEL : at(0.6) }}
          className="flex w-full flex-col items-center gap-2 rounded-3xl bg-[#151B2E]/90 p-5 text-center text-[#EEF1F8] shadow-2xl backdrop-blur">
          <p className={`m-0 font-[family-name:var(--font-display)] text-3xl font-bold ${draw ? "" : celebrate ? "text-[#F5C443]" : "text-slate-300"}`}
            style={celebrate ? { textShadow: `0 0 20px ${color}` } : undefined}>
            {draw ? "Seri" : won && !snap.spectator ? "Kamu menang!" : snap.spectator ? `${seats?.[v.winner as PlayerId]?.name ?? "Pemain"} menang!` : "Kamu kalah"}
          </p>
          {deck && !draw && <p className="m-0 text-xs font-semibold tracking-[.12em] uppercase" style={{ color }}>{deck.name}</p>}
          <p className="m-0 text-sm text-slate-400">{v.winReason && WIN_REASON[v.winReason]}</p>
          {ending ?? (!snap.spectator && (
            <button type="button" disabled={!!voted} onClick={() => client.send({ t: "rematch" })}
              className="mt-2 h-12 w-full rounded-2xl bg-[#F5C443] font-bold text-slate-950 disabled:opacity-50">
              {voted ? "Menunggu lawan…" : "Main lagi"}
            </button>
          ))}
          {matched && !snap.spectator && <FindAnother />}
          {!ending && !snap.spectator && <ChallengeFriend wonWith={won ? deck?.name : undefined} />}
          {/* The installed app has no browser back button. */}
          {!ending && <Link href={exit.href} className="flex min-h-11 items-center text-sm font-semibold text-[#A7B0C6] hover:text-[#F5C443]">{exit.label}</Link>}
        </motion.div>
      </div>
    </div>
  );
}
