import type { NextConfig } from "next";

/** The rooms Worker (same host the page's sockets use), which also serves accounts at /api/*. */
const partyHost = process.env.NEXT_PUBLIC_PARTY_HOST ?? "localhost:8799";
const partyOrigin = `${/^(localhost|127\.0\.0\.1)(:|$)/.test(partyHost) ? "http" : "https"}://${partyHost}`;

const nextConfig: NextConfig = {
  // Problem reports say which build they came from.
  env: { NEXT_PUBLIC_BUILD: (process.env.VERCEL_GIT_COMMIT_SHA ?? "dev").slice(0, 8) },
  // Crossfades between routes (PageFade, Loading).
  experimental: { viewTransition: true },
  // Card and coin art rarely changes: keep it a day instead of asking again on every use.
  async headers() {
    return ["/cards/:path*", "/coins/:path*"].map((source) => ({
      source, headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }],
    }));
  },
  // Accounts (A1) live on the Worker; proxying them through this origin keeps the session cookie first-party.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${partyOrigin}/api/:path*` }];
  },
  images: {
    // Card art for pool cards (deck builder, custom decks): Indonesian printings from TCGdex's image CDN
    // and the official Indonesian card database; English TCGdex art as the fallback.
    remotePatterns: [
      { protocol: "https", hostname: "assets.tcgdex.net", pathname: "/id/**" },
      { protocol: "https", hostname: "asia.pokemon-card.com", pathname: "/id/card-img/**" },
      { protocol: "https", hostname: "assets.tcgdex.net", pathname: "/en/**" },
    ],
  },
};

export default nextConfig;
