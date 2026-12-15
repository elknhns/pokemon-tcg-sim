"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { isPvpEnabled } from "@/legacy/lib/supabase";
import { Button } from "@/components/ui/button";

function randomCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
}

const inputClass =
  "rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-amber-400 focus:outline-none";

/** Lobby for online PvP: pick a name, generate or enter a Room ID, then host or
 *  join. Decks are chosen inside the room (simultaneously and in secret). */
export function OnlineLobby() {
  const router = useRouter();
  const enabled = isPvpEnabled();
  const [name, setName] = useState("Player");
  const [room, setRoom] = useState("");

  const go = (rid: string) =>
    router.push(
      `/play/online?room=${encodeURIComponent(rid)}&name=${encodeURIComponent(name || "Player")}`,
    );

  if (!enabled) {
    return (
      <p className="rounded-lg border border-slate-800 bg-slate-900/60 p-4 text-center text-xs text-slate-500">
        Online play is unavailable. Set <code>NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
        <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code> to enable it (see README).
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4 rounded-xl border border-slate-800 bg-slate-900/40 p-5">
      <label className="flex flex-col gap-1 text-xs text-slate-400">
        Name
        <input className={inputClass} value={name} maxLength={16} onChange={(e) => setName(e.target.value)} />
      </label>

      <div className="flex items-end gap-2">
        <label className="flex flex-1 flex-col gap-1 text-xs text-slate-400">
          Room ID
          <input
            className={`${inputClass} font-mono uppercase tracking-widest`}
            placeholder="ABC123"
            value={room}
            maxLength={8}
            onChange={(e) => setRoom(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
          />
        </label>
        <Button variant="outline" onClick={() => setRoom(randomCode())}>
          Generate
        </Button>
      </div>

      <div className="flex gap-2">
        <Button className="flex-1" onClick={() => go(room || randomCode())}>
          Create Room
        </Button>
        <Button variant="secondary" className="flex-1" disabled={!room} onClick={() => go(room)}>
          Join Room
        </Button>
      </div>
      <p className="text-center text-[11px] text-slate-500">
        Share the Room ID with a friend — they Join with the same ID. You&apos;ll each pick a deck in
        secret, then a coin flip decides who goes first.
      </p>
    </div>
  );
}
