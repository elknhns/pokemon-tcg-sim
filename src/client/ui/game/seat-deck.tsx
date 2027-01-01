/** The deck a seat plays, as shown to people: its name, colour and ace. */
import { Pic } from "@/client/ui/Pic";
import type { SeatView } from "@/server/protocol";
import { DECK_META } from "../lobby/deck-meta";

/** A custom deck keeps its own name and cover card. */
export function deckOf(s: SeatView | null | undefined) {
  if (!s?.deck) return null;
  const d = DECK_META[s.deck];
  return s.custom ? { ...d, name: s.custom.name, ace: s.custom.cover ?? d.ace } : d;
}

/** The deck's ace, cut round from its card art; the player's initial while there's no deck to show. */
export function AceBadge({ seat, className = "size-7", ring = true, dim }: { seat: SeatView | null | undefined; className?: string; ring?: boolean; dim?: boolean }) {
  const deck = deckOf(seat);
  return (
    <span aria-hidden className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#4A3A7A] text-[11px] font-bold ${dim ? "grayscale brightness-75" : ""} ${className}`}
      style={ring && deck ? { boxShadow: `0 0 0 2px ${deck.color}` } : undefined}>
      {deck ? <Pic src={deck.ace.small} alt="" fill sizes="128px" draggable={false} className="origin-[50%_20%] scale-[1.55] object-cover object-top" /> : (seat?.name ?? "?").slice(0, 1).toUpperCase()}
    </span>
  );
}
