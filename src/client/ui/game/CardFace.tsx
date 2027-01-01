"use client";
/** One card: official Indonesian art, a coloured tile with its name when there's no art, or the card back. */
import { Pic } from "@/client/ui/Pic";
import { useState, type CSSProperties } from "react";
import { card } from "@/engine/catalog";
import { isLoaded, markDown } from "../preload";
import { artOf, BIG_SIZES, SMALL_SIZES, tileColor, tileIcon, tileName } from "./card-art";

export function CardFace({ cardKey, width, big, sizes, className = "", style }: {
  /** null = face down. */
  cardKey: string | null;
  /** CSS width, e.g. "var(--bench-w)" or 96. Height follows the 63:88 card ratio. */
  width: number | string;
  big?: boolean;
  /** next/image `sizes` override (defaults suit board-sized cards). */
  sizes?: string;
  className?: string;
  style?: CSSProperties;
}) {
  const box: CSSProperties = { width, aspectRatio: "63 / 88", ...style };
  if (!cardKey) return <div className={`card-back shrink-0 rounded-[6%] ${className}`} style={box} aria-label="Kartu tertutup" />;
  return <Face cardKey={cardKey} box={box} big={big} sizes={sizes} className={className} />;
}

function Face({ cardKey, box, big, sizes, className }: { cardKey: string; box: CSSProperties; big?: boolean; sizes?: string; className: string }) {
  // Images that didn't load (their site is down): `artOf` then gives the English one, or there's the tile.
  const [, setFailed] = useState("");
  const fail = (src: string) => { markDown(src); setFailed(src); };
  // Until its art is there a card is its tile, never an empty hole. (Gone after: art with clear corners would show it.)
  const [drawn, setDrawn] = useState<string[]>([]);
  const d = card(cardKey);
  const small = artOf(cardKey), full = artOf(cardKey, big);
  const large = full !== small ? full : null;
  const bigSizes = sizes ?? BIG_SIZES;
  const warm = { small: !!small && isLoaded(small, SMALL_SIZES), large: !!large && isLoaded(large, bigSizes) };
  const draw = (src: string) => setDrawn((x) => (x.includes(src) ? x : [...x, src]));
  const there = warm.small || warm.large || drawn.some((x) => x === small || x === large);
  const tile = (
    <div className={`@container overflow-hidden rounded-[6%] shadow-[inset_0_0_0_1px_rgba(0,0,0,.35)] ${small || large ? "absolute inset-0" : `relative shrink-0 ${className}`}`} aria-hidden={small || large ? true : undefined}
      style={{ ...(small || large ? {} : box), background: tileColor(cardKey) }}>
      {/* Sized by the card, so the name fits from a log thumbnail to the full view. */}
      <span className="block p-[7cqw] text-[13cqw] leading-[1.15] font-bold break-words text-slate-950">{tileName(cardKey)}</span>
      {tileIcon(cardKey) && <Pic src={tileIcon(cardKey)!} alt="" width={64} height={64} draggable={false} className="absolute top-[58%] left-1/2 w-[46cqw] -translate-1/2" />}
    </div>
  );
  if (!small && !large) return tile;
  // The small art is always drawn first and the big one (Active, zoom) on top of it. A Pokémon moving
  // between Bench and Active then never shows an empty card while the other size loads: the size it had
  // is already cached and stays visible underneath. What's already loaded is decoded with the frame it appears
  // in ("sync"), or a card changing places would blink.
  return (
    <div className={`relative shrink-0 overflow-hidden rounded-[5%] ${className}`} style={box}>
      {!there && tile}
      {small && <Pic src={small} alt={large ? "" : d.nameId} fill sizes={SMALL_SIZES} loading="eager" decoding={warm.small ? "sync" : "async"} draggable={false} onLoad={() => draw(small)} onError={() => fail(small)} className="pointer-events-none object-cover select-none" />}
      {large && <Pic src={large} alt={d.nameId} fill sizes={bigSizes} loading="eager" decoding={warm.large ? "sync" : "async"} draggable={false} onLoad={() => draw(large)} onError={() => fail(large)} className="pointer-events-none object-cover select-none" />}
    </div>
  );
}
