"use client";
/** Room menunggu (mockup MobileLobby): share the code until the second player joins. */
import { useEffect, useState } from "react";
import type { RoomSnapshot } from "@/client/net/room-client";
import { FindAnother, useFoundTitle, useMatched } from "../find/matched";
import { HoppingBall } from "../Loading";
import { BackBar, PlayerRow, Shell } from "./parts";

/** An opponent found by "Cari lawan" is on their way: later than this they probably aren't coming. */
const NO_SHOW_MS = 12_000;

export function WaitingRoom(props: { snap: RoomSnapshot; code: string }) {
  return useMatched() ? <Arriving /> : <ShareRoom {...props} />;
}

/** Matched, and here first. */
function Arriving() {
  const [late, setLate] = useState(false);
  useFoundTitle(!late);
  useEffect(() => {
    const t = setTimeout(() => setLate(true), NO_SHOW_MS);
    return () => clearTimeout(t);
  }, []);
  return (
    <Shell>
      <BackBar title="Cari lawan" />
      <div className="flex flex-1 flex-col items-center justify-center gap-5 text-center">
        <HoppingBall />
        <p role="status" className="m-0 text-sm font-semibold text-[#A7B0C6]">{late ? "Lawanmu tidak datang." : "Lawan ditemukan, menunggu dia masuk…"}</p>
      </div>
      {late && <FindAnother />}
    </Shell>
  );
}

function ShareRoom({ snap, code }: { snap: RoomSnapshot; code: string }) {
  const [copied, setCopied] = useState<"link" | "code" | null>(null);
  const r = snap.room!;
  const copy = async (what: "link" | "code") => {
    const url = location.href;
    if (what === "link" && navigator.share) {
      try { await navigator.share({ title: "Main Pokémon TCG", text: `Gabung room ${code}`, url }); return; } catch { /* cancelled: fall back to copy */ }
    }
    await navigator.clipboard.writeText(what === "link" ? url : code);
    setCopied(what);
    setTimeout(() => setCopied(null), 1800);
  };
  const me = snap.seat;
  return (
    <Shell>
      <BackBar title="Room" />
      <section className="flex flex-col items-center gap-4 rounded-[18px] border border-[#2A3350] bg-[#151B2E] px-4 py-[22px]">
        <span className="text-xs font-semibold tracking-[.08em] text-[#A7B0C6] uppercase">Kode room</span>
        <h1 className="m-0 font-[family-name:var(--font-dmg)] text-[44px] leading-none font-bold tracking-[.18em] text-[#F5C443]">{code}</h1>
        <div className="grid w-full grid-cols-2 gap-2.5">
          <button type="button" onClick={() => copy("link")} className="h-12 rounded-xl bg-[#F5C443] text-[15px] font-bold text-[#1A1404] active:scale-[.98]">
            {copied === "link" ? "Link disalin ✓" : "Bagikan link"}
          </button>
          <button type="button" onClick={() => copy("code")} className="h-12 rounded-xl border border-[#2A3350] text-[15px] font-bold active:scale-[.98]">
            {copied === "code" ? "Kode disalin ✓" : "Salin kode"}
          </button>
        </div>
      </section>

      <section className="flex flex-col gap-2.5">
        <h2 className="m-0 text-xs font-semibold tracking-[.08em] text-[#A7B0C6] uppercase">Pemain</h2>
        {r.seats.map((s, i) =>
          s ? <PlayerRow key={i} seat={s} you={i === me} host={i === 0} />
            : (
              <div key={i} className="flex items-center gap-3 rounded-[14px] border-[1.5px] border-dashed border-[#3A4566] p-3.5">
                <span className="flex size-10 items-center justify-center rounded-full bg-[#1B2440] text-[#7E88A3]" aria-hidden>
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
                </span>
                <div className="flex flex-col">
                  <span className="font-semibold text-[#A7B0C6]">Menunggu lawan…</span>
                  <span className="text-xs text-[#7E88A3]">Room tetap aktif 24 jam — kirim kodenya kapan saja</span>
                </div>
              </div>
            ))}
      </section>

      <section className="flex flex-col gap-2.5 rounded-[14px] bg-[#121829] p-4">
        <h2 className="m-0 text-sm font-semibold">Yang terjadi selanjutnya</h2>
        <ol className="m-0 flex list-none flex-col gap-2.5 p-0 text-sm text-[#A7B0C6]">
          {["Kalian memilih deck secara rahasia", "Lempar koin menentukan siapa yang mulai", "Atur Pokémon Arena & Bangku, lalu tanding"].map((t, i) => (
            <li key={t} className="flex items-center gap-3">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-[#1B2440] text-xs font-bold text-[#F5C443]">{i + 1}</span>{t}
            </li>
          ))}
        </ol>
      </section>

      <div className="flex-1" />
      <div className="flex h-[52px] items-center justify-center gap-2 rounded-[14px] bg-[#1B2440] text-[15px] font-semibold text-[#7E88A3]" aria-live="polite">
        <span className="size-2 animate-pulse rounded-full bg-[#7E88A3]" aria-hidden />Lanjut otomatis saat lawan masuk
      </div>
    </Shell>
  );
}
