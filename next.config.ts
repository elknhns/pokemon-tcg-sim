import type { NextConfig } from "next";

const nextConfig: NextConfig = {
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
