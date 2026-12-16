import type { NextConfig } from "next";

/** The rooms Worker (same host the page's sockets use), which also serves accounts at /api/*. */
const partyHost = process.env.NEXT_PUBLIC_PARTY_HOST ?? "localhost:8799";
const partyOrigin = `${/^(localhost|127\.0\.0\.1)(:|$)/.test(partyHost) ? "http" : "https"}://${partyHost}`;

const nextConfig: NextConfig = {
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
