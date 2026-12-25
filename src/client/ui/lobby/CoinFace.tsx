/**
 * The coin (plan §6.3 rev. 3): one component, driven by each deck's
 * `DECKLISTS[].coin` config. The front is the deck's official key visual,
 * cropped around `focus` and zoomed; the back is always a black Poké Ball coin.
 *
 * The art is a CSS background, not an <img>: preflight's `img{max-width:100%}`
 * would squash the oversized image we crop from.
 */
import type { CSSProperties } from "react";
import type { CoinConfig } from "@/data/decklists";

export function CoinFace({ coin, size, label, style }: { coin: CoinConfig; size: number; label?: string; style?: CSSProperties }) {
  const W = size * coin.focus.zoom, H = W * (coin.ratio ?? 1);
  const drop = Math.max(3, Math.round(size / 28));
  return (
    <div role="img" aria-label={label} className="relative shrink-0 overflow-hidden rounded-full"
      style={{
        width: size, height: size,
        background: `radial-gradient(circle at 35% 30%, ${coin.colors[0]}, ${coin.colors[1]} 75%)`,
        boxShadow: `0 ${drop}px 0 ${coin.rim}, 0 ${drop * 3}px ${drop * 6}px rgb(0 0 0 / .45)`,
        ...style,
      }}>
      <div className="absolute inset-0" style={{
        backgroundImage: `url(${coin.art})`, backgroundRepeat: "no-repeat",
        backgroundSize: `${W}px ${H}px`,
        backgroundPosition: `${size / 2 - coin.focus.x * W}px ${size / 2 - coin.focus.y * H}px`,
        filter: "drop-shadow(0 2px 0 rgb(0 0 0 / .25))",
        clipPath: "circle()", // Safari doesn't cut a filtered child to its parent's round corners
      }} />
      <Rim size={size} color={`${coin.rim}55`} />
    </div>
  );
}

export function CoinBack({ size, style }: { size: number; style?: CSSProperties }) {
  const drop = Math.max(3, Math.round(size / 28));
  return (
    <div role="img" aria-label="Sisi belakang koin" className="relative flex shrink-0 items-center justify-center rounded-full"
      style={{ width: size, height: size, background: "radial-gradient(circle at 35% 30%, #26262C, #0A0A0C 70%)", boxShadow: `0 ${drop}px 0 #000, 0 ${drop * 3}px ${drop * 6}px rgb(0 0 0 / .45)`, ...style }}>
      <svg width={size * 0.62} height={size * 0.62} viewBox="0 0 40 40" aria-hidden>
        <circle cx="20" cy="20" r="17" fill="none" stroke="#3A3A42" strokeWidth="3" />
        <path d="M3 20h12M25 20h12" stroke="#3A3A42" strokeWidth="3" />
        <circle cx="20" cy="20" r="5" fill="#0A0A0C" stroke="#3A3A42" strokeWidth="3" />
      </svg>
      <Rim size={size} color="#2A2A3088" />
    </div>
  );
}

const Rim = ({ size, color }: { size: number; color: string }) => (
  <div className="pointer-events-none absolute inset-0 rounded-full"
    style={{ boxShadow: `inset 0 0 0 ${Math.max(2, size / 28)}px rgb(255 255 255 / .55), inset 0 0 0 ${Math.max(4, size / 14)}px ${color}` }} />
);
