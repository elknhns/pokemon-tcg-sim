"use client";
/** Choosing a deck's card back: a built-in design, or your own picture (cropped here, kept with your account). */
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { deleteBack, uploadBack, useMyBacks } from "@/client/net/backs";
import { BACK_H, BACK_W, isUploadedBack } from "@/engine/deck";
import { AccountDialog } from "../AccountButton";
import { BACK_CHOICES, backStyle } from "../card-backs";
import { CENTRED, drawBox, fit, moveBy, ZOOM_MAX, zoomAt, type Crop, type Size } from "./crop";
import { BTN, BTN_MAIN, Dialog } from "./parts";

/** The server's limit is 200 KB. */
const MAX_BYTES = 200 * 1024;
const FILE_MAX = 30 * 1024 * 1024;

export function BackPick({ back, set }: { back: string | undefined; set: (back: string | undefined) => void }) {
  const { user, ids } = useMyBacks();
  const [open, setOpen] = useState<"sign-in" | "upload" | "delete" | null>(null);
  // A picture that isn't among yours (signed out, or a copied deck) still shows as this deck's choice.
  const pictures = isUploadedBack(back) && !ids.includes(back) ? [...ids, back] : ids;
  const tile = (id: string | undefined, name: string) => (
    <button key={id ?? "standard"} type="button" role="radio" aria-checked={id === back} aria-label={name} title={name} onClick={() => set(id)} style={backStyle(id)}
      className={`card-back aspect-[63/88] w-full rounded-[5px] ${id === back ? "shadow-[0_0_0_3px_#F5C443]" : "hover:shadow-[0_0_0_2px_#4A5577]"}`} />
  );
  return (
    <section className="flex flex-col gap-2">
      <h3 className="m-0 text-[14px] font-bold">Card back</h3>
      <div className="grid grid-cols-5 gap-2" role="radiogroup" aria-label="Card back">
        {BACK_CHOICES.map((c) => tile(c.id ?? undefined, c.name))}
        {pictures.map((id, i) => tile(id, `Gambarmu ${i + 1}`))}
        <button type="button" onClick={() => setOpen(user ? "upload" : "sign-in")}
          className="flex aspect-[63/88] w-full flex-col items-center justify-center gap-0.5 rounded-[5px] border-[1.5px] border-dashed border-[#4A5577] text-[11px] font-semibold text-[#A7B0C6] hover:border-[#F5C443] hover:text-[#EEF1F8]">
          <span aria-hidden className="text-xl leading-none">+</span>Unggah
        </button>
      </div>
      <p className="m-0 text-[13px] text-[#A7B0C6]">Lawan juga melihatnya.{user ? "" : " Untuk mengunggah gambar sendiri, masuk dulu ke akunmu."}</p>
      {isUploadedBack(back) && ids.includes(back) && (
        <button type="button" onClick={() => setOpen("delete")} className="h-9 self-start text-[13px] font-semibold text-[#F87171]">Hapus gambar ini</button>
      )}
      {open === "sign-in" && <AccountDialog username={null} onClose={() => setOpen(null)} onSignedIn={() => setOpen("upload")} />}
      {open === "upload" && <Upload close={() => setOpen(null)} done={(id) => { set(id); setOpen(null); }} />}
      {open === "delete" && back && <Delete id={back} close={() => setOpen(null)} done={() => { set(undefined); setOpen(null); }} />}
    </section>
  );
}

function Delete({ id, close, done }: { id: string; close: () => void; done: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    const err = await deleteBack(id);
    setBusy(false);
    if (err) setError(err);
    else done();
  };
  return (
    <Dialog title="Hapus gambar?" close={close}>
      <div className="flex items-center gap-4">
        <div className="card-back aspect-[63/88] w-20 shrink-0 rounded-[5px]" style={backStyle(id)} aria-hidden />
        <p className="m-0 text-sm text-[#A7B0C6]">Gambar ini dihapus dari akunmu dan tidak bisa dikembalikan. Deck lain yang memakainya jadi biru standar.</p>
      </div>
      {error && <p role="alert" className="m-0 text-sm text-[#F87171]">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={close} className={BTN}>Batal</button>
        <button type="button" onClick={go} disabled={busy} className={`${BTN} text-[#F87171]`}>{busy ? "Menghapus…" : "Hapus"}</button>
      </div>
    </Dialog>
  );
}

function Upload({ close, done }: { close: () => void; done: (id: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [crop, setCrop] = useState<Crop>(CENTRED);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const url = useRef<string | null>(null);
  useEffect(() => () => { if (url.current) URL.revokeObjectURL(url.current); }, []);

  const take = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > FILE_MAX) return setError("Gambarnya terlalu besar (maksimal 30 MB).");
    const next = URL.createObjectURL(file);
    const el = new Image();
    el.src = next;
    try {
      await el.decode();
    } catch {
      URL.revokeObjectURL(next);
      return setError("File ini tidak bisa dibuka sebagai gambar. Coba JPG atau PNG.");
    }
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = next;
    setError(null);
    setCrop(CENTRED);
    setImg(el);
  };
  const save = async () => {
    if (!img) return;
    setBusy(true);
    const picture = await cut(img, crop);
    const r = picture ? await uploadBack(picture) : { error: "Gambar ini tidak bisa diproses. Coba gambar lain." };
    setBusy(false);
    if ("id" in r) done(r.id);
    else setError(r.error);
  };

  return (
    <Dialog title="Unggah card back" close={close}>
      <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => { void take(e.target.files?.[0]); e.target.value = ""; }} />
      {img ? (
        <>
          <Frame img={img} crop={crop} set={setCrop} />
          <label className="mx-auto flex w-full max-w-[300px] items-center gap-3 text-[13px] font-semibold text-[#A7B0C6]">
            Zoom
            <input type="range" min={0} max={1} step={0.005} value={Math.log(crop.zoom) / Math.log(ZOOM_MAX)} aria-valuetext={`${Math.round(crop.zoom * 100)}%`}
              onChange={(e) => { const to = ZOOM_MAX ** Number(e.target.value); setCrop((c) => zoomAt(c, to / c.zoom, { x: 0, y: 0 }, sizeOf(img))); }} className="h-8 min-w-0 flex-1 accent-[#F5C443]" />
          </label>
        </>
      ) : (
        <button type="button" onClick={() => input.current?.click()} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void take(e.dataTransfer.files[0]); }}
          className="mx-auto flex aspect-[63/88] w-[min(220px,60vw)] flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[#4A5577] text-sm font-semibold text-[#A7B0C6] hover:border-[#F5C443] hover:text-[#EEF1F8]">
          <span aria-hidden className="text-3xl leading-none">+</span>Pilih gambar
        </button>
      )}
      {error && <p role="alert" className="m-0 text-center text-sm text-[#F87171]">{error}</p>}
      <p className="m-0 text-center text-[13px] text-[#A7B0C6]">{img ? "Geser gambarnya, lalu cubit atau pakai penggeser untuk memperbesar." : "Siapa pun yang bermain denganmu akan melihat gambar ini."}</p>
      {img && (
        <div className="flex justify-end gap-2">
          <button type="button" onClick={() => input.current?.click()} disabled={busy} className={BTN}>Ganti gambar</button>
          <button type="button" onClick={save} disabled={busy} className={BTN_MAIN}>{busy ? "Mengunggah…" : "Pakai gambar ini"}</button>
        </div>
      )}
    </Dialog>
  );
}

const sizeOf = (img: HTMLImageElement): Size => ({ w: img.naturalWidth || BACK_W, h: img.naturalHeight || BACK_H }); // an SVG may have no size of its own

/** The card's outline with the picture under it: drag to move, pinch or scroll to zoom, arrows and +/- on a keyboard. */
function Frame({ img, crop, set }: { img: HTMLImageElement; crop: Crop; set: (f: (c: Crop) => Crop) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const size = sizeOf(img);

  /** A spot on the screen, from the frame's centre in frame widths. */
  const spot = (x: number, y: number) => {
    const r = box.current!.getBoundingClientRect();
    return { x: (x - r.left - r.width / 2) / r.width, y: (y - r.top - r.height / 2) / r.width };
  };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    fingers.current.set(e.pointerId, spot(e.clientX, e.clientY));
  };
  const move = (e: PointerEvent) => {
    const all = fingers.current, was = all.get(e.pointerId);
    if (!was) return;
    const is = spot(e.clientX, e.clientY);
    const other = [...all].find(([id]) => id !== e.pointerId)?.[1];
    all.set(e.pointerId, is);
    if (!other) return set((c) => moveBy(c, is.x - was.x, is.y - was.y, size));
    // Two fingers: how far apart they are is the zoom, the spot between them moves the picture.
    const by = Math.hypot(is.x - other.x, is.y - other.y) / Math.max(0.01, Math.hypot(was.x - other.x, was.y - other.y));
    const mid = { x: (is.x + other.x) / 2, y: (is.y + other.y) / 2 };
    set((c) => zoomAt(moveBy(c, (is.x - was.x) / 2, (is.y - was.y) / 2, size), by, mid, size));
  };
  const up = (e: PointerEvent) => { fingers.current.delete(e.pointerId); };
  const key = (e: KeyboardEvent) => {
    const by = { ArrowLeft: [-0.03, 0], ArrowRight: [0.03, 0], ArrowUp: [0, -0.03], ArrowDown: [0, 0.03] }[e.key];
    const zoom = e.key === "+" || e.key === "=" ? 1.1 : e.key === "-" ? 1 / 1.1 : 0;
    if (!by && !zoom) return;
    e.preventDefault();
    set((c) => (by ? moveBy(c, by[0], by[1], size) : zoomAt(c, zoom, { x: 0, y: 0 }, size)));
  };
  // Not onWheel: React's wheel listener is passive, and the dialog would scroll along.
  useEffect(() => {
    const el = box.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const at = { x: (e.clientX - r.left - r.width / 2) / r.width, y: (e.clientY - r.top - r.height / 2) / r.width };
      set((c) => zoomAt(c, Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.004), at, sizeOf(img)));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [img, set]);

  const d = drawBox(fit(crop, size), size, 100);
  return (
    <div ref={box} tabIndex={0} role="group" aria-label="Potong gambar: panah untuk menggeser, plus dan minus untuk zoom" data-crop
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key}
      className="relative mx-auto aspect-[63/88] w-[min(300px,70vw,calc((90dvh-300px)*0.716))] min-w-32 shrink-0 cursor-grab touch-none overflow-hidden rounded-[5%] bg-[#0F1526] shadow-[0_0_0_3px_#F5C443] outline-none select-none focus-visible:shadow-[0_0_0_3px_#F5C443,0_0_0_6px_rgba(245,196,67,.35)] active:cursor-grabbing">
      {/* Percentages of the frame: across from its width, down from its height. */}
      {/* eslint-disable-next-line @next/next/no-img-element -- a file from this device, not a page asset */}
      <img src={img.src} alt="" draggable={false} className="pointer-events-none absolute max-w-none"
        style={{ left: `${d.x}%`, top: `${(d.y * 63) / 88}%`, width: `${d.w}%`, height: `${(d.h * 63) / 88}%` }} />
    </div>
  );
}

/** What the frame shows, as a JPEG small enough to store. */
async function cut(img: HTMLImageElement, crop: Crop): Promise<Blob | null> {
  const canvas = document.createElement("canvas");
  canvas.width = BACK_W;
  canvas.height = BACK_H;
  const g = canvas.getContext("2d");
  if (!g) return null;
  g.fillStyle = "#0F1526"; // behind a see-through picture
  g.fillRect(0, 0, BACK_W, BACK_H);
  g.imageSmoothingQuality = "high";
  const size = sizeOf(img), d = drawBox(fit(crop, size), size, BACK_W);
  g.drawImage(img, d.x, d.y, d.w, d.h);
  for (const q of [0.88, 0.75, 0.6, 0.45]) {
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", q));
    if (blob && blob.size <= MAX_BYTES) return blob;
  }
  return null;
}
