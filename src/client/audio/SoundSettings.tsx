"use client";
/**
 * The gear button and its small "Pengaturan" panel: a slider each for sound
 * effects and music (0–100), a mute, and whether opponents' own card back
 * pictures show. Changes apply at once and are kept
 * in localStorage. Releasing the effects slider plays a short preview.
 */
import { useEffect, useId, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { hideBacks } from "@/client/ui/card-backs";
import { audioSettings } from "./settings";
import { unlock } from "./engine";
import { sfx } from "./sfx";

/** `label`: shown next to the gear (where an icon alone would be unclear). */
export function SoundButton({ className = "", label }: { className?: string; label?: string }) {
  const [open, setOpen] = useState(false);
  const s = useSyncExternalStore(audioSettings.subscribe, audioSettings.get, audioSettings.getServer);
  return (
    <>
      <button type="button" aria-label="Pengaturan" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}
        className={`flex shrink-0 items-center justify-center text-[#EEF1F8] ${className}`}>
        <GearIcon muted={s.muted || (s.sfx === 0 && s.music === 0)} />
        {label}
      </button>
      {open && <SoundPanel onClose={() => setOpen(false)} />}
    </>
  );
}

function SoundPanel({ onClose }: { onClose: () => void }) {
  const hide = useSyncExternalStore(hideBacks.subscribe, hideBacks.get, hideBacks.getServer);
  const s = useSyncExternalStore(audioSettings.subscribe, audioSettings.get, audioSettings.getServer);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  // Over everything, the game's overlays included.
  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/55 md:items-center" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Pengaturan" onClick={(e) => e.stopPropagation()}
        className="flex w-full max-w-sm flex-col gap-5 rounded-t-3xl bg-[#151B2E] p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-[#EEF1F8] shadow-2xl md:rounded-3xl">
        <div className="flex items-center justify-between">
          <h2 className="m-0 text-lg font-bold">Pengaturan</h2>
          <button type="button" onClick={onClose} className="-mr-2 h-9 rounded-lg px-2 text-sm text-[#A7B0C6] hover:text-[#EEF1F8]">Tutup</button>
        </div>
        <Slider label="Efek suara" value={s.sfx} disabled={s.muted} onChange={(v) => audioSettings.set({ sfx: v })}
          onRelease={() => { unlock(); sfx("confirm"); }} />
        <Slider label="Musik" value={s.music} disabled={s.muted} onChange={(v) => audioSettings.set({ music: v })} />
        <label className="flex cursor-pointer items-center justify-between gap-3 text-sm font-semibold">
          Bisukan semua
          <input type="checkbox" checked={s.muted} onChange={(e) => audioSettings.set({ muted: e.target.checked })}
            className="size-5 accent-[#F5C443]" />
        </label>
        <label className="flex cursor-pointer items-center justify-between gap-3 text-sm font-semibold">
          <span>Sembunyikan gambar card back lawan<span className="block text-[13px] font-normal text-[#A7B0C6]">Gambar yang diunggah lawan jadi biru standar.</span></span>
          <input type="checkbox" checked={hide} onChange={(e) => hideBacks.set(e.target.checked)} className="size-5 shrink-0 accent-[#F5C443]" />
        </label>
      </div>
    </div>,
    document.body,
  );
}

function Slider({ label, value, disabled, onChange, onRelease }: {
  label: string; value: number; disabled?: boolean; onChange: (v: number) => void; onRelease?: () => void;
}) {
  const id = useId();
  return (
    <div className={`flex flex-col gap-2 ${disabled ? "opacity-45" : ""}`}>
      <div className="flex items-center justify-between text-sm font-semibold">
        <label htmlFor={id}>{label}</label>
        <span className="font-[family-name:var(--font-num)] text-base text-[#F5C443] tabular-nums">{value}</span>
      </div>
      <input id={id} type="range" min={0} max={100} step={1} value={value} disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerUp={onRelease} onKeyUp={onRelease}
        className="h-8 w-full cursor-pointer accent-[#F5C443] disabled:cursor-not-allowed" />
    </div>
  );
}

function GearIcon({ muted }: { muted: boolean }) {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
      {muted && <path d="M3 3l18 18" />}
    </svg>
  );
}
