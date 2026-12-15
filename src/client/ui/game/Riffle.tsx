"use client";
import { motion } from "motion/react";

/**
 * Two halves split off the pile, swing out and riffle back in, twice.
 * `lift`: the pile grows while it's shuffled, so a small deck on the board is
 * still easy to notice (1 = stay in place).
 */
export function Riffle({ delay, lift = 1 }: { delay: number; lift?: number }) {
  const t = { duration: 0.9, delay, times: [0, 0.22, 0.45, 0.67, 1], ease: "easeInOut" as const };
  const half = (dir: 1 | -1) => (
    <motion.div className="card-back absolute inset-0 rounded-[5px] shadow-[0_4px_10px_rgba(0,0,0,.5)]"
      initial={false}
      animate={{ x: ["0%", `${dir * 70}%`, "0%", `${dir * 60}%`, "0%"], y: ["0%", "-8%", "0%", "-6%", "0%"], rotate: [0, dir * 10, 0, dir * 8, 0] }}
      transition={t} />
  );
  return (
    <motion.div className="pointer-events-none absolute inset-0 z-[5]" aria-hidden
      initial={false} animate={{ scale: [1, lift, lift, 1] }} transition={{ duration: 0.9, delay, times: [0, 0.12, 0.85, 1] }}>
      {half(-1)}
      {half(1)}
    </motion.div>
  );
}
