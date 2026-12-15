"use client";
/** Match log, newest at the bottom, auto-scrolled. Text comes from describe.ts. */
import { useEffect, useRef } from "react";
import type { LogEntry } from "@/client/net/room-client";
import { eventText } from "../describe";

export function GameLog({ log }: { log: LogEntry[] }) {
  const box = useRef<HTMLOListElement>(null);
  const lines = log.map(({ e, v, prev }) => eventText(e, { ...v, prev })).filter((l): l is string => !!l);
  useEffect(() => {
    const el = box.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines.length]);
  return (
    <ol ref={box} className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto pr-1 text-[13px] leading-snug text-slate-400">
      {lines.length === 0 && <li>Belum ada kejadian.</li>}
      {lines.map((l, i) => (
        <li key={i} className={l.startsWith("—") ? "pt-1 text-xs font-semibold text-slate-500" : l.startsWith("Kamu") ? "text-slate-200" : ""}>{l}</li>
      ))}
    </ol>
  );
}
