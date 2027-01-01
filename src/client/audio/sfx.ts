/**
 * Sound effects, made on the spot (no audio files): air, paper and impacts are
 * filtered noise and sliding lows; anything with a note is played on the same
 * piano, guitar and strings as the music (`instruments.ts`). In a game those
 * notes are D, E, G and A, which every tune's key holds, so an effect never
 * clashes with the music under it. Per-sound spacing, a voice cap and the
 * master compressor keep a burst of them from clipping.
 */
import type { HitTier } from "./events";
import { isHidden, running, type Mixer } from "./engine";
import { playNote, type Instrument, type NoteOpts } from "./instruments";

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
const ROOM: Partial<Record<SfxName, number>> = {
  evoRise: 0.35, exCharge: 0.45, exSlam: 0.5,
  confirm: 0.2, prize: 0.4, evolve: 0.4, ability: 0.5, coinHeads: 0.3, coinTails: 0.2, turnMine: 0.4, turnOpp: 0.35,
  win: 0.45, lose: 0.55, lastPrize: 0.45, heal: 0.4, status: 0.25, sleep: 0.5, confuse: 0.25, cured: 0.4, nothing: 0.3, ko: 0.3,
};
let room: { m: Mixer; echo: ConvolverNode } | null = null;
/** The one room every sound rings in. */
function roomOf(m: Mixer): ConvolverNode {
  if (room?.m !== m) {
    const echo = m.ctx.createConvolver();
    echo.buffer = roomBuffer(m.ctx);
    echo.connect(m.sfx);
    room = { m, echo };
  }
  return room.echo;
}

/** `swell`: the attack grows evenly (heard building up all along), not in a rush at its end. */
interface ToneOpts { f: number; f2?: number; dur: number; gain: number; at?: number; type?: OscillatorType; attack?: number; lp?: number; lp2?: number; swell?: boolean; /** −1 left to 1 right. */ pan?: number }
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
    if (o.pan && typeof ctx.createStereoPanner === "function") {
      const p = ctx.createStereoPanner();
      p.pan.value = o.pan;
      g.connect(p).connect(this.out);
      nodes.push(p);
    } else g.connect(this.out);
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

  /** A note on one of the band's instruments. */
  play(inst: Instrument, midi: number, o: NoteOpts & { at?: number }) {
    const { src, nodes } = playNote(this.m.ctx, this.out, inst, midi + 12 * Math.log2(this.pitch), this.t + (o.at ?? 0), o);
    this.track(src, nodes);
  }

  /** Several, one after another. */
  run(inst: Instrument, midis: number[], step: number, o: NoteOpts & { at?: number }) {
    midis.forEach((n, i) => this.play(inst, n, { ...o, at: (o.at ?? 0) + i * step }));
  }
}

// MIDI numbers.
const D4 = 62, E4 = 64, G4 = 67, A4 = 69, D5 = 74, E5 = 76, G5 = 79, A5 = 81, D6 = 86, E6 = 88, G6 = 91, A6 = 93, D7 = 98;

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
  tap: (v) => v.play("wood", 64, { gain: 0.11, soft: 2600 }),
  confirm: (v) => { v.play("wood", 60, { gain: 0.032 }); v.run("piano", [A5, D6], 0.07, { gain: 0.068, dur: 0.5, release: 0.4 }); },
  error: (v) => {
    v.run("piano", [E4, E4 - 1], 0.11, { gain: 0.12, dur: 0.16, soft: 1500 });
    v.play("wood", 50, { gain: 0.04, soft: 1200 });
  },

  draw: (v) => v.noise({ f: 1700, f2: 4200, q: 1.1, dur: 0.12, gain: 0.2, attack: 0.012 }),
  deal: (v) => v.noise({ f: 2200, f2: 4800, q: 1.2, dur: 0.08, gain: 0.14, attack: 0.008 }),
  place: (v) => { v.noise({ filter: "lowpass", f: 1100, f2: 400, dur: 0.09, gain: 0.26 }); v.tone({ f: 170, f2: 70, dur: 0.12, gain: 0.22 }); },
  discard: (v) => v.noise({ f: 2600, f2: 900, q: 0.9, dur: 0.15, gain: 0.14, attack: 0.02 }),
  play: (v) => { v.noise({ f: 1500, f2: 3600, dur: 0.1, gain: 0.16, attack: 0.01 }); v.play("guitar", D4, { at: 0.06, gain: 0.09, dur: 0.3, release: 0.3 }); },
  attach: (v) => {
    v.run("bell", [D6, A6], 0.05, { gain: 0.051, dur: 0.3, release: 0.3 });
    v.play("wood", 67, { gain: 0.042 });
  },
  tool: (v) => {
    v.noise({ f: 3500, q: 3, dur: 0.04, gain: 0.08 });
    v.play("wood", 72, { gain: 0.06 });
    v.play("wood", 77, { at: 0.045, gain: 0.054 });
    v.play("bell", D7, { at: 0.045, gain: 0.024, dur: 0.15 });
  },
  prize: (v) => { v.run("harp", [D5, G5, A5], 0.07, { gain: 0.16 }); v.run("bell", [D6, G6, A6], 0.07, { gain: 0.07 }); },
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
    v.run("harp", [D5, E5, G5, A5, D6], 0.05, { gain: 0.15 });
    v.play("bell", A6, { at: 0.22, gain: 0.05 });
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
    v.play("bell", D6, { gain: 0.111 });
    v.play("bell", A6, { at: 0.01, gain: 0.06 });
    v.play("bell", G6, { at: 0.12, gain: 0.068 });
    v.play("strings", D5, { gain: 0.06, dur: 0.5, attack: 0.2, release: 0.6 });
    v.play("strings", A4, { gain: 0.06, dur: 0.5, attack: 0.2, release: 0.6 });
  },

  call: (v) => {
    v.noise({ f: 380, f2: 2300, q: 1.3, dur: 0.34, gain: 0.2, attack: 0.26 });
    v.play("strings", D4, { gain: 0.1, dur: 0.28, attack: 0.19, release: 0.08 });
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
      v.noise({ f: 1300, f2: 420, q: 1.4, at: 0.02, dur: 0.14, gain: 0.3, attack: 0.002 });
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
    v.play("taiko", 58, { gain: 0.325 });
    v.run("piano", [A4, G4, E4, D4], 0.1, { gain: 0.104, soft: 1800 });
    v.tone({ f: 92, f2: 40, at: 0.05, dur: 0.5, gain: 0.28 });
    v.noise({ filter: "lowpass", f: 700, dur: 0.3, gain: 0.16 });
  },

  coinFlip: (v) => {
    for (let i = 0; i < 4; i++) v.play("bell", D7 + 3 + i, { at: i * 0.1, gain: 0.04 - i * 0.006, dur: 0.05, release: 0.05 });
  },
  coinHeads: (v) => { v.play("bell", A6, { gain: 0.061 }); v.play("bell", D7, { at: 0.06, gain: 0.05 }); v.play("piano", D6, { at: 0.06, gain: 0.055 }); },
  coinTails: (v) => { v.play("wood", 55, { gain: 0.054 }); v.run("piano", [G4, E4], 0.08, { gain: 0.09, soft: 2200 }); },

  turnMine: (v) => {
    v.run("piano", [D5, G5, A5, D6], 0.09, { gain: 0.11 });
    v.run("guitar", [D4 - 12, A4 - 12, D4], 0.012, { gain: 0.07 });
    v.play("strings", D5, { at: 0.2, gain: 0.035, dur: 0.4, attack: 0.15, release: 0.5 });
  },
  turnOpp: (v) => v.run("piano", [A4, E4], 0.13, { gain: 0.099, soft: 2400 }),
  // Victory (original): a run up the harp, three blows by the whole band, then a D major chord held under bells.
  // The burst on screen lands with the blows (~0.6 s).
  win: (v) => {
    v.run("harp", [57, 62, 66, 69, 74, 78, 81], 0.08, { gain: 0.122 });
    v.play("horn", A4, { gain: 0.086, at: 0.255, dur: 0.26, attack: 0.06 });
    const blows: [number, number[], number][] = [[0.6, [62, 66, 69], 38], [0.82, [62, 67, 71], 43], [1.04, [64, 69, 73], 45]];
    for (const [at, chord, bass] of blows) {
      for (const n of chord) { v.play("horn", n, { at, gain: 0.072, dur: 0.13, attack: 0.02, release: 0.1 }); v.play("strings", n + 12, { at, gain: 0.05, dur: 0.12, attack: 0.015, release: 0.1 }); }
      v.play("bass", bass, { at, gain: 0.216, dur: 0.2 });
      v.play("taiko", 62, { at, gain: 0.216 });
    }
    // The held chord, its melody going home to D, and light falling over it.
    for (const n of [50, 57, 62, 66, 69]) v.play("horn", n, { at: 1.3, gain: 0.061, dur: 1.4, attack: 0.03, release: 0.9 });
    for (const n of [74, 78, 86]) v.play("strings", n, { at: 1.3, gain: 0.05, dur: 1.5, attack: 0.06, release: 0.9 });
    v.play("bass", 38, { at: 1.3, gain: 0.288 });
    v.play("taiko", 57, { at: 1.3, gain: 0.396 });
    v.play("cymbal", 60, { at: 1.3, gain: 0.144 });
    v.run("bell", [86, 90, 93, 98], 0.07, { at: 1.42, gain: 0.05 });
  },
  // Defeat: low strings step down to D minor, slow and soft, with a last note on the piano.
  lose: (v) => {
    const o = { gain: 0.098, attack: 0.12, release: 0.35, soft: 1800 };
    v.play("strings", 69, { ...o, dur: 0.38 });
    v.play("strings", 67, { ...o, at: 0.36, dur: 0.38 });
    v.play("strings", 65, { ...o, at: 0.72, dur: 0.38 });
    v.play("strings", 64, { ...o, at: 1.08, dur: 0.5 });
    for (const n of [38, 50, 57, 62, 65]) v.play("strings", n, { at: 1.55, gain: 0.064, dur: 1.2, attack: 0.2, release: 1, soft: 1400 });
    v.play("taiko", 55, { at: 1.55, gain: 0.188 });
    v.play("piano", 74, { at: 1.95, gain: 0.098, soft: 2400 });
  },
  lastPrize: (v) => {
    const scale = [D6, E6, G6, A6, D7, D7 + 2];
    for (let i = 0; i < 9; i++) v.play("bell", scale[(i * 2) % scale.length], { at: i * 0.05, gain: 0.051, pan: (i % 3) * 0.4 - 0.4 });
    v.run("harp", [D5, A5], 0.1, { gain: 0.102 });
  },

  heal: (v) => { v.run("harp", [G5, A5, D6], 0.08, { gain: 0.15 }); v.run("piano", [G5, A5, D6], 0.08, { gain: 0.06 }); },
  status: (v) => { v.play("piano", 52, { gain: 0.091, soft: 1100 }); v.play("piano", 51, { at: 0.12, gain: 0.084, soft: 1000 }); v.play("strings", 51, { gain: 0.028, dur: 0.25, attack: 0.1, soft: 900 }); },
  // Special Conditions at Pokémon Checkup: bubbles, crackling flames, a slow breath, a wobble, a zap; then feeling better.
  poison: (v) => { [0, 0.13, 0.22, 0.38, 0.47].forEach((at, i) => v.tone({ f: 190 + (i % 3) * 70, f2: 420 + (i % 2) * 160, at, dur: 0.1, gain: 0.11 })); v.tone({ type: "triangle", f: 130, f2: 92, dur: 0.5, gain: 0.1, lp: 700 }); },
  burn: (v) => { v.noise({ filter: "lowpass", f: 500, f2: 1500, dur: 0.6, gain: 0.2, attack: 0.12 }); [0.06, 0.15, 0.21, 0.34, 0.45].forEach((at) => v.noise({ f: 3200, q: 2, at, dur: 0.035, gain: 0.16 })); },
  // Snoring: the breath drawn in, rattling, and out again with a little whistle through the lips.
  sleep: (v) => {
    v.play("snore", 60, { gain: 0.14 });
    v.tone({ f: 1180, f2: 760, at: 0.92, dur: 0.5, gain: 0.022, attack: 0.14 });
  },
  // Little birds circling a dizzy head, from one ear to the other and back.
  confuse: (v) => {
    [0, 0.17, 0.31, 0.52, 0.69, 0.83].forEach((at, i) => {
      const f = [3100, 3700, 3350, 2950, 3800, 3300][i], pan = Math.sin((i / 6) * 2 * Math.PI) * 0.75;
      // Each chirp is a quick dip and a rise, with its octave faintly on top.
      v.tone({ f: f * 1.25, f2: f * 0.86, at, dur: 0.045, gain: 0.09, attack: 0.008, pan });
      v.tone({ f: f * 0.9, f2: f * 1.5, at: at + 0.04, dur: 0.075, gain: 0.125, attack: 0.02, pan });
      v.tone({ f: f * 1.8, f2: f * 3, at: at + 0.04, dur: 0.06, gain: 0.012, attack: 0.02, pan });
      if (i % 3 === 1) v.tone({ f: f * 1.5, f2: f * 1.05, at: at + 0.105, dur: 0.06, gain: 0.09, attack: 0.01, pan });
    });
  },
  // An electric shock: a snap, then mains sparking through it.
  paralyze: (v) => {
    v.noise({ f: 4200, q: 0.7, dur: 0.025, gain: 0.3, attack: 0.001 });
    v.play("arc", 60, { gain: 0.28 });
  },
  cured: (v) => { v.noise({ f: 2400, f2: 6000, dur: 0.18, gain: 0.08, attack: 0.02 }); v.run("harp", [G5, D6], 0.06, { gain: 0.14 }); v.play("bell", A6, { at: 0.12, gain: 0.07 }); },
  nothing: (v) => v.run("piano", [D5, A4], 0.1, { gain: 0.045, soft: 1800 }),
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
  const nodes: AudioNode[] = [out];
  // A big hit rings in the arena.
  const wet = ROOM[name] ?? (name === "hit" || name === "slash" ? [0, 0, 0, 0.3, 0.5][opts.tier ?? 0] : 0);
  if (wet) {
    const g = m.ctx.createGain();
    g.gain.value = wet;
    out.connect(g).connect(roomOf(m));
    nodes.push(g);
  }
  const pitch = WOBBLE.has(name) ? 1 + (Math.random() - 0.5) * 0.06 : 1;
  try { RECIPES[name](new Voice(m, t, out, pitch), opts); } catch { /* an odd browser lacking a node type: no sound */ }
  // The per-play node goes once its longest voice is surely over.
  setTimeout(() => nodes.forEach((n) => n.disconnect()), (t - m.ctx.currentTime + (LONG.has(name) ? 4.5 : 3)) * 1000);
}

/**
 * Plays a sound after `ms` on the page's clock, cancellable: for effects that mount and clean up
 * (React's dev double-mount cancels the first one, so it still plays once).
 */
export function sfxLater(name: SfxName, ms: number, opts: Omit<SfxOpts, "delay"> = {}, onPlay?: () => void): () => void {
  const id = setTimeout(() => { sfx(name, opts); onPlay?.(); }, Math.max(0, ms));
  return () => clearTimeout(id);
}
