/**
 * Background music, generated as it plays, in a chiptune style: pulse-wave
 * lead and arpeggio, a triangle bass and noise drums, on a 16th-note grid.
 * Every tune here is original (its own progression, bass and drum patterns);
 * the lead is written fresh each pass of the loop as a two-bar motif that is
 * stated, repeated against the next chords, answered, then brought back.
 *
 * One upbeat tune for the lobby; a game picks one of several battle tunes at
 * random (never the same as last time). A small look-ahead scheduler
 * (setInterval + the audio clock) places the notes; changing tune fades out,
 * swaps at the next step and fades back in. Hidden tabs suspend the whole
 * context (engine), so the music pauses where it is.
 */
import { audioSettings, volumeGain } from "./settings";
import { onReady, running, type Mixer } from "./engine";

export type Mood = "lobby" | "game";

/** A chord: semitones above the key's root, major or minor triad. */
type Chord = [offset: number, quality: "M" | "m"];

export interface Song {
  name: string;
  bpm: number;
  /** MIDI of the key's root around middle C (the lead plays an octave above). */
  root: number;
  minor: boolean;
  /** One chord a bar; 8 bars make a pass. */
  chords: Chord[];
  /** 16 steps a bar. Bass: r root, o octave, f fifth, . rest. */
  bass: string;
  /** Drums, 16 steps: x hit (X accent on hats), . rest. */
  kick: string;
  snare: string;
  hat: string;
  /** The snare in a pass's last bar (a fill). */
  fill: string;
  /** Lead rhythms to draw motifs from (indices into RHYTHMS). */
  rhythms: number[];
}

/** Two-bar lead rhythms: x a new note, - hold it, . rest. */
export const RHYTHMS = [
  "x-x-x-x-x---x-x-x-x-x-x-x-------",
  "x--x--x-x---x-x-x--x--x-x-------",
  "x.x.x-x-x-x-x---x.x.x-x-x-------",
  "x---x-x-x---x---x-x-x-x-x-x-x---",
  "x-xxx-x-x---x---x-xxx-x-x-------",
  "x--x--x---x-x---x--x--x-x-x-x---",
  "xxx-x-x-xxx-x---xxx-x-x-x-x-x---",
  "x-----x-x-x-x---x-----x-x-------",
];

export const LOBBY: Song = {
  name: "Berangkat",
  bpm: 120,
  root: 60, // C major
  minor: false,
  chords: [[0, "M"], [7, "M"], [9, "m"], [5, "M"], [0, "M"], [7, "M"], [5, "M"], [7, "M"]],
  bass: "r.o.r.o.r.o.f.o.",
  kick: "x.......x.......",
  snare: "....x.......x...",
  hat: "X.x.X.x.X.x.X.x.",
  fill: "....x.......x.xx",
  rhythms: [0, 1, 3, 5, 7],
};

export const BATTLES: Song[] = [
  {
    name: "Tantangan",
    bpm: 160,
    root: 57, // A minor
    minor: true,
    chords: [[0, "m"], [8, "M"], [10, "M"], [0, "m"], [0, "m"], [8, "M"], [5, "m"], [7, "M"]],
    bass: "r.r.o.r.r.r.o.r.",
    kick: "x.....x.x.......",
    snare: "....x.......x...",
    hat: "XxxxXxxxXxxxXxxx",
    fill: "....x.......xxxx",
    rhythms: [0, 2, 4, 6],
  },
  {
    name: "Arena",
    bpm: 152,
    root: 52, // E minor
    minor: true,
    chords: [[0, "m"], [5, "m"], [10, "M"], [3, "M"], [8, "M"], [5, "m"], [7, "M"], [7, "M"]],
    bass: "r.rrr.rrr.rro.rr",
    kick: "x...x...x...x...",
    snare: "....x.......x...",
    hat: "X.x.X.x.X.x.X.xx",
    fill: "....x...x.x.xxxx",
    rhythms: [1, 3, 4, 5],
  },
  {
    name: "Serangan Kilat",
    bpm: 168,
    root: 62, // D minor
    minor: true,
    chords: [[0, "m"], [10, "M"], [8, "M"], [10, "M"], [0, "m"], [10, "M"], [8, "M"], [7, "M"]],
    bass: "rorororororororo",
    kick: "x..x..x...x..x..",
    snare: "....x.......x...",
    hat: "X.xxX.xxX.xxX.xx",
    fill: "....x..x..x.xxxx",
    rhythms: [0, 2, 6, 7],
  },
  {
    name: "Pertarungan Akhir",
    bpm: 146,
    root: 55, // G minor
    minor: true,
    chords: [[0, "m"], [0, "m"], [8, "M"], [10, "M"], [5, "m"], [5, "m"], [7, "M"], [7, "M"]],
    bass: "r..r..r.r..r.ff.",
    kick: "x..x..x...x.....",
    snare: "....x..x....x...",
    hat: "XxXxXxXxXxXxXxXx",
    fill: "....x..x..xxxxxx",
    rhythms: [1, 2, 4, 6],
  },
];

const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MINOR = [0, 2, 3, 5, 7, 8, 10];

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
const LOOKAHEAD = 0.3;
const TICK_MS = 50;

/** A small seeded PRNG: each pass of the loop gets its own melody. */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

/** The chord's notes as pitch classes above the key's root (0–11). */
function chordPcs([off, q]: Chord): number[] {
  return [off, off + (q === "M" ? 4 : 3), off + 7].map((n) => n % 12);
}

/** The scale for a bar: the key's scale, with the chord's own notes in place of their clashing neighbours (a major V brings its leading tone). */
export function barScale(song: Song, chord: Chord): number[] {
  const pcs = new Set(song.minor ? MINOR : MAJOR);
  for (const c of chordPcs(chord)) {
    if (pcs.has(c)) continue;
    pcs.delete((c + 1) % 12);
    pcs.delete((c + 11) % 12);
    pcs.add(c);
  }
  return [...pcs].sort((a, b) => a - b);
}

/** Fourier coefficients of a pulse wave with the given duty (0.125, 0.25, 0.5…): the classic handheld-console lead. */
export function pulseCoefficients(duty: number, harmonics = 48): { real: Float32Array; imag: Float32Array } {
  const real = new Float32Array(harmonics + 1);
  const imag = new Float32Array(harmonics + 1);
  for (let n = 1; n <= harmonics; n++) {
    real[n] = Math.sin(2 * Math.PI * n * duty) / (n * Math.PI);
    imag[n] = (1 - Math.cos(2 * Math.PI * n * duty)) / (n * Math.PI);
  }
  return { real, imag };
}

/** A motif: a two-bar rhythm and, per note, how the line moves. */
interface Motif {
  notes: { at: number; len: number; move: number }[];
}

function makeMotif(rhythm: string, rand: () => number): Motif {
  const notes: Motif["notes"] = [];
  for (let i = 0; i < rhythm.length; i++) {
    if (rhythm[i] !== "x") continue;
    let j = i + 1;
    while (j < rhythm.length && rhythm[j] === "-") j++;
    // Moves: steps up or down the scale, now and then a leap of a third; a lean upward keeps it bright.
    const r = rand();
    const move = r < 0.3 ? 1 : r < 0.5 ? -1 : r < 0.65 ? 2 : r < 0.78 ? -2 : r < 0.88 ? 0 : r < 0.95 ? 3 : -3;
    notes.push({ at: i, len: j - i, move });
  }
  return { notes };
}

interface LeadNote { midi: number; len: number }

class Player {
  private m: Mixer;
  private input: GainNode;
  private fade: GainNode;
  private delay: DelayNode;
  private timer: ReturnType<typeof setInterval> | null = null;
  private mood: Mood;
  private song: Song;
  private pending: { mood: Mood; song: Song; at: number } | null = null;
  private step = 0;
  private next = 0;
  private melody = 0;
  private lead = new Map<number, LeadNote>();
  private waves = new Map<number, PeriodicWave>();
  private noise: AudioBuffer;

  constructor(m: Mixer, mood: Mood, song: Song) {
    this.m = m;
    this.mood = mood;
    this.song = song;
    const { ctx } = m;
    this.input = ctx.createGain();
    this.fade = ctx.createGain();
    this.fade.gain.value = 0;
    // A short slap echo, a dotted 8th behind, for a bit of room without washing the rhythm out.
    this.delay = ctx.createDelay(1);
    this.delay.delayTime.value = (60 / song.bpm) * 0.75;
    const fb = ctx.createGain();
    fb.gain.value = 0.2;
    const dark = ctx.createBiquadFilter();
    dark.type = "lowpass";
    dark.frequency.value = 2400;
    const wet = ctx.createGain();
    wet.gain.value = 0.12;
    this.input.connect(this.fade);
    this.input.connect(this.delay);
    this.delay.connect(dark).connect(fb).connect(this.delay);
    dark.connect(wet).connect(this.fade);
    this.fade.connect(m.music);
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }

  get playing() { return this.timer !== null; }

  start() {
    if (this.timer) return;
    const t = this.m.ctx.currentTime;
    this.next = t + 0.1;
    this.step = 0;
    this.fade.gain.cancelScheduledValues(t);
    this.fade.gain.setValueAtTime(this.fade.gain.value, t);
    this.fade.gain.linearRampToValueAtTime(1, t + 1.5);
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

  setMood(mood: Mood, song: Song) {
    if (mood === (this.pending?.mood ?? this.mood)) return;
    if (!this.timer) { this.mood = mood; this.song = song; this.pending = null; return; }
    const t = this.m.ctx.currentTime;
    this.fade.gain.cancelScheduledValues(t);
    this.fade.gain.setValueAtTime(this.fade.gain.value, t);
    this.fade.gain.linearRampToValueAtTime(0, t + 0.7);
    this.pending = { mood, song, at: t + 0.7 };
  }

  private get sixteenth() { return 60 / this.song.bpm / 4; }

  private tick() {
    const { ctx } = this.m;
    // Woken after a long sleep: start again from now rather than rushing through the missed notes.
    if (this.next < ctx.currentTime - 0.2) this.next = ctx.currentTime + 0.05;
    while (this.next < ctx.currentTime + LOOKAHEAD) {
      if (this.pending && this.next >= this.pending.at) {
        this.mood = this.pending.mood;
        this.song = this.pending.song;
        this.pending = null;
        this.step = 0;
        this.delay.delayTime.setValueAtTime((60 / this.song.bpm) * 0.75, this.next);
        this.fade.gain.cancelScheduledValues(this.next);
        this.fade.gain.setValueAtTime(0, this.next);
        this.fade.gain.linearRampToValueAtTime(1, this.next + 0.8);
      }
      this.play(this.step, this.next);
      this.next += this.sixteenth;
      this.step++;
    }
  }

  /** Writes the lead for a whole pass: motif A, A again on the next chords, B, then A with a resolved ending. */
  private writePass(pass: number) {
    const song = this.song;
    const rand = rng(1 + pass * 977 + song.bpm * 31 + song.root);
    const pickRhythm = () => RHYTHMS[song.rhythms[Math.floor(rand() * song.rhythms.length)]];
    const a = makeMotif(pickRhythm(), rand);
    const b = makeMotif(pickRhythm(), rand);
    const hi = Math.min(song.root + 31, 88), lo = hi - 19;
    if (!this.melody) this.melody = song.root + 19;
    this.lead.clear();
    const plan: [Motif, boolean][] = [[a, false], [a, false], [b, false], [a, true]];
    plan.forEach(([motif, resolve], seg) => {
      motif.notes.forEach((n, i) => {
        const step = seg * 32 + n.at;
        const chord = song.chords[Math.floor(step / 16) % song.chords.length];
        const scale = barScale(song, chord);
        const inKey = (midi: number) => scale.includes((((midi - song.root) % 12) + 12) % 12);
        const last = resolve && i === motif.notes.length - 1;
        let target: number;
        if (last || n.at % 8 === 0) {
          // Strong beats land on a chord note (the root to finish), near where the line is heading.
          const tones = last ? [chord[0] % 12] : chordPcs(chord);
          const aim = this.melody + n.move * 2;
          target = this.melody;
          let best = Infinity;
          for (let m = lo; m <= hi; m++) {
            if (!tones.includes((((m - song.root) % 12) + 12) % 12)) continue;
            const d = Math.abs(m - aim);
            if (d < best) { best = d; target = m; }
          }
        } else {
          // Elsewhere: move by scale steps, turning back at the edges of the range.
          let m = this.melody, left = Math.abs(n.move), dir = Math.sign(n.move);
          while (left > 0) {
            m += dir;
            if (m > hi || m < lo) { dir = -dir; m += 2 * dir; }
            if (inKey(m)) left--;
          }
          target = m;
        }
        this.melody = target;
        this.lead.set(step, { midi: target, len: last ? Math.max(n.len, 4) : n.len });
      });
    });
  }

  private play(step: number, t: number) {
    const song = this.song;
    const passLen = song.chords.length * 16;
    const inPass = step % passLen;
    const pass = Math.floor(step / passLen);
    if (inPass === 0) this.writePass(pass);
    const barIdx = Math.floor(inPass / 16);
    const s = inPass % 16;
    const chord = song.chords[barIdx];
    const six = this.sixteenth;
    const lastBar = barIdx === song.chords.length - 1;

    // Drums.
    if (song.kick[s] === "x") this.kick(t);
    if ((lastBar ? song.fill : song.snare)[s] === "x") this.snare(t, lastBar && s >= 12 ? 0.7 : 1);
    const h = song.hat[s];
    if (h !== ".") this.hat(t, h === "X" ? 1 : 0.55);

    // Bass: a triangle, two octaves under the chord.
    const b = song.bass[s];
    if (b !== ".") {
      let rootMidi = song.root - 24 + chord[0] - (chord[0] > 6 ? 12 : 0);
      while (rootMidi < 33) rootMidi += 12;
      const midi = rootMidi + (b === "o" ? 12 : b === "f" ? 7 : 0);
      let len = 1;
      while (s + len < 16 && song.bass[s + len] === ".") len++;
      this.voice(hz(midi), t, six * len * 0.85, 0.16, "triangle");
    }

    // Arpeggio: fast thin pulse up and down the chord, on the second half of a pass and through a pass's first bar after the first.
    if (pass > 0 && (barIdx >= 4 || barIdx === 0)) {
      const base = song.root + 12 + chord[0] - (chord[0] > 6 ? 12 : 0);
      const tones = [base, base + (chord[1] === "M" ? 4 : 3), base + 7];
      const midi = tones[[0, 1, 2, 1][s % 4]];
      this.voice(hz(midi), t, six * 0.7, 0.022, 0.125);
    }

    // Lead: a 25% pulse with a little vibrato on held notes. The very first two bars leave room for the band to come in.
    const n = this.lead.get(inPass);
    if (n && !(pass === 0 && barIdx < 2)) {
      this.voice(hz(n.midi), t, six * n.len * 0.92, 0.05, 0.25, n.len >= 3);
      // A quiet echo voice an octave down on held notes, for body.
      if (n.len >= 4) this.voice(hz(n.midi - 12), t, six * n.len * 0.9, 0.018, 0.5);
    }
  }

  private wave(duty: number): PeriodicWave {
    let w = this.waves.get(duty);
    if (!w) {
      const { real, imag } = pulseCoefficients(duty);
      w = this.m.ctx.createPeriodicWave(real, imag);
      this.waves.set(duty, w);
    }
    return w;
  }

  /** One note: a pulse (duty) or plain wave, with a quick attack and a short tail. */
  private voice(f: number, t: number, dur: number, gain: number, kind: number | OscillatorType, vibrato = false) {
    const { ctx } = this.m;
    const osc = ctx.createOscillator();
    if (typeof kind === "number") osc.setPeriodicWave(this.wave(kind));
    else osc.type = kind;
    osc.frequency.value = f;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.006);
    g.gain.setValueAtTime(gain * 0.8, t + Math.max(0.01, dur * 0.6));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.04);
    const nodes: AudioNode[] = [osc, g];
    if (vibrato) {
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 6;
      const depth = ctx.createGain();
      depth.gain.setValueAtTime(0, t);
      depth.gain.linearRampToValueAtTime(f * 0.008, t + Math.min(0.25, dur * 0.6));
      lfo.connect(depth).connect(osc.frequency);
      lfo.start(t);
      lfo.stop(t + dur + 0.1);
      nodes.push(lfo, depth);
    }
    osc.connect(g).connect(this.input);
    osc.start(t);
    osc.stop(t + dur + 0.1);
    osc.onended = () => nodes.forEach((n) => n.disconnect());
  }

  private kick(t: number) {
    const { ctx } = this.m;
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(150, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.22, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    osc.connect(g).connect(this.input);
    osc.start(t);
    osc.stop(t + 0.2);
    osc.onended = () => { osc.disconnect(); g.disconnect(); };
  }

  private noiseHit(t: number, dur: number, gain: number, type: BiquadFilterType, freq: number) {
    const { ctx } = this.m;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.input);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
    src.onended = () => { src.disconnect(); f.disconnect(); g.disconnect(); };
  }

  private snare(t: number, level: number) {
    this.noiseHit(t, 0.13, 0.11 * level, "bandpass", 1900);
    this.voice(190, t, 0.03, 0.05 * level, "triangle");
  }

  private hat(t: number, level: number) {
    this.noiseHit(t, 0.035, 0.03 * level, "highpass", 7000);
  }
}

let player: Player | null = null;
let wanted: Mood = "lobby";
let installed = false;
let lastBattle = -1;

/** The lobby always has its tune; each game draws a battle tune, never the one from last time. */
export function pickSong(mood: Mood, rand = Math.random): Song {
  if (mood === "lobby") return LOBBY;
  let i = Math.floor(rand() * BATTLES.length);
  if (i === lastBattle) i = (i + 1 + Math.floor(rand() * (BATTLES.length - 1))) % BATTLES.length;
  lastBattle = i;
  return BATTLES[i];
}

/** Plays while the music volume is above 0 and audio is unlocked; stops (fading) otherwise. */
function sync(moodChanged = false) {
  const m = running();
  if (!m) return;
  const s = audioSettings.get();
  const on = volumeGain(s.music, s.muted) > 0;
  if (!player) {
    if (!on) return;
    player = new Player(m, wanted, pickSong(wanted));
  } else if (moodChanged) player.setMood(wanted, pickSong(wanted));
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
  const changed = mood !== wanted;
  wanted = mood;
  sync(changed);
}
