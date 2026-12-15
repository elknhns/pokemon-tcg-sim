"use client";

import { useEffect, useMemo, useRef, useState } from "react";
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
import type { CardDef, CardInstance, GameLogEntry, GameState, InPlayPokemon, PlayerBoard, PlayerId } from "@/legacy/engine/types";
import { cn } from "@/lib/utils";
import { gameMachine, type GameEvent } from "@/legacy/engine/machine";
import { initGame } from "@/legacy/engine/setup";
import { attackOptions, canAttack, canPlayCard, usableAbilities } from "@/legacy/engine/selectors";
import { pokemonDef } from "@/legacy/engine/helpers";
import { useUiStore } from "@/legacy/store/uiStore";
import { Board, type Side } from "./Board";
import { Hand } from "./Hand";
import { Controls } from "./Controls";
import { CardView } from "./CardView";
import { CardDetail } from "./CardDetail";
import { CardListModal } from "./CardListModal";
import { ChoiceModal } from "./ChoiceModal";
import { PrizeModal } from "./PrizeModal";
import { PromotionModal } from "./PromotionModal";
import { PokemonActionMenu } from "./PokemonActionMenu";
import { EnergyPlacementOverlay, PLACE_DRAG_PREFIX } from "./EnergyPlacementOverlay";
import { SetupScreen } from "./SetupScreen";
import { OnlineSetup } from "./OnlineSetup";
import { HandoffCurtain } from "./HandoffCurtain";
import { PLAY_AREA_DROP_ID, PlayAreaOverlay, isBenchDrop } from "./dnd";
import { buttonVariants } from "@/components/ui/button";

export interface OnlineConfig {
  myPlayer: PlayerId;
  isHost: boolean;
  sendGameEvent: (event: unknown) => void;
  setGameHandler: (handler: ((event: unknown) => void) | null) => void;
}

export interface GameClientProps {
  p1Cards: CardDef[];
  p2Cards: CardDef[];
  names: [string, string];
  seed: number;
  /** Who goes first (from the coin flip). Omitted → decided randomly. */
  firstPlayer?: PlayerId;
  /** Present for online play; absent for local hot-seat. */
  online?: OnlineConfig;
}

interface MenuState {
  uid: string;
  x: number;
  y: number;
}

/**
 * Whoever must hold the device right now: normally the active player, but a
 * pending prize/promotion/choice can belong to the OTHER player (e.g. promoting
 * after a knockout), in which case they take over. Drives the hot-seat board
 * orientation and the pass-the-device handoff.
 */
function currentActor(game: GameState): PlayerId {
  // Mirror the engine's turn-resolution priority (continueTurnResolution):
  // a card effect, then energy placement, then prize picks, then a promotion.
  if (game.pendingChoice) return game.pendingChoice.player;
  if (game.pendingEnergyPlacement) return game.pendingEnergyPlacement.player;
  if (game.pendingPrizes.length > 0) return game.pendingPrizes[0].player;
  if (game.pendingPromotions.length > 0) return game.pendingPromotions[0];
  return game.activePlayer;
}

/** Names of the Pokémon currently in play (Active + Bench) for a board. */
function inPlayNames(board: PlayerBoard): { uid: string; name: string }[] {
  const list = board.active ? [board.active, ...board.bench] : board.bench;
  return list.map((p) => ({ uid: p.uid, name: pokemonDef(p).name }));
}

export function GameClient({ p1Cards, p2Cards, names, seed, firstPlayer, online }: GameClientProps) {
  const initialGame = useMemo(
    () =>
      initGame({
        players: [
          { name: names[0], deck: p1Cards },
          { name: names[1], deck: p2Cards },
        ],
        seed,
        firstPlayer,
        autoMulligan: false, // interactive setup handles mulligans
      }),
    [p1Cards, p2Cards, names, seed, firstPlayer],
  );

  const [state, send] = useMachine(gameMachine, { input: { game: initialGame } });
  const game = state.context.game;

  const { mode, hoverPos, startRetreat, reset } = useUiStore();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 8 } }));
  const [draggingCard, setDraggingCard] = useState<CardInstance | null>(null);
  const [setupPlayer, setSetupPlayer] = useState<PlayerId>(0);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [discardView, setDiscardView] = useState<PlayerBoard | null>(null);
  const [placements, setPlacements] = useState<Record<string, string>>({});

  const pep = game.pendingEnergyPlacement;
  // Local hot-seat: the board follows whoever must act, so it flip-flops sides
  // each turn (and on a cross-player knockout). Online: always your own side.
  const actorId: PlayerId = online ? online.myPlayer : currentActor(game);
  const viewer: PlayerId = actorId;
  const me = game.players[viewer];
  const myTurn = !online || game.activePlayer === online.myPlayer;
  const owns = (p: PlayerId) => !online || p === online.myPlayer;

  // "Pass the device" handoff (local hot-seat only). The player who must act now
  // is `expectedActor`; the curtain stays up until they tap Ready (`ackedActor`).
  // Derived during render so the incoming hand is never flashed to the other
  // player for a frame on a turn change. Player 0 starts setup with no curtain.
  const [ackedActor, setAckedActor] = useState<PlayerId>(0);
  const expectedActor: PlayerId = state.value === "setup" ? setupPlayer : actorId;
  const needsHandoff =
    !online && (state.value === "setup" || state.value === "playing") && ackedActor !== expectedActor;

  // KO announcement toast. Diff in-play Pokémon between renders: a slot that
  // vanished was knocked out (retreat/evolve/promotion keep the slot uid).
  const [koToast, setKoToast] = useState<{ text: string; id: number } | null>(null);
  const prevGameRef = useRef(game);
  const koKey = useRef(0);
  useEffect(() => {
    const prev = prevGameRef.current;
    if (prev === game) return;
    prevGameRef.current = game;
    const ko: string[] = [];
    for (const pid of [0, 1] as const) {
      const after = new Set(inPlayNames(game.players[pid]).map((e) => e.uid));
      for (const e of inPlayNames(prev.players[pid])) if (!after.has(e.uid)) ko.push(e.name);
    }
    if (ko.length > 0) {
      const verb = ko.length > 1 ? "were" : "was";
      setKoToast({ text: `${ko.join(" & ")} ${verb} Knocked Out!`, id: ++koKey.current });
    }
  }, [game]);

  // Apply local actions to the machine and (online) broadcast them to the opponent.
  function dispatch(event: GameEvent) {
    send(event);
    online?.sendGameEvent(event);
  }

  // Apply game events received from the opponent (no re-broadcast).
  useEffect(() => {
    if (!online) return;
    online.setGameHandler((event) => send(event as GameEvent));
    return () => online.setGameHandler(null);
  }, [online, send]);

  // Host advances setup to the first turn once both players have placed.
  const startedRef = useRef(false);
  useEffect(() => {
    if (!online?.isHost || state.value !== "setup" || startedRef.current) return;
    if (game.players[0].active && game.players[1].active) {
      startedRef.current = true;
      dispatch({ type: "START" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.value, game.players[0].active, game.players[1].active, online]);

  useEffect(() => {
    setPlacements({});
  }, [pep?.energyUids.join(",")]);

  useEffect(() => {
    reset();
    setMenu(null);
  }, [game.activePlayer, reset]);

  function confirmSetupLocal(activeUid: string, benchUids: string[]) {
    send({ type: "COMMIT_STARTING", player: setupPlayer, activeUid, benchUids });
    // Player 1 sets up next (the curtain auto-shows since expectedActor changes);
    // once both are placed, begin the game.
    if (setupPlayer === 0) setSetupPlayer(1);
    else send({ type: "START" });
  }

  const curtain = needsHandoff ? (
    <HandoffCurtain
      name={game.players[expectedActor].name}
      detail={
        state.value === "setup"
          ? "Set up your board — choose an Active Pokémon and your Bench."
          : expectedActor === game.activePlayer
            ? "It's your turn."
            : "You need to respond — the device was passed to you."
      }
      onReady={() => {
        setAckedActor(expectedActor);
        reset();
        setMenu(null);
      }}
    />
  ) : null;

  if (state.value === "setup") {
    if (online) {
      return (
        <>
          <OnlineSetup game={game} myPlayer={online.myPlayer} dispatch={dispatch} />
          <CardDetail />
        </>
      );
    }
    // Local hot-seat: players set up one at a time on the shared screen.
    return (
      <>
        <SetupScreen
          key={setupPlayer}
          board={game.players[setupPlayer]}
          onConfirm={confirmSetupLocal}
          onMulligan={() => send({ type: "MULLIGAN", player: setupPlayer })}
        />
        <CardDetail />
        <AnimatePresence>{curtain}</AnimatePresence>
      </>
    );
  }

  function handlePokemonClick(pokemon: InPlayPokemon, side: Side) {
    if (side !== "me" || pep || !myTurn) return;
    if (mode === "retreating") {
      if (me.active?.uid !== pokemon.uid) dispatch({ type: "RETREAT", newActiveUid: pokemon.uid });
      reset();
      return;
    }
    const pos = hoverPos ?? { x: window.innerWidth / 2, y: 220 };
    setMenu({ uid: pokemon.uid, x: pos.x, y: pos.y });
  }

  function isTargetable(pokemon: InPlayPokemon, side: Side): boolean {
    return side === "me" && mode === "retreating" && me.active?.uid !== pokemon.uid;
  }

  function isActionable(pokemon: InPlayPokemon, side: Side): boolean {
    if (side !== "me" || !myTurn) return false;
    if (pep && owns(pep.player)) return pep.targetUids.includes(pokemon.uid);
    if (mode !== "idle") return false;
    const hasAbility = usableAbilities(game).some((a) => a.pokemonUid === pokemon.uid);
    const isActive = me.active?.uid === pokemon.uid;
    const canAtk =
      isActive &&
      pokemonDef(pokemon).attacks.some((_, i) => canAttack(game, i)) &&
      attackOptions(game).length > 0;
    return hasAbility || canAtk;
  }

  function dragKind(card: CardInstance): "arena" | "target" {
    const d = card.def;
    if (d.supertype === "Energy") return "target";
    if (d.supertype === "Pokémon") return d.stage === "Basic" ? "arena" : "target";
    return "arena";
  }

  const placing = pep && owns(pep.player) ? pep : null;

  function handleDragStart(e: DragStartEvent) {
    setMenu(null);
    const id = String(e.active.id);
    if (id.startsWith(PLACE_DRAG_PREFIX) && placing) {
      const uid = id.slice(PLACE_DRAG_PREFIX.length);
      setDraggingCard(game.players[placing.player].deck.find((c) => c.uid === uid) ?? null);
      return;
    }
    setDraggingCard(me.hand.find((c) => c.uid === id) ?? null);
  }

  function handleDragEnd(e: DragEndEvent) {
    setDraggingCard(null);
    const overId = e.over?.id as string | undefined;
    const id = String(e.active.id);

    if (id.startsWith(PLACE_DRAG_PREFIX) && placing) {
      const energyUid = id.slice(PLACE_DRAG_PREFIX.length);
      if (!overId || !placing.targetUids.includes(overId)) return;
      const next = { ...placements, [energyUid]: overId };
      if (Object.keys(next).length === placing.energyUids.length) {
        dispatch({
          type: "PLACE_ENERGY",
          assignments: Object.entries(next).map(([eu, tu]) => ({ energyUid: eu, targetUid: tu })),
        });
        setPlacements({});
      } else {
        setPlacements(next);
      }
      return;
    }

    const card = me.hand.find((c) => c.uid === id);
    if (!overId || !card || !myTurn || !canPlayCard(game, card.uid)) return;
    const def = card.def;

    if (overId === PLAY_AREA_DROP_ID || isBenchDrop(overId)) {
      if (def.supertype === "Pokémon" && def.stage === "Basic") {
        dispatch({ type: "PLAY_BASIC", uid: card.uid });
      } else if (def.supertype === "Trainer") {
        dispatch(
          def.trainerType === "Supporter"
            ? { type: "PLAY_SUPPORTER", uid: card.uid }
            : { type: "PLAY_ITEM", uid: card.uid },
        );
      }
      return;
    }
    if (def.supertype === "Energy") {
      dispatch({ type: "ATTACH_ENERGY", energyUid: card.uid, targetUid: overId });
    } else if (def.supertype === "Pokémon" && def.stage !== "Basic") {
      dispatch({ type: "EVOLVE", evolutionUid: card.uid, targetUid: overId });
    }
  }

  const showArenaOverlay = draggingCard ? dragKind(draggingCard) === "arena" : false;
  const isOver = state.value === "gameOver" || game.phase === "game-over";
  const activeName = game.players[game.activePlayer].name;

  return (
    <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
      <div className="relative mx-auto grid max-w-6xl gap-4 p-4 lg:grid-cols-[1fr_18rem]">
        <div className="flex flex-col gap-4">
          <div className="relative">
            <Board
              game={game}
              viewer={viewer}
              onPokemonClick={handlePokemonClick}
              isTargetable={isTargetable}
              isActionable={isActionable}
              onViewDiscard={setDiscardView}
            />
            {showArenaOverlay && draggingCard && (
              <PlayAreaOverlay label={`Drop to play ${draggingCard.def.name}`} />
            )}
          </div>
          <Hand cards={me.hand} isPlayable={(card) => myTurn && canPlayCard(game, card.uid)} />
        </div>

        <div className="flex flex-col gap-4">
          {online && !myTurn && !isOver && (
            <div className="rounded-xl bg-amber-950/60 p-3 text-center text-xs text-amber-200">
              Opponent&apos;s turn…
            </div>
          )}
          {!online && !isOver && (
            <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-center text-sm">
              <span className="h-2 w-2 rounded-full bg-amber-400" />
              <span className="font-heading font-bold text-amber-300">{activeName}</span>
              <span className="text-slate-400">— your turn</span>
            </div>
          )}
          <Controls game={game} mode={mode} onEndTurn={() => dispatch({ type: "END_TURN" })} onCancel={reset} />
          <LogPanel log={game.log} names={names} />
        </div>

        <DragOverlay dropAnimation={null}>
          {draggingCard ? <CardView card={draggingCard.def} size="md" /> : null}
        </DragOverlay>

        {game.pendingChoice && owns(game.pendingChoice.player) && (
          <ChoiceModal game={game} onResolve={(uids) => dispatch({ type: "RESOLVE_CHOICE", selection: uids })} />
        )}

        {!game.pendingChoice && game.pendingPrizes.length > 0 && owns(game.pendingPrizes[0].player) && (
          <PrizeModal game={game} onResolve={(uids) => dispatch({ type: "TAKE_PRIZES", selection: uids })} />
        )}

        {game.pendingPromotions.length > 0 && owns(game.pendingPromotions[0]) && (
          <PromotionModal
            game={game}
            onPromote={(player, benchUid) => dispatch({ type: "PROMOTE", player, benchUid })}
          />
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
            <motion.div
              initial={{ scale: 0.7, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              transition={{ type: "spring", stiffness: 220, damping: 18 }}
              className="flex flex-col items-center gap-4 rounded-2xl bg-slate-900 p-8 text-center shadow-2xl ring-1 ring-amber-400/20"
            >
              <motion.h2
                initial={{ scale: 0.9 }}
                animate={{ scale: 1 }}
                transition={{ delay: 0.15, type: "spring", stiffness: 300, damping: 12 }}
                className="text-3xl font-extrabold text-amber-300"
              >
                {game.winner === null
                  ? "Draw!"
                  : online
                    ? game.winner === online.myPlayer
                      ? "You win!"
                      : "You lose."
                    : `${game.players[game.winner].name} wins!`}
              </motion.h2>
              <p className="text-sm text-slate-400">Win condition: {game.winReason}</p>
              <Link href="/" className={buttonVariants({ size: "lg" })}>
                New Game
              </Link>
            </motion.div>
          </div>
        )}
      </div>

      <CardDetail />
      <DrawAnimation turn={game.turn} name={activeName} />
      {placing &&
        (() => {
          const cards = placing.energyUids
            .filter((uid) => !(uid in placements))
            .map((uid) => game.players[placing.player].deck.find((c) => c.uid === uid))
            .filter((c): c is NonNullable<typeof c> => !!c);
          return cards.length > 0 ? (
            <EnergyPlacementOverlay cards={cards} prompt="Attach the chosen Energy — drag onto a Pokémon" />
          ) : null;
        })()}
      {menu && (
        <PokemonActionMenu
          game={game}
          pokemonUid={menu.uid}
          pos={{ x: menu.x, y: menu.y }}
          onAttack={(index) => dispatch({ type: "ATTACK", index })}
          onUseAbility={(pokemonUid, abilityName) =>
            dispatch({ type: "USE_ABILITY", pokemonUid, abilityName })
          }
          onStartRetreat={startRetreat}
          onClose={() => setMenu(null)}
        />
      )}
      {koToast && (
        <motion.div
          key={koToast.id}
          initial={{ opacity: 0, y: -16, scale: 0.9 }}
          animate={{ opacity: [0, 1, 1, 0], y: [-16, 0, 0, -10], scale: [0.9, 1, 1, 1] }}
          transition={{ duration: 1.9, times: [0, 0.12, 0.8, 1] }}
          onAnimationComplete={() => setKoToast(null)}
          className="pointer-events-none fixed left-1/2 top-24 z-40 -translate-x-1/2 rounded-full bg-rose-950/90 px-5 py-2 text-sm font-bold text-rose-200 shadow-xl ring-1 ring-rose-500/40"
        >
          💥 {koToast.text}
        </motion.div>
      )}
      <AnimatePresence>{curtain}</AnimatePresence>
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

function LogPanel({ log, names }: { log: GameLogEntry[]; names: [string, string] }) {
  return (
    <div className="flex max-h-64 flex-col gap-1 overflow-y-auto rounded-xl bg-slate-900/60 p-3 text-xs">
      <div className="font-heading font-semibold text-amber-300">Log</div>
      {log.length === 0 && <span className="text-slate-500">No actions yet.</span>}
      {log
        .slice(-14)
        .reverse()
        .map((entry, i) => (
          <motion.div
            key={log.length - i}
            initial={i === 0 ? { opacity: 0, x: -8 } : false}
            animate={{ opacity: 1, x: 0 }}
            className={cn(
              "rounded px-1 py-0.5 leading-snug",
              i === 0 ? "bg-slate-800/70 text-slate-100" : "text-slate-300",
            )}
          >
            <span className={cn("font-semibold", entry.player === 0 ? "text-sky-400" : "text-rose-400")}>
              {names[entry.player]}
            </span>{" "}
            <span className="text-slate-600">·</span> {entry.message}
          </motion.div>
        ))}
    </div>
  );
}
