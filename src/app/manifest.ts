import type { MetadataRoute } from "next";

/** Lets a phone keep the site on its home screen and open it like an app, without the browser's bars. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Mega Arena",
    short_name: "Mega Arena",
    description: "Main TCG Pokémon di browser: lawan teman, cari lawan, atau latihan lawan komputer.",
    lang: "id",
    start_url: "/",
    display: "standalone",
    background_color: "#0B1020",
    theme_color: "#0B1020",
    icons: [
      { src: "/icons/app-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/app-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/app-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
