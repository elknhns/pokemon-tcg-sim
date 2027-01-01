"use client";
/**
 * Beranda (mockup Main / DesktopHome): the four Mega aces fanned out over
 * their decks' colours, the room form, and a tile per deck below.
 */
import { motion, useReducedMotion } from "motion/react";
import { Pic } from "@/client/ui/Pic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore, useTransition, ViewTransition } from "react";
import { savedName, saveName } from "@/client/net/room-client";
import { AccountButton } from "@/client/ui/AccountButton";
import { SoundButton } from "@/client/audio/SoundSettings";
import { HoppingBall } from "@/client/ui/Loading";
import { MegaMark } from "@/client/ui/MegaMark";
import { InstallButton } from "@/client/ui/InstallButton";
import { PageFade } from "@/client/ui/PageFade";
import { CoinFace } from "@/client/ui/lobby/CoinFace";
import { DECK_META } from "@/client/ui/lobby/deck-meta";
import { DECK_IDS } from "@/engine";
import { newCode } from "@/server/room-code";

const noop = () => () => {};

export default function Home() {
  return (
    <PageFade><main className="relative w-full flex-1 overflow-x-clip bg-[#0B1020] text-[#EEF1F8]">
      <div className="mx-auto flex max-w-[1240px] flex-col gap-8 px-5 pt-4 pb-10 md:gap-12 md:px-10 md:pt-6 md:pb-14">
        <header className="flex items-center gap-2.5">
          <ViewTransition name="brand-ball" share="brand-ball" enter="none" exit="none" default="none"><div><MegaMark size={34} /></div></ViewTransition>
          <span className="font-[family-name:var(--font-dmg)] text-lg font-bold tracking-[.04em] md:text-xl">MEGA ARENA</span>
          <span className="ml-auto flex items-center gap-2"><SoundButton className="size-9 rounded-full bg-[#151B2E] ring-1 ring-[#2A3350] hover:ring-[#F5C443]/60" /><AccountButton /></span>
        </header>

        {/* Stacked (under ~1040px: 520 + 380 + gap no longer fit a row) everything centres; side by side it reads left. */}
        <div className="flex flex-wrap items-center justify-center gap-8 md:gap-12">
          <section className="flex min-w-0 flex-[999_1_520px] flex-col items-center gap-5 text-center md:gap-7 min-[1040px]:items-start min-[1040px]:text-left">
            <Fan />
            <div className="relative flex max-w-[600px] flex-col gap-2 md:gap-2.5">
              <h1 className="m-0 font-[family-name:var(--font-dmg)] text-[28px] leading-[1.12] font-bold md:text-5xl md:leading-[1.08]">Deck Taktik Evolusi Mega</h1>
              <p className="m-0 text-sm leading-normal text-[#A7B0C6] md:text-[17px] md:leading-[1.55]">
                Empat deck resmi siap main. Buat room, bagikan kodenya, dan bertanding langsung dari browser — di HP maupun laptop.
              </p>
            </div>
          </section>
          <RoomPanel />
        </div>

        <section aria-labelledby="decks" className="flex flex-col gap-3">
          <h2 id="decks" className="m-0 text-xs font-semibold tracking-[.08em] text-[#A7B0C6] uppercase">4 deck</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:gap-4">
            {DECK_IDS.map((id, i) => {
              const d = DECK_META[id];
              return (
                <motion.article key={id} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.5 + i * 0.07, duration: 0.4 }}
                  className="relative isolate flex items-start gap-3.5 overflow-hidden rounded-2xl bg-[#151B2E] p-4 shadow-[0_0_0_1px_#232C47]">
                  <div aria-hidden className="pointer-events-none absolute -top-10 -right-10 size-32 rounded-full opacity-25 blur-2xl" style={{ background: d.color }} />
                  <CoinFace coin={d.coin} size={56} label={d.name} />
                  <div className="relative flex min-w-0 flex-col gap-1">
                    <span className="font-[family-name:var(--font-dmg)] text-[15px] leading-tight font-bold">{d.name}</span>
                    <span className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: d.color }}>
                      <span className="size-2 rounded-full" style={{ background: d.color }} aria-hidden />{d.typeName} · {d.style}
                    </span>
                    <p className="m-0 text-[13px] leading-normal text-[#A7B0C6]">{d.blurb}</p>
                  </div>
                </motion.article>
              );
            })}
          </div>
        </section>
      </div>
    </main></PageFade>
  );
}

/** Where each ace sits in the fan: left %, top %, tilt. Outer cards lower and tilted out. */
const FAN = [
  { x: 0, y: 12, r: -12 },
  { x: 23, y: 3, r: -4 },
  { x: 47, y: 3, r: 4 },
  { x: 70, y: 12, r: 12 },
];

/** The fan opens once all its cards are here (or after this long), not one empty card at a time. */
const FAN_WAIT_MS = 2500;

function Fan() {
  const reduce = useReducedMotion();
  const [loaded, setLoaded] = useState<string[]>([]);
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setWaited(true), FAN_WAIT_MS);
    return () => clearTimeout(t);
  }, []);
  const ready = waited || loaded.length === DECK_IDS.length;
  const arrived = (id: string) => setLoaded((l) => (l.includes(id) ? l : [...l, id]));
  return (
    <div className="relative aspect-[100/58] w-full max-w-[620px]">
      {!ready && <div className="absolute inset-0 flex items-center justify-center" style={{ animation: "appear .2s .25s both" }}><HoppingBall size={56} /></div>}
      {/* The arena's storm (Arena.tsx), in the four decks' colours. */}
      <div aria-hidden className="pointer-events-none absolute top-1/2 left-1/2 aspect-square w-[92%] -translate-1/2 opacity-60">
        <div className="arena-storm size-full" style={{ background: `conic-gradient(${[...DECK_IDS, DECK_IDS[0]].map((id) => DECK_META[id].color).join(", ")})` }} />
      </div>
      {/* A glow in each deck's colour behind its card. */}
      {DECK_IDS.map((id, i) => (
        <div key={id} aria-hidden className="absolute top-[18%] size-[34%] rounded-full opacity-40 blur-3xl"
          style={{ left: `${FAN[i].x - 2}%`, background: DECK_META[id].color }} />
      ))}
      {DECK_IDS.map((id, i) => {
        const d = DECK_META[id];
        const f = FAN[i];
        return (
          <motion.div key={id} className="absolute w-[30%]" style={{ left: `${f.x}%`, top: `${f.y}%`, zIndex: i === 1 || i === 2 ? 2 : 1 }}
            initial={{ opacity: 0, y: 60, rotate: 0 }} animate={ready ? { opacity: 1, y: 0, rotate: f.r } : { opacity: 0, y: 60, rotate: 0 }}
            transition={reduce ? { duration: 0 } : { delay: i * 0.08, type: "spring", stiffness: 170, damping: 18 }}
            whileHover={reduce ? undefined : { y: -14, rotate: f.r * 0.5, zIndex: 3, transition: { duration: 0.2 } }}>
            <motion.div animate={reduce ? undefined : { y: [0, -6, 0] }} transition={{ duration: 3.2, repeat: Infinity, ease: "easeInOut", delay: 1 + i * 0.4 }}>
              <Pic src={d.ace.image} alt={d.name} width={315} height={440} priority sizes="(min-width: 768px) 190px, 30vw" onLoad={() => arrived(id)} onError={() => arrived(id)}
                className="h-auto w-full rounded-[4.5%] shadow-[0_14px_30px_rgba(0,0,0,.55)]" />
            </motion.div>
          </motion.div>
        );
      })}
    </div>
  );
}

function RoomPanel() {
  // The saved name lives in localStorage, which the server render can't see:
  // fill the form only in the browser so the first paint matches.
  const isClient = useSyncExternalStore(noop, () => true, () => false);
  return (
    <section aria-label="Main" className="box-border flex w-full max-w-[440px] flex-[1_1_380px] flex-col gap-[18px] rounded-[20px] bg-[#151B2E] p-5 shadow-[0_0_0_1px_#2A3350] md:p-7">
      {isClient ? <RoomForm /> : <div className="h-[240px]" />}
    </section>
  );
}

function RoomForm() {
  const router = useRouter();
  const [name, setName] = useState(savedName);
  const [code, setCode] = useState("");
  // The new room's code is drawn ahead, so its page is already fetched when the button is tapped.
  const [fresh] = useState(newCode);
  useEffect(() => router.prefetch(`/r/${fresh}`), [router, fresh]);
  const [opening, startOpening] = useTransition();
  const open = (path: string) => {
    saveName(name.trim());
    startOpening(() => router.push(path));
  };
  const go = (c: string) => open(`/r/${c}`);
  const cleanCode = code.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
  const field = "box-border rounded-xl bg-[#0F1526] text-[#EEF1F8] shadow-[0_0_0_1px_#2A3350] outline-none placeholder:text-[#7E88A3] focus:shadow-[0_0_0_2px_#F5C443]";

  return (
    <>
      <label className="flex flex-col gap-2">
        <span className="text-xs font-semibold tracking-[.06em] text-[#A7B0C6] uppercase">Nama pelatih</span>
        <input className={`${field} h-12 px-3.5 text-base font-medium`} value={name} maxLength={20} onChange={(e) => setName(e.target.value)} placeholder="Pemain" />
      </label>
      <button type="button" disabled={opening} onClick={() => go(fresh)}
        className="h-[52px] rounded-[14px] btn-gold text-base font-bold">
        {opening ? "Membuka…" : "Buat room baru"}
      </button>
      <button type="button" disabled={opening} onClick={() => open("/cari")}
        className="-mt-1.5 h-[52px] rounded-[14px] text-base font-bold btn-line">
        Cari lawan otomatis
      </button>
      <InstallButton />
      <div className="flex items-center gap-2.5 text-xs text-[#7E88A3]">
        <span className="h-px flex-1 bg-[#2A3350]" />atau gabung<span className="h-px flex-1 bg-[#2A3350]" />
      </div>
      <form className="flex gap-2.5" onSubmit={(e) => { e.preventDefault(); if (cleanCode.length === 6) go(cleanCode); }}>
        <label className="sr-only" htmlFor="kode">Kode room</label>
        <input id="kode" className={`${field} h-[52px] min-w-0 flex-1 text-center font-[family-name:var(--font-dmg)] text-lg font-bold tracking-[.3em] uppercase`}
          value={cleanCode} onChange={(e) => setCode(e.target.value)} placeholder="KODE ROOM" autoCapitalize="characters" autoComplete="off" />
        <button disabled={cleanCode.length !== 6 || opening}
          className="h-[52px] w-[104px] rounded-[14px] text-[15px] font-bold btn-line disabled:opacity-40">
          Gabung
        </button>
      </form>
      <Link href="/latihan" className="flex h-[46px] items-center justify-center gap-2 rounded-[14px] btn-line text-[15px] font-bold">Lawan komputer</Link>
      <Link href="/belajar" className="flex h-[46px] items-center justify-center rounded-[14px] text-[15px] font-bold btn-line">Baru main? Belajar dulu</Link>
      <Link href="/deck" className="text-center text-sm font-semibold text-[#A7B0C6] hover:text-[#F5C443]">Buat deck sendiri dari 1.900+ kartu →</Link>
      <Link href="/riwayat" className="-mt-2 text-center text-sm font-semibold text-[#A7B0C6] hover:text-[#F5C443]">Riwayat dan replay →</Link>
      <Link href="/statistik" className="-mt-2 text-center text-sm font-semibold text-[#A7B0C6] hover:text-[#F5C443]">Statistik deck →</Link>
    </>
  );
}
