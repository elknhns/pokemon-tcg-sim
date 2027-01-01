/**
 * Pokémon cries (public/cries/<dex>.m4a, built by `npm run cries`): a Pokémon
 * calls as its card lands in play or evolves, and calls slowed and pitched down
 * — a tape running out — when it is Knocked Out. They go through the sound
 * effects bus, so the "Efek suara" slider and mute apply. The recordings differ by up to 21 dB, so each is
 * played at its own gain (`cryGain`): all about as loud as a card landing or an Ability, never over them.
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
interface Cry { buf: AudioBuffer; gain: number }
const buffers = new Map<number, Promise<Cry | null>>();
/** How loud a cry's loudest moment is played (RMS over 100 ms, before the slider). */
const LEVEL = 0.05;
/** A very quiet recording isn't raised past this: its noise would come up with it. */
const MAX_GAIN = 0.6;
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

/** The gain that plays these samples at `LEVEL`, by their loudest 100 ms. */
export function cryGain(d: Float32Array, rate: number): number {
  const step = Math.max(1, Math.round(rate / 20));
  let prev = 0, most = 0;
  for (let i = 0; i < d.length; i += step) {
    let sum = 0;
    for (let j = i; j < Math.min(i + step, d.length); j++) sum += d[j] * d[j];
    most = Math.max(most, prev + sum);
    prev = sum;
  }
  const rms = Math.sqrt(most / (2 * step));
  return rms > 0 ? Math.min(MAX_GAIN, LEVEL / rms) : 0;
}

function load(n: number): Promise<Cry | null> | null {
  const m = running();
  if (!m) return null; // decoding needs the unlocked context; tried again on the next update
  let p = buffers.get(n);
  if (!p) {
    p = fetch(`/cries/${n}.m4a`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((b) => m.ctx.decodeAudioData(b))
      .then((buf) => ({ buf, gain: cryGain(buf.getChannelData(0), buf.sampleRate) }))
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
  p.then((c) => {
    const m = running();
    if (!c || !m || isHidden()) return;
    const late = performance.now() - want;
    if (late > LATE_MS || playing >= MAX_AT_ONCE) return;
    const t = m.ctx.currentTime + Math.max(0, -late) / 1000 + 0.005;
    const src = m.ctx.createBufferSource();
    const { buf, gain } = c;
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
      // A little more: the muffling takes some of it away.
      out.gain.setValueAtTime(gain * 1.2, t);
      out.gain.setValueAtTime(gain * 1.2, t + len * 0.45);
      out.gain.linearRampToValueAtTime(0.0001, t + len);
    } else {
      out.gain.value = gain;
    }
    tail.connect(out);
    out.connect(m.sfx);
    playing++;
    src.onended = () => { playing--; out.disconnect(); };
    src.start(t);
  });
}
