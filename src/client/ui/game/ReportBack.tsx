"use client";
/** Report a card back picture an opponent uploaded. It's gone from your screen at once, whatever comes of the report. */
import { useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import type { RoomSnapshot } from "@/client/net/room-client";
import { reportBack } from "@/client/net/backs";
import { isUploadedBack } from "@/engine/deck";
import { BTN, Dialog } from "../builder/parts";
import { backStyle, hideBacks, reportedBacks, shownBack } from "../card-backs";

type Picture = { id: string; name: string };

export function ReportBack({ snap }: { snap: RoomSnapshot }) {
  const hide = useSyncExternalStore(hideBacks.subscribe, hideBacks.get, hideBacks.getServer);
  const reported = useSyncExternalStore(reportedBacks.subscribe, reportedBacks.get, reportedBacks.getServer);
  const pictures = (snap.room?.seats ?? []).flatMap((s, p): Picture[] => {
    const id = shownBack(s?.back, p === snap.seat, hide, reported);
    return p !== snap.seat && isUploadedBack(id) ? [{ id, name: s?.name || `Pemain ${p + 1}` }] : [];
  });
  return <ReportPictures pictures={pictures} className="h-10 shrink-0 rounded-xl border border-[#2A3350] text-[13px] font-semibold text-slate-400" />;
}

/** The button (while there's a picture to report) and its dialog. */
export function ReportPictures({ pictures, className }: { pictures: Picture[]; className: string }) {
  // What the dialog opened with: a picture reported from it stays listed, with what came of it.
  const [open, setOpen] = useState<Picture[] | null>(null);
  return (
    <>
      {pictures.length > 0 && <button type="button" onClick={() => setOpen(pictures)} className={className}>Laporkan card back</button>}
      {/* On the body: the phone's log drawer is moved by a transform, which would hold a fixed dialog inside it. */}
      {open && createPortal(
        <Dialog title="Laporkan card back" close={() => setOpen(null)}>
          <p className="m-0 text-sm text-[#A7B0C6]">Laporkan gambar yang tidak pantas. Gambarnya langsung jadi biru standar di layarmu. Pemiliknya tidak diberi tahu.</p>
          {open.map((x) => <Row key={x.id} {...x} />)}
        </Dialog>, document.body)}
    </>
  );
}

function Row({ id, name }: Picture) {
  const [state, setState] = useState<"ask" | "busy" | "sent" | "failed">("ask");
  const send = async () => {
    setState("busy");
    reportedBacks.add(id);
    setState((await reportBack(id)) ? "sent" : "failed");
  };
  return (
    <div className="flex items-center gap-4">
      <div className="card-back aspect-[63/88] w-20 shrink-0 rounded-[5px]" style={backStyle(state === "ask" ? id : undefined)} aria-hidden />
      <div className="flex min-w-0 flex-1 flex-col items-start gap-2">
        <span className="max-w-full truncate text-sm font-semibold">Card back {name}</span>
        {state === "sent" ? <p role="status" className="m-0 text-sm text-[#4ADE80]">Laporan terkirim. Gambar ini tidak akan muncul lagi di browser ini.</p> : (
          <>
            {state === "failed" && <p role="alert" className="m-0 text-sm text-[#F59E0B]">Gambarnya sudah disembunyikan, tapi laporannya belum terkirim.</p>}
            <button type="button" onClick={send} disabled={state === "busy"} className={`${BTN} text-[#F87171]`}>{state === "busy" ? "Mengirim…" : state === "failed" ? "Kirim lagi" : "Laporkan gambar"}</button>
          </>
        )}
      </div>
    </div>
  );
}
