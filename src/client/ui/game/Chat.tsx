"use client";
/**
 * Chat and emotes between the two players: a button in the top bar opens a
 * small panel (emotes, recent lines, a text box); whatever someone says also
 * pops up as a bubble on their side of the board for a few seconds.
 * The opponent can be muted (remembered in this browser).
 */
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { PlayerId } from "@/engine";
import { CHAT_MAX, EMOTES, type ChatLine, type EmoteId } from "@/server/protocol";
import { Tip } from "../kit";

export const EMOTE_LOOK: Record<EmoteId, { icon: string; label: string }> = {
  hi: { icon: "👋", label: "Halo!" },
  nice: { icon: "👍", label: "Mantap" },
  wow: { icon: "😮", label: "Wow" },
  lol: { icon: "😂", label: "Haha" },
  think: { icon: "🤔", label: "Hmm…" },
  sad: { icon: "😭", label: "Yah…" },
  angry: { icon: "😤", label: "Grr!" },
  gg: { icon: "🤝", label: "GG" },
};

/** How long a bubble stays on the board. */
const BUBBLE_MS = { emote: 2500, text: 4500 };
const MUTE_KEY = "tcg.chatMuted";

export interface ChatState {
  lines: ChatLine[];
  you: PlayerId;
  open: boolean;
  setOpen: (o: boolean) => void;
  /** Opponent lines not seen yet (the panel was closed). */
  unread: number;
  muted: boolean;
  setMuted: (m: boolean) => void;
  /** What each seat just said, on the board for a moment. */
  bubbles: Partial<Record<PlayerId, ChatLine>>;
}

export function useChat(lines: ChatLine[], you: PlayerId): ChatState {
  const lastId = lines.at(-1)?.id ?? 0;
  const [open, setOpenState] = useState(false);
  const [readId, setReadId] = useState(lastId);
  const [muted, setMutedState] = useState(() => typeof localStorage !== "undefined" && localStorage.getItem(MUTE_KEY) === "1");
  const [bubbles, setBubbles] = useState<Partial<Record<PlayerId, ChatLine>>>({});
  // Lines already on screen when the board opened (or after a refresh) are history: no bubbles for them.
  const seen = useRef(lastId);

  useEffect(() => {
    // The room's chat started over (a new player took a seat): ids count from 1 again.
    if (lastId < seen.current) seen.current = lastId;
    const fresh = lines.filter((l) => l.id > seen.current);
    if (!fresh.length) return;
    seen.current = lastId;
    const latest: Partial<Record<PlayerId, ChatLine>> = {};
    for (const l of fresh) latest[l.from] = l;
    setBubbles((b) => ({ ...b, ...latest }));
    const timers = Object.values(latest).map((l) =>
      setTimeout(() => setBubbles((b) => (b[l.from]?.id === l.id ? { ...b, [l.from]: undefined } : b)), l.emote ? BUBBLE_MS.emote : BUBBLE_MS.text));
    return () => timers.forEach(clearTimeout);
  }, [lines, lastId]);

  // Everything is read while the panel is open; opening or closing it marks what's there as read.
  const unread = open || muted ? 0 : lines.filter((l) => l.id > readId && l.from !== you).length;
  return {
    lines, you, open, unread, muted, bubbles,
    setOpen: useCallback((o: boolean) => {
      setReadId(lastId);
      setOpenState(o);
    }, [lastId]),
    setMuted: (m) => {
      localStorage.setItem(MUTE_KEY, m ? "1" : "0");
      setMutedState(m);
    },
  };
}

/** The round button beside your Active Pokémon (left, clear of the middle line) and the panel it opens. */
/** `say` absent: read-only (a spectator reads both players but can't write). */
export function ChatButton({ chat, names, say }: { chat: ChatState; names: [string, string]; say?: (m: { text: string } | { emote: EmoteId }) => void }) {
  return (
    <div className="relative">
      <button type="button" aria-label={chat.unread ? `Chat, ${chat.unread} pesan baru` : "Chat"} aria-expanded={chat.open}
        onClick={() => chat.setOpen(!chat.open)}
        className={`relative flex size-10 items-center justify-center rounded-full text-[#F5C443] shadow-[0_4px_12px_rgba(0,0,0,.45)] ring-1 transition-transform active:scale-95 md:size-11 ${chat.open ? "bg-[#2A3350] ring-[#F5C443]/60" : "bg-[#0B1020]/85 ring-white/15 hover:ring-[#F5C443]/50"}`}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" aria-hidden>
          <path d="M4 5h16v11H9l-5 4z" />
        </svg>
        {chat.unread > 0 && (
          <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#F43F5E] px-1 text-[10px] font-bold text-white">
            {chat.unread > 9 ? "9+" : chat.unread}
          </span>
        )}
      </button>
      <AnimatePresence>{chat.open && <Panel key="chat" chat={chat} names={names} say={say} />}</AnimatePresence>
    </div>
  );
}

function Panel({ chat, names, say }: { chat: ChatState; names: [string, string]; say?: (m: { text: string } | { emote: EmoteId }) => void }) {
  const [text, setText] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const opp = (1 - chat.you) as PlayerId;
  const shown = chat.muted ? chat.lines.filter((l) => l.from === chat.you) : chat.lines;
  const { setOpen } = chat;
  const close = () => setOpen(false);

  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [shown.length]);
  useEffect(() => {
    // A keyboard is already there on desktop; on a phone, popping one up would cover the board.
    if (matchMedia("(pointer: fine)").matches) input.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    addEventListener("keydown", esc);
    return () => removeEventListener("keydown", esc);
  }, [setOpen]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t || !say) return;
    say({ text: t });
    setText("");
  };

  return (
    <>
      <div className="fixed inset-0 z-[55]" onClick={close} aria-hidden />
      <motion.div role="dialog" aria-label="Chat"
        initial={{ opacity: 0, y: -6, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6, scale: 0.97 }} transition={{ duration: 0.15 }}
        className="fixed top-11 left-2 z-[60] flex w-[min(320px,calc(100vw-16px))] origin-top-left flex-col md:absolute md:top-auto md:bottom-full md:left-0 md:mb-2 md:origin-bottom-left overflow-hidden rounded-2xl border border-[#2A3350] bg-[#151B2E] shadow-[0_12px_32px_rgba(0,0,0,.55)]">
        <div className="flex items-center gap-2 border-b border-[#2A3350] px-3 py-2">
          <span className="flex-1 text-sm font-bold">Chat</span>
          {say && <button type="button" onClick={() => chat.setMuted(!chat.muted)} aria-pressed={chat.muted}
            className={`rounded-md px-2 py-1 text-[11px] font-semibold ${chat.muted ? "bg-[#F43F5E]/20 text-[#FDA4AF]" : "text-slate-400"}`}>
            {chat.muted ? "Lawan dibisukan" : "Bisukan lawan"}
          </button>}
          <button type="button" onClick={close} aria-label="Tutup chat" className="px-1 text-slate-400">✕</button>
        </div>

        <div ref={list} className="flex max-h-[38vh] min-h-24 flex-col gap-1.5 overflow-y-auto px-3 py-2.5">
          {shown.length === 0 && (
            <p className="m-auto text-center text-xs text-slate-500">{chat.muted ? `Pesan ${names[opp]} disembunyikan.` : say ? "Belum ada pesan. Sapa lawanmu!" : "Belum ada pesan."}</p>
          )}
          {shown.map((l) => {
            const mine = l.from === chat.you;
            return (
              <div key={l.id} className={`flex max-w-[85%] flex-col ${mine ? "items-end self-end" : "items-start self-start"}`}>
                {!mine && <span className="mb-0.5 text-[10px] text-slate-500">{names[l.from]}</span>}
                {l.emote ? (
                  <span className="text-2xl leading-none" title={EMOTE_LOOK[l.emote].label}>{EMOTE_LOOK[l.emote].icon}</span>
                ) : (
                  <span className={`rounded-2xl px-3 py-1.5 text-[13px] break-words ${mine ? "rounded-br-sm bg-[#F5C443] text-slate-950" : "rounded-bl-sm bg-[#2A3350]"}`}>{l.text}</span>
                )}
              </div>
            );
          })}
        </div>

        {!say ? (
          <p className="border-t border-[#2A3350] px-3 py-2 text-center text-xs text-slate-400">Kamu menonton: chat hanya bisa dibaca.</p>
        ) : <>
        <div className="grid grid-cols-8 gap-0.5 border-t border-[#2A3350] px-2 py-1.5">
          {EMOTES.map((id) => (
            <Tip key={id} text={EMOTE_LOOK[id].label}><button type="button" aria-label={EMOTE_LOOK[id].label}
              onClick={() => { say({ emote: id }); close(); }}
              className="flex aspect-square items-center justify-center rounded-lg text-xl transition-transform hover:bg-[#2A3350] active:scale-90">
              {EMOTE_LOOK[id].icon}
            </button></Tip>
          ))}
        </div>

        <form onSubmit={submit} className="flex gap-2 border-t border-[#2A3350] p-2">
          <input ref={input} value={text} onChange={(e) => setText(e.target.value)} maxLength={CHAT_MAX} placeholder="Tulis pesan…" aria-label="Pesan"
            enterKeyHint="send" className="h-9 min-w-0 flex-1 rounded-xl bg-[#0B1020] px-3 text-sm outline-none placeholder:text-slate-500 focus:ring-1 focus:ring-[#F5C443]" />
          <button type="submit" disabled={!text.trim()} className="h-9 rounded-xl bg-[#F5C443] px-3 text-sm font-bold text-slate-950 disabled:opacity-40">Kirim</button>
        </form>
        </>}
      </motion.div>
    </>
  );
}

/** What each player just said, popping up on their side of the board. */
export function ChatBubbles({ chat }: { chat: ChatState }) {
  const opp = (1 - chat.you) as PlayerId;
  const them = chat.muted ? undefined : chat.bubbles[opp];
  const mine = chat.bubbles[chat.you];
  return (
    <div className="pointer-events-none absolute inset-0 z-40" aria-live="polite">
      <AnimatePresence>
        {them && <Bubble key={`chat-${them.id}`} line={them} side="opp" />}
        {mine && <Bubble key={`chat-${mine.id}`} line={mine} side="me" />}
      </AnimatePresence>
    </div>
  );
}

function Bubble({ line, side }: { line: ChatLine; side: "opp" | "me" }) {
  const top = side === "opp";
  const look = line.emote && EMOTE_LOOK[line.emote];
  return (
    <motion.div
      className={`absolute left-2 flex max-w-[min(70%,280px)] flex-col ${top ? "top-8 origin-top-left md:top-9" : "bottom-[calc(var(--hand-w)*1.1)] origin-bottom-left"}`}
      initial={{ opacity: 0, scale: 0.5, y: top ? -8 : 8 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.85 }}
      transition={{ type: "spring", stiffness: 520, damping: 24 }}>
      {look ? (
        <span className="flex flex-col items-center rounded-2xl bg-white/95 px-3 pt-1.5 pb-1 text-slate-900 shadow-[0_4px_14px_rgba(0,0,0,.45)]">
          <motion.span className="text-4xl leading-none" animate={{ rotate: [0, -12, 10, -6, 0] }} transition={{ duration: 0.7, delay: 0.1 }}>{look.icon}</motion.span>
          <span className="mt-0.5 text-[11px] font-bold">{look.label}</span>
        </span>
      ) : (
        <span className={`rounded-2xl bg-white/95 px-3 py-2 text-[13px] leading-snug font-medium break-words text-slate-900 shadow-[0_4px_14px_rgba(0,0,0,.45)] ${top ? "rounded-tl-sm" : "rounded-bl-sm"}`}>
          {line.text}
        </span>
      )}
    </motion.div>
  );
}
