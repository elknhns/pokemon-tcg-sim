/**
 * Sound settings: two volumes (0–100) and a mute, kept in localStorage.
 * The pure parts (parse, clamp, gain curve) are tested; the store is a tiny
 * external store for `useSyncExternalStore` (the server snapshot is the
 * defaults, so the first client render matches the HTML and doesn't warn).
 */
export interface AudioSettings {
  /** Sound effects volume, 0–100. */
  sfx: number;
  /** Background music volume, 0–100. */
  music: number;
  muted: boolean;
}

export const AUDIO_DEFAULTS: AudioSettings = { sfx: 70, music: 40, muted: false };
export const AUDIO_KEY = "tcg.audio";

/** A volume from anything: a whole number in 0–100, or `fallback` when it isn't a number. */
export function clampVolume(n: unknown, fallback: number): number {
  const x = typeof n === "number" ? n : typeof n === "string" && n.trim() !== "" ? Number(n) : NaN;
  if (!Number.isFinite(x)) return fallback;
  return Math.round(Math.min(100, Math.max(0, x)));
}

/** Settings from what localStorage held (missing, broken or partial data falls back to the defaults). */
export function parseSettings(raw: string | null | undefined): AudioSettings {
  if (!raw) return { ...AUDIO_DEFAULTS };
  let o: unknown;
  try { o = JSON.parse(raw); } catch { return { ...AUDIO_DEFAULTS }; }
  if (!o || typeof o !== "object") return { ...AUDIO_DEFAULTS };
  const r = o as Record<string, unknown>;
  return {
    sfx: clampVolume(r.sfx, AUDIO_DEFAULTS.sfx),
    music: clampVolume(r.music, AUDIO_DEFAULTS.music),
    muted: typeof r.muted === "boolean" ? r.muted : AUDIO_DEFAULTS.muted,
  };
}

/**
 * A slider value as a gain. Loudness is heard roughly logarithmically, so a square
 * curve makes the slider's middle sound like the middle; 0 is true silence.
 */
export const volumeGain = (v: number, muted = false) => (muted ? 0 : (clampVolume(v, 0) / 100) ** 2);

// ── Store ────────────────────────────────────────────────────────────────────
let current: AudioSettings | null = null;
const listeners = new Set<() => void>();

function load(): AudioSettings {
  if (current) return current;
  try { current = parseSettings(typeof localStorage === "undefined" ? null : localStorage.getItem(AUDIO_KEY)); }
  catch { current = { ...AUDIO_DEFAULTS }; }
  return current;
}

export const audioSettings = {
  get: (): AudioSettings => load(),
  getServer: (): AudioSettings => AUDIO_DEFAULTS,
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  },
  set(patch: Partial<AudioSettings>) {
    const prev = load();
    const next: AudioSettings = {
      sfx: patch.sfx === undefined ? prev.sfx : clampVolume(patch.sfx, prev.sfx),
      music: patch.music === undefined ? prev.music : clampVolume(patch.music, prev.music),
      muted: patch.muted ?? prev.muted,
    };
    if (next.sfx === prev.sfx && next.music === prev.music && next.muted === prev.muted) return;
    current = next;
    try { localStorage.setItem(AUDIO_KEY, JSON.stringify(next)); } catch { /* private mode: still applies for this visit */ }
    listeners.forEach((fn) => fn());
  },
};
