"use client";
/**
 * Hot-seat board without a server: the real GameScreen, fed by the engine
 * running in the browser. You always see the board as the player who has to
 * act. Dev only (see app/dev/sandbox).
 */
import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import type { LogEntry, RoomClient, RoomSnapshot } from "@/client/net/room-client";
import { GameScreen } from "@/client/ui/game/GameScreen";
import type { SeatView } from "@/server/protocol";
import { applyAction, eventsFor, legalActions, viewFor, type Action, type GameState, type PlayerId } from "@/engine";
import { buildScenario, SCENARIOS } from "./scenarios";

const noop = () => () => {};
/** Who acts next: a prompt's player, during setup whoever hasn't placed yet, else the turn player. */
const actor = (s: GameState): PlayerId => {
  if (s.pending.length) return s.pending[0].player;
  const waiting = s.phase === "setup" ? s.players.findIndex((p) => !p.setupDone) : -1;
  return (waiting >= 0 ? waiting : s.current) as PlayerId;
};

export function Sandbox({ name, seed }: { name: string; seed: number }) {
  const [game, setGame] = useState<{ s: GameState; log: LogEntry[]; error: RoomSnapshot["error"] }>(() => ({ s: buildScenario(name, seed), log: [], error: null }));
  const sc = SCENARIOS[name] ?? SCENARIOS.oricorio;
  const { s } = game;
  const seat = actor(s);

  const client = useMemo(() => ({
    act: (a: Action) => { setGame((g) => {
      const who = actor(g.s);
      const r = applyAction(g.s, who, a);
      if (!r.ok) return { ...g, error: { reason: r.error, at: Date.now() } };
      // Each seat's view of the same events; the sandbox shows whoever acts next.
      const next = actor(r.state);
      const prev = viewFor(g.s, next);
      const after = viewFor(r.state, next);
      const entries = eventsFor(r.events, next).map((e) => ({ e, v: after, prev }));
      return { s: r.state, log: [...g.log, ...entries].slice(-200), error: null };
    }); return true; },
    send: () => {},
  }) as unknown as RoomClient, []);

  // Client only: the board's drag ids differ between server and browser renders.
  const mounted = useSyncExternalStore(noop, () => true, () => false);
  if (!mounted) return null;
  const view = viewFor(s, seat);
  const snap: RoomSnapshot = {
    status: "open", seat,
    room: {
      code: "DEV", phase: s.phase === "finished" ? "finished" : "playing", you: seat,
      seats: [0, 1].map((p) => ({ name: `Pemain ${p + 1}`, connected: true, hasDeck: true, ready: true, deck: sc.decks[p] })) as [SeatView, SeatView],
      rematch: [false, false], forfeitAt: [null, null],
    },
    game: { version: s.version, view, legal: legalActions(s, seat) },
    log: game.log,
    error: game.error,
  };

  return (
    <>
      {/* Setup placement is local board state: start it fresh for each seat. */}
      <GameScreen key={s.phase === "setup" ? `setup-${seat}` : "game"} snap={snap} client={client} code="DEV" />
      <nav className="fixed top-10 left-2 z-[80] flex gap-1 text-[11px]">
        {Object.keys(SCENARIOS).map((k) => (
          <Link key={k} href={`/dev/sandbox?s=${k}&seed=${seed + 1}`} className="rounded bg-black/70 px-2 py-1 text-white">{k}</Link>
        ))}
      </nav>
    </>
  );
}
