"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useMachine } from "@xstate/react";
import { AnimatePresence, motion } from "motion/react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import type { CardDef, CardInstance, InPlayPokemon, PlayerBoard, PlayerId } from "@/engine/types";
import { gameMachine } from "@/engine/machine";
import { initGame } from "@/engine/setup";
import {
  attackOptions,
  canAttack,
  canEvolveWith,
  canPlayCard,
  usableAbilities,
} from "@/engine/selectors";
import { pokemonDef } from "@/engine/helpers";
import { useUiStore } from "@/store/uiStore";
import { Board, type Side } from "./Board";
import { Hand } from "./Hand";
import { Controls } from "./Controls";
import { CardView } from "./CardView";
import { CardDetail } from "./CardDetail";
import { CardListModal } from "./CardListModal";
import { ChoiceModal } from "./ChoiceModal";
import { PrizeModal } from "./PrizeModal";
import { PokemonActionMenu } from "./PokemonActionMenu";
import { SetupScreen } from "./SetupScreen";
import { isBenchDrop } from "./dnd";
import { buttonVariants } from "@/components/ui/button";

export interface GameClientProps {
  p1Cards: CardDef[];
  p2Cards: CardDef[];
  names: [string, string];
  /** Seed is generated server-side and passed in to keep SSR/CSR deterministic. */
  seed: number;
}

interface MenuState {
  uid: string;
  x: number;
  y: number;
}

export function GameClient({ p1Cards, p2Cards, names, seed }: GameClientProps) {
  const initialGame = useMemo(
    () =>
      initGame({
        players: [
          { name: names[0], deck: p1Cards },
          { name: names[1], deck: p2Cards },
        ],
        seed,
        autoMulligan: false, // interactive setup handles mulligans
      }),
    [p1Cards, p2Cards, names, seed],
  );

  const [state, send] = useMachine(gameMachine, { input: { game: initialGame } });
  const game = state.context.game;

  const { selectedHandUid, mode, hoverPos, selectCard, startRetreat, reset } = useUiStore();

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 8 } }));
  const [draggingCard, setDraggingCard] = useState<CardInstance | null>(null);
  const [setupPlayer, setSetupPlayer] = useState<PlayerId>(0);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [discardView, setDiscardView] = useState<PlayerBoard | null>(null);

  function confirmSetup(activeUid: string, benchUids: string[]) {
    send({ type: "COMMIT_STARTING", player: setupPlayer, activeUid, benchUids });
    if (setupPlayer === 0) setSetupPlayer(1);
    else send({ type: "START" });
  }

  // Clear pending selection and any open menu when the turn changes hands.
  useEffect(() => {
    reset();
    setMenu(null);
  }, [game.activePlayer, reset]);

  const me = game.players[game.activePlayer];

  if (state.value === "setup") {
    return (
      <>
        <SetupScreen
          key={setupPlayer}
          board={game.players[setupPlayer]}
          onConfirm={confirmSetup}
          onMulligan={() => send({ type: "MULLIGAN", player: setupPlayer })}
        />
        <CardDetail />
      </>
    );
  }

  function handleHandClick(card: CardInstance) {
    if (!canPlayCard(game, card.uid)) return;
    const def = card.def;
    if (def.supertype === "Energy") {
      selectCard(card.uid, "attaching");
    } else if (def.supertype === "Pokémon") {
      if (def.stage === "Basic") send({ type: "PLAY_BASIC", uid: card.uid });
      else selectCard(card.uid, "evolving");
    } else {
      if (def.trainerType === "Supporter") send({ type: "PLAY_SUPPORTER", uid: card.uid });
      else send({ type: "PLAY_ITEM", uid: card.uid });
      reset();
    }
  }

  function handlePokemonClick(pokemon: InPlayPokemon, side: Side) {
    if (side !== "me") return;
    if (mode === "attaching" && selectedHandUid) {
      send({ type: "ATTACH_ENERGY", energyUid: selectedHandUid, targetUid: pokemon.uid });
      reset();
    } else if (mode === "evolving" && selectedHandUid) {
      send({ type: "EVOLVE", evolutionUid: selectedHandUid, targetUid: pokemon.uid });
      reset();
    } else if (mode === "retreating" && me.active?.uid !== pokemon.uid) {
      send({ type: "RETREAT", newActiveUid: pokemon.uid });
      reset();
    } else if (mode === "idle") {
      // Open the move/ability menu anchored near the pointer.
      const pos = hoverPos ?? { x: window.innerWidth / 2, y: 220 };
      setMenu({ uid: pokemon.uid, x: pos.x, y: pos.y });
    }
  }

  function isTargetable(pokemon: InPlayPokemon, side: Side): boolean {
    if (side !== "me") return false;
    if (mode === "attaching") return true;
    if (mode === "evolving" && selectedHandUid)
      return canEvolveWith(game, selectedHandUid, pokemon.uid);
    if (mode === "retreating") return me.active?.uid !== pokemon.uid;
    return false;
  }

  function isActionable(pokemon: InPlayPokemon, side: Side): boolean {
    if (side !== "me" || mode !== "idle") return false;
    const hasAbility = usableAbilities(game).some((a) => a.pokemonUid === pokemon.uid);
    const isActive = me.active?.uid === pokemon.uid;
    const canAtk =
      isActive &&
      pokemonDef(pokemon).attacks.some((_, i) => canAttack(game, i)) &&
      attackOptions(game).length > 0;
    return hasAbility || canAtk;
  }

  function handleDragStart(e: DragStartEvent) {
    setDraggingCard(me.hand.find((c) => c.uid === e.active.id) ?? null);
  }

  function handleDragEnd(e: DragEndEvent) {
    setDraggingCard(null);
    reset();
    const overId = e.over?.id as string | undefined;
    if (!overId) return;
    const card = me.hand.find((c) => c.uid === e.active.id);
    if (!card || !canPlayCard(game, card.uid)) return;

    if (isBenchDrop(overId)) {
      if (card.def.supertype === "Pokémon" && card.def.stage === "Basic") {
        send({ type: "PLAY_BASIC", uid: card.uid });
      }
      return;
    }
    if (card.def.supertype === "Energy") {
      send({ type: "ATTACH_ENERGY", energyUid: card.uid, targetUid: overId });
    } else if (card.def.supertype === "Pokémon" && card.def.stage !== "Basic") {
      send({ type: "EVOLVE", evolutionUid: card.uid, targetUid: overId });
    }
  }

  const isOver = state.value === "gameOver" || game.phase === "game-over";

  return (
    <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
      <div className="relative mx-auto grid max-w-6xl gap-4 p-4 lg:grid-cols-[1fr_18rem]">
        <div className="flex flex-col gap-4">
          <Board
            game={game}
            onPokemonClick={handlePokemonClick}
            isTargetable={isTargetable}
            isActionable={isActionable}
            onViewDiscard={setDiscardView}
          />
          <Hand
            cards={me.hand}
            selectedUid={selectedHandUid}
            isPlayable={(card) => canPlayCard(game, card.uid)}
            onCardClick={handleHandClick}
          />
        </div>

        <div className="flex flex-col gap-4">
          <Controls
            game={game}
            mode={mode}
            onEndTurn={() => send({ type: "END_TURN" })}
            onCancel={reset}
          />
          <LogPanel log={game.log} />
        </div>

        <DragOverlay>
          {draggingCard ? <CardView card={draggingCard.def} size="md" /> : null}
        </DragOverlay>

        {game.pendingChoice && (
          <ChoiceModal
            game={game}
            onResolve={(uids) => send({ type: "RESOLVE_CHOICE", selection: uids })}
          />
        )}

        {!game.pendingChoice && game.pendingPrizes.length > 0 && (
          <PrizeModal game={game} onResolve={(uids) => send({ type: "TAKE_PRIZES", selection: uids })} />
        )}

        {discardView && (
          <CardListModal
            title={`${discardView.name} — Discard`}
            cards={discardView.discard}
            onClose={() => setDiscardView(null)}
          />
        )}

        {isOver && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/70">
            <div className="flex flex-col items-center gap-4 rounded-xl bg-slate-900 p-8 text-center shadow-2xl">
              <h2 className="text-2xl font-bold text-amber-300">
                {game.winner === null ? "Draw!" : `${game.players[game.winner].name} wins!`}
              </h2>
              <p className="text-sm text-slate-400">Win condition: {game.winReason}</p>
              <Link href="/" className={buttonVariants({ size: "lg" })}>
                New Game
              </Link>
            </div>
          </div>
        )}
      </div>

      {/* Floating overlays (outside the grid so fixed positioning is clean) */}
      <CardDetail />
      <DrawAnimation turn={game.turn} name={me.name} />
      {menu && (
        <PokemonActionMenu
          game={game}
          pokemonUid={menu.uid}
          pos={{ x: menu.x, y: menu.y }}
          onAttack={(index) => send({ type: "ATTACK", index })}
          onUseAbility={(pokemonUid, abilityName) =>
            send({ type: "USE_ABILITY", pokemonUid, abilityName })
          }
          onStartRetreat={startRetreat}
          onClose={() => setMenu(null)}
        />
      )}
    </DndContext>
  );
}

/** Brief "drew for turn" flourish whenever the turn number changes. */
function DrawAnimation({ turn, name }: { turn: number; name: string }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    setShown(true);
    const t = setTimeout(() => setShown(false), 1100);
    return () => clearTimeout(t);
  }, [turn]);
  return (
    <AnimatePresence>
      {shown && (
        <motion.div
          initial={{ opacity: 0, y: -40, scale: 0.6 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 30, scale: 0.8 }}
          transition={{ type: "spring", stiffness: 300, damping: 24 }}
          className="pointer-events-none fixed left-1/2 top-16 z-40 flex -translate-x-1/2 items-center gap-2 rounded-full bg-slate-900/90 px-4 py-2 shadow-xl"
        >
          <span className="h-7 w-5 rounded-sm bg-gradient-to-br from-blue-700 to-indigo-950" />
          <span className="text-xs text-amber-300">{name} drew a card</span>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function LogPanel({ log }: { log: { turn: number; player: number; message: string }[] }) {
  return (
    <div className="flex max-h-64 flex-col gap-1 overflow-y-auto rounded-xl bg-slate-900/60 p-3 text-xs">
      <div className="font-semibold text-amber-300">Log</div>
      {log.length === 0 && <span className="text-slate-500">No actions yet.</span>}
      {log
        .slice(-14)
        .reverse()
        .map((entry, i) => (
          <div key={log.length - i} className="text-slate-300">
            <span className="text-slate-500">
              T{entry.turn} P{entry.player}:{" "}
            </span>
            {entry.message}
          </div>
        ))}
    </div>
  );
}
