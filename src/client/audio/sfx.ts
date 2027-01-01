/**
 * Sound effects, synthesised on the spot (no audio files): each one is a few
 * oscillators and filtered noise bursts with short envelopes. Soft attacks and
 * low-passed noise keep them gentle; per-sound spacing, a voice cap and the
 * master compressor keep a burst of them from clipping.
 */
import type { HitTier } from "./events";
import { isHidden, running, type Mixer } from "./engine";

export type SfxName =
  | "tap" | "confirm" | "error"
  | "draw" | "deal" | "place" | "discard" | "play" | "attach" | "tool" | "prize" | "swap" | "shuffle" | "shuffleSquare"
  | "evolve" | "slam" | "evoRise" | "exCharge" | "exSlam" | "ability"
  | "call" | "launch" | "hit" | "slash" | "block" | "ko"
  | "coinFlip" | "coinHeads" | "coinTails"
  | "turnMine" | "turnOpp" | "win" | "lose" | "lastPrize"
  | "heal" | "status" | "nothing"
  | "poison" | "burn" | "sleep" | "confuse" | "paralyze" | "cured";

export interface SfxOpts {
  /** Start this many ms from now (on the audio clock). */
  delay?: number;
  /** Strength, ~0.5–1.6 (a hit scales with its damage). */
  k?: number;
  /** How big an attack is, in steps (a launch, a hit or a slash; `hitTier`). */
  tier?: HitTier;
  /** A hit on a Weakness: an extra crack on top. */
  weak?: boolean;
}

const MAX_VOICES = 56;
let voices = 0;
const lastAt = new Map<SfxName, number>();
/** The same sound closer together than this (s) plays once: a dealt hand, not a buzz. */
const MIN_GAP = 0.035;

let noiseBuf: { ctx: BaseAudioContext; buf: AudioBuffer } | null = null;
function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  if (noiseBuf?.ctx === ctx) return noiseBuf.buf;
  const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  noiseBuf = { ctx, buf };
  return buf;
}

let roomBuf: { ctx: BaseAudioContext; buf: AudioBuffer } | null = null;
/** A short room's echo, darker as it dies away: noise under a falling envelope, smoothed more and more. */
function roomBuffer(ctx: BaseAudioContext): AudioBuffer {
  if (roomBuf?.ctx === ctx) return roomBuf.buf;
  const n = Math.round(ctx.sampleRate * 1.1);
  const buf = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    let low = 0;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      low += (Math.random() * 2 - 1 - low) * (0.7 - 0.55 * t);
      d[i] = low * (1 - t) ** 3.2;
    }
  }
  roomBuf = { ctx, buf };
  return buf;
}
/** Sounds that ring in a room (how much of it is heard): without it they're dry, and sound small. */
const ROOM: Partial<Record<SfxName, number>> = { evoRise: 0.35, exCharge: 0.45, exSlam: 0.5 };

/** `swell`: the attack grows evenly (heard building up all along), not in a rush at its end. */
interface ToneOpts { f: number; f2?: number; dur: number; gain: number; at?: number; type?: OscillatorType; attack?: number; lp?: number; lp2?: number; swell?: boolean }
interface NoiseOpts { dur: number; gain: number; at?: number; filter?: BiquadFilterType; f: number; f2?: number; q?: number; attack?: number; swell?: boolean }

/** One sound being built: its start time and its own output (which carries the sound's strength). */
class Voice {
  constructor(private m: Mixer, readonly t: number, private out: AudioNode, readonly pitch: number) {}

  private env(g: GainNode, t: number, attack: number, dur: number, peak: number, swell = false) {
    g.gain.setValueAtTime(0.0001, t);
    if (swell) g.gain.linearRampToValueAtTime(peak, t + attack);
    else g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(dur, attack + 0.01));
  }

  private track(src: AudioScheduledSourceNode, nodes: AudioNode[]) {
    voices++;
    src.onended = () => { voices--; nodes.forEach((n) => n.disconnect()); };
  }

  tone(o: ToneOpts) {
    const { ctx } = this.m;
    const t = this.t + (o.at ?? 0);
    const osc = ctx.createOscillator();
    osc.type = o.type ?? "sine";
    osc.frequency.setValueAtTime(o.f * this.pitch, t);
    if (o.f2) osc.frequency.exponentialRampToValueAtTime(o.f2 * this.pitch, t + o.dur);
    const g = ctx.createGain();
    this.env(g, t, o.attack ?? 0.006, o.dur, o.gain, o.swell);
    const nodes: AudioNode[] = [osc, g];
    if (o.lp) {
      const f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.setValueAtTime(o.lp, t);
      if (o.lp2) f.frequency.exponentialRampToValueAtTime(o.lp2, t + o.dur);
      osc.connect(f).connect(g);
      nodes.push(f);
    } else osc.connect(g);
    g.connect(this.out);
    osc.start(t);
    osc.stop(t + o.dur + 0.05);
    this.track(osc, nodes);
  }

  noise(o: NoiseOpts) {
    const { ctx } = this.m;
    const t = this.t + (o.at ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer(ctx);
    const f = ctx.createBiquadFilter();
    f.type = o.filter ?? "bandpass";
    f.Q.value = o.q ?? 1;
    f.frequency.setValueAtTime(o.f, t);
    if (o.f2) f.frequency.exponentialRampToValueAtTime(o.f2, t + o.dur);
    const g = ctx.createGain();
    this.env(g, t, o.attack ?? 0.004, o.dur, o.gain, o.swell);
    src.connect(f).connect(g).connect(this.out);
    src.start(t, Math.random() * 0.5, o.dur + 0.05);
    this.track(src, [src, f, g]);
  }

  notes(fs: number[], step: number, o: Omit<ToneOpts, "f" | "at"> & { at?: number }) {
    fs.forEach((f, i) => this.tone({ ...o, f, at: (o.at ?? 0) + i * step }));
  }
}

const C5 = 523.25, E5 = 659.25, G5 = 783.99, C6 = 1046.5, E6 = 1318.5, G6 = 1568, A4 = 440, G4 = 392;
const mid = (n: number) => 440 * 2 ** ((n - 69) / 12);
const B4 = mid(71), D5 = mid(74), F5 = mid(77), A5 = mid(81), B5 = mid(83), C7 = mid(96), E7 = mid(100);

/** What a bigger hit adds under and after its crack: a boom from tier 2, an explosion with debris at 3, and at 4 a second blast and a long tremor. */
function boom(v: Voice, tier: HitTier) {
  if (tier < 2) return;
  // Nothing tuned: noise and sliding lows, with a layer at 200-900 Hz that a phone's speaker can play.
  const g = [0, 0, 0.16, 0.37, 0.6][tier], long = [0, 0, 0.3, 0.75, 1.1][tier];
  v.noise({ filter: "lowpass", f: 1800, f2: 140, dur: long, gain: g, attack: 0.006 });
  v.noise({ f: 520, f2: 240, q: 0.8, dur: long * 0.7, gain: g * 0.8, attack: 0.006 });
  v.tone({ f: 130, f2: 36, dur: long, gain: g });
  if (tier < 3) return;
  v.noise({ f: 2400, q: 0.8, dur: 0.06, gain: g * 0.7, attack: 0.002 });
  // Debris rattling down.
  for (let i = 0; i < tier * 4 - 6; i++) v.noise({ f: 900 + ((i * 1370) % 2600), q: 3, at: 0.14 + i * 0.065 + (i % 3) * 0.02, dur: 0.05, gain: g * 0.45 * (1 - i / 14), attack: 0.003 });
  if (tier < 4) return;
  v.noise({ filter: "lowpass", f: 2200, f2: 110, at: 0.17, dur: 0.9, gain: 0.75, attack: 0.01 });
  v.tone({ f: 95, f2: 30, at: 0.17, dur: 1.2, gain: 0.65 });
  v.tone({ type: "triangle", f: 260, f2: 70, at: 0.17, dur: 0.24, gain: 0.26 });
}

const RECIPES: Record<SfxName, (v: Voice, o: SfxOpts) => void> = {
  tap: (v) => v.tone({ f: 1050, f2: 820, dur: 0.06, gain: 0.1 }),
  confirm: (v) => { v.tone({ type: "triangle", f: 660, dur: 0.09, gain: 0.12 }); v.tone({ type: "triangle", f: 990, at: 0.06, dur: 0.15, gain: 0.12 }); },
  error: (v) => {
    v.tone({ type: "triangle", f: 311, f2: 277, dur: 0.12, gain: 0.16, lp: 1400 });
    v.tone({ type: "triangle", f: 233, f2: 207, at: 0.1, dur: 0.2, gain: 0.16, lp: 1100 });
  },

  draw: (v) => v.noise({ f: 1700, f2: 4200, q: 1.1, dur: 0.12, gain: 0.2, attack: 0.012 }),
  deal: (v) => v.noise({ f: 2200, f2: 4800, q: 1.2, dur: 0.08, gain: 0.14, attack: 0.008 }),
  place: (v) => { v.noise({ filter: "lowpass", f: 1100, f2: 400, dur: 0.09, gain: 0.26 }); v.tone({ f: 170, f2: 70, dur: 0.12, gain: 0.22 }); },
  discard: (v) => v.noise({ f: 2600, f2: 900, q: 0.9, dur: 0.15, gain: 0.14, attack: 0.02 }),
  play: (v) => { v.noise({ f: 1500, f2: 3600, dur: 0.1, gain: 0.16, attack: 0.01 }); v.tone({ type: "triangle", f: 587, at: 0.06, dur: 0.14, gain: 0.05 }); },
  attach: (v) => {
    v.tone({ f: 880, f2: 1320, dur: 0.16, gain: 0.11 });
    v.tone({ f: 1320, f2: 1980, at: 0.05, dur: 0.2, gain: 0.07 });
    v.noise({ filter: "highpass", f: 6000, dur: 0.03, gain: 0.06 });
  },
  tool: (v) => {
    v.tone({ type: "triangle", f: 1900, dur: 0.05, gain: 0.09 });
    v.tone({ type: "triangle", f: 2650, at: 0.035, dur: 0.08, gain: 0.07 });
    v.noise({ f: 3500, q: 3, dur: 0.04, gain: 0.08 });
  },
  prize: (v) => v.notes([E6, 1760, 2093], 0.07, { dur: 0.35, gain: 0.09 }),
  swap: (v) => v.noise({ f: 500, f2: 1900, q: 0.8, dur: 0.26, gain: 0.13, attack: 0.12 }),
  shuffle: (v) => {
    // One packet of an overhand shuffle: a soft slide of card on card, then a papery tap as it drops on the pile.
    v.noise({ f: 2400, f2: 1300, q: 0.9, dur: 0.09, gain: 0.07, attack: 0.035 });
    v.noise({ f: 1500, q: 1.6, at: 0.068, dur: 0.035, gain: 0.11 });
    v.tone({ type: "triangle", f: 210, f2: 150, at: 0.068, dur: 0.05, gain: 0.07, lp: 900 });
  },
  shuffleSquare: (v) => {
    // The pile squared up: two light knocks of its edge on the table.
    for (const at of [0, 0.075]) {
      v.noise({ f: 1100, q: 1.4, at, dur: 0.04, gain: 0.1 });
      v.tone({ type: "triangle", f: 170, f2: 120, at, dur: 0.06, gain: 0.08, lp: 700 });
    }
  },

  evolve: (v) => {
    v.notes([C5, E5, G5, C6], 0.06, { dur: 0.28, gain: 0.07 });
    v.noise({ filter: "highpass", f: 3000, f2: 7000, dur: 0.3, gain: 0.05, attack: 0.15 });
  },
  slam: (v, o) => {
    const k = o.k ?? 1;
    v.noise({ filter: "lowpass", f: 900, f2: 200, dur: 0.18, gain: 0.36 * k });
    v.tone({ f: 115, f2: 45, dur: 0.26, gain: 0.4 * k });
  },
  // An ex coming into play: light and air on top, weight under it, and nothing tuned (anything that was gave it a mood
  // of its own: cosy with a major chord, threatening with a clashing one). The low parts slide, so they're heard as
  // mass and not as notes; each has a layer at 200-900 Hz too, the lowest a phone's speaker can play.
  evoRise: (v) => {
    v.noise({ f: 500, f2: 4200, q: 1.1, dur: 0.5, gain: 0.15, attack: 0.44 });
    v.noise({ filter: "lowpass", f: 180, f2: 900, dur: 0.52, gain: 0.3, attack: 0.44, swell: true });
    v.noise({ filter: "highpass", f: 8000, at: 0.2, dur: 0.32, gain: 0.05, attack: 0.28, swell: true });
  },
  exCharge: (v) => {
    // It bursts in the centre: a deep "whoomp" with one sharp metallic "shwing" on it…
    v.tone({ f: 150, f2: 44, at: 0.05, dur: 0.6, gain: 0.42 });
    v.noise({ filter: "lowpass", f: 1500, f2: 160, at: 0.05, dur: 0.5, gain: 0.42, attack: 0.008 });
    v.noise({ f: 480, q: 1, at: 0.05, dur: 0.32, gain: 0.3, attack: 0.01 });
    v.noise({ f: 1250, q: 3.5, at: 0.05, dur: 0.26, gain: 0.6, attack: 0.008 });
    v.noise({ f: 6200, q: 0.9, at: 0.05, dur: 0.3, gain: 0.17, attack: 0.008 });
    for (const f of [1217, 1249, 1281, 2498]) v.tone({ type: "triangle", f, at: 0.05, dur: 0.2, gain: 0.03 }); // close together: a rough shimmer, not a note
    // …then glitter hanging in the air, over a little pressure that builds (kept well under the slam: loud, it turns into a threat) while the card waits.
    v.noise({ filter: "highpass", f: 7500, at: 0.06, dur: 1.2, gain: 0.11, attack: 0.26, swell: true });
    for (let i = 0; i < 18; i++) {
      v.noise({ f: 7000 + ((i * 2900) % 5200), q: 9, at: 0.16 + i * 0.066 + (i % 3) * 0.016, dur: 0.05, gain: 0.32 * (1 - i / 30), attack: 0.003 });
    }
    v.noise({ filter: "lowpass", f: 140, f2: 620, at: 0.3, dur: 1.34, gain: 0.2, attack: 1.26, swell: true });
    v.noise({ f: 260, f2: 1100, q: 0.8, at: 0.45, dur: 1.19, gain: 0.2, attack: 1.12, swell: true });
    v.tone({ f: 46, f2: 92, at: 0.35, dur: 1.29, gain: 0.045, attack: 1.2, swell: true });
    // It pulls away towards the board: a rush of air that cuts off just before the slam (exSlam, at 1.72 s).
    v.noise({ f: 700, f2: 3600, q: 0.9, at: 1.3, dur: 0.35, gain: 0.24, attack: 0.3, swell: true });
  },
  exSlam: (v) => {
    v.noise({ f: 2200, q: 0.8, dur: 0.05, gain: 0.3, attack: 0.002 }); // the crack
    v.noise({ filter: "lowpass", f: 2600, f2: 130, dur: 0.5, gain: 0.6 });
    v.tone({ f: 165, f2: 48, dur: 0.38, gain: 0.62 });
    v.tone({ type: "triangle", f: 240, f2: 75, dur: 0.2, gain: 0.34 }); // the punch a small speaker still has
    v.tone({ f: 58, f2: 32, at: 0.02, dur: 0.95, gain: 0.4 }); // and the board trembling after it
    v.noise({ f: 930, q: 4, dur: 0.12, gain: 0.2 }); // the card's own clack
    // The last of the light, shaken loose.
    v.noise({ filter: "highpass", f: 8000, dur: 0.6, gain: 0.07, attack: 0.02 });
    for (let i = 0; i < 6; i++) v.noise({ f: 7600 + ((i * 2300) % 4000), q: 9, at: 0.07 + i * 0.062, dur: 0.05, gain: 0.2 * (1 - i / 7), attack: 0.003 });
  },
  ability: (v) => {
    for (const [f, at, g] of [[C6, 0, 0.09], [G6, 0, 0.06], [E6, 0.12, 0.08]] as const) {
      v.tone({ f, at, dur: 0.75, gain: g, attack: 0.008 });
      v.tone({ f: f * 2.76, at, dur: 0.25, gain: g * 0.25 }); // the bell's inharmonic shimmer
    }
  },

  call: (v) => {
    v.noise({ f: 380, f2: 2300, q: 1.3, dur: 0.34, gain: 0.2, attack: 0.26 });
    v.tone({ type: "triangle", f: 220, f2: 440, dur: 0.34, gain: 0.05, attack: 0.22 });
  },
  launch: (v, o) => {
    // The bigger the shot, the more air and weight it drags along.
    const n = o.tier ?? 1;
    v.noise({ f: 700, f2: 2600 + n * 300, q: 1.2, dur: 0.34, gain: 0.08 + n * 0.08, attack: 0.26 });
    if (n >= 2) v.noise({ filter: "lowpass", f: 220, f2: 900 + n * 150, dur: 0.38, gain: 0.15 * n, attack: 0.33, swell: true });
    if (n >= 3) v.noise({ f: 340, f2: 1500, q: 2.5, dur: 0.38, gain: 0.1 * n, attack: 0.34, swell: true });
    if (n >= 4) { v.tone({ f: 60, f2: 170, dur: 0.38, gain: 0.3, attack: 0.33, swell: true }); v.noise({ filter: "highpass", f: 6000, dur: 0.38, gain: 0.1, attack: 0.34, swell: true }); }
  },
  hit: (v, o) => {
    const k = o.k ?? 1;
    v.noise({ filter: "lowpass", f: 3200, f2: 380, dur: 0.16 + 0.1 * k, gain: 0.34 * k });
    v.tone({ f: 150, f2: 42, dur: 0.22 + 0.12 * k, gain: 0.36 * k });
    boom(v, o.tier ?? 1);
    if (o.weak) {
      v.tone({ type: "square", f: 920, f2: 300, at: 0.02, dur: 0.16, gain: 0.07, lp: 2600 });
      v.noise({ filter: "highpass", f: 2200, at: 0.07, dur: 0.12, gain: 0.22 });
      v.tone({ f: 120, f2: 38, at: 0.07, dur: 0.3, gain: 0.3 });
    }
  },
  slash: (v, o) => {
    // A sword: the blade's rising hiss, steel scraping on steel, then the ring of the metal over a short thud.
    const k = o.k ?? 1;
    v.noise({ f: 2600, f2: 8200, q: 1.6, dur: 0.13, gain: 0.26 * k, attack: 0.02 });
    v.noise({ f: 5200, f2: 3100, q: 7, at: 0.05, dur: 0.26, gain: 0.34 * k, attack: 0.01 });
    v.noise({ f: 7400, f2: 4600, q: 9, at: 0.07, dur: 0.2, gain: 0.22 * k, attack: 0.01 });
    // Bars of metal ring at inharmonic partials; the detuned pair beats like a real blade.
    for (const [f, dur, g] of [[2140, 0.6, 0.05], [2163, 0.55, 0.04], [3870, 0.4, 0.035], [5930, 0.28, 0.022], [8120, 0.18, 0.012]] as const) v.tone({ f, at: 0.06, dur, gain: g * k, attack: 0.003 });
    v.tone({ f: 170, f2: 55, at: 0.04, dur: 0.16 + 0.1 * k, gain: 0.24 * k });
    boom(v, o.tier ?? 1);
    if (o.weak) v.noise({ filter: "highpass", f: 2600, at: 0.14, dur: 0.12, gain: 0.2 });
  },
  // An attack that does no damage: a dull knock on something solid.
  block: (v) => {
    v.tone({ type: "triangle", f: 420, f2: 250, dur: 0.12, gain: 0.16, lp: 1500 });
    v.tone({ f: 130, f2: 80, dur: 0.14, gain: 0.2 });
    v.noise({ filter: "lowpass", f: 1400, f2: 500, dur: 0.07, gain: 0.16 });
  },
  ko: (v) => {
    v.tone({ type: "triangle", f: 660, f2: 110, dur: 0.7, gain: 0.14, lp: 2000 });
    v.tone({ f: 92, f2: 40, at: 0.05, dur: 0.5, gain: 0.32 });
    v.noise({ filter: "lowpass", f: 700, dur: 0.3, gain: 0.16 });
  },

  coinFlip: (v) => {
    for (let i = 0; i < 4; i++) {
      v.tone({ f: 2350 + i * 140, at: i * 0.1, dur: 0.07, gain: 0.05 });
      v.tone({ f: 3500 + i * 160, at: i * 0.1, dur: 0.05, gain: 0.025 });
    }
  },
  coinHeads: (v) => { v.tone({ f: E6, dur: 0.35, gain: 0.11 }); v.tone({ f: 1975.5, at: 0.06, dur: 0.42, gain: 0.07 }); },
  coinTails: (v) => { v.tone({ type: "triangle", f: G4, dur: 0.24, gain: 0.12, lp: 1500 }); v.tone({ type: "triangle", f: 330, at: 0.08, dur: 0.3, gain: 0.09, lp: 1300 }); },

  turnMine: (v) => { v.notes([G4, C5, E5], 0.09, { type: "triangle", dur: 0.3, gain: 0.09 }); v.tone({ type: "triangle", f: G5, at: 0.27, dur: 0.55, gain: 0.09 }); },
  turnOpp: (v) => v.notes([A4, 329.63], 0.13, { type: "triangle", dur: 0.38, gain: 0.08, lp: 1800 }),
  // Victory jingle (original, chiptune): a quick run up, three punches with the band, a held top note
  // over a C major chord, a sparkle and a cymbal. The burst on screen lands with the punches (~0.6 s).
  win: (v) => {
    const lead = { type: "square" as const, gain: 0.05, lp: 3200 };
    v.notes([G4, C5, E5], 0.085, { ...lead, dur: 0.12 });
    v.tone({ ...lead, f: G5, at: 0.255, dur: 0.3 });
    // The punches: chord + bass + snare.
    const hits: [number, number[], number][] = [[0.6, [C5, E5, G5], mid(48)], [0.82, [C5, F5, A5], mid(41)], [1.04, [D5, G5, B5], mid(43)]];
    for (const [at, chord, bass] of hits) {
      for (const f of chord) v.tone({ type: "square", f, at, dur: 0.16, gain: 0.025, lp: 2600 });
      v.tone({ type: "triangle", f: bass, at, dur: 0.2, gain: 0.14 });
      v.noise({ filter: "bandpass", f: 1900, at, dur: 0.12, gain: 0.08 });
    }
    // The held top note, its chord and bass, then a sparkle and a cymbal over it.
    v.tone({ ...lead, f: C6, at: 1.3, dur: 1.5, gain: 0.06, attack: 0.01 });
    v.tone({ type: "square", f: C6 * 1.006, at: 1.3, dur: 1.4, gain: 0.015, lp: 3000 });
    for (const f of [G4, C5, E5]) v.tone({ type: "triangle", f, at: 1.3, dur: 1.5, gain: 0.05, attack: 0.02 });
    v.tone({ type: "triangle", f: mid(36), at: 1.3, dur: 1.4, gain: 0.16 });
    v.notes([E6, G6, C7, E7], 0.05, { at: 1.42, dur: 0.35, gain: 0.03 });
    v.noise({ filter: "highpass", f: 6000, at: 1.3, dur: 1.2, gain: 0.05 });
    v.tone({ type: "sine", f: 160, f2: 45, at: 1.3, dur: 0.22, gain: 0.25 });
  },
  // Defeat: a slow step down a minor scale, settling on A minor, soft and low.
  lose: (v) => {
    const o = { type: "triangle" as const, gain: 0.09, lp: 1500 };
    v.tone({ ...o, f: E5, dur: 0.45 });
    v.tone({ ...o, f: D5, at: 0.36, dur: 0.45 });
    v.tone({ ...o, f: C5, at: 0.72, dur: 0.45 });
    v.tone({ ...o, f: B4, at: 1.08, dur: 0.6 });
    for (const f of [A4, mid(60), mid(64)]) v.tone({ type: "triangle", f, at: 1.55, dur: 1.3, gain: 0.05, lp: 1200, attack: 0.04 });
    v.tone({ type: "triangle", f: mid(45), at: 1.55, dur: 1.3, gain: 0.13 });
    v.tone({ type: "triangle", f: mid(33), at: 1.55, dur: 1.2, gain: 0.08 });
  },
  lastPrize: (v) => {
    const scale = [E6, G6, 1760, 2093, 2349, 2637];
    for (let i = 0; i < 9; i++) v.tone({ f: scale[(i * 2) % scale.length], at: i * 0.05, dur: 0.3, gain: 0.045 });
  },

  heal: (v) => v.notes([G5, 987.77, 1174.66], 0.08, { dur: 0.3, gain: 0.07 }),
  status: (v) => { v.tone({ type: "triangle", f: 233, f2: 196, dur: 0.22, gain: 0.1, lp: 900 }); v.tone({ type: "triangle", f: 277, f2: 220, at: 0.12, dur: 0.25, gain: 0.08, lp: 900 }); },
  // Special Conditions at Pokémon Checkup: bubbles, crackling flames, a slow breath, a wobble, a zap; then feeling better.
  poison: (v) => { [0, 0.13, 0.22, 0.38, 0.47].forEach((at, i) => v.tone({ f: 190 + (i % 3) * 70, f2: 420 + (i % 2) * 160, at, dur: 0.1, gain: 0.11 })); v.tone({ type: "triangle", f: 130, f2: 92, dur: 0.5, gain: 0.1, lp: 700 }); },
  burn: (v) => { v.noise({ filter: "lowpass", f: 500, f2: 1500, dur: 0.6, gain: 0.2, attack: 0.12 }); [0.06, 0.15, 0.21, 0.34, 0.45].forEach((at) => v.noise({ f: 3200, q: 2, at, dur: 0.035, gain: 0.16 })); },
  sleep: (v) => { v.noise({ filter: "lowpass", f: 300, f2: 700, dur: 0.7, gain: 0.12, attack: 0.35 }); v.notes([E5, C5, A4], 0.2, { dur: 0.45, gain: 0.06, attack: 0.04 }); },
  confuse: (v) => [0, 0.12, 0.24, 0.36, 0.48].forEach((at, i) => v.tone({ type: "triangle", f: i % 2 ? 620 : 470, f2: i % 2 ? 470 : 620, at, dur: 0.14, gain: 0.08, lp: 2000 })),
  paralyze: (v) => [0, 0.09, 0.26, 0.33, 0.5].forEach((at) => { v.noise({ f: 2600, f2: 5200, q: 3, at, dur: 0.06, gain: 0.15 }); v.tone({ type: "square", f: 110, f2: 160, at, dur: 0.06, gain: 0.05, lp: 1600 }); }),
  cured: (v) => { v.noise({ f: 2400, f2: 6000, dur: 0.18, gain: 0.08, attack: 0.02 }); v.notes([G5, C6, E6], 0.06, { dur: 0.3, gain: 0.08 }); },
  nothing: (v) => v.tone({ type: "triangle", f: C5, f2: G4, dur: 0.26, gain: 0.07 }),
};

/** Jingles that ring on for longer than an ordinary sound (their node stays connected until done). */
const LONG = new Set<SfxName>(["win", "lose"]);

/** Sounds that vary their pitch a little each time, so a run of them doesn't sound mechanical. */
const WOBBLE = new Set<SfxName>(["draw", "deal", "place", "discard", "attach", "tool", "slam", "hit", "slash", "block", "tap"]);

/** Plays a sound now (or `delay` ms from now). Skipped quietly before audio is unlocked or while the tab is hidden. */
export function sfx(name: SfxName, opts: SfxOpts = {}) {
  const m = running();
  if (!m || isHidden() || voices > MAX_VOICES) return;
  const t = m.ctx.currentTime + 0.005 + Math.max(0, opts.delay ?? 0) / 1000;
  const last = lastAt.get(name);
  if (last !== undefined && Math.abs(t - last) < MIN_GAP) return;
  lastAt.set(name, t);
  const out = m.ctx.createGain();
  out.gain.value = Math.min(1.6, Math.max(0.2, opts.k ?? 1)) ** (name === "hit" || name === "slash" || name === "slam" ? 0 : 0.5);
  out.connect(m.sfx);
  let room: AudioNode[] = [];
  // A big hit rings in the arena.
  const wet = ROOM[name] ?? (name === "hit" || name === "slash" ? [0, 0, 0, 0.3, 0.5][opts.tier ?? 0] : 0);
  if (wet) {
    const echo = m.ctx.createConvolver(), g = m.ctx.createGain();
    echo.buffer = roomBuffer(m.ctx);
    g.gain.value = wet;
    out.connect(echo).connect(g).connect(m.sfx);
    room = [echo, g];
  }
  const pitch = WOBBLE.has(name) ? 1 + (Math.random() - 0.5) * 0.06 : 1;
  try { RECIPES[name](new Voice(m, t, out, pitch), opts); } catch { /* an odd browser lacking a node type: no sound */ }
  // The per-play node goes once its longest voice is surely over.
  setTimeout(() => [out, ...room].forEach((n) => n.disconnect()), (t - m.ctx.currentTime + (LONG.has(name) ? 4.5 : 3)) * 1000);
}

/**
 * Plays a sound after `ms` on the page's clock, cancellable: for effects that mount and clean up
 * (React's dev double-mount cancels the first one, so it still plays once).
 */
export function sfxLater(name: SfxName, ms: number, opts: Omit<SfxOpts, "delay"> = {}, onPlay?: () => void): () => void {
  const id = setTimeout(() => { sfx(name, opts); onPlay?.(); }, Math.max(0, ms));
  return () => clearTimeout(id);
}
