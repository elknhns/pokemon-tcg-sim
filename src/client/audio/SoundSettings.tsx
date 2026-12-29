"use client";
/**
 * The gear button and its small "Pengaturan" panel: a slider each for sound
 * effects and music (0–100), a mute, and whether opponents' own card back
 * pictures show. Changes apply at once and are kept
 * in localStorage. Releasing the effects slider plays a short preview.
 */
import { useState, useSyncExternalStore } from "react";
import { VERSION } from "@/changelog";
import { openPanel, usePlaying } from "@/client/site";
import { hideBacks } from "@/client/ui/card-backs";
import { BTN, Dialog, Slider, Switch } from "@/client/ui/kit";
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
  const playing = usePlaying();
  const hide = useSyncExternalStore(hideBacks.subscribe, hideBacks.get, hideBacks.getServer);
  const s = useSyncExternalStore(audioSettings.subscribe, audioSettings.get, audioSettings.getServer);
  return (
    <Dialog title="Pengaturan" close={onClose} size="sm">
      <Volume label="Efek suara" value={s.sfx} disabled={s.muted} onChange={(v) => audioSettings.set({ sfx: v })}
        onRelease={() => { unlock(); sfx("confirm"); }} />
      <Volume label="Musik" value={s.music} disabled={s.muted} onChange={(v) => audioSettings.set({ music: v })} />
      <Switch label="Bisukan semua" on={s.muted} onChange={(muted) => audioSettings.set({ muted })} />
      <Switch label="Sembunyikan gambar card back lawan" note="Gambar yang diunggah lawan jadi biru standar." on={hide} onChange={(x) => hideBacks.set(x)} />
      <div className="mt-1 grid auto-cols-fr grid-flow-col gap-2">
        {!playing && <button type="button" onClick={() => { onClose(); openPanel("news"); }} className={BTN}>Yang baru</button>}
        <button type="button" onClick={() => { onClose(); openPanel("bug"); }} className={BTN}>Laporkan bug</button>
      </div>
      <p className="m-0 text-center text-[13px] text-[#A7B0C6] tabular-nums">Versi {VERSION}</p>
    </Dialog>
  );
}

function Volume({ label, value, disabled, onChange, onRelease }: {
  label: string; value: number; disabled?: boolean; onChange: (v: number) => void; onRelease?: () => void;
}) {
  return (
    <div className={`flex flex-col gap-1 ${disabled ? "opacity-45" : ""}`}>
      <div className="flex items-center justify-between text-sm font-semibold">
        <span>{label}</span>
        <span className="font-[family-name:var(--font-num)] text-base text-[#F5C443] tabular-nums">{value}</span>
      </div>
      <Slider label={label} value={value} disabled={disabled} onChange={onChange} onRelease={onRelease} />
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
