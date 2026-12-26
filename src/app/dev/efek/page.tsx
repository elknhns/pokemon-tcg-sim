import { notFound } from "next/navigation";

/** Dev-only: play any type's attack effect and any Mega's aura on demand, /dev/efek. Left out of production builds the way /dev/sandbox is. */
export default async function EffectsPage() {
  const Effects = process.env.NODE_ENV === "production" ? null : (await import("@/client/dev/Effects")).Effects;
  if (!Effects) notFound();
  return <Effects />;
}
