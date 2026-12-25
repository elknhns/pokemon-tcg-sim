// No 0/O, 1/I/L: codes get read out loud and typed on phones.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => ALPHABET[b % ALPHABET.length]).join("");
/** Looks like a room code (six letters or digits). */
export const isCode = (s: string) => /^[A-Z0-9]{6}$/.test(s);
