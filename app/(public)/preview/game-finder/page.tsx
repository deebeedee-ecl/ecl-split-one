import type { Metadata } from "next";
import { notFound } from "next/navigation";
import GameFinderPageContent from "../../admin/game-finder/GameFinderPageContent";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
  },
};

export default function PreviewGameFinderPage() {
  if (process.env.VERCEL_ENV !== "preview") {
    notFound();
  }

  return <GameFinderPageContent searchEndpoint="/api/preview/game-finder/search" />;
}
