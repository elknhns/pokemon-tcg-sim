"use client";
/** The card pack (~1.2 MB, its own chunk), loaded once for the deck pages. */
import { useEffect, useState } from "react";
import { packIndex, type CardPack, type PackCard } from "@/engine/platform/cardpack";

export interface Pack { pack: CardPack; index: Map<string, PackCard> }
let loaded: Pack | null = null;
let loading: Promise<Pack> | null = null;
const load = () => (loading ??= import("@/data/generated/cardpack.json").then((m) => {
  const pack = m.default as unknown as CardPack;
  return (loaded = { pack, index: packIndex(pack) });
}));

export function usePack(): Pack | null {
  const [p, setP] = useState<Pack | null>(null);
  useEffect(() => {
    let live = true;
    void Promise.resolve(loaded ?? load()).then((x) => live && setP(x));
    return () => { live = false; };
  }, []);
  return p;
}
