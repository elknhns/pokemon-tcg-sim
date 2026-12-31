/**
 * Fire around a Mega's card, drawn on a canvas. From the elknhns portfolio (src/lib/card-fire.ts), where the
 * hand of Megas burns the same way; the colours are each Mega's own (mega-aura.ts). Dying down is this game's own.
 */
import { noise, type Aura } from "./mega-aura";

const paler = (color: string, k: number) =>
  `rgb(${[1, 3, 5].map((i) => {
    const c = parseInt(color.slice(i, i + 2), 16);
    return Math.round(c + (255 - c) * k);
  })})`;

const TAU = Math.PI * 2;

/** The outline of a card of width 1, open at the bottom: up its left side, over the top and down its right side. */
function edge(g: CanvasRenderingContext2D, height: number) {
  const corner = 0.045;
  g.beginPath();
  g.moveTo(0, height);
  g.arcTo(0, 0, corner, 0, corner);
  g.arcTo(1, 0, 1, corner, corner);
  g.lineTo(1, height);
}

/** One tongue of fire: rooted at (x, y) on the edge, and always ending in a sharp tip. `out` is -1 on the left side, 0 on top, 1 on the right. */
function tongue(g: CanvasRenderingContext2D, x: number, y: number, out: number, wide: number, long: number, lean: number) {
  g.beginPath();
  if (out === 0) {
    const tip = x + lean * long;
    g.moveTo(x - wide / 2, y);
    g.bezierCurveTo(x - wide * 0.62, y - long * 0.38, tip - wide * 0.06, y - long * 0.5, tip, y - long);
    g.bezierCurveTo(tip + wide * 0.1, y - long * 0.62, x + wide * 0.66, y - long * 0.42, x + wide / 2, y);
  } else {
    // From a side it swells outwards, then turns up along the card.
    const tip = x + out * long * (0.3 + lean * 0.4);
    g.moveTo(x, y + wide * 0.8);
    g.bezierCurveTo(x + out * wide * 0.75, y + wide * 0.3, x + out * long * 0.42, y - long * 0.4, tip, y - long);
    g.bezierCurveTo(x + out * long * 0.16, y - long * 0.6, x + out * wide * 0.1, y - long * 0.35, x, y - wide * 0.7);
  }
  g.closePath();
}

/**
 * Fire that eats at the edge of a card: tongues catch along its sides, climb and burn out, and the highest ones stand on its top.
 * One unit is the width of the card, with its top left corner at the origin. `t` is in seconds.
 * `heat(s)` is the hottest it has been in the last `s` seconds, 0 to 1 (`heat(0)`: now). A tongue is as big as the hottest moment
 * of its life: once the fire goes out, those already up climb on and burn away, and the new ones come up smaller, then not at all.
 */
export function drawCardFire(g: CanvasRenderingContext2D, [heart, outer]: Aura, height: number, t: number, heat: (s: number) => number) {
  const level = heat(0);
  /**
   * Draws every tongue of one layer. `size` scales them all, `count` is how many stand on top, with more on each side.
   * With `inward` they lick over the face of the card instead, from its sides only.
   */
  const layer = (size: number, count: number, seed: number, paint: (grown: number) => void, inward = false) => {
    for (const out of inward ? [-1, 1] : [-1, 1, 0]) {
      const many = out === 0 ? count : Math.round(count * 1.4);
      for (let k = 0; k < many; k++) {
        const id = seed * 100 + (out + 1) * 30 + k;
        const pace = 0.75 + noise(id, 2) * 0.55;
        const age = noise(id, 1) + t * pace;
        const life = age % 1;
        const born = Math.floor(age);
        // Up fast, then thinner and thinner until it is gone.
        const grown = Math.sin(Math.PI * life ** 0.7) ** 0.8 * heat(life / pace);
        if (grown < 0.05) continue;
        const place = (k + 0.15 + noise(id, born + 3) * 0.7) / many;
        const sway = Math.sin(t * 5 + id) * 0.12 + (noise(id, born + 4) - 0.5) * 0.3;
        const big = 0.65 + noise(id, born + 5) * 0.7;
        const wide = size * 0.42 * (1 - life * 0.45) * (0.8 + big * 0.3) * Math.min(1, grown * 1.5);
        if (out === 0) {
          // The ones in the middle of the top stand tallest.
          const long = size * big * grown * (0.75 + 0.45 * Math.sin(place * Math.PI));
          tongue(g, 0.04 + place * 0.92, 0.01, 0, wide, long, sway);
        } else {
          const y = height * (0.08 + place) - life * 0.16;
          tongue(g, out < 0 ? 0.004 : 0.996, y, inward ? -out : out, wide * 0.8, size * 0.72 * big * grown, sway);
        }
        paint(grown);
      }
    }
  };
  /** The glowing edge the tongues grow from. */
  const rim = (width: number, color: string) => {
    if (!level) return;
    edge(g, height);
    g.lineWidth = width * level;
    g.strokeStyle = color;
    g.stroke();
  };
  const fill = (color: string) => () => {
    g.fillStyle = color;
    g.fill();
  };

  g.lineJoin = "round";
  g.lineCap = "round";
  // Around the card. The white line goes under the whole outer layer, so it only shows around the outside.
  g.save();
  g.beginPath();
  g.rect(-1, -1, 3, height + 2);
  g.roundRect(0, 0, 1, height + 1, 0.045);
  g.clip("evenodd");
  const line = 0.022;
  layer(0.44, 7, 1, (grown) => {
    g.lineWidth = line * Math.min(1, grown * 2.5); // a dying one isn't all outline
    g.strokeStyle = "#fff";
    g.stroke();
  });
  rim(0.03 + line, "#fff");
  layer(0.44, 7, 1, fill(outer));
  rim(0.03, outer);
  layer(0.275, 8, 2, fill(heart));
  g.restore();
  // On the card: its edge has caught, and small flames climb over it.
  layer(0.14, 9, 4, fill(heart), true);
  rim(0.022, heart);
  layer(0.125, 6, 3, fill(paler(heart, 0.65)));

  // Sparks torn off the top, climbing and burning out.
  for (let k = 0; k < 8; k++) {
    const pace = 0.5 + noise(k, 4) * 0.4;
    const age = noise(k, 3) + t * pace;
    const life = age % 1;
    const born = Math.floor(age);
    const size = 0.042 * heat(life / pace) * (1 - life) * (0.5 + noise(k, born));
    const x = noise(k + 20, born) * 1.1 - 0.05 + Math.sin(t * 4 + k * TAU * 0.13) * 0.012;
    const y = -0.2 - life * 0.36;
    g.beginPath();
    g.moveTo(x, y - size * 1.7);
    g.bezierCurveTo(x + size * 0.3, y - size * 0.6, x + size * 0.7, y, x, y + size * 0.6);
    g.bezierCurveTo(x - size * 0.7, y, x - size * 0.3, y - size * 0.6, x, y - size * 1.7);
    g.fillStyle = k % 3 ? outer : heart;
    g.fill();
  }
}
