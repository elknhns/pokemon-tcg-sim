/**
 * Uploaded card backs. The page crops and scales the picture itself, so what arrives is always a JPEG of one
 * exact size; anything else is refused. Pictures are served to everyone who knows their (unguessable) id:
 * an opponent has to see them without an account.
 */
import { BACK_H, BACK_W } from "@/engine/deck";

export const BACK_BYTES = 200 * 1024;
/** Uploaded pictures one account can keep. */
export const MAX_BACKS = 12;

/** A JPEG's size from its frame header, or null when it isn't a JPEG. */
export function jpegSize(b: Uint8Array): { w: number; h: number } | null {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 8 < b.length) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; } // padding
    if (m === 0xda || m === 0xd9) return null; // picture data before any frame header
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8] };
    i += 2 + ((b[i + 2] << 8) | b[i + 3]);
  }
  return null;
}

/** The uploaded picture from its base64 text, or what's wrong with it. */
export function readBack(image: unknown): Uint8Array | string {
  if (typeof image !== "string") return "Gambar tidak valid.";
  if (image.length > Math.ceil(BACK_BYTES / 3) * 4) return "Gambar terlalu besar.";
  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(atob(image), (c) => c.charCodeAt(0));
  } catch {
    return "Gambar tidak valid.";
  }
  const size = jpegSize(bytes);
  return size?.w === BACK_W && size.h === BACK_H ? bytes : "Gambar tidak valid.";
}

/** Never anything but a picture, whatever is in it. The browser asks again after a day, so a deleted one doesn't stay around. */
export const BACK_HEADERS = {
  "Content-Type": "image/jpeg",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; sandbox",
  "Cache-Control": "public, max-age=86400",
};
