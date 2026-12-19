import type { Metadata } from "next";
import { Barlow_Condensed, Geist, Geist_Mono, Outfit, Space_Grotesk } from "next/font/google";
import "./globals.css";
import { AudioRoot } from "@/client/audio/AudioRoot";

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
const grotesk = Space_Grotesk({ variable: "--font-dmg", subsets: ["latin"], weight: ["600", "700"] });

export const metadata: Metadata = {
  title: "Pokémon TCG Simulator",
  description:
    "Play the Pokémon Trading Card Game in your browser — Standard format (Regulation G & H).",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="id"
      className={`${geistSans.variable} ${geistMono.variable} ${outfit.variable} ${barlow.variable} ${grotesk.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col bg-[#0B1020] text-slate-100">
        {children}
        <AudioRoot />
      </body>
    </html>
  );
}
