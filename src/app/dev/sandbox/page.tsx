import { notFound } from "next/navigation";

/**
 * Dev-only hot-seat board at a preset position: /dev/sandbox?s=oricorio&seed=3 (&view=1: always from player 2's seat)
 *
 * Production builds answer 404 and leave the sandbox out of the bundle:
 * NODE_ENV is inlined at build time, so the ternary folds to `null` and the
 * dynamic import is dropped as dead code.
 */
export default async function SandboxPage({ searchParams }: { searchParams: Promise<{ s?: string; seed?: string; view?: string }> }) {
  const Sandbox = process.env.NODE_ENV === "production" ? null : (await import("@/client/dev/Sandbox")).Sandbox;
  if (!Sandbox) notFound();
  const { s = "oricorio", seed = "1", view } = await searchParams;
  return <Sandbox key={`${s}-${seed}-${view}`} name={s} seed={Number(seed) || 1} view={view === "0" ? 0 : view === "1" ? 1 : undefined} />;
}
