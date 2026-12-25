"use client";
import { useEffect, useRef } from "react";

/** Nothing touched and nothing happening for this long: let the phone sleep after all. */
export const IDLE_MS = 10 * 60_000;

/** Keeps the screen on until `stop`, or until IDLE_MS after the last `alive`. */
export function keepAwake(): { alive: () => void; stop: () => void } {
  let lock: WakeLockSentinel | null = null;
  let asking = false, wanted = true;
  let idle: ReturnType<typeof setTimeout>;
  const take = async () => {
    if (asking || document.hidden || (lock && !lock.released)) return;
    asking = true;
    // Refused on low battery, missing in old browsers: the phone's own setting then stands.
    const got = await navigator.wakeLock?.request("screen").catch(() => null) ?? null;
    asking = false;
    if (wanted) lock = got;
    else void got?.release();
  };
  const drop = () => { wanted = false; void lock?.release(); lock = null; };
  const alive = () => {
    clearTimeout(idle);
    idle = setTimeout(drop, IDLE_MS);
    wanted = true;
    void take();
  };
  // Browsers drop the lock when the page is hidden: take it again on return.
  const seen = () => { if (!document.hidden) alive(); };
  // Safari refuses until the page has been touched, and a touch counts only once it ends.
  addEventListener("pointerup", alive);
  document.addEventListener("visibilitychange", seen);
  alive();
  return {
    alive,
    stop: () => {
      clearTimeout(idle);
      drop();
      removeEventListener("pointerup", alive);
      document.removeEventListener("visibilitychange", seen);
    },
  };
}

/** While `active`, a phone doesn't lock during the opponent's turn. `beat` changes whenever something happens. */
export function useAwake(active: boolean, beat?: unknown): void {
  const awake = useRef<ReturnType<typeof keepAwake> | null>(null);
  useEffect(() => {
    if (!active) return;
    const a = awake.current = keepAwake();
    return () => { a.stop(); awake.current = null; };
  }, [active]);
  useEffect(() => awake.current?.alive(), [beat]);
}
