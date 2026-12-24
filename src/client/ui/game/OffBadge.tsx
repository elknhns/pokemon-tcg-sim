/** "No Ability" on a card's top left corner: another card is turning this Pokémon's Abilities off. */
import { motion } from "motion/react";
import { card } from "@/engine/catalog";

export function OffBadge({ by, className }: { by: string; className: string }) {
  const text = `Ability tidak berfungsi: dimatikan oleh ${card(by).nameId}`;
  return (
    <motion.span role="img" aria-label={text} title={text}
      initial={{ opacity: 0, scale: 1.8 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: "spring", stiffness: 420, damping: 20 }}
      className={`absolute z-20 rounded-full bg-white shadow-[0_2px_6px_rgba(0,0,0,.6)] ${className}`}>
      <OffSign />
    </motion.span>
  );
}

/** The sign itself: the Ability's ✦ behind a red bar. */
export function OffSign() {
  return (
    <svg viewBox="0 0 24 24" className="block size-full" aria-hidden>
      <path d="M12 5.5 13.7 10.3 18.5 12 13.7 13.7 12 18.5 10.3 13.7 5.5 12 10.3 10.3Z" fill="#475569" />
      <circle cx="12" cy="12" r="9.6" fill="none" stroke="#DC2626" strokeWidth="3" />
      <path d="M5.4 5.4 18.6 18.6" stroke="#DC2626" strokeWidth="3" />
    </svg>
  );
}
