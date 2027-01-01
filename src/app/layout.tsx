import type { Metadata, Viewport } from "next";
import { Barlow_Condensed, Geist, Geist_Mono, Outfit, Space_Grotesk } from "next/font/google";
import "./globals.css";
import { AudioRoot } from "@/client/audio/AudioRoot";
import { SiteInfo } from "@/client/ui/SiteInfo";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// Display/heading face — a geometric sans with a bit of game-UI character.
const outfit = Outfit({
  variable: "--font-display",
  subsets: ["latin"],
});

// Board numbers (HP, counts) and attack damage, per the M4 design.
const barlow = Barlow_Condensed({ variable: "--font-num", subsets: ["latin"], weight: ["400", "500"] });
// The verdict and the turn banner (MegaText.tsx).
const verdict = Barlow_Condensed({ variable: "--font-verdict", subsets: ["latin"], weight: "800", style: "italic" });
const grotesk = Space_Grotesk({ variable: "--font-dmg", subsets: ["latin"], weight: ["600", "700"] });

const DESCRIPTION = "Main TCG Pokémon di browser, di HP atau laptop: lawan teman lewat link, cari lawan otomatis, atau latihan lawan komputer. Gratis, kartu berbahasa Indonesia.";

/** Pages set their own title and description; link previews (og:) follow those. The picture is opengraph-image.jpg. */
export const metadata: Metadata = {
  // Left alone, Vercel picks another of the project's domains for the picture's address.
  metadataBase: process.env.VERCEL_ENV === "production" ? new URL("https://pokemon-tcg-sim-id.vercel.app") : undefined,
  title: "Mega Arena · Main TCG Pokémon di browser",
  description: DESCRIPTION,
  openGraph: { type: "website", siteName: "Mega Arena", locale: "id_ID" },
  twitter: { card: "summary_large_image" },
  // iPhone home screen; Android reads manifest.ts.
  appleWebApp: { title: "Mega Arena", statusBarStyle: "black" },
};

export const viewport: Viewport = { themeColor: "#0B1020", colorScheme: "dark" };

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="id"
      className={`${geistSans.variable} ${geistMono.variable} ${outfit.variable} ${barlow.variable} ${grotesk.variable} ${verdict.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col bg-[#0B1020] text-slate-100">
        {children}
        <SiteInfo />
        <AudioRoot />
      </body>
    </html>
  );
}
