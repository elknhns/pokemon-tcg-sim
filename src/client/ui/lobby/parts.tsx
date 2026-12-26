"use client";
/** Small pieces shared by the pre-game screens (waiting room, deck pick, coin). */
import Link from "next/link";
import type { ReactNode } from "react";
import type { SeatView } from "@/server/protocol";
import { SoundButton } from "@/client/audio/SoundSettings";

export const Shell = ({ children, wide }: { children: ReactNode; wide?: boolean }) => (
  <main className={`mx-auto flex min-h-dvh w-full ${wide ? "max-w-3xl" : "max-w-md"} flex-col gap-4 px-5 pt-3 pb-6 text-[#EEF1F8]`}>
    {children}
  </main>
);

export const BackBar = ({ title, right, back = { href: "/", label: "Kembali ke beranda" } }: { title: ReactNode; right?: ReactNode; back?: { href: string; label: string } }) => (
  <header className="flex min-h-11 items-center gap-1">
    <Link href={back.href} aria-label={back.label} className="-ml-2 flex size-11 items-center justify-center rounded-full text-[#EEF1F8] hover:bg-white/5">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden><path d="M15 5l-7 7 7 7" /></svg>
    </Link>
    <span className="font-[family-name:var(--font-dmg)] text-lg font-bold">{title}</span>
    <span className="ml-auto flex items-center gap-1">
      {right}
      <SoundButton className="-mr-2 size-11 rounded-full hover:bg-white/5" />
    </span>
  </header>
);

export function PlayerRow({ seat, you, host }: { seat: SeatView; you: boolean; host: boolean }) {
  return (
    <div className="flex items-center gap-3 rounded-[14px] bg-[#151B2E] p-3.5">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[#2C3D6B] font-bold uppercase" aria-hidden>{(seat.name || "?")[0]}</span>
      <div className="flex min-w-0 flex-col">
        <span className="truncate font-semibold">{seat.name || "Pemain"}{you && <span className="font-normal text-[#A7B0C6]"> (kamu)</span>}</span>
        <span className={`text-xs ${seat.connected ? "text-[#4ADE80]" : "text-[#F59E0B]"}`}>{seat.connected ? "Terhubung" : "Terputus — menunggu kembali"}</span>
      </div>
      {host && <span className="ml-auto rounded-md border border-[#F5C443] px-2 py-0.5 text-[11px] font-bold text-[#F5C443]">HOST</span>}
    </div>
  );
}
