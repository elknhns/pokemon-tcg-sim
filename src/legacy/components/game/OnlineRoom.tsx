"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRoom } from "@/legacy/net/useRoom";
import { opponentOf } from "@/legacy/engine/helpers";
import type { CardDef, Coin, PlayerId } from "@/legacy/engine/types";
import type { DeckSummary } from "@/legacy/components/DeckSelect";
import { GameClient } from "./GameClient";
import { CoinFlip } from "./CoinFlip";
import { OnlineDeckSelect } from "./OnlineDeckSelect";
import { buttonVariants } from "@/components/ui/button";

const randomSeed = () => Math.floor(Math.random() * 1_000_000_000);
const flip = (): Coin => (Math.random() < 0.5 ? "heads" : "tails");

async function fetchDeck(id: string): Promise<CardDef[]> {
  const res = await fetch(`/api/deck?id=${encodeURIComponent(id)}`);
  if (!res.ok) throw new Error(`Failed to load deck ${id}`);
  return (await res.json()).cards as CardDef[];
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-4 px-4 py-20 text-center">
      <div className="rounded-xl bg-slate-900/70 px-6 py-5 text-sm text-slate-200">{children}</div>
      <Link href="/" className={buttonVariants({ variant: "outline", size: "sm" })}>
        ← Back
      </Link>
    </div>
  );
}

/** A snapshot of everything the game needs, frozen once so live presence
 *  changes (a third spectator, a flaky reconnect) can't tear down the match. */
interface GameStartConfig {
  decks: [CardDef[], CardDef[]];
  names: [string, string];
  seed: number;
  firstPlayer: PlayerId;
  myPlayer: PlayerId;
  isHost: boolean;
}

/**
 * Orchestrates one online match end to end:
 *   connect → choose decks (hidden, simultaneous) → coin flip → load decks → play.
 * Shared pre-game state rides on presence (see {@link useRoom}); each stage is
 * derived from it so both clients advance together.
 */
export function OnlineRoom({
  roomId,
  name,
  decks,
}: {
  roomId: string;
  name: string;
  decks: DeckSummary[];
}) {
  const room = useRoom(roomId, name);
  const { status, error, me, isHost, peers, update } = room;

  const [myDeckId, setMyDeckId] = useState<string | null>(null);
  const [loadedDecks, setLoadedDecks] = useState<[CardDef[], CardDef[]] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [coinAck, setCoinAck] = useState(false);
  const [gameConfig, setGameConfig] = useState<GameStartConfig | null>(null);
  const ackCoin = useCallback(() => setCoinAck(true), []);

  const host = peers[0];
  const guest = peers[1];
  const ready = status === "live" && me != null && !!host && !!guest;

  // Shared values derived from presence.
  const bothDeckReady = ready && host.deckReady && guest.deckReady;
  const bothDeckKnown = ready && host.deckId != null && guest.deckId != null;
  const seed = host?.seed ?? null;
  const caller = host?.caller ?? null;
  const callerPeer = caller != null ? peers[caller] : null;
  const call = callerPeer?.call ?? null;
  const coinResult = callerPeer?.coinResult ?? null;
  const firstPlayer: PlayerId | null = peers.find((p) => p.firstPlayer != null)?.firstPlayer ?? null;

  // Once both players have locked, reveal my deck id (kept hidden until now).
  useEffect(() => {
    if (bothDeckReady && myDeckId && me != null && peers[me]?.deckId == null) {
      update({ deckId: myDeckId });
    }
  }, [bothDeckReady, myDeckId, me, peers, update]);

  // The host seeds the game and picks (at random) who calls the coin.
  useEffect(() => {
    if (isHost && bothDeckKnown && host && host.seed == null) {
      update({ seed: randomSeed(), caller: flip() === "heads" ? 0 : 1 });
    }
  }, [isHost, bothDeckKnown, host, update]);

  // Fetch both decks' full card data as soon as the ids are known (in the
  // background, so it overlaps the coin flip and isn't felt at game start).
  useEffect(() => {
    if (!bothDeckKnown || loadedDecks || !host?.deckId || !guest?.deckId) return;
    let cancelled = false;
    Promise.all([fetchDeck(host.deckId), fetchDeck(guest.deckId)])
      .then(([h, g]) => !cancelled && setLoadedDecks([h, g]))
      .catch((e) => !cancelled && setLoadError((e as Error).message));
    return () => {
      cancelled = true;
    };
  }, [bothDeckKnown, loadedDecks, host?.deckId, guest?.deckId]);

  // Freeze the start config once everything is settled; from here the match is
  // independent of further presence updates.
  useEffect(() => {
    if (gameConfig || !loadedDecks || seed == null || firstPlayer == null) return;
    if (!coinAck || me == null || !host || !guest) return;
    setGameConfig({
      decks: loadedDecks,
      names: [host.name, guest.name],
      seed,
      firstPlayer,
      myPlayer: me,
      isHost,
    });
  }, [gameConfig, loadedDecks, seed, firstPlayer, coinAck, me, host, guest, isHost]);

  // Stable for GameClient: identity must not churn on presence syncs (the send
  // helpers are already stable; freeze the rest from the frozen game config).
  const onlineConfig = useMemo(
    () =>
      gameConfig
        ? {
            myPlayer: gameConfig.myPlayer,
            isHost: gameConfig.isHost,
            sendGameEvent: room.sendGameEvent,
            setGameHandler: room.setGameHandler,
          }
        : null,
    [gameConfig, room.sendGameEvent, room.setGameHandler],
  );

  if (gameConfig && onlineConfig) {
    return (
      <GameClient
        p1Cards={gameConfig.decks[0]}
        p2Cards={gameConfig.decks[1]}
        names={gameConfig.names}
        seed={gameConfig.seed}
        firstPlayer={gameConfig.firstPlayer}
        online={onlineConfig}
      />
    );
  }

  if (error || loadError) return <Notice>{error ?? loadError}</Notice>;
  if (status === "full") return <Notice>This room is full — two players are already battling.</Notice>;

  if (!ready || me == null) {
    return (
      <Notice>
        <div className="flex flex-col gap-2">
          <span className="text-amber-300">
            Room <span className="font-mono font-bold">{roomId}</span>
          </span>
          <span>
            {status === "connecting"
              ? "Connecting…"
              : "Waiting for an opponent to join with this Room ID…"}
          </span>
        </div>
      </Notice>
    );
  }

  const oppId = opponentOf(me);

  // Stage 1 — deck selection.
  if (!bothDeckKnown) {
    return (
      <OnlineDeckSelect
        decks={decks}
        myReady={peers[me].deckReady || myDeckId != null}
        oppReady={peers[oppId].deckReady}
        opponentName={peers[oppId].name}
        onLock={(id) => {
          setMyDeckId(id);
          update({ deckReady: true });
        }}
      />
    );
  }

  // Stage 2 — coin flip (shown until a first player is chosen and acknowledged).
  if (caller == null || seed == null) return <Notice>Preparing the coin flip…</Notice>;
  if (firstPlayer == null || !coinAck) {
    return (
      <CoinFlip
        me={me}
        caller={caller}
        names={[host.name, guest.name]}
        call={call}
        coinResult={coinResult}
        firstPlayer={firstPlayer}
        onCall={(c) => update({ call: c, coinResult: flip() })}
        onChooseFirst={(fp) => update({ firstPlayer: fp })}
        onComplete={ackCoin}
      />
    );
  }

  // Stage 3 — decks still loading (rare; usually done during the coin flip).
  return <Notice>Loading decks…</Notice>;
}
