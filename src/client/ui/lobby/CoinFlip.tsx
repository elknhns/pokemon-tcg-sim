"use client";
/**
 * Lempar koin (mockup MobileCoin). Shown while the game is in `chooseFirst`.
 * Everything comes from the view: the engine has player 0 call heads, so the
 * pending `chooseFirst` prompt's owner tells both who won and which side
 * landed. That also survives a reconnect, when the `coin` event isn't replayed.
 */
import Image from "next/image";
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";
import type { PlayerId } from "@/engine";
import type { RoomClient, RoomSnapshot } from "@/client/net/room-client";
import { DECK_META } from "./deck-meta";
import { CoinBack, CoinFace } from "./CoinFace";
import { seatCoin } from "./coins";
import { Shell } from "./parts";
import { sfx } from "@/client/audio/sfx";

const SIZE = 168;
/** The decks face off this long before the coin is thrown. */
const INTRO_MS = 2000;

export function CoinFlip({ snap, client, code }: { snap: RoomSnapshot; client: RoomClient; code: string }) {
  const v = snap.game!.view;
  const seats = snap.room!.seats;
  const pr = v.pending.find((p) => p.kind === "chooseFirst");
  const reduce = useReducedMotion();
  const [landed, setLanded] = useState(!!reduce);
  const [intro, setIntro] = useState(!reduce);
  useEffect(() => {
    if (!intro) return;
    const t = setTimeout(() => { setIntro(false); sfx("coinFlip"); }, INTRO_MS);
    return () => clearTimeout(t);
  }, [intro]);
  if (!pr) return null;

  const winner = pr.player;
  const heads = winner === 0;
  const name = (p: PlayerId) => seats[p]?.name || (p === v.you ? "Kamu" : "Lawan");
  const caller = 0 as PlayerId;
  const callerDeck = DECK_META[seats[caller]?.deck ?? "charizard"];
  const callerCoin = seatCoin(seats[caller]);
  // A custom deck borrows an official deck's colours but keeps its own name and cover card.
  const deckOf = (p: PlayerId) => {
    const s = seats[p];
    if (!s?.deck) return null;
    const d = DECK_META[s.deck];
    return s.custom ? { ...d, name: s.custom.name, ace: s.custom.cover ?? d.ace } : d;
  };
  const iWon = winner === v.you;
  const choose = (goFirst: boolean) => client.act({ type: "resolvePrompt", promptId: pr.id, choice: { kind: "chooseFirst", goFirst } });

  if (intro) {
    return <DeckVs me={{ name: name(v.you), deck: deckOf(v.you) }} opp={{ name: name((1 - v.you) as PlayerId), deck: deckOf((1 - v.you) as PlayerId) }} />;
  }

  return (
    <Shell>
      <p className="m-0 text-center text-[13px] text-[#7E88A3]">Room <b className="tracking-[.1em] text-[#A7B0C6]">{code}</b></p>
      <div className="flex items-center justify-center gap-3.5">
        {([v.you, (1 - v.you) as PlayerId]).map((p, i) => {
          const d = deckOf(p);
          return [
            i === 1 && <span key="vs" className="font-[family-name:var(--font-dmg)] text-xl font-bold text-[#7E88A3]">VS</span>,
            <div key={p} className="flex w-[130px] flex-col items-center gap-2">
              {d && <Image src={d.ace.small} alt={d.name} width={96} height={134} className="h-auto w-24 rounded-md" style={{ boxShadow: `0 0 0 2px ${d.color}` }} />}
              <span className="text-center text-[13px] font-semibold">{name(p)}{p === v.you && <span className="font-normal text-[#A7B0C6]"> (kamu)</span>}</span>
            </div>,
          ];
        })}
      </div>

      <div className="flex justify-center py-2" style={{ perspective: 800 }}>
        <motion.div className="relative" style={{ width: SIZE, height: SIZE, transformStyle: "preserve-3d" }}
          initial={reduce ? false : { rotateY: 0, y: 0 }}
          animate={{ rotateY: 360 * 5 + (heads ? 0 : 180), y: [0, -70, 0] }}
          transition={{ rotateY: { duration: 1.9, ease: [0.15, 0.6, 0.25, 1] }, y: { duration: 1.9, times: [0, 0.4, 1], ease: "easeInOut" } }}
          onAnimationComplete={() => { if (!landed) sfx(heads ? "coinHeads" : "coinTails"); setLanded(true); }}>
          <CoinFace coin={callerCoin} size={SIZE} label={`Sisi depan koin: ${deckOf(caller)?.name ?? callerDeck.name}`} style={{ position: "absolute", backfaceVisibility: "hidden" }} />
          <CoinBack size={SIZE} style={{ position: "absolute", backfaceVisibility: "hidden", transform: "rotateY(180deg)" }} />
        </motion.div>
      </div>

      <div className="flex min-h-[92px] flex-col items-center gap-1.5 text-center" aria-live="polite">
        {landed ? (
          <>
            <p className="m-0 text-[13px] text-[#A7B0C6]">
              {caller === v.you ? "Kamu" : name(caller)} menebak <b className="text-[#EEF1F8]">sisi depan</b> — hasilnya <b className="text-[#EEF1F8]">{heads ? "sisi depan" : "sisi belakang"}</b>
            </p>
            <h1 className="m-0 font-[family-name:var(--font-dmg)] text-[26px] font-bold">{iWon ? "Kamu menang lempar koin!" : `${name(winner)} menang lempar koin`}</h1>
            <p className="m-0 text-sm text-[#A7B0C6]">{iWon ? "Pilih siapa yang jalan duluan." : `Menunggu ${name(winner)} memilih urutan jalan…`}</p>
          </>
        ) : (
          <p className="m-0 text-sm text-[#A7B0C6]">Melempar koin…</p>
        )}
      </div>

      {landed && iWon && (
        <motion.div className="flex flex-col gap-2.5" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
          <button type="button" onClick={() => choose(true)} className="flex h-16 flex-col items-center justify-center rounded-[14px] bg-[#F5C443] text-[#1A1404] active:scale-[.98]">
            <span className="text-base font-bold">Jalan duluan</span>
            <span className="text-xs">Tidak bisa menyerang &amp; main Supporter di giliran 1</span>
          </button>
          <button type="button" onClick={() => choose(false)} className="flex h-16 flex-col items-center justify-center rounded-[14px] border-[1.5px] border-[#2A3350] active:scale-[.98]">
            <span className="text-base font-bold">Jalan kedua</span>
            <span className="text-xs text-[#A7B0C6]">Bisa langsung menyerang di giliran pertamamu</span>
          </button>
        </motion.div>
      )}
    </Shell>
  );
}

type Side = { name: string; deck: (typeof DECK_META)[keyof typeof DECK_META] | null };

/** Both decks, revealed at last: yours slides in from the left, theirs from the right, VS in between. */
function DeckVs({ me, opp }: { me: Side; opp: Side }) {
  const side = (s: Side, dir: -1 | 1, you: boolean) => (
    <motion.div className="relative flex w-[38vw] max-w-[220px] flex-col items-center gap-3"
      initial={{ x: `${dir * 120}%`, opacity: 0, rotate: dir * 8 }} animate={{ x: 0, opacity: 1, rotate: dir * -3 }}
      transition={{ type: "spring", stiffness: 160, damping: 17, delay: you ? 0 : 0.12 }}>
      {s.deck && <div aria-hidden className="absolute top-[10%] left-1/2 size-[120%] -translate-x-1/2 rounded-full opacity-45 blur-3xl" style={{ background: s.deck.color }} />}
      {s.deck && (
        <Image src={s.deck.ace.image} alt={s.deck.name} width={315} height={440} priority
          className="relative h-auto w-full rounded-[4.5%]" style={{ boxShadow: `0 0 0 3px ${s.deck.color}, 0 18px 40px rgba(0,0,0,.6)` }} />
      )}
      <div className="relative flex flex-col items-center gap-0.5 text-center">
        <span className="font-[family-name:var(--font-dmg)] text-sm font-bold md:text-lg" style={{ color: s.deck?.color }}>{s.deck?.name}</span>
        <span className="text-xs text-[#A7B0C6] md:text-sm">{s.name}{you && " (kamu)"}</span>
      </div>
    </motion.div>
  );
  return (
    <motion.div className="fixed inset-0 z-50 flex items-center justify-center gap-2 overflow-hidden bg-[#0B1020] px-3 md:gap-10"
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} role="status" aria-live="polite"
      aria-label={`${me.deck?.name ?? ""} lawan ${opp.deck?.name ?? ""}`}>
      {side(me, -1, true)}
      <motion.span className="relative z-10 font-[family-name:var(--font-dmg)] text-4xl font-bold text-[#F5C443] italic drop-shadow-[0_4px_16px_rgba(245,196,67,.5)] md:text-7xl"
        initial={{ scale: 3, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: 0.35, type: "spring", stiffness: 300, damping: 14 }}>
        VS
      </motion.span>
      {side(opp, 1, false)}
    </motion.div>
  );
}
