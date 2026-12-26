/**
 * How many cards a hand shows while cards are still flying to or from it. The view already has the final
 * count when an update arrives; the board only shows a card in a hand once it lands there, and keeps one
 * that's going back into the deck until it takes off. The flights (flights.ts) report both here.
 */
import { useSyncExternalStore } from "react";
import type { PlayerId } from "@/engine";

/** Per player: cards still to leave, less cards still to arrive. */
const waiting: [number, number] = [0, 0];
const subs = new Set<() => void>();

function add(p: PlayerId, n: number) {
  waiting[p] += n;
  subs.forEach((f) => f());
}

/** A card in flight to (`into`) or from a hand: counted as such until the returned function is called. */
export function awaitCard(p: PlayerId, into: boolean): () => void {
  const n = into ? -1 : 1;
  let open = true;
  add(p, n);
  return () => {
    if (!open) return;
    open = false;
    add(p, -n);
  };
}

const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

/** The count to show for player `p`'s hand, `final` being the one in the view. */
export function useHandCount(p: PlayerId, final: number): number {
  const n = useSyncExternalStore(subscribe, () => waiting[p], () => 0);
  return Math.max(0, final + n);
}
