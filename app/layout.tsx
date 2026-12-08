import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./fonts.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "ECL | Expat China League Ranked Inhouses",
  description:
    "ECL China is a ranked inhouse community platform for League of Legends players in China, with player profiles, ELO, champion stats, match history, and tournament archives.",
  verification: {
    google: "nkyMLTgWGpE-gL8zv51ouuhkLdqQCdh56cm7HnoFlXU",
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="font-sans">
      <body
        suppressHydrationWarning
        className="overflow-x-hidden bg-[#050505] text-white"
      >
        {children}
      </body>
    </html>
  );
}
