import { cryGain } from "./cries";
import { describe, expect, it } from "vitest";
import { AUDIO_DEFAULTS, AUDIO_KEY, audioSettings, clampVolume, parseSettings, volumeGain } from "./settings";
import { eventSfx, hitStrength, hitTier, updateSfx } from "./events";

describe("audio settings", () => {
  it("clamps volumes to whole numbers in 0–100", () => {
    expect(clampVolume(150, 5)).toBe(100);
    expect(clampVolume(-3, 5)).toBe(0);
    expect(clampVolume(42.6, 5)).toBe(43);
    expect(clampVolume("30", 5)).toBe(30);
    expect(clampVolume("loud", 5)).toBe(5);
    expect(clampVolume(NaN, 5)).toBe(5);
    expect(clampVolume(undefined, 5)).toBe(5);
  });

  it("falls back to the defaults for missing or broken data", () => {
    expect(parseSettings(null)).toEqual(AUDIO_DEFAULTS);
    expect(parseSettings("{not json")).toEqual(AUDIO_DEFAULTS);
    expect(parseSettings("42")).toEqual(AUDIO_DEFAULTS);
    expect(parseSettings(JSON.stringify({ sfx: 10 }))).toEqual({ ...AUDIO_DEFAULTS, sfx: 10 });
    expect(parseSettings(JSON.stringify({ sfx: 999, music: -1, muted: "yes" }))).toEqual({ sfx: 100, music: 0, muted: false });
  });

  it("defaults to effects 70, music 40", () => {
    expect(AUDIO_DEFAULTS).toEqual({ sfx: 70, music: 40, muted: false });
  });

  it("maps a slider to a gain on a square curve; mute and 0 are silent", () => {
    expect(volumeGain(0)).toBe(0);
    expect(volumeGain(100)).toBe(1);
    expect(volumeGain(50)).toBeCloseTo(0.25);
    expect(volumeGain(80, true)).toBe(0);
  });

  it("persists changes to localStorage and tells subscribers", () => {
    let calls = 0;
    const off = audioSettings.subscribe(() => calls++);
    audioSettings.set({ sfx: 120, music: 25 });
    expect(audioSettings.get()).toEqual({ sfx: 100, music: 25, muted: false });
    expect(JSON.parse(localStorage.getItem(AUDIO_KEY)!)).toEqual({ sfx: 100, music: 25, muted: false });
    audioSettings.set({ sfx: 100 }); // no change: no notification
    expect(calls).toBe(1);
    off();
    audioSettings.set({ ...AUDIO_DEFAULTS });
  });
});

describe("event sounds", () => {
  it("maps the events no overlay sounds itself", () => {
    expect(eventSfx({ t: "retreat", player: 0, from: "a", to: "b", discarded: [] })).toBe("swap");
    expect(eventSfx({ t: "switch", player: 1, from: "a", to: "b" })).toBe("swap");
    expect(eventSfx({ t: "heal", target: "a", amount: 30 })).toBe("heal");
    expect(eventSfx({ t: "heal", target: "a", amount: 0 })).toBeNull();
    expect(eventSfx({ t: "condition", target: "a", condition: "Poisoned", removed: false })).toBe("status");
    expect(eventSfx({ t: "condition", target: "a", condition: "Poisoned", removed: true })).toBeNull();
    expect(eventSfx({ t: "nothingFound", player: 0, owner: 0, zone: "deck" })).toBe("nothing");
    // Animated (and sounded) elsewhere.
    expect(eventSfx({ t: "attack", player: 0, pokemon: "a", index: 0, name: "x" })).toBeNull();
    expect(eventSfx({ t: "draw", player: 0, cards: ["c"] })).toBeNull();
    expect(eventSfx({ t: "ko", player: 0, pokemon: "a" })).toBeNull();
  });

  it("sounds each kind once per update", () => {
    expect(updateSfx([
      { t: "heal", target: "a", amount: 20 },
      { t: "heal", target: "b", amount: 20 },
      { t: "switch", player: 0, from: "a", to: "b" },
      { t: "draw", player: 0, cards: [] },
    ])).toEqual(["heal", "swap"]);
  });

  it("scales a hit with its damage, within bounds", () => {
    expect(hitStrength(10)).toBe(0.55);
    expect(hitStrength(60)).toBeGreaterThan(hitStrength(30));
    expect(hitStrength(400)).toBe(1.6);
  });

  it("steps a hit up at 60, 130 and 220 damage", () => {
    expect([0, 10, 50, 60, 120, 130, 210, 220, 350].map(hitTier)).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4]);
  });
});

describe("music", async () => {
  const { BATTLES, LOBBY, OVER, PASS, chordPcs, keyScale, pickSong, readTune } = await import("./music");
  const SONGS = [LOBBY, OVER, ...BATTLES];
  const themes = SONGS.flatMap((song) => [song.a, song.b].map((theme, i) => ({ song, theme, name: `${song.name} ${"AB"[i]}` })));

  it("has well-formed tunes: 16-step patterns, and bars that are exactly full", () => {
    for (const song of SONGS) {
      for (const p of [song.bass, song.taiko, song.snare, song.hat, song.strum, song.fill, song.figure]) expect(p, song.name).toHaveLength(16);
    }
    for (const { theme, name } of themes) {
      expect(theme.chords.split(" "), name).toHaveLength(8);
      expect(theme.tune, name).toHaveLength(8);
      theme.tune.forEach((bar) => expect(bar.split(" ").reduce((n, w) => n + Number(w.split(":")[1]), 0), `${name}: ${bar}`).toBe(16));
      expect(Math.max(...readTune(theme.tune).map((n) => n.at))).toBeLessThan(PASS);
    }
  });

  it("lands on a note of the chord at the start and middle of each bar, and stays in the key or the chord elsewhere", () => {
    for (const { song, theme, name } of themes) {
      for (const n of readTune(theme.tune)) {
        const bar = Math.floor(n.at / 16), chord: number[] = chordPcs(theme.chords.split(" ")[bar]);
        expect(n.at % 8 === 0 ? chord : [...keyScale(song.key), ...chord], `${name}, bar ${bar + 1}, step ${n.at % 16}`).toContain(n.midi % 12);
      }
    }
  });

  it("keeps D, E, G and A in every key, for the sound effects", () => {
    for (const song of SONGS) for (const pc of [2, 4, 7, 9]) expect(keyScale(song.key), song.name).toContain(pc);
  });

  it("keeps the lobby tune and never draws the same battle tune twice running", () => {
    expect(pickSong("lobby")).toBe(LOBBY);
    expect(pickSong("over")).toBe(OVER);
    let prev = pickSong("game", () => 0);
    for (let i = 0; i < 50; i++) {
      const next = pickSong("game", () => (i * 0.37) % 1);
      expect(next).not.toBe(prev);
      prev = next;
    }
  });
});

describe("instruments", async () => {
  const { RATE, hz, renderNote } = await import("./instruments");

  /** The pitch heard, by how far the sound must be shifted to match itself. */
  function pitchOf(d: Float32Array, about: number) {
    const from = Math.round(RATE * 0.15), n = 6000, mid = RATE / about;
    const match = (lag: number) => { let s = 0; for (let i = from; i < from + n; i++) s += d[i] * d[i + lag]; return s; };
    let best = 0, lag = 0;
    for (let l = Math.floor(mid * 0.94); l <= Math.ceil(mid * 1.06); l++) { const s = match(l); if (s > best) { best = s; lag = l; } }
    const [a, b, c] = [match(lag - 1), match(lag), match(lag + 1)];
    return RATE / (lag + (a - c) / (2 * (a - 2 * b + c)));
  }

  it("plays in tune", () => {
    for (const [inst, midis] of [["harp", [51, 60, 72, 81]], ["bass", [30, 36, 42]], ["piano", [45, 60, 72, 84]], ["guitar", [45, 57, 69]], ["horn", [51, 63]]] as const) {
      for (const midi of midis) {
        const cents = 1200 * Math.log2(pitchOf(renderNote(inst, midi)[0], hz(midi)) / hz(midi));
        expect(Math.abs(cents), `${inst} ${midi}: ${cents.toFixed(1)} cents`).toBeLessThan(12);
      }
    }
  });

  it("gives every instrument a sound that neither clips nor ends in a click", () => {
    for (const inst of ["piano", "guitar", "bell", "harp", "bass", "strings", "horn", "taiko", "snare", "hat", "wood", "cymbal", "arc", "snore"] as const) {
      for (const d of renderNote(inst, 60)) {
        let peak = 0;
        for (const x of d) peak = Math.max(peak, Math.abs(x));
        expect(peak, inst).toBeGreaterThan(0.3);
        expect(peak, inst).toBeLessThan(1.5);
        expect(Math.abs(d[d.length - 1]), inst).toBeLessThan(0.001);
      }
    }
  });
});

describe("cries", () => {
  const tone = (amp: number, seconds = 0.5) => Float32Array.from({ length: 32000 * seconds }, (_, i) => amp * Math.sin(i / 8));
  const played = (d: Float32Array) => cryGain(d, 32000) * Math.max(...d);

  it("plays a loud and a quiet recording equally loud", () => {
    expect(played(tone(0.9))).toBeCloseTo(played(tone(0.2)), 3);
    // Silence around a cry doesn't make it louder.
    const padded = new Float32Array(32000);
    padded.set(tone(0.5, 0.3), 8000);
    expect(cryGain(padded, 32000)).toBeCloseTo(cryGain(tone(0.5), 32000), 2);
  });
  it("doesn't raise what is nearly silent without end", () => {
    expect(cryGain(tone(0.0001), 32000)).toBeLessThanOrEqual(0.6);
    expect(cryGain(new Float32Array(100), 32000)).toBe(0);
  });
});
