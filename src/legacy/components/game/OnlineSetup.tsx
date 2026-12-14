"use client";

import type { CardInstance, GameState, PlayerId } from "@/legacy/engine/types";
import { handHasBasic } from "@/legacy/engine/setup";
import { opponentOf } from "@/legacy/engine/helpers";
import type { GameEvent } from "@/legacy/engine/machine";
import { CardView } from "./CardView";
import { SetupScreen } from "./SetupScreen";
import { Button } from "@/components/ui/button";

function HandRow({ cards }: { cards: CardInstance[] }) {
  return (
    <div className="flex flex-wrap justify-center gap-2 rounded-xl bg-slate-900/60 p-3">
      {cards.map((card) => (
        <CardView key={card.uid} card={card.def} size="sm" />
      ))}
    </div>
  );
}

function Container({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col items-center gap-6 px-4 py-10">
      {children}
    </div>
  );
}

/**
 * Online board setup. Runs in two stages, gated on shared (lockstep) game state
 * so both clients agree on where they are:
 *
 *  1. MULLIGAN — until BOTH players hold at least one Basic Pokémon. A hand with
 *     no Basic is revealed to both players and its owner must mulligan (they
 *     cannot mulligan voluntarily). Bonus draws for the mulligan difference are
 *     applied later by the engine in `startGame`.
 *  2. BOARD SETUP — each player places an Active (required) and up to 5 Bench
 *     from their Basics, then waits for the opponent to finish.
 */
export function OnlineSetup({
  game,
  myPlayer,
  dispatch,
}: {
  game: GameState;
  myPlayer: PlayerId;
  dispatch: (event: GameEvent) => void;
}) {
  const oppId = opponentOf(myPlayer);
  const me = game.players[myPlayer];
  const opp = game.players[oppId];
  const myHasBasic = handHasBasic(me.hand);
  const oppHasBasic = handHasBasic(opp.hand);
  const [myMulligans, oppMulligans] = [game.setupMulligans[myPlayer], game.setupMulligans[oppId]];

  // Stage 1 — mulligans, until both hands are legal.
  if (!myHasBasic || !oppHasBasic) {
    return (
      <Container>
        <div className="text-center">
          <h2 className="text-xl font-bold text-amber-300">Mulligan check</h2>
          <p className="text-sm text-slate-400">
            Every player needs at least one Basic Pokémon. A hand without one is revealed and
            reshuffled.
          </p>
        </div>

        {myHasBasic ? (
          <p className="text-sm text-emerald-400">
            ✓ Your hand has a Basic Pokémon.
            {!oppHasBasic && ` Waiting for ${opp.name} to mulligan…`}
          </p>
        ) : (
          <div className="flex flex-col items-center gap-3">
            <p className="text-sm text-rose-300">
              Your hand has no Basic Pokémon — you must mulligan.
              {myMulligans > 0 && ` (mulligans: ${myMulligans})`}
            </p>
            <HandRow cards={me.hand} />
            <Button size="lg" onClick={() => dispatch({ type: "MULLIGAN", player: myPlayer })}>
              Mulligan
            </Button>
          </div>
        )}

        {!oppHasBasic && (
          <div className="flex flex-col items-center gap-2">
            <p className="text-sm text-slate-300">
              {opp.name} has no Basic Pokémon and must mulligan
              {oppMulligans > 0 && ` (mulligans: ${oppMulligans})`}:
            </p>
            <HandRow cards={opp.hand} />
          </div>
        )}
      </Container>
    );
  }

  // Stage 2 — place Active + Bench, then wait for the opponent.
  if (!me.active) {
    return (
      <SetupScreen
        board={me}
        onConfirm={(activeUid, benchUids) =>
          dispatch({ type: "COMMIT_STARTING", player: myPlayer, activeUid, benchUids })
        }
        onMulligan={() => dispatch({ type: "MULLIGAN", player: myPlayer })}
      />
    );
  }

  return (
    <Container>
      <div className="rounded-xl bg-slate-900/70 px-6 py-4 text-sm text-amber-200">
        Your board is set. Waiting for {opp.name} to finish setting up…
      </div>
    </Container>
  );
}
