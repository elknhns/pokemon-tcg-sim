/**
 * Background music, played live by a small acoustic band (`instruments.ts`):
 * piano, acoustic guitar, strings, horns, a plucked bass and drums, in a hall. Every tune here is original. Each has two written themes of 8 bars; a
 * round goes A (one light lead), A (the whole band), B (the whole band), then
 * 8 bars without the melody, so a long game doesn't wear it out.
 *
 * A calm tune for the lobby; a game picks one of several battle tunes at
 * random (never the same as last time), which stops for the jingle when the
 * game ends; then a slow tune plays under the result until a rematch. Every key holds D, E, G and A, the
 * notes the sound effects ring on, so those never clash with the music.
 *
 * A small look-ahead scheduler (setInterval + the audio clock) places the
 * notes; changing tune fades out, swaps at the next step and fades back in.
 * Hidden tabs suspend the whole context (engine), so the music pauses there.
 */
import { audioSettings, volumeGain } from "./settings";
import { onReady, running } from "./engine";
import { hallBuffer, playNote, sample, type Drum, type Instrument, type NoteOpts, type Pitched } from "./instruments";

export type Mood = "lobby" | "game" | "over";

export interface Song {
  name: string;
  bpm: number;
  /** The key, as a chord name ("D", "Am"). */
  key: string;
  /** Two themes: a chord a bar, and the melody bar by bar as note:length in 16ths ("-" rests). */
  a: { chords: string; tune: string[] };
  b: { chords: string; tune: string[] };
  /** The light lead and the one with the whole band. */
  leads: [Pitched, Pitched];
  /** The figure that runs under it, 16 steps: notes of the chord from low (0) to high, . rest. */
  figure: string;
  figureBy: "guitar" | "piano" | "strings";
  /** The guitar's strokes across the whole chord, when the whole band plays: X strong, x light. */
  strum: string;
  /** 16 steps a bar. Bass: r root, o octave, f fifth, . rest. */
  bass: string;
  /** Drums, 16 steps: X strong, x light, . rest. */
  taiko: string;
  snare: string;
  hat: string;
  /** The big drum in a theme's last bar. */
  fill: string;
  /** Soft drums, long bows all along. */
  calm?: true;
}

export const LOBBY: Song = {
  name: "Berangkat",
  calm: true,
  bpm: 96,
  key: "D",
  a: {
    chords: "D A Bm G D A G A",
    tune: ["F#5:4 A5:4 D5:6 E5:2", "E5:6 C#5:2 A4:8", "D5:4 F#5:4 B5:6 A5:2", "G5:6 F#5:2 D5:8", "F#5:4 A5:4 D6:6 C#6:2", "A5:6 E5:2 C#5:4 E5:4", "G5:4 F#5:2 E5:2 D5:4 B4:4", "E5:12 -:4"],
  },
  b: {
    chords: "Bm G D A Bm G Em A",
    tune: ["B4:3 D5:3 F#5:2 F#5:6 E5:2", "D5:4 B4:4 G4:8", "A4:3 D5:3 F#5:2 A5:6 F#5:2", "E5:12 -:4", "B5:6 A5:2 F#5:4 D5:4", "G5:6 F#5:2 D5:4 B4:4", "E5:4 G5:4 B5:4 G5:4", "A5:8 E5:4 C#5:4"],
  },
  leads: ["piano", "strings"],
  figure: "0.1.2.3.4.3.2.1.",
  figureBy: "guitar",
  strum: "................",
  bass: "r.......f.....r.",
  taiko: "x.......x.......",
  snare: "....x.......x...",
  hat: "x...x...x...x.x.",
  fill: "................",
};

/** After a game, won or lost: wistful at first, then rising, over a heartbeat. In major but leaning on its minor chord, so it suits both. */
export const OVER: Song = {
  name: "Sekali Lagi",
  calm: true,
  bpm: 84,
  key: "D",
  a: {
    chords: "Bm G D A Bm G A A",
    tune: ["F#5:6 E5:2 D5:8", "B4:4 D5:4 G5:6 F#5:2", "F#5:4 A5:4 A5:8", "E5:12 -:4", "F#5:6 E5:2 D5:4 F#5:4", "B5:6 A5:2 G5:4 D5:4", "E5:4 F#5:4 A5:8", "C#5:12 -:4"],
  },
  b: {
    chords: "G A D Bm G Em A A",
    tune: ["G5:4 A5:4 B5:8", "C#6:6 B5:2 A5:8", "D6:6 C#6:2 A5:4 F#5:4", "B5:12 -:4", "B5:4 A5:4 G5:4 D5:4", "G5:6 F#5:2 E5:8", "E5:4 A5:4 C#6:8", "A5:12 -:4"],
  },
  leads: ["piano", "strings"],
  figure: "0.2.3.2.4.2.3.2.",
  figureBy: "piano",
  strum: "................",
  bass: "r.........f.....",
  taiko: "x..x............",
  snare: "................",
  hat: "................",
  fill: "x..x....x..x....",
};

export const BATTLES: Song[] = [
  {
    name: "Tantangan",
    bpm: 132,
    key: "Am",
    a: {
      chords: "Am F G Am Am F Dm E",
      tune: ["A4:3 C5:3 E5:2 E5:4 D5:2 C5:2", "C5:6 A4:2 F4:4 A4:4", "B4:3 D5:3 G5:2 G5:4 F5:2 D5:2", "E5:12 -:4", "A4:3 C5:3 E5:2 A5:4 G5:2 E5:2", "F5:6 E5:2 C5:4 A4:4", "D5:3 F5:3 A5:2 F5:4 E5:2 D5:2", "E5:8 G#5:4 B5:4"],
    },
    b: {
      chords: "F G Am Am F G E E",
      tune: ["A5:6 G5:2 F5:4 C5:4", "G5:6 F5:2 D5:4 B4:4", "C5:4 E5:4 A5:8", "E5:2 D5:2 C5:2 D5:2 E5:8", "F5:3 A5:3 C6:2 C6:4 A5:4", "B5:3 G5:3 D5:2 D5:4 G5:4", "G#5:6 E5:2 B4:4 E5:4", "G#5:4 B5:4 E5:8"],
    },
    leads: ["piano", "horn"],
    figure: "0.202.200.202.20",
    figureBy: "strings",
    strum: "X...x.x...x.X.x.",
    bass: "r..r..r.r..r..f.",
    taiko: "X..x..X...x.X...",
    snare: "....X..x....X..x",
    hat: "X.x.X.x.X.x.X.xx",
    fill: "X..x..X.X.X.XxXx",
  },
  {
    name: "Arena",
    bpm: 126,
    key: "Em",
    a: {
      chords: "Em C G D Em C Am B",
      tune: ["E5:6 F#5:2 G5:4 B5:4", "G5:6 E5:2 C5:8", "D5:6 E5:2 G5:4 B5:4", "A5:6 F#5:2 D5:8", "E5:6 F#5:2 G5:4 B5:4", "C6:6 B5:2 G5:4 E5:4", "A5:3 G5:3 E5:2 C5:4 E5:4", "F#5:8 D#5:4 B4:4"],
    },
    b: {
      chords: "C D Em Em C D B B",
      tune: ["G5:2 E5:2 G5:4 C6:8", "A5:2 F#5:2 A5:4 D6:8", "B5:6 G5:2 E5:4 G5:4", "B5:12 -:4", "C6:4 B5:2 G5:2 E5:8", "D6:4 A5:2 F#5:2 D5:8", "D#5:3 F#5:3 B5:2 B5:8", "B5:2 F#5:2 D#5:4 B4:8"],
    },
    leads: ["guitar", "strings"],
    figure: "0.1.2.1.3.2.1.2.",
    figureBy: "piano",
    strum: "X.....x.X...x...",
    bass: "r...r.r.r...r.f.",
    taiko: "X...x...X...x.x.",
    snare: "....X.......X..x",
    hat: "x.X.x.X.x.X.x.X.",
    fill: "X...X...X.x.XxXx",
  },
  {
    name: "Serangan Kilat",
    bpm: 144,
    key: "Dm",
    a: {
      chords: "Dm C Bb C Dm C Bb A",
      tune: ["D5:2 D5:2 F5:2 A5:2 A5:4 G5:2 F5:2", "E5:2 E5:2 G5:2 C5:2 C5:8", "D5:2 D5:2 F5:2 Bb5:2 Bb5:4 A5:2 F5:2", "G5:12 -:4", "A5:2 F5:2 D5:2 F5:2 A5:4 D6:4", "C6:6 G5:2 E5:4 G5:4", "F5:2 D5:2 Bb4:2 D5:2 F5:4 Bb5:4", "A5:8 C#5:4 E5:4"],
    },
    b: {
      chords: "Gm C F Bb Gm A Dm A",
      tune: ["Bb5:4 A5:2 G5:2 D5:8", "C6:4 Bb5:2 G5:2 E5:8", "A5:4 C6:4 F5:8", "D5:3 F5:3 Bb5:2 F5:8", "G5:2 A5:2 Bb5:4 D6:8", "C#6:4 A5:4 E5:8", "D5:2 E5:2 F5:2 G5:2 A5:8", "E5:8 C#5:4 A4:4"],
    },
    leads: ["piano", "strings"],
    figure: "0020020200200202",
    figureBy: "strings",
    strum: "X..x..x.X..x..x.",
    bass: "r.r.r.r.r.r.o.f.",
    taiko: "X.....x.X..x....",
    snare: "....X.......X..x",
    hat: "X.x.X.x.X.x.X.x.",
    fill: "X..X..X.X..XX.XX",
  },
  {
    name: "Pertarungan Akhir",
    bpm: 120,
    key: "Bm",
    a: {
      chords: "Bm Bm G A Em Em F# F#",
      tune: ["B4:8 F#5:8", "D5:4 C#5:4 B4:8", "G5:8 D5:4 B4:4", "E5:6 C#5:2 A4:8", "E5:8 B5:8", "G5:4 F#5:4 E5:8", "F#5:8 A#5:4 C#6:4", "F#5:12 -:4"],
    },
    b: {
      chords: "G A Bm Bm G A F# F#",
      tune: ["B5:6 A5:2 G5:4 D5:4", "C#6:6 B5:2 A5:4 E5:4", "D6:8 B5:4 F#5:4", "B5:12 -:4", "D6:6 B5:2 G5:4 B5:4", "E5:4 A5:4 C#6:8", "C#6:6 A#5:2 F#5:4 A#5:4", "F#5:12 -:4"],
    },
    leads: ["piano", "horn"],
    figure: "0.0020020.002022",
    figureBy: "strings",
    strum: "X.......X.....x.",
    bass: "r.....r.r.....f.",
    taiko: "X..X..X...X..x..",
    snare: "....X.......X..x",
    hat: "x.x.x.x.x.x.x.xx",
    fill: "X..X..X.XxXxXXXX",
  },
];

const LETTER: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const MINOR = [0, 2, 3, 5, 7, 8, 10];
const LOOKAHEAD = 0.3;
const TICK_MS = 50;
export const PASS = 8 * 16;

/** "F#5" → its MIDI number. */
export function midiOf(name: string): number {
  const m = /^([A-G])([#b]?)(\d)$/.exec(name);
  if (!m) throw new Error(`not a note: ${name}`);
  return 12 * (Number(m[3]) + 1) + LETTER[m[1]] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0);
}

/** "Bm" → its notes as pitch classes (0 = C), the root first. */
export function chordPcs(name: string): [number, number, number] {
  const m = /^([A-G])([#b]?)(m?)$/.exec(name);
  if (!m) throw new Error(`not a chord: ${name}`);
  const root = (LETTER[m[1]] + (m[2] === "#" ? 1 : m[2] === "b" ? 11 : 0)) % 12;
  return [root, (root + (m[3] ? 3 : 4)) % 12, (root + 7) % 12];
}

/** The key's scale as pitch classes. */
export function keyScale(key: string): number[] {
  const root = chordPcs(key)[0];
  return (key.endsWith("m") ? MINOR : MAJOR).map((n) => (root + n) % 12);
}

export interface TuneNote { at: number; midi: number; len: number }

/** A theme's melody with each note's place in the 8 bars, in 16ths. */
export function readTune(bars: string[]): TuneNote[] {
  const notes: TuneNote[] = [];
  bars.forEach((bar, i) => {
    let at = i * 16;
    for (const word of bar.split(" ")) {
      const [name, len] = word.split(":");
      if (name !== "-") notes.push({ at, midi: midiOf(name), len: Number(len) });
      at += Number(len);
    }
  });
  return notes;
}

/** The lowest note of this pitch class from `from` up. */
const above = (pc: number, from: number) => from + ((((pc - from) % 12) + 12) % 12);

/** The chord from `from` up, in close position: as many notes as asked. */
function stack(chord: string, from: number, count: number): number[] {
  const pcs = chordPcs(chord), out: number[] = [];
  for (let m = from; out.length < count; m++) if (pcs.includes(m % 12)) out.push(m);
  return out;
}

/** What plays in a round of four passes. */
type Part = { theme: "a" | "b"; lead: 0 | 1 | null; full: boolean };
const ROUND: Part[] = [
  { theme: "a", lead: 0, full: false },
  { theme: "a", lead: 1, full: true },
  { theme: "b", lead: 1, full: true },
  { theme: "a", lead: null, full: false },
];

/** How loud each instrument sits in the band. */
const LEAD_GAIN: Record<Pitched, number> = { piano: 0.5, guitar: 0.85, bell: 0.2, harp: 0.25, bass: 0.3, strings: 0.22, horn: 0.25 };

/** Plays songs into `out`, a 16th at a time (`step` counts on through the rounds). Works in an offline context too. */
export class Band {
  private input: GainNode;
  private tunes = new Map<Song, { a: Map<number, TuneNote>; b: Map<number, TuneNote> }>();

  constructor(private ctx: BaseAudioContext, out: AudioNode) {
    this.input = ctx.createGain();
    const hall = ctx.createConvolver(), wet = ctx.createGain();
    hall.buffer = hallBuffer(ctx, 2.2);
    wet.gain.value = 0.38;
    this.input.connect(out);
    this.input.connect(hall).connect(wet).connect(out);
  }

  private tune(song: Song) {
    let t = this.tunes.get(song);
    if (!t) {
      const byStep = (bars: string[]) => new Map(readTune(bars).map((n) => [n.at, n]));
      this.tunes.set(song, (t = { a: byStep(song.a.tune), b: byStep(song.b.tune) }));
    }
    return t;
  }

  /** The notes a song needs, to be made ready one at a time before it starts. */
  needs(song: Song): (() => void)[] {
    const want = new Map<string, () => void>();
    const note = (inst: Instrument, midi: number) => {
      const zone = Math.round(midi / 3);
      want.set(`${inst}${zone}`, () => { sample(this.ctx, inst, midi); });
    };
    for (const d of ["taiko", "snare", "hat", "cymbal"] as Drum[]) note(d, 60);
    for (let step = 0; step < PASS * ROUND.length; step++) this.score(song, step, (inst, midi) => note(inst, midi));
    return [...want.values()];
  }

  play(song: Song, step: number, t: number) {
    const loud = song.calm ? 0.8 : 0.62; // the drums of a battle fill more: this evens them out
    this.score(song, step, (inst, midi, o, late = 0) => {
      // Nobody in a band is a machine: a few ms and a little strength off, each time.
      const swing = late + Math.random() * 0.008;
      playNote(this.ctx, this.input, inst, midi, t + swing, { ...o, gain: o.gain * loud * (0.9 + Math.random() * 0.2) });
    });
  }

  /** Everything that starts on this step. */
  private score(song: Song, step: number, on: (inst: Instrument, midi: number, o: NoteOpts, late?: number) => void) {
    const six = 60 / song.bpm / 4;
    const pass = Math.floor(step / PASS), at = step % PASS;
    const part = ROUND[pass % ROUND.length];
    const bar = Math.floor(at / 16), s = at % 16, last = bar === 7;
    const chord = song[part.theme].chords.split(" ")[bar];
    const calm = !!song.calm;
    const level = part.full ? 1 : 0.75;

    // Drums. A round opens without them for four bars, so the band can come in.
    const drums = !(pass === 0 && bar < 4) || calm;
    const hit = (inst: Drum, pattern: string, gain: number, pan = 0) => {
      const c = pattern[s];
      if (c !== ".") on(inst, 60, { gain: gain * level * (c === "X" ? 1 : 0.55), pan });
    };
    if (drums) {
      hit("taiko", last ? song.fill : song.taiko, 0.5);
      hit("snare", song.snare, calm ? 0.13 : 0.5, -0.1);
    }
    hit("hat", song.hat, calm ? 0.16 : 0.34, 0.3);
    if (at === 0 && part.full && !calm) on("cymbal", 60, { gain: 0.14, pan: 0.2 });

    // Bass, plucked, between E1 and D#2, where small speakers still hear its second harmonic.
    const b = song.bass[s];
    if (b !== ".") {
      const [root, , fifth] = chordPcs(chord);
      const low = above(root, 31);
      let len = 1;
      while (s + len < 16 && song.bass[s + len] === ".") len++;
      on("bass", b === "o" ? low + 12 : b === "f" ? above(fifth, low) : low, { gain: 0.42 * level, dur: six * len * 0.95 });
    }

    // The running figure: short bows, or the piano or a picked guitar left to ring.
    const c = song.figure[s];
    if (c !== ".") {
      const by = song.figureBy;
      const midi = stack(chord, by === "guitar" ? 50 : by === "piano" ? 53 : 50, 5)[Number(c)];
      const strong = s % 4 === 0 ? 1 : 0.72;
      if (by === "strings") on("strings", midi, { gain: 0.24 * level * strong, dur: six * 0.55, attack: 0.012, release: 0.09, pan: -0.3, soft: part.full ? 3600 : 2200 });
      else on(by, midi, { gain: (by === "guitar" ? 0.24 : 0.17) * strong, dur: six * 6, release: 0.4, pan: -0.3, soft: 3200 });
    }

    // The guitar across all its strings, one just after the other.
    const st = part.full ? song.strum[s] : ".";
    if (st !== ".") {
      let len = 1;
      while (s + len < 16 && song.strum[s + len] === ".") len++;
      stack(chord, 45, 5).forEach((m, i) => on("guitar", m, { gain: (st === "X" ? 0.2 : 0.12) * (i === 0 ? 1.2 : 1), dur: six * len * 0.9, release: 0.1, pan: 0.35 }, i * 0.011));
    }

    // Long bows under it all, one chord a bar.
    if (s === 0 && (calm || part.full || part.lead === null)) {
      const long = six * 16;
      stack(chord, 57, 3).forEach((m, i) => on("strings", m, { gain: calm ? 0.055 : 0.07, dur: long * 0.96, attack: calm ? 0.7 : 0.35, release: 0.5, pan: (i - 1) * 0.45, soft: calm ? 1300 : 2000 }));
      on("strings", above(chordPcs(chord)[0], 43), { gain: 0.07, dur: long * 0.96, attack: 0.3, release: 0.5, soft: 900 });
    }

    // The melody.
    const n = this.tune(song)[part.theme].get(at);
    if (n && part.lead !== null) {
      const lead = song.leads[part.lead], dur = six * n.len;
      if (part.lead === 0) {
        on(lead, n.midi, { gain: LEAD_GAIN[lead], dur: dur + six, release: 0.5, pan: 0.1 });
      } else {
        on(lead, n.midi - (lead === "horn" ? 12 : 0), { gain: LEAD_GAIN[lead], dur: dur * 0.94, attack: 0.045, release: 0.16, pan: 0.1 });
        // The light lead doubles it, which gives every note a clear beginning.
        on(song.leads[0], n.midi, { gain: LEAD_GAIN[song.leads[0]] * 0.5, dur, release: 0.4, pan: -0.1 });
      }
    }
  }
}

class Player {
  private ctx: BaseAudioContext;
  private band: Band;
  private fade: GainNode;
  private timer: ReturnType<typeof setInterval> | null = null;
  private mood: Mood;
  private song: Song;
  /** What comes next: the song now playing has faded at `faded`, and the next may begin at `at`. */
  private pending: { mood: Mood; song: Song; faded: number; at: number } | null = null;
  /** Notes still to be made for the song that's coming: a few each tick, so the page never stutters. */
  private todo: (() => void)[];
  private step = 0;
  private next = 0;

  constructor(ctx: BaseAudioContext, out: AudioNode, mood: Mood, song: Song) {
    this.ctx = ctx;
    this.mood = mood;
    this.song = song;
    this.fade = ctx.createGain();
    this.fade.gain.value = 0;
    this.fade.connect(out);
    this.band = new Band(ctx, this.fade);
    this.todo = this.band.needs(song);
  }

  get playing() { return this.timer !== null; }

  start() {
    if (this.timer) return;
    this.step = 0;
    this.next = 0;
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  private fadeTo(v: number, at: number, seconds: number) {
    const g = this.fade.gain;
    g.cancelScheduledValues(at);
    g.setValueAtTime(g.value, at);
    g.linearRampToValueAtTime(v, at + seconds);
  }

  stop(fadeS = 0.6) {
    if (!this.timer) return;
    this.fadeTo(0, this.ctx.currentTime, fadeS);
    clearInterval(this.timer); // what's already placed (LOOKAHEAD) plays out under the fade
    this.timer = null;
  }

  /** Fades out over `fadeS`, then waits `rest` seconds before the next song. */
  setMood(mood: Mood, song: Song, fadeS = 0.7, rest = 0) {
    if (mood === (this.pending?.mood ?? this.mood)) return;
    this.todo = this.band.needs(song);
    if (!this.timer) { this.mood = mood; this.song = song; this.pending = null; return; }
    const t = this.ctx.currentTime;
    this.fadeTo(0, t, fadeS);
    this.pending = { mood, song, faded: t + fadeS, at: t + fadeS + rest };
  }

  private tick() {
    const { ctx } = this;
    const began = performance.now();
    while (this.todo.length && performance.now() - began < 6) this.todo.pop()!();
    if (this.pending && ctx.currentTime >= this.pending.at && !this.todo.length) {
      this.mood = this.pending.mood;
      this.song = this.pending.song;
      this.pending = null;
      this.step = 0;
      this.next = 0;
    }
    if (!this.pending && this.todo.length) return;
    if (this.next === 0) {
      this.next = ctx.currentTime + 0.1;
      this.fadeTo(1, ctx.currentTime, this.mood === "over" ? 2 : 1);
    }
    // Woken after a long sleep: go on from now rather than rushing through the missed notes.
    if (this.next < ctx.currentTime - 0.2) this.next = ctx.currentTime + 0.05;
    while (this.next < ctx.currentTime + LOOKAHEAD && !(this.pending && this.next >= this.pending.faded)) {
      this.band.play(this.song, this.step, this.next);
      this.next += 60 / this.song.bpm / 4;
      this.step++;
    }
  }
}

let player: Player | null = null;
let wanted: Mood = "lobby";
let installed = false;
let lastBattle = -1;

/** The lobby always has its tune; each game draws a battle tune, never the one from last time. */
export function pickSong(mood: Mood, rand = Math.random): Song {
  if (mood !== "game") return mood === "over" ? OVER : LOBBY;
  let i = Math.floor(rand() * BATTLES.length);
  if (i === lastBattle) i = (i + 1 + Math.floor(rand() * (BATTLES.length - 1))) % BATTLES.length;
  lastBattle = i;
  return BATTLES[i];
}

/** Plays while the music volume is above 0 and audio is unlocked; stops (fading) otherwise. */
function sync(moodChanged = false, fadeS?: number, rest?: number) {
  const m = running();
  if (!m) return;
  const s = audioSettings.get();
  const on = volumeGain(s.music, s.muted) > 0;
  if (!player) {
    if (!on) return;
    player = new Player(m.ctx, m.music, wanted, pickSong(wanted));
  } else if (moodChanged) player.setMood(wanted, pickSong(wanted), fadeS, rest);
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
export function setMood(mood: Mood, fadeS?: number, rest?: number) {
  const changed = mood !== wanted;
  wanted = mood;
  sync(changed, fadeS, rest);
}

/** How soon the music is gone when a game ends; the jingle waits for it (s). */
export const HUSH = 0.35;
/** The jingles, the chord they end on included (s). */
const JINGLE = 3.5;

/** The result is up: the battle tune stops, the jingle (if there is one) has the stage, and then the closing tune comes in. */
export function gameOver(jingle: boolean) {
  setMood("over", HUSH, jingle ? JINGLE : 0);
}
