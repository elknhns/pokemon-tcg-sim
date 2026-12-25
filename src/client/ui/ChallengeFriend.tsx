"use client";
/** After a game: send a friend the link to a new room, and go wait for them there. */
import { useState } from "react";
import { newCode } from "@/server/room-code";
import { shareLink } from "../share";

export function ChallengeFriend({ wonWith }: { /** The deck you just won with. */ wonWith?: string }) {
  const [state, setState] = useState<"idle" | "busy" | "copied">("idle");
  const go = async () => {
    setState("busy");
    const path = `/r/${newCode()}`;
    const did = await shareLink(wonWith ? `Aku baru menang pakai ${wonWith}. Berani lawan aku?` : "Ayo main TCG Pokémon lawan aku!", location.origin + path);
    if (did === "cancelled") return setState("idle");
    if (did === "copied") {
      setState("copied");
      await new Promise((r) => setTimeout(r, 1100));
    }
    // Not the router: its page transition never finishes while the player is still in the chat app.
    // When nothing could be shared, the room itself shows the link and the code.
    location.assign(path);
  };
  return (
    <button type="button" disabled={state !== "idle"} onClick={go}
      className="h-12 w-full rounded-[14px] border-[1.5px] border-[#3A4566] text-[15px] font-bold text-[#EEF1F8] active:scale-[.99] disabled:opacity-70">
      {state === "copied" ? "Link disalin, membuka room…" : "Tantang teman"}
    </button>
  );
}
