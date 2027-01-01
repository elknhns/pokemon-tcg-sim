/**
 * The band's instruments, for the music and the tuned sound effects. No audio
 * files: each note is computed once into a buffer and then played like a
 * sample, which is cheap on a phone (one node a note instead of a dozen).
 *
 * - struck things (piano, bell, wood, drums) are partials that die away at
 *   their own speed, as they do in real strings, wood and metal;
 * - plucked strings (guitar, harp, bass) are a burst of noise going round a
 *   delay line as long as the string (Karplus–Strong), the guitar's through
 *   its wooden body;
 * - held ones (strings, horn, flute) are several players slightly out of tune
 *   with each other, each with their own vibrato.
 *
 * A buffer serves the notes around it too (played a little faster or slower).
 */
export type Pitched = "piano" | "guitar" | "bell" | "harp" | "bass" | "strings" | "horn";
export type Drum = "taiko" | "snare" | "hat" | "wood" | "cymbal";
/** Not instruments but sounds of their own, made the same way: an electric arc, a snore. */
export type Noise = "arc" | "snore";
export type Instrument = Pitched | Drum | Noise;

/** Buffers are made at this rate, whatever the device's: nothing here needs more than 16 kHz. */
export const RATE = 32000;
/** One buffer for every this many half tones. */
const ZONE = 3;
const HELD = new Set<Instrument>(["strings", "horn"]);
/** They have one sound, whatever the note asked for (which only speeds it up or slows it down). */
const UNPITCHED = new Set<Instrument>(["taiko", "snare", "hat", "wood", "cymbal", "arc", "snore"]);

export const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/** A small seeded PRNG, so an instrument sounds the same on every visit. */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

/** [times the pitch, strength, seconds until it has died away] */
type Partial3 = readonly [ratio: number, gain: number, seconds: number];

function struck(f: number, partials: readonly Partial3[], seconds: number, strike: number, seed: number): Float32Array {
  const n = Math.round(seconds * RATE);
  const out = new Float32Array(n);
  for (const [ratio, gain, dies] of partials) {
    const w = (2 * Math.PI * f * ratio) / RATE;
    if (w > Math.PI * 0.9) continue;
    // A sine that decays, by recursion: two multiplications a sample.
    const r = Math.exp(-6.9 / (dies * RATE));
    const a = 2 * r * Math.cos(w), b = -r * r;
    let y1 = gain * r * Math.sin(w), y2 = 0;
    for (let i = 0, end = Math.min(n, Math.round(dies * 1.1 * RATE)); i < end; i++) {
      out[i] += y2;
      const y = a * y1 + b * y2;
      y2 = y1;
      y1 = y;
    }
  }
  // What strikes it: a few ms of soft noise.
  const rand = rng(seed);
  let low = 0;
  const hit = Math.round(0.012 * RATE);
  for (let i = 0; i < hit; i++) {
    low += (rand() * 2 - 1 - low) * 0.35;
    out[i] += low * strike * (1 - i / hit) ** 2;
  }
  return out;
}

/** A piano note: many partials, a little sharper the higher they are (stiff strings), each dying fast and then slowly as two strings drift apart. */
function piano(midi: number): Float32Array {
  const f = hz(midi), high = (midi - 60) / 12; // octaves above middle C
  const stiff = 0.0004 * 2 ** (high * 1.3), ring = 4.2 * 2 ** (-high * 0.75);
  const partials: Partial3[] = [];
  for (let n = 1; n <= 22; n++) {
    const ratio = n * Math.sqrt(1 + stiff * n * n) / Math.sqrt(1 + stiff);
    if (f * ratio > 9000) break;
    // The hammer strikes an eighth of the way along, which silences every eighth partial; felt takes off the top.
    const g = (Math.abs(Math.sin((Math.PI * n) / 8.3)) + 0.12) / n ** 0.95 / (1 + (f * ratio / 2600) ** 2);
    const dies = ring / (1 + 0.16 * (n - 1));
    partials.push([ratio, g, dies * 0.45], [ratio * 1.0006, g * 0.42, dies]);
  }
  const out = struck(f, partials, Math.min(3.2, ring * 1.05), 0.9, midi);
  for (let i = 0; i < 48; i++) out[i] *= i / 48; // the felt gives: no click
  return out;
}

/** The guitar's body: air and wood that ring along around these pitches. */
function body(d: Float32Array): Float32Array {
  const out = new Float32Array(d.length);
  for (const [f, q, g] of [[104, 9, 0.5], [205, 10, 0.55], [390, 8, 0.3], [620, 6, 0.2]] as const) {
    const w = (2 * Math.PI * f) / RATE, a = Math.sin(w) / (2 * q), c = Math.cos(w);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < d.length; i++) {
      const y = (a * (d[i] - x2) + 2 * c * y1 - (1 - a) * y2) / (1 + a);
      x2 = x1; x1 = d[i]; y2 = y1; y1 = y;
      out[i] += y * g * 2;
    }
  }
  for (let i = 0; i < d.length; i++) out[i] += d[i] * 0.75;
  return out;
}

/** A plucked string: `bright` 0–1 how hard the finger, `ring` seconds it sounds, `where` along the string it is plucked. */
function plucked(f: number, seconds: number, bright: number, ring: number, seed: number, where = 0): Float32Array {
  const n = Math.round(seconds * RATE);
  const out = new Float32Array(n);
  const damp = 0.5 - bright * 0.35;
  const period = RATE / f - damp; // the loop's filter is itself a little delay
  const len = Math.floor(period), frac = period - len;
  const line = new Float32Array(len + 1);
  const rand = rng(seed);
  let low = 0, mean = 0;
  for (let i = 0; i <= len; i++) {
    low += (rand() * 2 - 1 - low) * (0.25 + bright * 0.6);
    line[i] = low;
    mean += low / (len + 1);
  }
  for (let i = 0; i <= len; i++) line[i] -= mean;
  if (where) {
    const whole = line.slice(), off = Math.round(len * where);
    for (let i = 0; i <= len; i++) line[i] -= 0.85 * whole[(i + len + 1 - off) % (len + 1)];
  }
  const keep = Math.exp(-6.9 / (ring * f));
  let at = 0, last = 0;
  for (let i = 0; i < n; i++) {
    const a = line[at], b = line[(at + 1) % (len + 1)];
    // The oldest sample is `len + 1` old, the next one `len`: between them lies the exact length of the string.
    const x = a * frac + b * (1 - frac);
    last = keep * (x * (1 - damp) + last * damp);
    line[at] = last;
    out[i] = last;
    at = (at + 1) % (len + 1);
  }
  return out;
}

interface Section {
  /** Strength of the nth harmonic at this frequency. */
  harmonic: (n: number, f: number) => number;
  players: number;
  /** How far apart they tune, and how far their vibrato goes, in cents. */
  apart: number;
  vibrato: number;
  /** Air or bow hair beside the note. */
  air: number;
}

const near = (f: number, centre: number, width: number) => Math.exp(-(((f - centre) / width) ** 2));
const SECTIONS: Record<"strings" | "horn", Section> = {
  // The wooden body lifts a few bands; above 3 kHz it swallows, which keeps the section warm.
  strings: { harmonic: (n, f) => (1 / n) * (0.55 + 0.9 * near(f, 480, 220) + 0.6 * near(f, 1100, 380) + 0.35 * near(f, 2500, 700)) / (1 + (f / 3200) ** 3), players: 7, apart: 9, vibrato: 11, air: 0.012 },
  horn: { harmonic: (n, f) => (n === 1 ? 0.8 : 1 / n ** 0.75) * (0.6 + near(f, 520, 330)) / (1 + (f / 1500) ** 3), players: 3, apart: 5, vibrato: 4, air: 0.004 },
};

const TABLE = 2048;
const HELD_SECONDS = 4;

/** A section holding one note: left and right. */
function held(kind: "strings" | "horn", midi: number): Float32Array[] {
  const s = SECTIONS[kind], f = hz(midi), rand = rng(midi * 131 + kind.length);
  const table = new Float32Array(TABLE + 1);
  for (let h = 1; h <= 40 && f * h < RATE * 0.42; h++) {
    const g = s.harmonic(h, f * h), phase = rand() * 2 * Math.PI;
    if (g < 0.0005) continue;
    for (let i = 0; i <= TABLE; i++) table[i] += g * Math.sin((2 * Math.PI * h * i) / TABLE + phase);
  }
  const n = HELD_SECONDS * RATE, left = new Float32Array(n), right = new Float32Array(n);
  for (let p = 0; p < s.players; p++) {
    const side = s.players === 1 ? 0.5 : p / (s.players - 1);
    const l = Math.cos((side * Math.PI) / 2), r = Math.sin((side * Math.PI) / 2);
    const off = s.players === 1 ? 0 : (side - 0.5) * 2 * s.apart + (rand() - 0.5) * 2;
    const step = (TABLE * f * 2 ** (off / 1200)) / RATE;
    const rate = (2 * Math.PI * (4.6 + rand() * 1.3)) / RATE, start = rand() * 6;
    const depth = (s.vibrato / 1200) * Math.LN2;
    let phase = rand() * TABLE, pace = step;
    for (let i = 0; i < n; i++) {
      // The vibrato only comes once the note stands.
      if (i % 32 === 0) pace = step * (1 + depth * Math.min(1, i / (RATE * 0.5)) * Math.sin(start + i * rate));
      phase += pace;
      if (phase >= TABLE) phase -= TABLE;
      const k = phase | 0, v = table[k] + (table[k + 1] - table[k]) * (phase - k);
      left[i] += v * l;
      right[i] += v * r;
    }
  }
  let low = 0, lower = 0;
  const air = s.air * s.players * 4;
  for (let i = 0; i < n; i++) {
    const w = rand() * 2 - 1;
    low += (w - low) * 0.4;
    lower += (low - lower) * 0.08;
    left[i] += (low - lower) * air;
    right[i] += (low - lower) * air;
  }
  return [left, right];
}

function drum(kind: Drum): Float32Array {
  const rand = rng(kind.length * 7919 + kind.charCodeAt(0));
  const seconds = { taiko: 1.3, snare: 0.32, wood: 0.18, hat: 0.1, cymbal: 2.6 }[kind];
  const n = Math.round(seconds * RATE), out = new Float32Array(n);
  if (kind === "wood") return struck(880, [[1, 1, 0.11], [2.7, 0.45, 0.05], [5.2, 0.15, 0.025]], seconds, 0.5, 5);
  if (kind === "taiko" || kind === "snare") {
    const [f, drop, length] = kind === "taiko" ? [64, 0.7, 1.1] : [182, 0.25, 0.2];
    // A skin: its tone drops as it comes to rest, and its modes are no harmonics.
    for (const [ratio, gain, dies] of [[1, 1, length], [1.59, 0.5, length * 0.5], [2.14, 0.34, length * 0.35], [2.92, 0.2, length * 0.22], [4.1, 0.12, length * 0.14]] as const) {
      let phase = 0;
      for (let i = 0; i < n; i++) {
        const t = i / RATE;
        phase += (2 * Math.PI * f * ratio * (1 + drop * Math.exp(-t * 32))) / RATE;
        out[i] += gain * Math.sin(phase) * Math.exp((-6.9 * t) / dies) * Math.min(1, t / 0.0015);
      }
    }
    let low = 0, lower = 0;
    for (let i = 0; i < n; i++) {
      const w = rand() * 2 - 1, t = i / RATE;
      if (kind === "taiko") {
        low += (w - low) * 0.16;
        out[i] += low * 1.9 * Math.exp(-t * 42);
      } else {
        // The wires under a snare: a bright rattle that outlasts the skin.
        low += (w - low) * 0.75;
        lower += (low - lower) * 0.2;
        out[i] += (low - lower) * 1.5 * (0.7 * Math.exp(-t * 20) + 0.5 * Math.exp(-t * 90));
      }
    }
    return out;
  }
  // A hi-hat closed, or a cymbal: bright noise with the lows taken off.
  let low = 0, soft = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE, w = rand() * 2 - 1;
    low += (w - low) * 0.45;
    const level = kind === "hat" ? Math.exp(-t * 70) : Math.min(1, t / 0.006) * Math.exp(-t * 2.4);
    soft += (w - low - soft) * 0.75;
    out[i] = soft * level;
  }
  return out;
}

/** Rings at a few pitches whatever is sent through it: a throat, or the air around a spark. */
function formants(d: Float32Array, bands: readonly (readonly [f: number, q: number, gain: number])[]): Float32Array {
  const out = new Float32Array(d.length);
  for (const [f, q, g] of bands) {
    const w = (2 * Math.PI * f) / RATE, a = Math.sin(w) / (2 * q), c = Math.cos(w);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < d.length; i++) {
      const y = (a * (d[i] - x2) + 2 * c * y1 - (1 - a) * y2) / (1 + a);
      x2 = x1; x1 = d[i]; y2 = y1; y1 = y;
      out[i] += y * g;
    }
  }
  return out;
}

/** An electric shock: a spark for every half wave of the mains (100 a second), in three jolts that don't keep still. */
function arc(): Float32Array {
  const rand = rng(4711), n = Math.round(0.72 * RATE), sparks = new Float32Array(n), hum = new Float32Array(n);
  for (const [from, to, loud] of [[0, 0.17, 1], [0.225, 0.3, 0.75], [0.35, 0.66, 0.95]] as const) {
    for (let t = from; t < to; t += 0.01 * (0.93 + rand() * 0.14)) {
      const at = Math.round(t * RATE), g = loud * (0.35 + rand() * 0.65) * Math.min(1, (to - t) * 14 + 0.15);
      for (let i = 0; i < RATE * 0.009 && at + i < n; i++) sparks[at + i] += (rand() * 2 - 1) * g * Math.exp((-i / RATE) * 420);
      for (let i = 0; i < RATE * 0.01 && at + i < n; i++) hum[at + i] += g * (1 - i / (RATE * 0.005));
    }
  }
  const out = formants(sparks, [[1500, 1.2, 0.8], [3400, 1.4, 1.1], [7200, 1.5, 0.9]]);
  const low = formants(hum, [[210, 1.5, 0.35], [640, 2, 0.3]]);
  for (let i = 0; i < n; i++) out[i] += low[i];
  return out;
}

/** A snore: the palate flutters as the breath is drawn in, then it goes out again softly. */
function snore(): Float32Array {
  const rand = rng(99), n = Math.round(1.5 * RATE), flutter = new Float32Array(n), air = new Float32Array(n);
  const swell = (t: number, from: number, to: number) => (t < from || t > to ? 0 : Math.sin((Math.PI * (t - from)) / (to - from)) ** 0.8);
  for (let t = 0.02; t < 0.72; t += (1 / (44 + 16 * Math.sin((Math.PI * t) / 0.72))) * (0.94 + rand() * 0.12)) {
    const at = Math.round(t * RATE), g = swell(t, 0, 0.74) * (0.75 + rand() * 0.25);
    for (let i = 0; i < RATE * 0.012 && at + i < n; i++) flutter[at + i] += g * (1 - i / (RATE * 0.0045)) * Math.exp((-i / RATE) * 220) * (1 + (rand() - 0.5) * 0.7);
  }
  for (let i = 0; i < n; i++) { const t = i / RATE; air[i] = (rand() * 2 - 1) * (0.1 * swell(t, 0, 0.76) + 0.16 * swell(t, 0.86, 1.48)); }
  const out = formants(flutter, [[190, 3, 1], [460, 4, 0.9], [1150, 5, 0.45], [2300, 5, 0.16]]);
  const breath = formants(air, [[620, 1.6, 0.8], [1700, 2, 0.5]]);
  for (let i = 0; i < n; i++) out[i] += breath[i];
  return out;
}

/** One note of an instrument as samples: one channel, or two for a section. */
export function renderNote(inst: Instrument, midi: number): Float32Array[] {
  const f = hz(midi);
  let ch: Float32Array[];
  switch (inst) {
    case "piano": ch = [piano(midi)]; break;
    case "guitar": ch = [body(plucked(f, 2.6, 0.85, 3.4 * 2 ** ((52 - midi) / 24), midi, 0.17))]; break;
    case "bell": ch = [struck(f, [[1, 1, 1.9], [2.76, 0.34, 0.9], [5.4, 0.16, 0.45], [8.93, 0.07, 0.2]], 2, 0.1, midi)]; break;
    case "harp": ch = [plucked(f, 2.2, 0.55, 2.4, midi)]; break;
    case "bass": ch = [plucked(f, 1.6, 0.3, 1.5, midi)]; break;
    case "strings": case "horn": ch = held(inst, midi); break;
    case "arc": ch = [arc()]; break;
    case "snore": ch = [snore()]; break;
    default: ch = [drum(inst)];
  }
  // The same strength for every one: struck ones by their peak, held ones by how loud they are all along.
  let peak = 0, sum = 0;
  for (const c of ch) for (const v of c) { peak = Math.max(peak, Math.abs(v)); sum += v * v; }
  const rms = Math.sqrt(sum / (ch.length * ch[0].length));
  const g = HELD.has(inst) ? 0.22 / rms : 0.9 / peak;
  for (const c of ch) {
    for (let i = 0; i < c.length; i++) c[i] *= g;
    // No click where the buffer ends.
    const tail = Math.min(c.length, Math.round(0.03 * RATE));
    for (let i = 0; i < tail; i++) c[c.length - 1 - i] *= i / tail;
  }
  return ch;
}

const zoneOf = (inst: Instrument, midi: number) => (UNPITCHED.has(inst) ? 60 : Math.round(midi / ZONE) * ZONE);

let kept: { ctx: BaseAudioContext; buffers: Map<string, AudioBuffer> } | null = null;

/** The buffer for a note, made on first use, and how fast to play it. */
export function sample(ctx: BaseAudioContext, inst: Instrument, midi: number): { buffer: AudioBuffer; rate: number } {
  if (kept?.ctx !== ctx) kept = { ctx, buffers: new Map() };
  const zone = zoneOf(inst, midi), key = `${inst}${zone}`;
  let buffer = kept.buffers.get(key);
  if (!buffer) {
    const ch = renderNote(inst, zone);
    buffer = ctx.createBuffer(ch.length, ch[0].length, RATE);
    ch.forEach((c, i) => buffer!.getChannelData(i).set(c));
    kept.buffers.set(key, buffer);
  }
  return { buffer, rate: 2 ** ((midi - zone) / 12) };
}

export interface NoteOpts {
  gain: number;
  /** Seconds a held note lasts, or after which a struck one is damped (left to ring without it). */
  dur?: number;
  /** Seconds to its full strength (held ones). */
  attack?: number;
  /** Seconds to die away after `dur`. */
  release?: number;
  /** −1 left to 1 right. */
  pan?: number;
  /** Takes off what's above this (Hz): softer playing. */
  soft?: number;
}

/** Plays a note at `t`. Returns its source (its `onended` is free to use) and the nodes to let go of then. */
export function playNote(ctx: BaseAudioContext, out: AudioNode, inst: Instrument, midi: number, t: number, o: NoteOpts): { src: AudioBufferSourceNode; nodes: AudioNode[] } {
  const { buffer, rate } = sample(ctx, inst, midi);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.playbackRate.value = rate;
  const g = ctx.createGain();
  const nodes: AudioNode[] = [src, g];
  let tail: AudioNode = src;
  if (o.soft) {
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = o.soft;
    lp.Q.value = -3;
    tail = tail.connect(lp);
    nodes.push(lp);
  }
  tail.connect(g);
  if (o.pan && typeof ctx.createStereoPanner === "function") {
    const p = ctx.createStereoPanner();
    p.pan.value = o.pan;
    g.connect(p).connect(out);
    nodes.push(p);
  } else g.connect(out);

  const whole = buffer.duration / rate;
  const isHeld = HELD.has(inst);
  const release = o.release ?? (isHeld ? 0.25 : 0.12);
  const dur = Math.min(o.dur ?? whole, whole - (isHeld ? release : 0));
  if (isHeld) {
    const attack = Math.min(o.attack ?? 0.06, dur * 0.7);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(o.gain, t + attack);
  } else g.gain.setValueAtTime(o.gain, t);
  if (isHeld || o.dur !== undefined) {
    g.gain.setValueAtTime(o.gain, t + dur);
    g.gain.linearRampToValueAtTime(0, t + dur + release);
  }
  src.start(t);
  src.stop(t + Math.min(whole, dur + release) + 0.02);
  src.onended = () => nodes.forEach((x) => x.disconnect());
  return { src, nodes };
}

/** A hall's echo, darker the longer it takes to come back. */
export function hallBuffer(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const n = Math.round(ctx.sampleRate * seconds), buf = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    let low = 0;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      low += (Math.random() * 2 - 1 - low) * (0.55 - 0.4 * t);
      d[i] = low * (1 - t) ** 3.2;
    }
  }
  return buf;
}
