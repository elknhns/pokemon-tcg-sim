import { describe, expect, it } from "vitest";
import { AUDIO_DEFAULTS, AUDIO_KEY, audioSettings, clampVolume, parseSettings, volumeGain } from "./settings";
import { eventSfx, hitStrength, updateSfx } from "./events";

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
});
