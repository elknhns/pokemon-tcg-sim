"use client";

import type { EnergyType } from "@/engine/types";
import { ENERGY_THEME, groupEnergy } from "@/lib/game-ui";
import { cn } from "@/lib/utils";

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
        {theme.letter}
      </span>
      {count && count > 1 && (
        <span className="absolute -bottom-1 -right-1 rounded-full bg-black/80 px-0.5 text-[7px] font-bold text-white">
          {count}
        </span>
      )}
    </span>
  );
}

/**
 * Renders attached/required energy as colored letter-circles. With 5+ energy it
 * groups by type (one circle per type with a ×count badge) to stay compact.
 */
export function EnergyPips({
  types,
  size = "xs",
}: {
  types: EnergyType[];
  size?: "xs" | "sm";
}) {
  if (types.length === 0) return null;
  if (types.length >= 5) {
    return (
      <span className="flex flex-wrap gap-1">
        {groupEnergy(types).map(([type, count]) => (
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
