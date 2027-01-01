"use client";
/**
 * next/image for card art. TCGdex's pictures come straight from TCGdex (isDirect), and one that doesn't load is
 * replaced by its stand-in, or hidden: never the browser's broken-picture icon.
 */
import Image, { type ImageProps } from "next/image";
import { useState } from "react";
import { isDirect, isDown, markDown, standIns } from "./preload";

export function Pic({ src: own, onError, style, ...p }: ImageProps & { src: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  const alt = standIns.get(own);
  const src = alt && (failed === own || isDown(own)) ? alt : own;
  return (
    // eslint-disable-next-line jsx-a11y/alt-text -- `alt` is required by ImageProps
    <Image {...p} src={src} unoptimized={isDirect(src)} style={failed === src ? { ...style, visibility: "hidden" } : style}
      onError={(e) => { markDown(src); setFailed(src); onError?.(e); }} />
  );
}
