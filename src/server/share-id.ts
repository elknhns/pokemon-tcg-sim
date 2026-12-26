/** A shared deck's id, as in its link: /d/<id>. Lowercase, without letters and digits that look alike. */
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
const LENGTH = 10;
export const isShareId = (s: unknown): s is string => typeof s === "string" && /^[a-hjkmnp-z2-9]{10}$/.test(s);

/** The id for this text: the same text always gives the same one. */
export async function shareId(text: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  let n = hash.slice(0, 16).reduce((a, b) => (a << BigInt(8)) | BigInt(b), BigInt(0));
  let id = "";
  for (let i = 0; i < LENGTH; i++) {
    id += ALPHABET[Number(n % BigInt(ALPHABET.length))];
    n /= BigInt(ALPHABET.length);
  }
  return id;
}
