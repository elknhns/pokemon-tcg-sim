"use client";

import { AnimatePresence, motion } from "motion/react";
import {
  Cog,
  Droplet,
  Eye,
  Flame,
  Hand,
  Leaf,
  Moon,
  Sparkle,
  Zap,
} from "lucide-react";
import type { CardInstance, EnergyType } from "@/legacy/engine/types";
import { energyProvided } from "@/legacy/engine/helpers";
import { ENERGY_THEME } from "@/legacy/lib/game-ui";
import { cn } from "@/lib/utils";

type IconComp = React.ComponentType<{ className?: string; strokeWidth?: number }>;

/** SVG glyphs mirroring the energy-type symbols on the cards. */
const TYPE_ICON: Partial<Record<EnergyType, IconComp>> = {
  Grass: Leaf,
  Fire: Flame,
  Water: Droplet,
  Lightning: Zap,
  Psychic: Eye,
  Fighting: Hand,
  Darkness: Moon,
  Metal: Cog,
  Colorless: Sparkle,
};

function group(types: EnergyType[]): [EnergyType, number][] {
  const counts = new Map<EnergyType, number>();
  for (const t of types) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts.entries()];
}

function PipBody({ type }: { type: EnergyType }) {
  const Icon = TYPE_ICON[type];
  return Icon ? <Icon className="h-2.5 w-2.5" strokeWidth={2.75} /> : <span>{ENERGY_THEME[type].letter}</span>;
}

function Pip({ type, count, size }: { type: EnergyType; count?: number; size: "xs" | "sm" }) {
  const theme = ENERGY_THEME[type];
  const dim = size === "xs" ? "h-3.5 w-3.5 text-[8px]" : "h-4 w-4 text-[9px]";
  return (
    <span className="relative inline-flex">
      <span
        className={cn(
          "inline-flex items-center justify-center rounded-full font-bold ring-1 ring-black/30",
          theme.color,
          theme.text,
          dim,
        )}
        title={type}
      >
        <PipBody type={type} />
      </span>
      {count && count > 1 && (
        <span className="absolute -bottom-1 -right-1 rounded-full bg-black/80 px-0.5 text-[7px] font-bold text-white">
          {count}
        </span>
      )}
    </span>
  );
}

/** Static energy display (attack costs, etc.). Groups by type at 5+. */
export function EnergyPips({ types, size = "xs" }: { types: EnergyType[]; size?: "xs" | "sm" }) {
  if (types.length === 0) return null;
  if (types.length >= 5) {
    return (
      <span className="flex flex-wrap gap-1">
        {group(types).map(([type, count]) => (
          <Pip key={type} type={type} count={count} size={size} />
        ))}
      </span>
    );
  }
  return (
    <span className="flex flex-wrap gap-0.5">
      {types.map((type, i) => (
        <Pip key={i} type={type} size={size} />
      ))}
    </span>
  );
}

/**
 * Animated attached-energy display: each pip morphs in from a card shape on
 * attach and morphs back out toward the discard on removal. Falls back to the
 * grouped static view at 5+ energy.
 */
export function AttachedEnergyPips({ energy }: { energy: CardInstance[] }) {
  const flat = energy.flatMap((e) => energyProvided(e).map((type, j) => ({ key: `${e.uid}-${j}`, type })));
  if (flat.length === 0) return null;
  if (flat.length >= 5) {
    return <EnergyPips types={flat.map((f) => f.type)} />;
  }
  return (
    <span className="flex gap-0.5">
      <AnimatePresence>
        {flat.map(({ key, type }) => {
          const theme = ENERGY_THEME[type];
          return (
            <motion.span
              key={key}
              initial={{ scale: 1.9, borderRadius: "3px", opacity: 0 }}
              animate={{ scale: 1, borderRadius: "9999px", opacity: 1 }}
              exit={{ scale: 1.9, borderRadius: "3px", opacity: 0, x: 14, y: 28 }}
              transition={{ type: "spring", stiffness: 380, damping: 22 }}
              title={type}
              className={cn(
                "inline-flex h-3.5 w-3.5 items-center justify-center text-[8px] font-bold ring-1 ring-black/30",
                theme.color,
                theme.text,
              )}
            >
              <PipBody type={type} />
            </motion.span>
          );
        })}
      </AnimatePresence>
    </span>
  );
}
