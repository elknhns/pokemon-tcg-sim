"use client";
/** One card: official Indonesian art, a coloured tile when there's no art, or the card back. */
import Image from "next/image";
import type { CSSProperties } from "react";
import { card, isPokemon } from "@/engine/catalog";
import { cardArt, TYPE_COLOR } from "./model";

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
  const d = card(cardKey);
  const art = cardArt(cardKey, big);
  const small = cardArt(cardKey);
  if (art) {
    // The small art is always drawn first and the big one (Active, zoom) on top of it. A Pokémon moving
    // between Bench and Active then never shows an empty card while the other size loads: the size it had
    // is already cached and stays visible underneath.
    return (
      <div className={`relative shrink-0 overflow-hidden rounded-[5%] ${className}`} style={box}>
        {small && <Image src={small} alt={art === small ? d.nameId : ""} fill sizes="140px" loading="eager" draggable={false} className="pointer-events-none object-cover select-none" />}
        {art !== small && <Image src={art} alt={d.nameId} fill sizes={sizes ?? "320px"} loading="eager" draggable={false} className="pointer-events-none object-cover select-none" />}
      </div>
    );
  }
  const color = isPokemon(d) ? TYPE_COLOR[d.types[0]] : d.category === "Energy" ? TYPE_COLOR[d.provides ?? "Colorless"] : "#DCE3F2";
  return (
    <div className={`flex shrink-0 items-end rounded-[6%] p-1.5 text-[11px] leading-tight font-bold text-slate-950 ${className}`}
      style={{ ...box, background: color }}>
      {d.nameId}
    </div>
  );
}
