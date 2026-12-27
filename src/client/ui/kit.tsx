"use client";
/**
 * The controls every page shares: buttons, fields, dialogs, menus, selects, switches, sliders, tooltips.
 * How they behave (focus, keyboard, screen readers, placement) comes from Base UI, which has no look of its own; the look is here.
 */
import { AlertDialog } from "@base-ui/react/alert-dialog";
import { Dialog as Base } from "@base-ui/react/dialog";
import { Menu as BaseMenu } from "@base-ui/react/menu";
import { Select as BaseSelect } from "@base-ui/react/select";
import { Slider as BaseSlider } from "@base-ui/react/slider";
import { Switch as BaseSwitch } from "@base-ui/react/switch";
import { Tooltip } from "@base-ui/react/tooltip";
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";

export const chip = (on: boolean) => `h-9 shrink-0 rounded-full px-3.5 text-[13px] font-semibold transition-colors ${on ? "bg-[#F5C443] text-[#1A1404]" : "bg-[#151B2E] text-[#A7B0C6] shadow-[0_0_0_1px_#2A3350] hover:text-[#EEF1F8]"}`;
export const BTN = "flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#151B2E] px-4 text-sm font-semibold text-[#EEF1F8] shadow-[0_0_0_1px_#2A3350] hover:shadow-[0_0_0_1px_#4A5577] disabled:opacity-40";
export const BTN_MAIN = "flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#F5C443] px-4 text-sm font-bold text-[#1A1404] hover:bg-[#FFD86E] disabled:bg-[#1B2440] disabled:text-[#7E88A3]";
const BTN_DANGER = "flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#DC2626] px-4 text-sm font-bold text-white hover:bg-[#EF4444] disabled:opacity-50";
export const FIELD = "h-11 min-w-0 rounded-xl bg-[#0F1526] px-3.5 text-[#EEF1F8] shadow-[0_0_0_1px_#2A3350] outline-none placeholder:text-[#7E88A3] focus:shadow-[0_0_0_2px_#F5C443]";

// Over everything on the page, the game's own overlays included; what drops down from a dialog goes over that.
const SHADE = "fixed inset-0 z-[90] bg-black/60 transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none supports-[-webkit-touch-callout:none]:absolute";
const POPUP = "origin-(--transform-origin) rounded-xl bg-[#1B2440] p-1 text-[#EEF1F8] shadow-[0_0_0_1px_#2A3350,0_12px_30px_rgba(0,0,0,.6)] outline-none transition-[scale,opacity] duration-120 ease-out data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0 motion-reduce:transition-none";
const ITEM = "flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 text-sm font-semibold outline-none select-none data-disabled:cursor-default data-disabled:opacity-40 data-highlighted:bg-white/8";
const PANEL = "bg-[#151B2E] text-[#EEF1F8] shadow-[0_0_0_1px_#2A3350,0_24px_60px_rgba(0,0,0,.6)] outline-none transition-[translate,scale,opacity] duration-200 ease-out motion-reduce:transition-none";

/** Shown while its owner renders it: a sheet from the bottom on phones, in the middle elsewhere. Escape or a tap outside closes it. */
export function Dialog({ title, close, children, size = "md" }: { title: string; close: () => void; children: ReactNode; size?: "sm" | "md" | "lg" }) {
  const [open, setOpen] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  return (
    <Base.Root open={open} onOpenChangeComplete={(o) => { if (!o) close(); }} onOpenChange={(o, why) => {
      // Two dialogs side by side both hear Escape: only the one on top closes.
      if (why.reason === "escape-key" && [...document.querySelectorAll("[role=dialog], [role=alertdialog]")].at(-1) !== box.current) return;
      setOpen(o);
    }}>
      <Base.Portal>
        <Base.Backdrop className={SHADE} />
        <Base.Viewport className="fixed inset-0 z-[90] flex items-end justify-center md:items-center md:p-4">
          <Base.Popup ref={box} initialFocus={box}
            className={`${PANEL} flex max-h-[90dvh] w-full flex-col rounded-t-2xl data-ending-style:translate-y-full data-starting-style:translate-y-full md:rounded-2xl md:data-ending-style:translate-y-0 md:data-ending-style:scale-95 md:data-ending-style:opacity-0 md:data-starting-style:translate-y-0 md:data-starting-style:scale-95 md:data-starting-style:opacity-0 ${{ sm: "sm:max-w-sm", md: "sm:max-w-lg", lg: "sm:max-w-3xl" }[size]}`}>
            <div className="flex shrink-0 items-center justify-between gap-2 py-2.5 pr-2.5 pl-4 md:pl-5">
              <Base.Title className="m-0 min-w-0 truncate font-[family-name:var(--font-dmg)] text-lg font-bold">{title}</Base.Title>
              <Base.Close aria-label="Tutup" className="flex size-11 shrink-0 items-center justify-center rounded-full text-[#A7B0C6] outline-none hover:bg-white/5 hover:text-[#EEF1F8] focus-visible:shadow-[0_0_0_2px_#F5C443]">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
              </Base.Close>
            </div>
            <div className="flex min-h-0 flex-col gap-3 overflow-y-auto overscroll-contain px-4 pt-0.5 pb-[max(1rem,env(safe-area-inset-bottom))] md:px-5 md:pb-5">{children}</div>
          </Base.Popup>
        </Base.Viewport>
      </Base.Portal>
    </Base.Root>
  );
}

/** "Are you sure?", for what can't be taken back. Only its buttons (or Escape, meaning no) close it, never a stray tap. */
export function Confirm({ title, children, yes, no = "Batal", busy, act, close }: {
  title: string; children?: ReactNode; yes: string; no?: string; busy?: boolean; act: () => void; close: () => void;
}) {
  const [open, setOpen] = useState(true);
  const safe = useRef<HTMLButtonElement>(null);
  return (
    <AlertDialog.Root open={open} onOpenChange={setOpen} onOpenChangeComplete={(o) => { if (!o) close(); }}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className={SHADE} />
        <AlertDialog.Viewport className="fixed inset-0 z-[90] flex items-center justify-center p-4">
          <AlertDialog.Popup initialFocus={safe} className={`${PANEL} flex w-full max-w-sm flex-col gap-4 rounded-2xl p-5 data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0`}>
            <AlertDialog.Title className="m-0 font-[family-name:var(--font-dmg)] text-lg font-bold">{title}</AlertDialog.Title>
            <AlertDialog.Description render={<div />} className="-mt-2 text-sm leading-normal text-[#A7B0C6]">{children}</AlertDialog.Description>
            <div className="grid grid-cols-2 gap-2">
              <AlertDialog.Close ref={safe} className={`${BTN} focus-visible:shadow-[0_0_0_2px_#F5C443]`}>{no}</AlertDialog.Close>
              <button type="button" onClick={act} disabled={busy} className={BTN_DANGER}>{yes}</button>
            </div>
          </AlertDialog.Popup>
        </AlertDialog.Viewport>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

export function Select<T extends string>({ label, value, options, onChange, className = "" }: {
  label: string; value: T; options: readonly { value: T; label: string }[]; onChange: (v: T) => void; className?: string;
}) {
  return (
    <BaseSelect.Root items={options} value={value} onValueChange={(v) => { if (v !== null) onChange(v); }}>
      <BaseSelect.Trigger aria-label={label} className={`${FIELD} flex shrink-0 cursor-pointer items-center justify-between gap-2.5 pr-3 text-sm font-semibold select-none hover:shadow-[0_0_0_1px_#4A5577] focus-visible:shadow-[0_0_0_2px_#F5C443] data-popup-open:shadow-[0_0_0_2px_#F5C443] ${className}`}>
        <BaseSelect.Value />
        <BaseSelect.Icon className="text-[#A7B0C6] transition-transform duration-150 data-popup-open:rotate-180">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 9l7 7 7-7" /></svg>
        </BaseSelect.Icon>
      </BaseSelect.Trigger>
      <BaseSelect.Portal>
        <BaseSelect.Positioner className="z-[95] outline-none" sideOffset={6} align="end" alignItemWithTrigger={false}>
          <BaseSelect.Popup className={`${POPUP} min-w-[max(11rem,var(--anchor-width))]`}>
            <BaseSelect.List className="max-h-(--available-height) overflow-y-auto">
              {options.map((o) => (
                <BaseSelect.Item key={o.value} value={o.value} className={`${ITEM} justify-between data-selected:text-[#F5C443]`}>
                  <BaseSelect.ItemText>{o.label}</BaseSelect.ItemText>
                  <BaseSelect.ItemIndicator>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                  </BaseSelect.ItemIndicator>
                </BaseSelect.Item>
              ))}
            </BaseSelect.List>
          </BaseSelect.Popup>
        </BaseSelect.Positioner>
      </BaseSelect.Portal>
    </BaseSelect.Root>
  );
}

export interface MenuItem { label: string; act: () => void; off?: boolean; danger?: boolean; className?: string }

/** The "⋯" button and what it opens. */
export function Menu({ label, items, className = "size-11" }: { label: string; items: MenuItem[]; className?: string }) {
  return (
    <BaseMenu.Root>
      <BaseMenu.Trigger aria-label={label} className={`flex shrink-0 items-center justify-center rounded-full text-[#A7B0C6] outline-none hover:bg-white/5 focus-visible:shadow-[0_0_0_2px_#F5C443] data-popup-open:bg-white/8 data-popup-open:text-[#EEF1F8] ${className}`}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden><circle cx="5" cy="12" r="1.9" /><circle cx="12" cy="12" r="1.9" /><circle cx="19" cy="12" r="1.9" /></svg>
      </BaseMenu.Trigger>
      <BaseMenu.Portal>
        <BaseMenu.Positioner className="z-[95] outline-none" sideOffset={6} align="end">
          <BaseMenu.Popup className={`${POPUP} min-w-44`}>
            {items.map((x) => <BaseMenu.Item key={x.label} disabled={x.off} onClick={x.act} className={`${ITEM} ${x.danger ? "text-[#F87171]" : ""} ${x.className ?? ""}`}>{x.label}</BaseMenu.Item>)}
          </BaseMenu.Popup>
        </BaseMenu.Positioner>
      </BaseMenu.Portal>
    </BaseMenu.Root>
  );
}

/** A setting that's on or off, with its words. The whole line toggles it. */
export function Switch({ label, note, on, onChange }: { label: string; note?: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center justify-between gap-4 text-sm font-semibold">
      <span>{label}{note && <span className="block text-[13px] font-normal text-[#A7B0C6]">{note}</span>}</span>
      <BaseSwitch.Root checked={on} onCheckedChange={onChange}
        className="flex h-7 w-12 shrink-0 rounded-full bg-[#2A3350] p-[3px] transition-colors outline-none focus-visible:shadow-[0_0_0_2px_#151B2E,0_0_0_4px_#F5C443] data-checked:bg-[#F5C443]">
        <BaseSwitch.Thumb className="size-[22px] rounded-full bg-[#EEF1F8] shadow-[0_1px_4px_rgba(0,0,0,.5)] transition-transform data-checked:translate-x-5 motion-reduce:transition-none" />
      </BaseSwitch.Root>
    </label>
  );
}

/** `text`: the value in words, for screen readers. `onRelease`: let go of after a change. */
export function Slider({ label, value, min = 0, max = 100, step = 1, text, disabled, onChange, onRelease, className = "w-full" }: {
  label: string; value: number; min?: number; max?: number; step?: number; text?: string; disabled?: boolean; onChange: (v: number) => void; onRelease?: () => void; className?: string;
}) {
  return (
    <BaseSlider.Root value={value} min={min} max={max} step={step} disabled={disabled} onValueChange={onChange} onValueCommitted={onRelease} thumbAlignment="edge" className={className}>
      <BaseSlider.Control className="flex h-8 w-full cursor-pointer touch-none items-center select-none data-disabled:cursor-not-allowed">
        <BaseSlider.Track className="h-1.5 w-full rounded-full bg-[#2A3350]">
          <BaseSlider.Indicator className="rounded-full bg-[#F5C443]" />
          <BaseSlider.Thumb getAriaLabel={() => label} getAriaValueText={text === undefined ? undefined : () => text}
            className="size-5 rounded-full bg-[#F5C443] shadow-[0_0_0_3px_#151B2E,0_2px_6px_rgba(0,0,0,.6)] has-focus-visible:shadow-[0_0_0_3px_#151B2E,0_0_0_5px_#F5C443]" />
        </BaseSlider.Track>
      </BaseSlider.Control>
    </BaseSlider.Root>
  );
}

/** A few words by a control on hover or keyboard focus. The control needs its own label: touch screens never show this. */
export function Tip({ text, children }: { text: string; children: ReactElement }) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger delay={350} render={children} />
      <Tooltip.Portal>
        <Tooltip.Positioner className="pointer-events-none z-[96]" sideOffset={7}>
          <Tooltip.Popup className="origin-(--transform-origin) rounded-lg bg-[#EEF1F8] px-2.5 py-1.5 text-xs font-semibold text-[#0B1020] shadow-[0_6px_18px_rgba(0,0,0,.5)] transition-[scale,opacity] duration-100 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0">{text}</Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

/** A line at the bottom that says what just happened, with a way back. Gone after a few seconds. */
export function Toast({ text, undo, close }: { text: string; undo?: () => void; close: () => void }) {
  const latest = useRef(close);
  useEffect(() => { latest.current = close; });
  useEffect(() => { const t = setTimeout(() => latest.current(), 6000); return () => clearTimeout(t); }, [text]);
  return (
    <div role="status" className="fixed inset-x-4 bottom-20 z-40 mx-auto flex w-fit max-w-[calc(100%-2rem)] items-center gap-3 rounded-xl bg-[#EEF1F8] py-2 pr-2 pl-4 text-sm font-semibold text-[#0B1020] shadow-[0_8px_24px_rgba(0,0,0,.5)] md:bottom-6">
      <span className="truncate">{text}</span>
      {undo && <button type="button" onClick={() => { undo(); close(); }} className="h-9 shrink-0 rounded-lg bg-[#0B1020] px-3 text-[#F5C443]">Urungkan</button>}
    </div>
  );
}
