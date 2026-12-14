"use client";

import { motion } from "motion/react";
import { Button } from "@/components/ui/button";

/**
 * Full-screen "pass the device" curtain for local hot-seat play. It hides the
 * board and hand until the named player confirms they are the one looking —
 * giving privacy between turns, a clear whose-turn signal, and a beat to make
 * the side-swap easy to follow. Rendered above every modal (z-60).
 */
export function HandoffCurtain({
  name,
  detail,
  onReady,
}: {
  name: string;
  detail?: string;
  onReady: () => void;
}) {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[60] flex flex-col items-center justify-center gap-8 bg-slate-950/97 px-6 text-center backdrop-blur-sm"
    >
      <motion.div
        initial={{ scale: 0.85, y: 12, opacity: 0 }}
        animate={{ scale: 1, y: 0, opacity: 1 }}
        transition={{ type: "spring", stiffness: 240, damping: 20 }}
        className="flex flex-col items-center gap-3"
      >
        <span className="text-xs font-semibold uppercase tracking-[0.35em] text-slate-500">
          Pass the device to
        </span>
        <h2 className="text-4xl font-extrabold text-amber-300">{name}</h2>
        <p className="max-w-xs text-sm text-slate-400">
          {detail ?? "Make sure your opponent isn't peeking, then continue."}
        </p>
      </motion.div>

      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.15 }}
      >
        <Button size="lg" onClick={onReady} className="px-10 text-base">
          I&apos;m {name} — Ready
        </Button>
      </motion.div>
    </motion.div>
  );
}
