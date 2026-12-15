/**
 * Ephemeral UI state (Zustand). This holds only view-layer interaction state —
 * which hand card is selected, what target the player is choosing. The
 * authoritative game state lives in the XState actor; this never duplicates it.
 */

"use client";

import { create } from "zustand";
import type { CardDef } from "@/legacy/engine/types";

export type InteractionMode =
  | "idle"
  | "attaching" // an Energy is selected; pick a Pokémon to attach to
  | "evolving" // an evolution card is selected; pick a Pokémon to evolve
  | "retreating"; // picking a Benched Pokémon to switch in

interface UiState {
  selectedHandUid: string | null;
  mode: InteractionMode;
  /** Card currently hovered anywhere on the board, shown in the floating detail. */
  hoveredCard: CardDef | null;
  /** Pointer position (viewport coords) where the hover began. */
  hoverPos: { x: number; y: number } | null;
  /** Selects an Energy/evolution card from hand and enters the matching mode. */
  selectCard: (uid: string, mode: Exclude<InteractionMode, "idle" | "retreating">) => void;
  startRetreat: () => void;
  setHovered: (card: CardDef | null, pos?: { x: number; y: number }) => void;
  reset: () => void;
}

export const useUiStore = create<UiState>((set) => ({
  selectedHandUid: null,
  mode: "idle",
  hoveredCard: null,
  hoverPos: null,
  selectCard: (uid, mode) =>
    set((s) =>
      s.selectedHandUid === uid && s.mode === mode
        ? { selectedHandUid: null, mode: "idle" } // toggle off
        : { selectedHandUid: uid, mode },
    ),
  startRetreat: () => set({ mode: "retreating", selectedHandUid: null }),
  setHovered: (card, pos) => set({ hoveredCard: card, hoverPos: pos ?? null }),
  reset: () => set({ selectedHandUid: null, mode: "idle" }),
}));
