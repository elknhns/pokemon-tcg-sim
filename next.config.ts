import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    // Card art for pool cards (deck builder, custom decks): TCGdex's image CDN.
    remotePatterns: [{ protocol: "https", hostname: "assets.tcgdex.net", pathname: "/en/**" }],
  },
};

export default nextConfig;
