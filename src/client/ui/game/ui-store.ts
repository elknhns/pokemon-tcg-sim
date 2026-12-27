/**
 * Local, never-sent UI state for the board: what's selected, what's being
 * dragged, and the retreat flow. Game state itself only comes from the server.
 */
import { create } from "zustand";

/** Where a zoomed card came from (its on-screen box), so the zoom grows out of it. */
export interface Rect { x: number; y: number; w: number; h: number }
export const rectOf = (el: Element): Rect => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; };

/** The card shown big: a hand card (with its plays), a Pokémon in play (with its panel), any other visible card, or (`key`) one named in the log, wherever it is now. */
export type Zoom = { kind: "hand" | "card"; uid: string; from?: Rect } | { kind: "mon"; id: string; from?: Rect } | { kind: "key"; key: string; from?: Rect };

interface UiState {
  /** Hand card picked by tap (tap-to-play fallback for drag & drop). */
  handPick: string | null;
  /** Hand card currently being dragged. */
  dragging: string | null;
  /**
   * Retreat in progress: Energy chosen so far. Without `to` the next bench tap
   * finishes it; with `to` (the Active was dragged onto that Bench slot)
   * paying the Energy does.
   */
  retreat: { energy: string[]; to?: number } | null;
  /** Your Active Pokémon being dragged onto the Bench to retreat. */
  draggingMon: string | null;
  zoom: Zoom | null;
  logOpen: boolean;
  set: (p: Partial<Omit<UiState, "set" | "reset">>) => void;
  /** Drop transient picks; the zoom is kept (closed by the board if its card is gone). */
  reset: () => void;
}

const empty = { handPick: null, dragging: null, retreat: null, draggingMon: null };

export const useUi = create<UiState>((set) => ({
  ...empty,
  zoom: null,
  logOpen: false,
  set: (p) => set(p),
  reset: () => set(empty),
}));

// Dev-only handle for inspecting board UI state from the console.
if (process.env.NODE_ENV === "development" && typeof window !== "undefined") (window as unknown as { __tcgUi: typeof useUi }).__tcgUi = useUi;
