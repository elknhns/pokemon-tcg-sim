import { notFound } from "next/navigation";
import { Sandbox } from "@/client/dev/Sandbox";

/** Dev-only hot-seat board at a preset position: /dev/sandbox?s=oricorio&seed=3 */
export default async function SandboxPage({ searchParams }: { searchParams: Promise<{ s?: string; seed?: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const { s = "oricorio", seed = "1" } = await searchParams;
  return <Sandbox key={`${s}-${seed}`} name={s} seed={Number(seed) || 1} />;
}
