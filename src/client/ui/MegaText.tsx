/**
 * Big lettering in the style of the band on a Mega's card ("Wujud Evolusi Mega dari …"): white, slanted, with a thick
 * outline running from magenta to green. `foe`: the other side's, in blues. `ability`: red, as the label on the cards. `lost`: steel. An SVG, as CSS can't put a gradient on an outline.
 */
import { useId } from "react";

const TONES = {
  mega: { fill: "#fff", line: ["#D6127C", "#7A4FB0", "#0A8FD6", "#0FA67A", "#8CBF26"] },
  foe: { fill: "#fff", line: ["#1D3F8F", "#2C6FC9", "#1D3F8F"] },
  ability: { fill: "#fff", line: ["#7A0A20", "#B00F30", "#7A0A20"] },
  lost: { fill: "#D5DCEB", line: ["#39445F", "#5C6A8B", "#39445F"] },
};
export type Tone = keyof typeof TONES;

/** The band the lettering lies on, edge to edge. */
export const BAND: Record<Tone, string> = { mega: "mega-band", foe: "mega-band mega-band-foe", ability: "mega-band mega-band-ability", lost: "mega-band mega-band-lost" };

/** A long name (some attacks run past 30 letters) breaks near its middle, so it stays readable on a phone. */
function linesOf(text: string): string[] {
  if (text.length <= 24) return [text];
  const mid = text.length / 2;
  const cuts = [...text].flatMap((c, i) => (c === " " ? [i] : []));
  if (!cuts.length) return [text];
  const cut = cuts.reduce((a, b) => (Math.abs(b - mid) < Math.abs(a - mid) ? b : a));
  return [text.slice(0, cut), text.slice(cut + 1)];
}

/** `size`: a line's height as a CSS length; the whole shrinks to `max` when the text is long. */
export function MegaText({ text, tone = "mega", size, max = "92vw" }: { text: string; tone?: Tone; size: string; max?: string }) {
  const id = useId();
  const { fill, line } = TONES[tone];
  const lines = linesOf(text);
  // The face is condensed: about half an em a letter. The text is centred, so a loose guess only leaves some air.
  const w = Math.max(...lines.map((l) => l.length)) * 46 + 40;
  return (
    <svg viewBox={`0 0 ${w} ${104 + (lines.length - 1) * 92}`} className="block h-auto overflow-visible select-none" style={{ width: `min(${max}, calc(${size} * ${w / 100}))` }} role="img" aria-label={text}>
      <defs>
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="10" y1="0" x2={w - 10} y2="0">
          {line.map((c, i) => <stop key={i} offset={i / (line.length - 1)} stopColor={c} />)}
        </linearGradient>
      </defs>
      {lines.map((l, i) => (
        <text key={i} x={w / 2} y={84 + i * 92} textAnchor="middle" fontSize="100" fill={fill} stroke={`url(#${id})`} strokeWidth="15" strokeLinejoin="round" paintOrder="stroke"
          style={{ fontFamily: "var(--font-verdict), sans-serif", fontWeight: 800, fontStyle: "italic" }}>{l}</text>
      ))}
    </svg>
  );
}

/** The slanted tab over a called name. */
const TAB = { attack: "bg-[#0B1020]", ability: "bg-[#0B1020]", tool: "bg-[#6D3FC0]" };

/**
 * What a card does, called out: the name on its band across the board, and who does what on a tab over it.
 * Yours in the Mega's colours, theirs in blue, as the turn banner; an Ability is red whoever uses it, as its label on the cards. It takes the width it's given; the band runs past it.
 */
export function MegaCall({ text, tab, kind, mine }: { text: string; tab: string; kind: keyof typeof TAB; mine: boolean }) {
  const tone = kind === "ability" ? "ability" : mine ? "mega" : "foe";
  return (
    <div className="relative flex -rotate-2 flex-col items-center">
      <span aria-hidden className={`absolute top-1/2 left-1/2 h-[calc(100%-14px)] w-[200vmax] -translate-x-1/2 -translate-y-1/2 ${BAND[tone]}`} />
      <span className={`absolute bottom-[calc(100%-9px)] z-[1] -skew-x-12 rounded-[5px] px-3 py-1 text-[13px] font-bold whitespace-nowrap text-white shadow-[0_3px_10px_rgba(0,0,0,.5)] ${TAB[kind]}`}>
        <span className="block skew-x-12">{tab}</span>
      </span>
      <span className="relative px-3 py-1.5"><MegaText text={text} tone={tone} size="clamp(46px, 6vw, 68px)" max="min(86vw, calc(100vw - var(--side) - 3.5rem))" /></span>
    </div>
  );
}
