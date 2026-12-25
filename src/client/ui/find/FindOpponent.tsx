"use client";
/** Cari lawan: wait in line until someone else does too, then go to a room together. */
import Link from "next/link";
import { useEffect, useState } from "react";
import { sfx } from "@/client/audio/sfx";
import { useQueue } from "@/client/net/use-queue";
import { HoppingBall } from "../Loading";
import { BackBar, Shell } from "../lobby/parts";
import { useAwake } from "../use-awake";
import { useFoundTitle } from "./matched";

/** Waiting this long, say what else there is to do. */
const LONG_S = 20;

export function FindOpponent() {
  const status = useQueue((code) => {
    sfx("turnMine");
    // A plain page load, not the router: its page transition waits for the screen to be drawn, and a tab
    // you're waiting in while looking at another isn't, so it would hang there. The pause lets the chime ring.
    setTimeout(() => location.replace(`/r/${code}?cari`), 400);
  });
  useAwake(true, status);
  const [s, setS] = useState(0);
  useEffect(() => {
    const from = Date.now();
    const t = setInterval(() => setS(Math.floor((Date.now() - from) / 1000)), 1000);
    return () => clearInterval(t);
  }, []);
  useFoundTitle(status === "matched");
  const text = { connecting: "Menghubungkan…", waiting: "Mencari lawan…", matched: "Lawan ditemukan!" }[status];
  return (
    <Shell>
      <BackBar title="Cari lawan" />
      <div className="flex flex-1 flex-col items-center justify-center gap-5 text-center">
        <HoppingBall />
        <h1 role="status" className="m-0 font-[family-name:var(--font-dmg)] text-[26px] font-bold">{text}</h1>
        <p className="m-0 text-sm text-[#A7B0C6]">
          <span className="tabular-nums" aria-label="Lama menunggu">{Math.floor(s / 60)}:{String(s % 60).padStart(2, "0")}</span>
          {" · "}Biarkan halaman ini terbuka.
        </p>
      </div>
      {s >= LONG_S && status !== "matched" && (
        <section className="flex flex-col gap-3 rounded-[18px] border border-[#2A3350] bg-[#151B2E] p-4">
          <p className="m-0 text-sm leading-normal text-[#A7B0C6]">Belum ada pemain lain yang mencari. Kamu masih di antrean. Tidak mau menunggu? Pilih cara lain:</p>
          <div className="grid grid-cols-2 gap-2.5">
            <Link href="/latihan" className="flex h-12 items-center justify-center rounded-xl bg-[#1B2440] text-[15px] font-bold hover:bg-[#232E50]">Lawan komputer</Link>
            <Link href="/" className="flex h-12 items-center justify-center rounded-xl border border-[#2A3350] text-[15px] font-bold hover:border-[#F5C443]">Ajak teman</Link>
          </div>
        </section>
      )}
      <Link href="/" className="flex h-[52px] items-center justify-center rounded-[14px] border-[1.5px] border-[#2A3350] text-base font-bold">Batal</Link>
    </Shell>
  );
}
