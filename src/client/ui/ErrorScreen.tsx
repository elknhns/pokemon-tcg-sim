"use client";
/** What the player sees when a page breaks. Games go on: a room lives on the server, a practice game in this tab. */
import { useEffect } from "react";
import { reportError } from "@/client/report";
import { PokeBall } from "./Loading";

export function ErrorScreen({ error }: { error: unknown }) {
  useEffect(() => reportError(error), [error]);
  return (
    <main className="flex min-h-dvh w-full flex-col items-center justify-center gap-5 bg-[#0B1020] px-6 text-center text-[#EEF1F8]">
      <PokeBall size={56} />
      <div className="flex max-w-sm flex-col gap-2" role="alert">
        <h1 className="text-[22px] font-bold">Halaman ini bermasalah</h1>
        <p className="text-[15px] text-[#A7B0C6]">Muat ulang untuk melanjutkan. Pertandinganmu tidak hilang.</p>
      </div>
      <div className="flex w-full max-w-xs flex-col gap-2.5">
        <button type="button" onClick={() => location.reload()} className="h-[52px] rounded-[14px] bg-[#F5C443] text-base font-bold text-[#1A1404]">Muat ulang</button>
        {/* A full page load on purpose: whatever broke is left behind. */}
        <button type="button" onClick={() => location.assign("/")} className="h-[52px] rounded-[14px] bg-[#151B2E] text-base font-semibold shadow-[0_0_0_1px_#232C47]">Ke halaman utama</button>
      </div>
    </main>
  );
}
