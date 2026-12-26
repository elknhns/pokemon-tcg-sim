"use client";
/** A deck's link, to send. Made when this opens, so the button that opens the phone's share sheet is a tap of its own. */
import { useEffect, useRef, useState } from "react";
import { shareDeck } from "@/client/net/shares";
import type { DeckList } from "@/engine/deck";
import { shareLink } from "../../share";
import { BTN, BTN_MAIN, Dialog, FIELD } from "./parts";

export function ShareDeck({ list, close }: { list: DeckList; close: () => void }) {
  const [deck] = useState(list);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const [copied, setCopied] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let live = true;
    void shareDeck(deck).then((r) => {
      if (!live) return;
      if ("path" in r) setUrl(location.origin + r.path);
      else setError(r.error);
    });
    return () => { live = false; };
  }, [deck, tries]);
  const done = (did: string) => {
    if (did === "copied") setCopied(true);
    if (did === "failed") field.current?.select(); // not allowed: at least select it, to copy by hand
  };
  return (
    <Dialog title={`Bagikan ${deck.name}`} close={close}>
      <p className="m-0 text-sm text-[#A7B0C6]">Siapa pun yang membuka link ini bisa melihat, menyalin, dan mencoba deck ini. Kalau deckmu diubah nanti, isi link ini tetap.</p>
      {error ? (
        <>
          <p role="alert" className="m-0 text-sm text-[#F87171]">{error}</p>
          <button type="button" onClick={() => { setError(null); setTries((n) => n + 1); }} className={BTN}>Coba lagi</button>
        </>
      ) : (
        <>
          <input ref={field} readOnly value={url ?? "Membuat link…"} aria-label="Link deck" onFocus={(e) => url && e.target.select()} className={`${FIELD} w-full text-[15px]`} />
          <div className="flex gap-2">
            <button type="button" disabled={!url} onClick={() => void navigator.clipboard.writeText(url!).then(() => done("copied"), () => done("failed"))} className={`${BTN} flex-1`}>{copied ? "Tersalin" : "Salin link"}</button>
            {typeof navigator !== "undefined" && "share" in navigator && (
              <button type="button" disabled={!url} onClick={() => void shareLink(`Coba deck ${deck.name} buatanku!`, url!).then(done)} className={`${BTN_MAIN} flex-1`}>Kirim</button>
            )}
          </div>
        </>
      )}
    </Dialog>
  );
}
