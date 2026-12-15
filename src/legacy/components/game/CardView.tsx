"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import type { CardDef } from "@/legacy/engine/types";
import { useUiStore } from "@/legacy/store/uiStore";

/** How long the pointer must rest on a card before its detail appears. */
const HOVER_DELAY_MS = 700;

interface CardViewProps {
  card: CardDef;
  /** Render the card back instead of its face. */
  faceDown?: boolean;
  size?: "sm" | "md" | "lg";
  selected?: boolean;
  highlighted?: boolean;
  className?: string;
  onClick?: () => void;
}

const SIZES = {
  sm: "w-14 h-20",
  md: "w-20 h-28",
  lg: "w-28 h-40",
} as const;

/** A single playing card. Uses the pokemontcg.io CDN image with a text fallback. */
export function CardView({
  card,
  faceDown,
  size = "md",
  selected,
  highlighted,
  className,
  onClick,
}: CardViewProps) {
  const interactive = !!onClick;
  const setHovered = useUiStore((s) => s.setHovered);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearHoverTimer = () => {
    if (hoverTimer.current) {
      clearTimeout(hoverTimer.current);
      hoverTimer.current = null;
    }
  };

  // Show the detail only once the pointer has settled on the card for a beat;
  // any movement restarts the timer.
  const scheduleHover = (x: number, y: number) => {
    if (faceDown) return;
    clearHoverTimer();
    hoverTimer.current = setTimeout(() => setHovered(card, { x, y }), HOVER_DELAY_MS);
  };

  const leaveHover = () => {
    clearHoverTimer();
    setHovered(null);
  };

  useEffect(() => clearHoverTimer, []);

  return (
    <div
      role={interactive ? "button" : undefined}
      tabIndex={interactive ? 0 : undefined}
      onClick={onClick}
      onMouseEnter={faceDown ? undefined : (e) => scheduleHover(e.clientX, e.clientY)}
      onMouseMove={faceDown ? undefined : (e) => scheduleHover(e.clientX, e.clientY)}
      onMouseLeave={faceDown ? undefined : leaveHover}
      onKeyDown={
        interactive
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onClick?.();
              }
            }
          : undefined
      }
      title={faceDown ? "Card" : card.name}
      className={cn(
        "relative shrink-0 overflow-hidden rounded-md border bg-slate-800 shadow transition",
        SIZES[size],
        interactive && "cursor-pointer hover:-translate-y-1 hover:shadow-lg focus:outline-none focus:ring-2 focus:ring-amber-400",
        selected && "ring-2 ring-amber-400 -translate-y-1",
        highlighted && "ring-2 ring-emerald-400",
        className,
      )}
    >
      {faceDown ? (
        <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-blue-900 to-indigo-950">
          <span className="text-2xl">⚡</span>
        </div>
      ) : (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={card.images.small}
            alt={card.name}
            loading="lazy"
            className="h-full w-full object-cover"
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).style.display = "none";
            }}
          />
          {/* Fallback name shown behind the image (visible if the image fails). */}
          <span className="pointer-events-none absolute inset-x-0 bottom-0 -z-0 truncate bg-black/60 px-1 text-[8px] text-white">
            {card.name}
          </span>
        </>
      )}
    </div>
  );
}
