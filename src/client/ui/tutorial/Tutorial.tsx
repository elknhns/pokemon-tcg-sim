"use client";
/** The guided first game: the real board, with a coach that tells each step and points at where it happens. */
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { TutorialRoom } from "@/client/tutorial/tutorial-room";
import { STEPS } from "@/client/tutorial/script";
import { GameScreen } from "../game/GameScreen";
import { useAwake } from "../use-awake";
import { useUi } from "../game/ui-store";
import { Coach } from "./Coach";

const noop = () => () => {};

export function Tutorial() {
  // The board's drag ids differ between server and browser renders.
  const inBrowser = useSyncExternalStore(noop, () => true, () => false);
  const [round, setRound] = useState(0);
  return inBrowser ? <Lesson key={round} again={() => setRound(round + 1)} /> : null;
}

function Lesson({ again }: { again: () => void }) {
  const [client] = useState(() => new TutorialRoom());
  useEffect(() => {
    // A card left open on another board.
    useUi.getState().set({ zoom: null, logOpen: false });
    client.connect();
    return () => client.disconnect();
  }, [client]);
  const snap = useSyncExternalStore(client.subscribe, client.getSnapshot);
  const guide = useSyncExternalStore(client.subscribe, () => client.guide);
  useAwake(!!snap.game && snap.game.view.phase !== "finished", snap);
  if (!snap.game) return null;
  const step = STEPS[guide.at];
  return (
    <>
      <GameScreen snap={snap} client={client} code={client.code} onSettled={client.settled} ending={<Ending again={again} />} />
      {step && step.kind !== "foe" && guide.ready && <Coach key={guide.at} at={guide.at} step={step} view={snap.game.view} nudge={guide.nudge} onRead={client.read} />}
    </>
  );
}

function Ending({ again }: { again: () => void }) {
  return (
    <div className="mt-1 flex w-full flex-col gap-2">
      <p className="m-0 text-left text-[13px] leading-snug text-slate-300">
        Kamu juga menang kalau lawan kehabisan Pokémon di arena, atau tidak bisa mengambil kartu di awal gilirannya.
      </p>
      <Link href="/latihan" className="flex h-12 items-center justify-center rounded-2xl bg-[#F5C443] font-bold text-slate-950">Coba lawan komputer</Link>
      <span className="flex justify-center gap-6 text-sm font-semibold text-[#A7B0C6]">
        <button type="button" onClick={again} className="min-h-11 hover:text-[#F5C443]">Ulangi</button>
        <Link href="/" className="flex min-h-11 items-center hover:text-[#F5C443]">Ke beranda</Link>
      </span>
    </div>
  );
}
