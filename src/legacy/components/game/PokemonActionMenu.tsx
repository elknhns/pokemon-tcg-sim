"use client";

import type { GameState } from "@/legacy/engine/types";
import { current } from "@/legacy/engine/selectors";
import {
  attackOptions,
  attackPreview,
  canAttack,
  canRetreat,
  usableAbilities,
} from "@/legacy/engine/selectors";
import { pokemonDef } from "@/legacy/engine/helpers";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { EnergyPips } from "./EnergyPips";

interface PokemonActionMenuProps {
  game: GameState;
  pokemonUid: string;
  pos: { x: number; y: number };
  onAttack: (index: number) => void;
  onUseAbility: (pokemonUid: string, abilityName: string) => void;
  onStartRetreat: () => void;
  onClose: () => void;
}

export function PokemonActionMenu({
  game,
  pokemonUid,
  pos,
  onAttack,
  onUseAbility,
  onStartRetreat,
  onClose,
}: PokemonActionMenuProps) {
  const board = current(game);
  const isActive = board.active?.uid === pokemonUid;
  const pokemon = isActive
    ? board.active!
    : board.bench.find((p) => p.uid === pokemonUid);
  if (!pokemon) return null;

  const def = pokemonDef(pokemon);
  const abilities = usableAbilities(game).filter((a) => a.pokemonUid === pokemonUid);
  const attacks = isActive ? attackOptions(game) : [];

  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const left = Math.min(pos.x, vw - 260);
  const top = Math.max(8, pos.y - 40);

  return (
    <>
      {/* Click-away backdrop */}
      <div className="fixed inset-0 z-40" onClick={onClose} />
      <div
        className="fixed z-50 flex w-60 flex-col gap-2 rounded-xl border border-slate-700 bg-slate-900 p-3 shadow-2xl"
        style={{ left, top }}
      >
        <div className="text-xs font-semibold text-amber-300">{def.name}</div>

        {abilities.length > 0 && (
          <div className="flex flex-col gap-1">
            <div className="text-[10px] uppercase text-slate-500">Ability</div>
            {abilities.map((ab) => (
              <Button
                key={ab.abilityName}
                size="sm"
                variant="secondary"
                onClick={() => {
                  onUseAbility(ab.pokemonUid, ab.abilityName);
                  onClose();
                }}
              >
                {ab.abilityName}
              </Button>
            ))}
          </div>
        )}

        {isActive && attacks.length > 0 && (
          <div className="flex flex-col gap-1">
            <div className="text-[10px] uppercase text-slate-500">Attacks</div>
            {attacks.map((atk) => {
              const ok = canAttack(game, atk.index);
              const preview = attackPreview(game, atk.index);
              return (
                <Button
                  key={atk.index}
                  size="sm"
                  variant="outline"
                  disabled={!ok}
                  onClick={() => {
                    onAttack(atk.index);
                    onClose();
                  }}
                  className="h-auto flex-col items-start gap-0.5 py-1"
                >
                  <span className="flex w-full items-center justify-between">
                    <span className="flex items-center gap-1">
                      <EnergyPips types={def.attacks[atk.index].cost} size="sm" />
                      {atk.name}
                    </span>
                    {preview && preview.final > 0 && (
                      <span
                        className={cn(
                          "font-bold tabular-nums",
                          preview.increased
                            ? "text-emerald-400"
                            : preview.decreased
                              ? "text-rose-400"
                              : "text-amber-300",
                        )}
                      >
                        {preview.final}
                      </span>
                    )}
                  </span>
                </Button>
              );
            })}
          </div>
        )}

        {isActive && canRetreat(game) && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              onStartRetreat();
              onClose();
            }}
          >
            Retreat
          </Button>
        )}

        {abilities.length === 0 && attacks.length === 0 && (
          <span className="text-[11px] text-slate-500">No actions available.</span>
        )}
      </div>
    </>
  );
}
