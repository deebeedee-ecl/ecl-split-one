import { NextRequest, NextResponse } from "next/server";
import { requireMatchupViewer } from "@/lib/matchup-access";
import { lookupMatchup } from "@/lib/matchup-data";
import { parseMatchupQuery } from "@/lib/matchup-query";

export const dynamic = "force-dynamic";
export const preferredRegion = "icn1";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: NextRequest) {
  try {
    const denied = await requireMatchupViewer(request);
    if (denied) return denied;

    const { query, error } = parseMatchupQuery(request.nextUrl.searchParams);
    if (error || !query.a || !query.b || query.a === query.b) {
      return NextResponse.json({ message: error || "Choose two different players." }, { status: 400, headers });
    }

    const result = await lookupMatchup(query);
    if (!result) {
      return NextResponse.json({ message: "One of these players is unavailable." }, { status: 404, headers });
    }
    return NextResponse.json(result, { headers });
  } catch {
    return NextResponse.json({ message: "Could not load this matchup." }, { status: 503, headers });
  }
}
