"use client";
/**
 * One rule for every card on screen: a tap reads it, a drag moves or picks it. While something is being chosen the
 * card's detail also has the button that picks it, for a keyboard and for whoever can't drag.
 */
import type { DragEndEvent } from "@dnd-kit/core";
import type { ReactNode } from "react";
import { card } from "@/engine/catalog";
import { CardFace } from "./CardFace";
import { rectOf, useUi, type Rect, type ZoomPick } from "./ui-store";

export const readCard = (key: string, from?: Rect, pick?: ZoomPick) => useUi.getState().set({ zoom: { kind: "key", key, from, pick } });

/** Held a moment without moving: a slow tap, which the drag sensors take for a drag. */
export const isTap = (e: DragEndEvent) => Math.hypot(e.delta.x, e.delta.y) < 6;
/** Where the dragged thing was, to grow its detail out of. */
export const dragRect = (e: DragEndEvent): Rect | undefined => {
  const r = e.active.rect.current.initial;
  return r ? { x: r.left, y: r.top, w: r.width, h: r.height } : undefined;
};

/** Where the dragged card was let go. */
export const dropRect = (e: DragEndEvent): Rect | undefined => {
  const r = e.active.rect.current.translated;
  return r ? { x: r.left, y: r.top, w: r.width, h: r.height } : undefined;
};

/** A face-up card to read. A face-down one is only drawn. */
export function ReadCard({ cardKey, width = "100%", big, sizes, className = "", pick, children }: {
  cardKey: string | null | undefined; width?: number | string; big?: boolean; sizes?: string; className?: string; pick?: ZoomPick; children?: ReactNode;
}) {
  const face = <CardFace cardKey={cardKey ?? null} width="100%" big={big} sizes={sizes} className={className} />;
  if (!cardKey) return <span className="relative block shrink-0" style={{ width }}>{face}{children}</span>;
  return (
    <button type="button" aria-label={`Lihat ${card(cardKey).nameId}`} onClick={(e) => { e.stopPropagation(); readCard(cardKey, rectOf(e.currentTarget), pick); }}
      className="relative block shrink-0 cursor-pointer rounded-[6%] outline-none hover:shadow-[0_0_0_2px_#F5C443] focus-visible:shadow-[0_0_0_2px_#F5C443]" style={{ width }}>
      {face}{children}
    </button>
  );
}
