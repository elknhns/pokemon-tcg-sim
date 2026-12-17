/**
 * Background music, generated as it plays: a soft pad on a four-chord loop, a
 * plucked arpeggio, a bass and a sparse melody that wanders over the scale (a
 * new phrase each time round). Two moods: a calm major loop for the lobby, a
 * minor one with a bit more pulse in a game. A small look-ahead scheduler
 * (setInterval + the audio clock) places the notes; changing mood fades out,
 * swaps at the next step and fades back in. Hidden tabs suspend the whole
 * context (engine), so the music pauses where it is.
 */
import { audioSettings, volumeGain } from "./settings";
import { onReady, running, type Mixer } from "./engine";

export type Mood = "lobby" | "game";

interface MoodDef {
  bpm: number;
  /** One chord per bar (MIDI notes, the pad's voicing). */
  chords: number[][];
  /** Bass root per bar (MIDI). */
  bass: number[];
  /** Which 8th-note steps of a bar the bass plays on. */
  bassSteps: number[];
  /** The melody's notes (MIDI). */
  scale: number[];
  /** Arpeggio: index into the chord per 8th step (-1: rest). */
  arp: number[];
  padGain: number;
}

const MOODS: Record<Mood, MoodDef> = {
  lobby: {
    bpm: 74,
    chords: [[60, 64, 67, 71], [57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 64]], // Cmaj7 Am7 Fmaj7 G6
    bass: [36, 33, 29, 31],
    bassSteps: [0, 4],
    scale: [72, 74, 76, 79, 81, 84],
    arp: [0, 1, 2, 3, 2, 1, 2, -1],
    padGain: 0.05,
  },
  game: {
    bpm: 86,
    chords: [[57, 60, 64, 69], [53, 57, 60, 65], [55, 60, 64, 67], [55, 59, 62, 67]], // Am F C G
    bass: [33, 29, 36, 31],
    bassSteps: [0, 3, 4, 6],
    scale: [69, 72, 74, 76, 79, 81],
    arp: [0, 2, 1, 3, 0, 2, 1, 3],
    padGain: 0.042,
  },
};

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
const LOOKAHEAD = 0.3;
const TICK_MS = 60;

/** A small seeded PRNG: each pass of the loop gets its own melody. */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

class Player {
  private m: Mixer;
  private input: GainNode;
  private fade: GainNode;
  private timer: ReturnType<typeof setInterval> | null = null;
  private mood: Mood;
  private pending: { mood: Mood; at: number } | null = null;
  private step = 0;
  private next = 0;
  private melody = 76;
  private rand = rng(7);

  constructor(m: Mixer, mood: Mood) {
    this.m = m;
    this.mood = mood;
    const { ctx } = m;
    this.input = ctx.createGain();
    this.fade = ctx.createGain();
    this.fade.gain.value = 0;
    // A soft echo for space: a delay with a darkened feedback loop.
    const delay = ctx.createDelay(1);
    delay.delayTime.value = (60 / MOODS[mood].bpm) * 0.75;
    const fb = ctx.createGain();
    fb.gain.value = 0.28;
    const dark = ctx.createBiquadFilter();
    dark.type = "lowpass";
    dark.frequency.value = 1800;
    const wet = ctx.createGain();
    wet.gain.value = 0.22;
    this.input.connect(this.fade);
    this.input.connect(delay);
    delay.connect(dark).connect(fb).connect(delay);
    dark.connect(wet).connect(this.fade);
    this.fade.connect(m.music);
  }

  get playing() { return this.timer !== null; }

  start() {
    if (this.timer) return;
    const t = this.m.ctx.currentTime;
    this.next = t + 0.1;
    this.step = 0;
    this.fade.gain.cancelScheduledValues(t);
    this.fade.gain.setValueAtTime(this.fade.gain.value, t);
    this.fade.gain.linearRampToValueAtTime(1, t + 3);
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.tick();
  }

  stop(fadeS = 0.6) {
    if (!this.timer) return;
    const t = this.m.ctx.currentTime;
    this.fade.gain.cancelScheduledValues(t);
    this.fade.gain.setValueAtTime(this.fade.gain.value, t);
    this.fade.gain.linearRampToValueAtTime(0, t + fadeS);
    const id = this.timer;
    this.timer = null;
    setTimeout(() => clearInterval(id), fadeS * 1000 + 50);
  }

  setMood(mood: Mood) {
    if (mood === (this.pending?.mood ?? this.mood)) return;
    if (!this.timer) { this.mood = mood; this.pending = null; return; }
    const t = this.m.ctx.currentTime;
    this.fade.gain.cancelScheduledValues(t);
    this.fade.gain.setValueAtTime(this.fade.gain.value, t);
    this.fade.gain.linearRampToValueAtTime(0, t + 0.9);
    this.pending = { mood, at: t + 0.9 };
  }

  private tick() {
    const { ctx } = this.m;
    // Woken after a long sleep: start again from now rather than rushing through the missed notes.
    if (this.next < ctx.currentTime - 0.2) this.next = ctx.currentTime + 0.05;
    while (this.next < ctx.currentTime + LOOKAHEAD) {
      if (this.pending && this.next >= this.pending.at) {
        this.mood = this.pending.mood;
        this.pending = null;
        this.step = 0;
        this.fade.gain.cancelScheduledValues(this.next);
        this.fade.gain.setValueAtTime(0, this.next);
        this.fade.gain.linearRampToValueAtTime(1, this.next + 2.5);
      }
      this.play(this.step, this.next);
      this.next += 60 / MOODS[this.mood].bpm / 2;
      this.step++;
    }
  }

  private play(step: number, t: number) {
    const d = MOODS[this.mood];
    const beat = 60 / d.bpm;
    const bar = Math.floor(step / 8) % d.chords.length;
    const s = step % 8;
    const chord = d.chords[bar];
    if (step % (8 * d.chords.length) === 0) this.rand = rng(1 + Math.floor(step / 32) * 977 + (this.mood === "game" ? 13 : 0));

    if (s === 0) {
      for (const n of chord) {
        this.note(hz(n), t, beat * 4 + 0.6, d.padGain, "triangle", 0.9, 1.4, 1100);
        this.note(hz(n) * 1.004, t, beat * 4 + 0.6, d.padGain * 0.5, "sine", 0.9, 1.4);
      }
    }
    if (d.bassSteps.includes(s)) this.note(hz(d.bass[bar]), t, beat * (s === 0 ? 1.6 : 0.8), s === 0 ? 0.13 : 0.08, "sine", 0.02, 0.25, 600);
    const ai = d.arp[s];
    if (ai >= 0) this.note(hz(chord[ai % chord.length] + 12), t, beat * 0.9, 0.022, "triangle", 0.008, 0.35, 2600);

    // The melody: on quarter beats now and then, stepping around the scale; a chord tone at the top of a bar.
    if (s % 2 === 0 && this.rand() < (s === 0 ? 0.6 : 0.3)) {
      let target: number;
      if (s === 0) {
        const tones = d.scale.filter((n) => chord.some((c) => (n - c) % 12 === 0));
        target = tones.reduce((a, b) => (Math.abs(b - this.melody) < Math.abs(a - this.melody) ? b : a), tones[0] ?? d.scale[0]);
      } else {
        const i = Math.max(0, d.scale.indexOf(this.melody));
        const j = Math.min(d.scale.length - 1, Math.max(0, i + Math.floor(this.rand() * 5) - 2));
        target = d.scale[j];
      }
      this.melody = target;
      const len = beat * (this.rand() < 0.5 ? 1 : 1.8);
      this.note(hz(target), t, len, 0.045, "sine", 0.02, len * 0.8);
      this.note(hz(target) * 2, t, len * 0.6, 0.008, "triangle", 0.02, len * 0.5);
    }
  }

  private note(f: number, t: number, dur: number, gain: number, type: OscillatorType, attack: number, release: number, lp?: number) {
    const { ctx } = this.m;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = f;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.setValueAtTime(gain, t + Math.max(attack, dur - release * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + release);
    const nodes: AudioNode[] = [osc, g];
    if (lp) {
      const f2 = ctx.createBiquadFilter();
      f2.type = "lowpass";
      f2.frequency.value = lp;
      osc.connect(f2).connect(g);
      nodes.push(f2);
    } else osc.connect(g);
    g.connect(this.input);
    osc.start(t);
    osc.stop(t + dur + release + 0.05);
    osc.onended = () => nodes.forEach((n) => n.disconnect());
  }
}

let player: Player | null = null;
let wanted: Mood = "lobby";
let installed = false;

/** Plays while the music volume is above 0 and audio is unlocked; stops (fading) otherwise. */
function sync() {
  const m = running();
  if (!m) return;
  const s = audioSettings.get();
  const on = volumeGain(s.music, s.muted) > 0;
  if (!player) {
    if (!on) return;
    player = new Player(m, wanted);
  }
  player.setMood(wanted);
  if (on && !player.playing) player.start();
  else if (!on && player.playing) player.stop();
}

/** Starts the music system (idempotent): it begins with the first gesture that unlocks audio. */
export function initMusic() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  onReady(() => sync());
  audioSettings.subscribe(() => sync());
}

/** The game screen asks for its own mood while it's mounted; everything else is the lobby's. */
export function setMood(mood: Mood) {
  wanted = mood;
  sync();
}
