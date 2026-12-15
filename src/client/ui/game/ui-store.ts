/**
 * Local, never-sent UI state for the board: what's selected, what's being
 * dragged, and the retreat flow. Game state itself only comes from the server.
 */
import { create } from "zustand";

interface UiState {
  /** Hand card picked by tap (tap-to-play fallback for drag & drop). */
  handPick: string | null;
  /** Hand card currently being dragged. */
  dragging: string | null;
  /** Pokémon whose detail / attack panel is open. */
  detail: string | null;
  /** Retreat in progress: Energy chosen so far; the next bench tap finishes it. */
  retreat: { energy: string[] } | null;
  logOpen: boolean;
  set: (p: Partial<Omit<UiState, "set" | "reset">>) => void;
  reset: () => void;
}

const empty = { handPick: null, dragging: null, detail: null, retreat: null };

export const useUi = create<UiState>((set) => ({
  ...empty,
  logOpen: false,
  set: (p) => set(p),
  reset: () => set(empty),
}));

// Dev-only handle for inspecting board UI state from the console.
if (process.env.NODE_ENV === "development" && typeof window !== "undefined") (window as unknown as { __tcgUi: typeof useUi }).__tcgUi = useUi;
