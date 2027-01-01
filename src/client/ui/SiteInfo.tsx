"use client";
/**
 * In the root layout, so on every page: the footer (on the home page the version, "Yang baru", who made this and that
 * it isn't official; everywhere "Laporkan bug"), a notice when there's a new version since your last visit, and the dialogs.
 * A game keeps the whole screen: there only the dialogs, from its settings.
 */
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { releaseDate, RELEASES, since, VERSION, type Release } from "@/changelog";
import { bugContext, sendBug } from "@/client/report";
import { countVisit } from "@/client/seen";
import { markSeen, openPanel, seenVersion, useMissed, usePanel, usePlaying } from "@/client/site";
import { BUG_MAX } from "@/server/reports";
import { About } from "./About";
import { BTN, BTN_MAIN, Dialog } from "./kit";
import { Signature } from "./Signature";

export function SiteInfo() {
  const path = usePathname();
  const panel = usePanel();
  const missed = useMissed();
  useEffect(() => countVisit("open"), []);
  const game = usePlaying() || path.startsWith("/r/") || path.startsWith("/dev/");
  return (
    <>
      {/* The editor has these in its menu: on phones a bar of its own sits at the bottom. */}
      {!game && path !== "/deck/edit" && <Footer home={path === "/"} dot={missed} />}
      {!game && missed && !panel && <Notice />}
      {panel === "news" && <News />}
      {panel === "bug" && <Bug />}
      {panel === "about" && <About />}
    </>
  );
}

const LINK = "relative flex min-h-11 items-center rounded-lg px-2.5 font-semibold whitespace-nowrap hover:text-[#F5C443]";

/** The home page has all of it; elsewhere only the way to report a bug. */
function Footer({ home, dot }: { home: boolean; dot: boolean }) {
  const bug = <button type="button" onClick={() => openPanel("bug")} className={LINK}>Laporkan bug</button>;
  const bar = "flex shrink-0 items-center justify-center bg-[#0B1020] pb-2 text-[13px] text-[#A7B0C6]";
  if (!home) return <footer data-site-footer className={`${bar} h-14`}>{bug}</footer>;
  return (
    <footer data-site-footer="home" className={`${bar} h-35 flex-col md:h-14 md:flex-row`}>
      <div className="flex items-center justify-center">
        <span className="px-2 whitespace-nowrap tabular-nums">Versi {VERSION}</span>
        <button type="button" onClick={() => openPanel("news")} className={LINK}>
          Yang baru{dot && <><span className="ml-1.5 size-2 rounded-full bg-[#F5C443]" aria-hidden /><span className="sr-only"> (belum dibaca)</span></>}
        </button>
        {bug}
      </div>
      <Signature />
      <button type="button" onClick={() => openPanel("about")} className={LINK}>Proyek penggemar, tidak resmi</button>
    </footer>
  );
}

function Notice() {
  return (
    <aside aria-label="Versi baru" className="fixed inset-x-4 bottom-37 z-30 mx-auto flex max-w-sm items-center gap-2 rounded-2xl bg-[#1B2440] py-2.5 pr-1.5 pl-4 text-[#EEF1F8] shadow-[0_0_0_1px_#F5C443,0_12px_30px_rgba(0,0,0,.6)] md:right-6 md:bottom-6 md:left-auto md:mx-0"
      style={{ animation: "appear .3s .6s both" }}>
      <p className="m-0 min-w-0 flex-1 text-sm leading-snug"><b className="block text-[#F5C443]">Versi {VERSION}</b><span className="block truncate">{RELEASES[0].title}</span></p>
      <button type="button" onClick={() => openPanel("news")} className={BTN_MAIN}>Lihat</button>
      <button type="button" onClick={markSeen} aria-label="Tutup pemberitahuan" className="flex size-11 shrink-0 items-center justify-center rounded-full text-[#A7B0C6] hover:bg-white/5">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
      </button>
    </aside>
  );
}

function News() {
  // What was new when it opened stays marked while you read.
  const [fresh] = useState(() => new Set(since(seenVersion())));
  useEffect(markSeen, []);
  return (
    <Dialog title="Yang baru" close={() => openPanel(null)}>
      <ol className="m-0 flex list-none flex-col gap-6 p-0">
        {RELEASES.map((r) => <Entry key={r.version} r={r} fresh={fresh.has(r)} />)}
      </ol>
      <button type="button" onClick={() => openPanel("bug")} className={`${BTN} mt-2 w-full`}>Ada yang salah? Laporkan bug</button>
    </Dialog>
  );
}

const PARTS = [["added", "Baru", "text-[#4ADE80]"], ["better", "Lebih baik", "text-[#7DD3FC]"], ["fixed", "Diperbaiki", "text-[#FDBA74]"]] as const;

function Entry({ r, fresh }: { r: Release; fresh: boolean }) {
  return (
    <li>
      <p className="m-0 flex items-center gap-2 text-[13px] text-[#A7B0C6]">
        <span className="font-semibold tabular-nums">Versi {r.version}</span><time dateTime={r.date}>{releaseDate(r)}</time>
        {fresh && <span className="rounded-full bg-[#F5C443] px-2 py-0.5 text-[11px] font-bold text-[#1A1404]">Belum dibaca</span>}
      </p>
      <h3 className="m-0 font-[family-name:var(--font-dmg)] text-[17px] font-bold">{r.title}</h3>
      {PARTS.map(([part, name, color]) => r[part] && (
        <div key={part} className="mt-2">
          <h4 className={`m-0 text-[13px] font-bold ${color}`}>{name}</h4>
          <ul className="m-0 mt-1 flex list-disc flex-col gap-1 pl-5 text-sm leading-normal text-[#D5DBEA] marker:text-[#4A5577]">
            {r[part].map((x) => <li key={x}>{x}</li>)}
          </ul>
        </div>
      ))}
    </li>
  );
}

/** Kept when the form is closed by accident, until it's sent or the page is reloaded. */
let draft = "";

function Bug() {
  const [text, setText] = useState(draft);
  const [state, setState] = useState<"write" | "busy" | "sent" | "failed" | "full">("write");
  // The board as it was when they noticed, not once they've finished typing.
  const [about] = useState(bugContext);
  const done = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (state === "sent") done.current?.focus(); }, [state]);
  const send = async () => {
    setState("busy");
    const r = await sendBug(text.trim(), about);
    if (r === "sent") draft = "";
    setState(r);
  };
  const close = () => openPanel(null);
  return (
    <Dialog title="Laporkan bug" close={close}>
      {state === "sent" ? (
        <>
          <p ref={done} tabIndex={-1} role="status" className="m-0 text-sm text-[#4ADE80] outline-none">Laporan terkirim. Terima kasih sudah membantu!</p>
          <button type="button" onClick={close} className={BTN_MAIN}>Selesai</button>
        </>
      ) : (
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <label className="flex flex-col gap-2 text-sm font-semibold">
            Apa yang terjadi?
            <textarea value={text} maxLength={BUG_MAX} rows={5} required onChange={(e) => { draft = e.target.value; setText(draft); }}
              placeholder="Contoh: aku pakai Bola Ultra, tapi kartu yang kupilih tidak masuk ke tangan."
              className="min-h-32 resize-y rounded-xl bg-[#0F1526] px-3.5 py-3 text-base leading-normal font-normal text-[#EEF1F8] shadow-[0_0_0_1px_#2A3350] outline-none placeholder:text-[#7E88A3] focus:shadow-[0_0_0_2px_#F5C443]" />
          </label>
          <p className="m-0 text-[13px] leading-normal text-[#A7B0C6]">
            Yang ikut terkirim: versi situs, halaman ini, jenis browser, dan ukuran layar{about ? ", serta keadaan papan yang kamu lihat" : ""}. Nama, akun, dan kode room tidak ikut, jadi jangan tulis kata sandi atau data pribadi.
          </p>
          {(state === "failed" || state === "full") && <p role="alert" className="m-0 text-sm text-[#F59E0B]">
            {state === "full" ? "Sedang banyak laporan masuk. Coba lagi nanti; tulisanmu tetap ada di sini." : "Laporan belum terkirim. Periksa sambunganmu, lalu coba lagi."}
          </p>}
          <button type="submit" disabled={state === "busy" || !text.trim()} className={BTN_MAIN}>{state === "busy" ? "Mengirim…" : "Kirim laporan"}</button>
        </form>
      )}
    </Dialog>
  );
}
