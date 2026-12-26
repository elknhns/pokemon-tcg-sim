/** Where the rooms Worker answers /api/*: for next.config.ts and for pages that load something on the server. */
const host = process.env.NEXT_PUBLIC_PARTY_HOST ?? "localhost:8799";
export const PARTY_ORIGIN = `${/^(localhost|127\.0\.0\.1)(:|$)/.test(host) ? "http" : "https"}://${host}`;
