/**
 * The loading screen, the same everywhere: a Poké Ball that hops and rocks. No progress bar, since
 * nothing here has a length to show (a connection, a few images). From the home page the header's
 * ball glides into its place (the shared "brand-ball" view transition).
 */
import { ViewTransition, type ReactNode } from "react";

export function PokeBall({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden>
      <circle cx="14" cy="14" r="12" fill="#0B1020" stroke="#F5C443" strokeWidth="2.5" />
      <path d="M2 14h24" stroke="#F5C443" strokeWidth="2.5" />
      <circle cx="14" cy="14" r="4" fill="#0B1020" stroke="#F5C443" strokeWidth="2.5" />
    </svg>
  );
}

/** The ball alone, hopping (`size` px). */
export const HoppingBall = ({ size = 64 }: { size?: number }) => (
  <span className="flex flex-col items-center" aria-hidden>
    <span className="ball-hop block"><PokeBall size={size} /></span>
    <span className="ball-shadow mt-2 block h-1.5 rounded-full bg-black/60 blur-[2px]" style={{ width: size * 0.6 }} />
  </span>
);

export function Loading({ text, action, children }: { text: string; /** Under the text: a way out when it takes too long. */ action?: ReactNode; children?: ReactNode }) {
  return (
    <main className="relative isolate flex min-h-dvh w-full flex-col text-[#EEF1F8]">
      {children}
      <div className="absolute inset-0 -z-10 bg-[radial-gradient(circle_at_50%_45%,#1B2440,transparent_55%)]" aria-hidden />
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-5 px-5">
        <ViewTransition name="brand-ball" share="brand-ball" enter="none" exit="none" default="none">
          <div><HoppingBall /></div>
        </ViewTransition>
        <p role="status" className="m-0 text-center text-sm font-semibold text-[#A7B0C6]">{text}</p>
        {action && <div className="pointer-events-auto">{action}</div>}
      </div>
    </main>
  );
}
