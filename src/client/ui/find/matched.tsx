"use client";
/** A room that "Cari lawan" made: the opponent is a stranger, so when they're gone you look for another. */
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

export const useMatched = () => useSearchParams().has("cari");

/** Someone waiting in another tab sees it in this tab's title, until the game starts. */
export function useFoundTitle(on: boolean) {
  useEffect(() => {
    if (!on) return;
    const was = document.title;
    document.title = "Lawan ditemukan!";
    return () => { if (document.title === "Lawan ditemukan!") document.title = was; };
  }, [on]);
}

/** `after`: shows up only once it has been there this long (ms). */
export function FindAnother({ className = "", after = 0 }: { className?: string; after?: number }) {
  const [shown, setShown] = useState(!after);
  useEffect(() => {
    const t = setTimeout(() => setShown(true), after);
    return () => clearTimeout(t);
  }, [after]);
  return shown && (
    <Link href="/cari" replace className={`flex h-12 w-full items-center justify-center rounded-[14px] border-[1.5px] border-[#F5C443] text-[15px] font-bold text-[#F5C443] active:scale-[.99] ${className}`}>
      Cari lawan lain
    </Link>
  );
}
