"use client";
/** An image that fills its box and fades in once it's there, over a pulsing placeholder. */
import { Pic } from "@/client/ui/Pic";
import { useState } from "react";

export function SoftImage({ src, alt, sizes, className = "" }: { src: string; alt: string; sizes: string; className?: string }) {
  const [shown, setShown] = useState(false);
  return (
    <>
      {!shown && <div className="absolute inset-0 animate-pulse bg-[#1B2440]" aria-hidden />}
      <Pic src={src} alt={alt} fill sizes={sizes} loading="eager" onLoad={() => setShown(true)} onError={() => setShown(true)}
        className={`${className} transition-opacity duration-200 ${shown ? "" : "opacity-0"}`} />
    </>
  );
}
