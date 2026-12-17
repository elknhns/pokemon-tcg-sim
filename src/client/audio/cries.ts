/**
 * Pokémon cries (public/cries/<dex>.m4a, built by `npm run cries`): a Pokémon
 * calls as its card lands in play or evolves, and calls slowed and pitched down
 * — a tape running out — when it is Knocked Out. They go through the sound
 * effects bus, so the "Efek suara" slider and mute apply.
 *
 * Files load on demand and stay decoded: `preloadCries` warms the ones on the
 * board and in your hand each update, so a cry is usually ready when needed. One
 * that isn't arrives late by a fetch of a few KB; past `LATE_MS` it's dropped
 * rather than heard out of step with its card.
 */
import dex from "@/data/generated/dex.json";
import { card } from "@/engine/catalog";
import { isHidden, running } from "./engine";

const DEX = dex as Record<string, number>;
const buffers = new Map<number, Promise<AudioBuffer | null>>();
/** Cries overlapping more than this stop being voices and turn into noise (a whole Bench revealed at once). */
const MAX_AT_ONCE = 2;
const LATE_MS = 450;
let playing = 0;

/** The National Pokédex number of a card (by its key), if it is a Pokémon we have a cry for. */
export function dexOf(cardKey: string | null | undefined): number | null {
  if (!cardKey) return null;
  try {
    const c = card(cardKey);
    return c.category === "Pokemon" ? DEX[c.nameEn] ?? null : null;
  } catch { return null; }
}

function load(n: number): Promise<AudioBuffer | null> | null {
  const m = running();
  if (!m) return null; // decoding needs the unlocked context; tried again on the next update
  let p = buffers.get(n);
  if (!p) {
    p = fetch(`/cries/${n}.m4a`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((b) => m.ctx.decodeAudioData(b))
      .catch(() => { buffers.delete(n); return null; });
    buffers.set(n, p);
  }
  return p;
}

/** Start loading the cries of these cards (keys; non-Pokémon and unknowns are skipped). */
export function preloadCries(keys: Iterable<string | null | undefined>) {
  for (const k of keys) {
    const n = dexOf(k);
    if (n !== null) load(n);
  }
}

export interface CryOpts {
  /** ms from now. */
  delay?: number;
  /** Knocked Out: slower and lower, muffled, fading. */
  ko?: boolean;
}

/** The cry of the Pokémon on this card, `delay` ms from now. */
export function cry(cardKey: string | null | undefined, opts: CryOpts = {}) {
  const n = dexOf(cardKey);
  if (n === null) return;
  const p = load(n);
  if (!p) return;
  const want = performance.now() + Math.max(0, opts.delay ?? 0);
  p.then((buf) => {
    const m = running();
    if (!buf || !m || isHidden()) return;
    const late = performance.now() - want;
    if (late > LATE_MS || playing >= MAX_AT_ONCE) return;
    const t = m.ctx.currentTime + Math.max(0, -late) / 1000 + 0.005;
    const src = m.ctx.createBufferSource();
    src.buffer = buf;
    const out = m.ctx.createGain();
    let tail: AudioNode = src;
    if (opts.ko) {
      // playbackRate slows and lowers together, like a tape: the "fainting" cry.
      src.playbackRate.value = 0.72;
      const lp = m.ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 1700;
      src.connect(lp);
      tail = lp;
      const len = buf.duration / 0.72;
      out.gain.setValueAtTime(0.5, t);
      out.gain.setValueAtTime(0.5, t + len * 0.45);
      out.gain.linearRampToValueAtTime(0.0001, t + len);
    } else {
      out.gain.value = 0.42;
    }
    tail.connect(out);
    out.connect(m.sfx);
    playing++;
    src.onended = () => { playing--; out.disconnect(); };
    src.start(t);
  });
}
