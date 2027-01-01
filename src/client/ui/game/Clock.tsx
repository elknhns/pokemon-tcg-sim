"use client";
/**
 * Chess clock for one player: the server sends each seat's time left with
 * every room message (as of sending) and whose clock runs; this counts the
 * running one down from when that message arrived. Server time decides a loss.
 */
import { useEffect, useState } from "react";
import type { PlayerId } from "@/engine";
import type { RoomView } from "@/server/protocol";

/** Under this, the clock turns red. */
const LOW_MS = 60_000;

export function msLeft(clock: RoomView["clock"], at: number, p: PlayerId, now: number): number {
  if (!clock) return 0;
  return Math.max(0, clock.left[p] - (clock.running === p ? now - at : 0));
}

export const formatClock = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

export function Clock({ clock, at, player, className = "" }: { clock: RoomView["clock"]; at: number; player: PlayerId; className?: string }) {
  const running = clock?.running === player;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [running]);
  if (!clock) return null;
  const ms = msLeft(clock, at, player, running ? now : at);
  const low = ms < LOW_MS;
  return (
    <span role="timer" aria-label={`Sisa waktu ${formatClock(ms)}`}
      className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[12px] font-bold tabular-nums ring-1 ${
        running ? (low ? "bg-red-600/90 text-white ring-red-300 animate-pulse" : "bg-[#F5C443] text-slate-950 ring-[#F5C443]")
          : low ? "text-red-300 ring-red-400/40" : "text-slate-300 ring-white/15"} ${className}`}>
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden><circle cx="12" cy="13.5" r="8" /><path d="M12 9.5v4l2.5 2M9.5 2.5h5" /></svg>{formatClock(ms)}
    </span>
  );
}
