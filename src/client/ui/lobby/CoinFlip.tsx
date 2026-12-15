"use client";
/**
 * Lempar koin (mockup MobileCoin). Shown while the game is in `chooseFirst`.
 * Everything comes from the view: the engine has player 0 call heads, so the
 * pending `chooseFirst` prompt's owner tells both who won and which side
 * landed. That also survives a reconnect, when the `coin` event isn't replayed.
 */
import Image from "next/image";
import { motion, useReducedMotion } from "motion/react";
import { useState } from "react";
import type { PlayerId } from "@/engine";
import type { RoomClient, RoomSnapshot } from "@/client/net/room-client";
import { DECK_META } from "./deck-meta";
import { CoinBack, CoinFace } from "./CoinFace";
import { Shell } from "./parts";

const SIZE = 168;

export function CoinFlip({ snap, client, code }: { snap: RoomSnapshot; client: RoomClient; code: string }) {
  const v = snap.game!.view;
  const seats = snap.room!.seats;
  const pr = v.pending.find((p) => p.kind === "chooseFirst");
  const reduce = useReducedMotion();
  const [landed, setLanded] = useState(!!reduce);
  if (!pr) return null;

  const winner = pr.player;
  const heads = winner === 0;
  const name = (p: PlayerId) => seats[p]?.name || (p === v.you ? "Kamu" : "Lawan");
  const caller = 0 as PlayerId;
  const callerDeck = DECK_META[seats[caller]?.deck ?? "charizard"];
  const iWon = winner === v.you;
  const choose = (goFirst: boolean) => client.act({ type: "resolvePrompt", promptId: pr.id, choice: { kind: "chooseFirst", goFirst } });

  return (
    <Shell>
      <p className="m-0 text-center text-[13px] text-[#7E88A3]">Room <b className="tracking-[.1em] text-[#A7B0C6]">{code}</b></p>
      <div className="flex items-center justify-center gap-3.5">
        {([v.you, (1 - v.you) as PlayerId]).map((p, i) => {
          const d = seats[p]?.deck ? DECK_META[seats[p]!.deck!] : null;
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
          onAnimationComplete={() => setLanded(true)}>
          <CoinFace coin={callerDeck.coin} size={SIZE} label={`Sisi depan koin: ${callerDeck.name}`} style={{ position: "absolute", backfaceVisibility: "hidden" }} />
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
