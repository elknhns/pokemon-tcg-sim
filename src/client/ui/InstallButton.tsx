"use client";
/**
 * "Tambah ke layar utama", on phones and tablets: through the browser's own prompt where it has one (Chrome on
 * Android), or else by showing where to tap.
 */
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { BTN_MAIN, Dialog } from "./kit";

interface InstallPrompt extends Event { prompt(): Promise<{ outcome: "accepted" | "dismissed" }> }

let offer: InstallPrompt | null = null;
/** Added just now: this tab stays an ordinary one, and needs no button any more. */
let added = false;
const listeners = new Set<() => void>();
const setOffer = (e: InstallPrompt | null) => { offer = e; listeners.forEach((l) => l()); };
if (typeof window !== "undefined") {
  // It comes once, soon after the page loads, so it's kept from the start. Computers keep the browser's own button.
  addEventListener("beforeinstallprompt", (e) => {
    if (!matchMedia("(pointer: coarse)").matches) return;
    e.preventDefault();
    setOffer(e as InstallPrompt);
  });
  addEventListener("appinstalled", () => { added = true; setOffer(null); });
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
/** iPadOS calls itself a Mac, but no Mac has a touch screen. */
const isIos = () => /iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const installed = () => added || matchMedia("(display-mode: standalone)").matches;
type Way = "prompt" | "ios" | "android" | null;
const way = (): Way => (installed() ? null : offer ? "prompt" : isIos() ? "ios" : /Android/.test(navigator.userAgent) ? "android" : null);

const STEPS: Record<"ios" | "android", ReactNode[]> = {
  ios: [
    <>Ketuk <b>⋯</b>, lalu <b>Bagikan</b>. Di iPhone lama, langsung ketuk tombol Bagikan.</>,
    <>Pilih <b>Tambah ke Layar Utama</b>. Kalau belum terlihat, ketuk <b>Lainnya</b> atau gulir ke bawah.</>,
    <>Ketuk <b>Tambah</b>.</>,
  ],
  android: [
    <>Buka menu browser (<b>⋮</b> atau <b>☰</b>).</>,
    <>Pilih <b>Tambahkan ke layar utama</b> atau <b>Instal aplikasi</b>.</>,
    <>Ikuti petunjuknya sampai selesai.</>,
  ],
};

/** Nothing on a computer, or once the site is on the home screen. */
export function InstallButton() {
  const how = useSyncExternalStore(subscribe, way, () => null);
  const [help, setHelp] = useState(false);
  if (!how) return null;
  const install = async () => {
    const o = offer;
    if (!o) return setHelp(true);
    setOffer(null); // a prompt can be shown only once
    await o.prompt();
  };
  return (
    <>
      <button type="button" onClick={install}
        className="flex h-[46px] items-center justify-center gap-2 rounded-[14px] text-[15px] font-bold text-[#EEF1F8] shadow-[inset_0_0_0_1.5px_#2A3350] active:scale-[.99]">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#F5C443" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><rect x="6" y="2.5" width="12" height="19" rx="2.5" /><path d="M12 8.5v7M8.5 12h7" /></svg>
        Tambah ke layar utama
      </button>
      {help && how !== "prompt" && (
        <Dialog title="Tambah ke layar utama" size="sm" close={() => setHelp(false)}>
          <p className="m-0 text-sm leading-normal text-[#A7B0C6]">Mega Arena jadi punya ikon sendiri dan terbuka selayar penuh, seperti aplikasi.</p>
          <ol className="m-0 flex list-none flex-col gap-3 p-0">
            {STEPS[how].map((s, i) => (
              <li key={i} className="flex gap-3 text-[15px] leading-normal">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-[#F5C443] text-sm font-bold text-[#1A1404]" aria-hidden>{i + 1}</span>
                <span className="min-w-0 pt-0.5">{s}</span>
              </li>
            ))}
          </ol>
          <button type="button" onClick={() => setHelp(false)} className={BTN_MAIN}>Mengerti</button>
        </Dialog>
      )}
    </>
  );
}
