"use client";
/**
 * Your hand: no panel, cards run off the bottom edge. They overlap more as
 * the hand grows; the hovered / picked card lifts and its neighbours slide
 * apart. Playable cards (some legal action uses them) glow gold, the rest
 * are dimmed. Each card is draggable; a tap opens it big (CardZoom).
 */
import { useDraggable } from "@dnd-kit/core";
import { motion } from "motion/react";
import { useLayoutEffect, useRef, useState } from "react";
import type { PlayerView } from "@/engine";
import { CardFace } from "./CardFace";
import { HandCount } from "./HandCount";
import { OffBadge } from "./OffBadge";
import { rectOf, type Rect } from "./ui-store";

export function Hand({ v, playable, picked, onOpen, hidden, plain }: {
  v: PlayerView;
  /** Cards shown elsewhere for now (placed during setup). */
  hidden?: Set<string>;
  playable: Set<string>;
  /** Only to be looked at (a replay): nothing is dimmed for not being playable. */
  plain?: boolean;
  picked: string | null;
  onOpen: (uid: string, from: Rect) => void;
}) {
  const hand = (v.players[v.you].hand ?? []).filter((u) => !hidden?.has(u));
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 360, card: 72 });
  const [hover, setHover] = useState<number | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const card = parseFloat(getComputedStyle(el).getPropertyValue("--hand-w")) || 72;
      setBox({ w: el.clientWidth, card });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const n = hand.length;
  const lifted = hover ?? (picked ? hand.indexOf(picked) : -1);
  const spread = lifted >= 0 && n > 1 ? Math.min(26, box.card * 0.3) : 0;
  const room = Math.min(box.w - 16, 760);
  const step = n > 1 ? Math.min(box.card + 6, (room - box.card - 2 * spread) / (n - 1)) : 0;
  const total = box.card + step * Math.max(0, n - 1) + 2 * spread;

  return (
    <div ref={ref} className="pointer-events-none relative h-[calc(var(--hand-w)*0.9)] w-full" onMouseLeave={() => setHover(null)} data-hand-anchor={v.you}>
      <span className="num-outline absolute -top-1 left-1/2 z-30 -translate-x-1/2 text-xl font-medium"><HandCount p={v.you} n={n} /></span>
      <div className="absolute bottom-0 left-1/2 h-full -translate-x-1/2" style={{ width: total }}>
        {hand.map((uid, i) => {
          const shift = lifted < 0 ? 0 : i < lifted ? 0 : i === lifted ? spread : 2 * spread;
          return (
            <HandCard key={uid} uid={uid} cardKey={v.cards[uid] ?? null} left={i * step + shift} z={i === lifted ? 40 : i + 1}
              up={i === lifted} plain={plain} playable={playable.has(uid)} picked={picked === uid} off={v.handAbilitiesOff?.[uid]}
              onHover={() => setHover(i)} onOpen={(from) => onOpen(uid, from)} />
          );
        })}
      </div>
    </div>
  );
}

function HandCard({ uid, cardKey, left, z, up, plain, playable, picked, off, onHover, onOpen }: {
  uid: string; cardKey: string | null; left: number; z: number; up: boolean; plain?: boolean;
  /** The card that would turn its Abilities off. */
  off?: string;
  playable: boolean; picked: boolean; onHover: () => void; onOpen: (from: Rect) => void;
}) {
  const { setNodeRef, attributes, listeners, isDragging } = useDraggable({ id: `hand:${uid}`, data: { uid }, disabled: !playable });
  return (
    <motion.button
      ref={setNodeRef}
      layoutId={uid}
      type="button"
      data-card={uid}
      // Where it's headed: `left` springs there, so a card flying in reads its landing spot from here.
      data-left={left}
      {...attributes}
      {...listeners}
      onMouseEnter={onHover}
      onClick={(e) => onOpen(rectOf(e.currentTarget))}
      className="pointer-events-auto absolute touch-none rounded-[6%] outline-none"
      style={{
        left, zIndex: z, width: "var(--hand-w)",
        opacity: isDragging ? 0.3 : 1,
        // Explicit "none" (not undefined): motion keeps the last value of a style that disappears.
        filter: playable || plain ? "none" : "brightness(.5)",
        boxShadow: picked || up ? "0 0 0 3px #F5C443, 0 16px 32px rgba(0,0,0,.6)" : playable ? "0 0 0 2px #F5C443, 0 0 14px rgba(245,196,67,.45)" : "none",
      }}
      initial={false}
      animate={{ bottom: up ? "calc(var(--hand-w) * -0.25)" : "calc(var(--hand-w) * -0.62)", left }}
      transition={{ type: "spring", stiffness: 500, damping: 38 }}
    >
      <CardFace cardKey={cardKey} width="100%" />
      {off && <OffBadge by={off} className="top-1 left-1 size-6 md:size-7" />}
    </motion.button>
  );
}
