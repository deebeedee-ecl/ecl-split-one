import { NextResponse } from "next/server";
import { handleGameFinderSearch } from "@/lib/game-finder-route";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const preferredRegion = "icn1";
export const maxDuration = 120;

export async function POST(request: Request) {
  if (process.env.VERCEL_ENV !== "preview") {
    return NextResponse.json({ message: "Not found." }, { status: 404 });
  }
  return handleGameFinderSearch(request);
}
