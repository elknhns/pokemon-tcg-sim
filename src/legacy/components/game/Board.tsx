"use client";

import type { GameState, InPlayPokemon, PlayerBoard, PlayerId } from "@/legacy/engine/types";
import { MAX_BENCH } from "@/legacy/engine/types";
import { opponentOf } from "@/legacy/engine/helpers";
import { PokemonInPlay } from "./PokemonInPlay";
import { CardView } from "./CardView";
import { BENCH_DROP_PREFIX, Droppable } from "./dnd";

export type Side = "me" | "opp";

interface Handlers {
  onPokemonClick?: (pokemon: InPlayPokemon, side: Side) => void;
  isTargetable?: (pokemon: InPlayPokemon, side: Side) => boolean;
  isActionable?: (pokemon: InPlayPokemon, side: Side) => boolean;
  onViewDiscard?: (board: PlayerBoard) => void;
}

interface BoardProps extends Handlers {
  game: GameState;
  /** Which player's side is shown at the bottom (defaults to the active player). */
  viewer?: PlayerId;
}

// ---------------------------------------------------------------------------
// Face-down / pile visuals
// ---------------------------------------------------------------------------

function CardBack({ className }: { className?: string }) {
  return (
    <div
      className={
        "rounded-[3px] border border-indigo-300/30 bg-gradient-to-br from-blue-800 to-indigo-950 shadow-inner " +
        (className ?? "")
      }
    />
  );
}

function PrizeStack({ remaining }: { remaining: number }) {
  const taken = Math.max(0, 6 - remaining);
  return (
    <div className="grid grid-cols-2 gap-1" title={`${remaining} Prize cards left`}>
      {Array.from({ length: remaining }).map((_, i) => (
        <CardBack key={`p${i}`} className="h-11 w-8" />
      ))}
      {Array.from({ length: taken }).map((_, i) => (
        <div
          key={`t${i}`}
          className="h-11 w-8 rounded-[3px] border border-dashed border-slate-700 bg-slate-900/40"
        />
      ))}
    </div>
  );
}

function DeckPile({ count }: { count: number }) {
  return (
    <div className="relative" title={`Deck: ${count} cards`}>
      {count > 0 ? (
        <>
          <CardBack className="absolute left-0.5 top-0.5 h-20 w-14" />
          <CardBack className="relative h-20 w-14" />
        </>
      ) : (
        <div className="h-20 w-14 rounded-md border border-dashed border-slate-700" />
      )}
      <span className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 rounded bg-black/70 px-1 text-[9px] text-white">
        {count}
      </span>
    </div>
  );
}

function DiscardPile({ board, onView }: { board: PlayerBoard; onView?: () => void }) {
  const top = board.discard[board.discard.length - 1];
  return (
    <button
      type="button"
      onClick={onView}
      title={`Discard: ${board.discard.length} cards (click to view)`}
      className="relative cursor-pointer focus:outline-none"
    >
      {top ? (
        <CardView card={top.def} size="sm" />
      ) : (
        <div className="flex h-20 w-14 items-center justify-center rounded-md border border-dashed border-slate-700 text-[8px] text-slate-600">
          Discard
        </div>
      )}
      <span className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 rounded bg-black/70 px-1 text-[9px] text-white">
        {board.discard.length}
      </span>
    </button>
  );
}

function Rail({ board, onViewDiscard }: { board: PlayerBoard; onViewDiscard?: () => void }) {
  return (
    <div className="flex w-36 shrink-0 flex-col gap-3">
      <span className="truncate text-xs font-semibold text-amber-300">
        {board.name} · ✋{board.hand.length}
      </span>
      <PrizeStack remaining={board.prizes.length} />
      <div className="flex gap-2">
        <DeckPile count={board.deck.length} />
        <DiscardPile board={board} onView={onViewDiscard} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Play field (active + 5 fixed Bench slots)
// ---------------------------------------------------------------------------

const emptySlotClass =
  "flex h-20 w-14 items-center justify-center rounded-md border border-dashed border-slate-700 text-[8px] text-slate-600";

function pokeProps(p: InPlayPokemon, side: Side, h: Handlers) {
  return {
    targetable: h.isTargetable?.(p, side),
    actionable: h.isActionable?.(p, side),
    onClick: h.onPokemonClick ? () => h.onPokemonClick!(p, side) : undefined,
  };
}

function BenchRow({ board, side, h }: { board: PlayerBoard; side: Side; h: Handlers }) {
  const isMe = side === "me";
  return (
    <div className="flex items-center justify-center gap-2">
      {Array.from({ length: MAX_BENCH }).map((_, i) => {
        const p = board.bench[i];
        if (p) {
          const node = <PokemonInPlay pokemon={p} size="sm" {...pokeProps(p, side, h)} />;
          return isMe ? (
            <Droppable key={p.uid} id={p.uid}>
              {node}
            </Droppable>
          ) : (
            <div key={p.uid} className="w-14">
              {node}
            </div>
          );
        }
        return isMe ? (
          <Droppable key={`slot-${i}`} id={`${BENCH_DROP_PREFIX}-${i}`}>
            <div className={emptySlotClass}>Bench</div>
          </Droppable>
        ) : (
          <div key={`slot-${i}`} className={emptySlotClass}>
            Bench
          </div>
        );
      })}
    </div>
  );
}

function ActiveRow({ board, side, h }: { board: PlayerBoard; side: Side; h: Handlers }) {
  const active = board.active;
  const node = active ? (
    <PokemonInPlay pokemon={active} size="lg" {...pokeProps(active, side, h)} />
  ) : (
    <div className="flex h-40 w-28 items-center justify-center rounded-md border border-dashed border-slate-700 text-[9px] text-slate-600">
      Active
    </div>
  );
  return (
    <div className="flex justify-center">
      {side === "me" && active ? <Droppable id={active.uid}>{node}</Droppable> : node}
    </div>
  );
}

function Field({ board, side, h }: { board: PlayerBoard; side: Side; h: Handlers }) {
  const rows =
    side === "opp" ? (
      <>
        <BenchRow board={board} side={side} h={h} />
        <ActiveRow board={board} side={side} h={h} />
      </>
    ) : (
      <>
        <ActiveRow board={board} side={side} h={h} />
        <BenchRow board={board} side={side} h={h} />
      </>
    );
  return (
    <div className="flex items-center gap-4">
      <Rail board={board} onViewDiscard={h.onViewDiscard ? () => h.onViewDiscard!(board) : undefined} />
      <div className="flex flex-1 flex-col gap-2">{rows}</div>
    </div>
  );
}

export function Board({ game, viewer, ...handlers }: BoardProps) {
  const meId = viewer ?? game.activePlayer;
  const me = game.players[meId];
  const opp = game.players[opponentOf(meId)];

  return (
    <div className="min-w-[42rem] overflow-x-auto rounded-xl bg-slate-900/60 p-4">
      <div className="flex flex-col gap-3">
        <Field board={opp} side="opp" h={handlers} />

        <div className="my-1 flex items-center justify-center gap-2 border-y border-slate-700 py-1 text-xs text-slate-400">
          <span>Turn {game.turn}</span>
          <span>•</span>
          <span className="uppercase tracking-wide text-amber-300">{game.phase}</span>
          {game.isFirstTurn && <span className="text-rose-400">(no attack — first turn)</span>}
        </div>

        <Field board={me} side="me" h={handlers} />
      </div>
    </div>
  );
}
