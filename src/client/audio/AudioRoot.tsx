"use client";
/**
 * Mounted once in the root layout (so it survives route changes): unlocks
 * audio on the first gesture, starts the music, pauses everything while the
 * tab is hidden, and gives every button a soft click. A button can pick its
 * own sound with `data-sfx="confirm"` (or `"off"`); the app's primary yellow
 * buttons confirm by default.
 */
import { useEffect } from "react";
import { setHidden, unlock } from "./engine";
import { initMusic } from "./music";
import { sfx, type SfxName } from "./sfx";

const GESTURES = ["pointerdown", "touchend", "keydown", "click"] as const;

export function AudioRoot() {
  useEffect(() => {
    initMusic();
    const wake = () => unlock();
    for (const g of GESTURES) document.addEventListener(g, wake, { capture: true, passive: true });
    const vis = () => setHidden(document.visibilityState === "hidden");
    document.addEventListener("visibilitychange", vis);

    const click = (e: MouseEvent) => {
      const el = (e.target as Element | null)?.closest?.("button, a[href], [role='button']");
      if (!el || (el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true") return;
      const own = el.getAttribute("data-sfx");
      if (own === "off") return;
      const name: SfxName = own === "confirm" ? "confirm" : own === "tap" ? "tap" : /\bbg-\[#F5C443\]/.test(el.getAttribute("class") ?? "") ? "confirm" : "tap";
      sfx(name);
    };
    document.addEventListener("click", click, true);
    return () => {
      for (const g of GESTURES) document.removeEventListener(g, wake, { capture: true });
      document.removeEventListener("visibilitychange", vis);
      document.removeEventListener("click", click, true);
    };
  }, []);
  return null;
}
