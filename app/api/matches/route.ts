import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET() {
  try {
    const matches = await prisma.match.findMany({
      orderBy: [
        { scheduledAt: "asc" },
        { createdAt: "desc" },
      ],
      include: {
        homeTeam: true,
        awayTeam: true,
        winnerTeam: true,
      },
    });

    return NextResponse.json(matches);
  } catch (error) {
    console.error("GET /api/matches error:", error);
    return NextResponse.json(
      { error: "Failed to fetch matches." },
      { status: 500 }
    );
  }
}
