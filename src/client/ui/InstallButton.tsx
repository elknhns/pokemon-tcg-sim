"use client";
/** "Pasang di HP": Android asks by itself through the browser's prompt; on iPhone we can only say where to tap. */
import { useState, useSyncExternalStore } from "react";

interface InstallPrompt extends Event { prompt(): Promise<{ outcome: "accepted" | "dismissed" }> }

let offer: InstallPrompt | null = null;
const listeners = new Set<() => void>();
const setOffer = (e: InstallPrompt | null) => { offer = e; listeners.forEach((l) => l()); };
if (typeof window !== "undefined") {
  // It comes once, soon after the page loads, so it's kept from the start. Computers keep the browser's own button.
  addEventListener("beforeinstallprompt", (e) => {
    if (!matchMedia("(pointer: coarse)").matches) return;
    e.preventDefault();
    setOffer(e as InstallPrompt);
  });
  addEventListener("appinstalled", () => setOffer(null));
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
/** iPadOS calls itself a Mac, but no Mac has a touch screen. */
const isIos = () => /iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const installed = () => matchMedia("(display-mode: standalone)").matches;
const way = (): "prompt" | "ios" | null => (offer ? "prompt" : isIos() && !installed() ? "ios" : null);

export function InstallButton() {
  const how = useSyncExternalStore(subscribe, way, () => null);
  const [help, setHelp] = useState(false);
  if (!how) return null;
  const install = async () => {
    if (how === "ios") return setHelp(!help);
    const o = offer;
    setOffer(null); // a prompt can be shown only once
    await o?.prompt();
  };
  return (
    <div className="flex flex-col gap-2">
      <button type="button" onClick={install} aria-expanded={how === "ios" ? help : undefined}
        className="h-[46px] rounded-[14px] text-[15px] font-bold text-[#EEF1F8] shadow-[inset_0_0_0_1.5px_#2A3350] active:scale-[.99]">
        Pasang di layar utama
      </button>
      {help && how === "ios" && (
        <p role="status" className="m-0 text-center text-[13px] leading-normal text-[#A7B0C6]">
          Di Safari, ketuk ⋯ lalu Bagikan (di iPhone lama langsung tombol Bagikan), dan pilih “Tambah ke Layar Utama”.
        </p>
      )}
    </div>
  );
}
