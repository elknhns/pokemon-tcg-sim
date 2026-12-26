"use client";
import type { PlayerId } from "@/engine";
import { useHandCount } from "./hand-count";

/** The number over a hand: it follows the cards as they land and leave. */
export function HandCount({ p, n }: { p: PlayerId; n: number }) {
  return useHandCount(p, n);
}
