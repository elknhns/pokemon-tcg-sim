/**
 * The one AudioContext, and its mixer:
 *
 *   sfx bus ──┐
 *             ├─ master ─ compressor ─ speakers
 *   music bus ┘
 *
 * Browsers only let audio start from a user gesture (iOS Safari is the
 * strictest), so nothing is created at import: `unlock()` runs from the
 * first tap/click/key (AudioRoot installs the listeners). Until then every
 * sound is silently skipped. The compressor keeps a burst of sounds (a whole
 * hand dealt, an attack with its hit and Knock Out) from clipping.
 */
import { audioSettings, volumeGain } from "./settings";

export interface Mixer {
  ctx: AudioContext;
  sfx: GainNode;
  music: GainNode;
  master: GainNode;
}

let mixer: Mixer | null = null;
const readyListeners = new Set<(m: Mixer) => void>();

type AnyWindow = Window & { webkitAudioContext?: typeof AudioContext };

function create(): Mixer | null {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext ?? (window as AnyWindow).webkitAudioContext;
  if (!Ctor) return null;
  let ctx: AudioContext;
  try { ctx = new Ctor({ latencyHint: "interactive" }); } catch { return null; }
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.knee.value = 12;
  comp.ratio.value = 6;
  comp.attack.value = 0.004;
  comp.release.value = 0.2;
  const master = ctx.createGain();
  master.gain.value = 0.9;
  const sfx = ctx.createGain();
  const music = ctx.createGain();
  sfx.connect(master);
  music.connect(master);
  master.connect(comp);
  comp.connect(ctx.destination);
  const m = { ctx, sfx, music, master };
  applyVolumes(m, true);
  audioSettings.subscribe(() => applyVolumes(m));
  return m;
}

function applyVolumes(m: Mixer, now = false) {
  const s = audioSettings.get();
  const t = m.ctx.currentTime;
  for (const [node, v] of [[m.sfx, volumeGain(s.sfx, s.muted)], [m.music, volumeGain(s.music, s.muted)]] as const) {
    node.gain.cancelScheduledValues(t);
    if (now) node.gain.value = v;
    else {
      node.gain.setValueAtTime(node.gain.value, t);
      node.gain.linearRampToValueAtTime(v, t + 0.08); // no zipper noise while a slider is dragged
    }
  }
}

/** Call from inside a user gesture: makes (or wakes) the context. Safe to call on every gesture. */
export function unlock() {
  if (!mixer) {
    mixer = create();
    if (!mixer) return;
    // Old iOS only opens the output once something has played inside the gesture: one silent sample.
    try {
      const b = mixer.ctx.createBuffer(1, 1, 22050);
      const s = mixer.ctx.createBufferSource();
      s.buffer = b;
      s.connect(mixer.ctx.destination);
      s.start(0);
    } catch { /* not needed elsewhere */ }
  }
  const m = mixer;
  if (m.ctx.state !== "running" && !hiddenNow()) {
    m.ctx.resume().then(() => readyListeners.forEach((fn) => fn(m))).catch(() => {});
  } else if (m.ctx.state === "running") readyListeners.forEach((fn) => fn(m));
}

/** The mixer, if audio has been unlocked and is running (sounds are skipped otherwise). */
export function running(): Mixer | null {
  return mixer && mixer.ctx.state === "running" ? mixer : null;
}

/** Called each time the context starts running after a gesture (music starts from here). */
export function onReady(fn: (m: Mixer) => void) {
  readyListeners.add(fn);
  if (mixer?.ctx.state === "running") fn(mixer);
  return () => { readyListeners.delete(fn); };
}

const hiddenNow = () => typeof document !== "undefined" && document.visibilityState === "hidden";

/** A hidden tab goes quiet (music pauses where it is); it wakes when shown again. */
export function setHidden(hidden: boolean) {
  const m = mixer;
  if (!m) return;
  if (hidden) { if (m.ctx.state === "running") m.ctx.suspend().catch(() => {}); }
  else if (m.ctx.state !== "running" && m.ctx.state !== "closed") {
    m.ctx.resume().then(() => readyListeners.forEach((fn) => fn(m))).catch(() => {});
  }
}

export const isHidden = hiddenNow;
