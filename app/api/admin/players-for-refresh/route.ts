import { NextResponse } from "next/server";
import { hasAdminSession } from "@/lib/admin-session";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!hasAdminSession(request)) {
    return NextResponse.json(
      { message: "Unauthorized" },
      { status: 401, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  const profiles = await prisma.accountProfile.findMany({
    where: {
      accountStatus: "ACTIVE",
      verificationStatus: "VERIFIED",
      riotName: { not: "" },
      chinaServerId: { not: null },
    },
    orderBy: { lzyumiLastLookupAt: "asc" },
    take: 100,
    select: {
      id: true,
      displayName: true,
      riotName: true,
      riotTag: true,
      chinaServerId: true,
      lzyumiLastLookupAt: true,
    },
  });

  return NextResponse.json({ profiles });
}
