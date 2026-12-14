"use client";

import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { Ban } from "lucide-react";
import { cn } from "@/lib/utils";
import type { InPlayPokemon } from "@/legacy/engine/types";
import { maxHp, pokemonDef, remainingHp } from "@/legacy/engine/helpers";
import { CardView } from "./CardView";
import { AttachedEnergyPips } from "./EnergyPips";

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

  // Floating "-NN" + red flash whenever this Pokémon takes new damage.
  const [hit, setHit] = useState<{ delta: number; id: number } | null>(null);
  const prevDamage = useRef(pokemon.damage);
  const hitKey = useRef(0);
  useEffect(() => {
    if (pokemon.damage > prevDamage.current) {
      setHit({ delta: pokemon.damage - prevDamage.current, id: ++hitKey.current });
    }
    prevDamage.current = pokemon.damage;
  }, [pokemon.damage]);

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
        {hit && (
          <>
            <motion.div
              key={`flash-${hit.id}`}
              initial={{ opacity: 0.55 }}
              animate={{ opacity: 0 }}
              transition={{ duration: 0.45 }}
              className="pointer-events-none absolute inset-0 z-10 rounded-md bg-red-500"
            />
            <motion.span
              key={hit.id}
              initial={{ opacity: 0, y: 4, scale: 0.6 }}
              animate={{ opacity: [0, 1, 1, 0], y: [4, -10, -24, -34], scale: [0.6, 1.15, 1, 1] }}
              transition={{ duration: 1, times: [0, 0.2, 0.7, 1] }}
              onAnimationComplete={() => setHit(null)}
              className="pointer-events-none absolute left-1/2 top-1 z-20 -translate-x-1/2 text-lg font-extrabold text-red-400 drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]"
            >
              -{hit.delta}
            </motion.span>
          </>
        )}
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
            title="Can't attack next turn"
            className="absolute right-0 top-0 flex items-center gap-0.5 rounded bg-rose-700 px-1 py-0.5 text-[7px] font-bold uppercase text-white"
          >
            <Ban className="h-2.5 w-2.5" strokeWidth={3} />
            ATK
          </span>
        )}
        {/* Attached energy as colored circles, bottom-left (animated) */}
        <div className="absolute bottom-0.5 left-0.5">
          <AttachedEnergyPips energy={pokemon.attachedEnergy} />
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
