import type { NextConfig } from "next";
import { PARTY_ORIGIN } from "./src/party-origin";

const nextConfig: NextConfig = {
  // Problem reports say which build they came from.
  env: { NEXT_PUBLIC_BUILD: (process.env.VERCEL_GIT_COMMIT_SHA ?? "dev").slice(0, 8) },
  // Crossfades between routes (PageFade, Loading).
  experimental: { viewTransition: true },
  // Card, coin and arena art rarely changes: keep it a day instead of asking again on every use.
  async headers() {
    return ["/cards/:path*", "/coins/:path*", "/arena/:path*"].map((source) => ({
      source, headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }],
    }));
  },
  // Accounts (A1) live on the Worker; proxying them through this origin keeps the session cookie first-party.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${PARTY_ORIGIN}/api/:path*` }];
  },
  images: {
    // A card's picture never changes, and the sites it comes from are down now and then: keep ours a month, not 4 hours.
    minimumCacheTTL: 2678400,
    // Each size of each card counts toward the 5,000 a month Vercel resizes for free: one for the board, one for reading.
    imageSizes: [384],
    deviceSizes: [750],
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
