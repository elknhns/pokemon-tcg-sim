"use client";
/** One card: official Indonesian art, a coloured tile with its name when there's no art, or the card back. */
import Image from "next/image";
import { useState, type CSSProperties } from "react";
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
  return <Face cardKey={cardKey} box={box} big={big} sizes={sizes} className={className} />;
}

function Face({ cardKey, box, big, sizes, className }: { cardKey: string; box: CSSProperties; big?: boolean; sizes?: string; className: string }) {
  // Images that didn't load (their site is down): without them there's the tile. Another card tries its own.
  const [bad, setBad] = useState<string[]>([]);
  const fail = (src: string) => setBad((b) => (b.includes(src) ? b : [...b, src]));
  const ok = (src: string | null) => (src && !bad.includes(src) ? src : null);
  const d = card(cardKey);
  const small = ok(cardArt(cardKey)), full = ok(cardArt(cardKey, big));
  const large = full !== small ? full : null;
  if (small || large) {
    // The small art is always drawn first and the big one (Active, zoom) on top of it. A Pokémon moving
    // between Bench and Active then never shows an empty card while the other size loads: the size it had
    // is already cached and stays visible underneath.
    return (
      <div className={`relative shrink-0 overflow-hidden rounded-[5%] ${className}`} style={box}>
        {small && <Image src={small} alt={large ? "" : d.nameId} fill sizes="140px" loading="eager" draggable={false} onError={() => fail(small)} className="pointer-events-none object-cover select-none" />}
        {large && <Image src={large} alt={d.nameId} fill sizes={sizes ?? "320px"} loading="eager" draggable={false} onError={() => fail(large)} className="pointer-events-none object-cover select-none" />}
      </div>
    );
  }
  const color = isPokemon(d) ? TYPE_COLOR[d.types[0]] : d.category === "Energy" ? TYPE_COLOR[d.provides ?? "Colorless"] : "#DCE3F2";
  return (
    <div className={`@container shrink-0 overflow-hidden rounded-[6%] shadow-[inset_0_0_0_1px_rgba(0,0,0,.35)] ${className}`} style={{ ...box, background: color }}>
      {/* Sized by the card, so the name fits from a log thumbnail to the full view. */}
      <span className="block p-[7cqw] text-[13cqw] leading-[1.15] font-bold break-words text-slate-950">{d.nameId}</span>
    </div>
  );
}
