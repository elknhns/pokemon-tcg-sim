"use client";

import { cn } from "@/lib/utils";
import type { InPlayPokemon } from "@/engine/types";
import {
  attachedEnergyTypes,
  maxHp,
  pokemonDef,
  remainingHp,
} from "@/engine/helpers";
import { CardView } from "./CardView";
import { EnergyPips } from "./EnergyPips";

interface PokemonInPlayProps {
  pokemon: InPlayPokemon;
  size?: "sm" | "md" | "lg";
  targetable?: boolean;
  /** Has a move/ability available — highlighted to invite a click. */
  actionable?: boolean;
  selected?: boolean;
  onClick?: () => void;
}

export function PokemonInPlay({
  pokemon,
  size = "md",
  targetable,
  actionable,
  selected,
  onClick,
}: PokemonInPlayProps) {
  const def = pokemonDef(pokemon);
  const hp = remainingHp(pokemon);
  const max = maxHp(pokemon);
  const hpPct = Math.max(0, Math.round((hp / max) * 100));
  const energies = attachedEnergyTypes(pokemon);

  return (
    <div className="flex flex-col items-center gap-1">
      <div className={cn("relative rounded-md", actionable && "ring-2 ring-cyan-400")}>
        <CardView
          card={def}
          size={size}
          highlighted={targetable}
          selected={selected}
          onClick={onClick}
        />
        {/* Damage counter */}
        {pokemon.damage > 0 && (
          <span className="absolute -right-1 -top-1 rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white shadow">
            {pokemon.damage}
          </span>
        )}
        {/* Special conditions */}
        {pokemon.conditions.length > 0 && (
          <div className="absolute -left-1 -top-1 flex flex-col gap-0.5">
            {pokemon.conditions.map((c) => (
              <span
                key={c}
                title={c}
                className="rounded bg-fuchsia-700 px-1 text-[8px] font-bold uppercase text-white"
              >
                {c.slice(0, 3)}
              </span>
            ))}
          </div>
        )}
        {/* Can't-attack status (e.g. after Photon Blaster) */}
        {pokemon.cannotAttackUntilTurnAfter !== null && (
          <span
            title="Can't attack this turn"
            className="absolute right-0 top-0 rounded bg-rose-700 px-1 text-[7px] font-bold uppercase text-white"
          >
            No ATK
          </span>
        )}
        {/* Attached energy as colored circles, bottom-left */}
        <div className="absolute bottom-0.5 left-0.5">
          <EnergyPips types={energies} />
        </div>
      </div>

      {/* HP bar */}
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-700">
        <div
          className={cn(
            "h-full transition-all",
            hpPct > 50 ? "bg-emerald-500" : hpPct > 20 ? "bg-amber-500" : "bg-red-500",
          )}
          style={{ width: `${hpPct}%` }}
        />
      </div>
      <div className="text-[9px] text-slate-300">
        {hp}/{max}
      </div>
    </div>
  );
}
