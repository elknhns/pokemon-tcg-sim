/** Mega Arena's mark: the Mega Evolution helix, in the colours of a Mega Stone (shape and colours: mega-paths.ts). */
import { useId } from "react";
import { MARK_BARS, MARK_OUTLINE, MARK_STOPS } from "./mega-paths";

export function MegaMark({ size = 30, className }: { size?: number; className?: string }) {
  const id = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden className={className}>
      <defs>
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="8" y1="8" x2="56" y2="56">
          {MARK_STOPS.map(([at, colour]) => <stop key={at} offset={at} stopColor={colour} />)}
        </linearGradient>
      </defs>
      <g fill="none" stroke={`url(#${id})`} strokeLinejoin="round">
        <path d={MARK_BARS} strokeWidth="6" />
        <path d={MARK_OUTLINE} strokeWidth="10.5" />
      </g>
    </svg>
  );
}
