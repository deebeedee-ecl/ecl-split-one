import { NextRequest, NextResponse } from "next/server";
import { adminAuthorizationFailure, authorizeAdminRequest } from "@/lib/admin-session";
import { isReportableInhouseStatus } from "@/lib/inhouse-report-lifecycle";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const authorization = await authorizeAdminRequest(request, { mutation: true });
  if (!authorization.ok) return adminAuthorizationFailure(authorization);

  const { id } = await params;

  const session = await prisma.inhouseSession.findUnique({
    where: { id },
    select: { id: true, gameLabel: true, status: true },
  });

  if (!session) {
    return NextResponse.json({ message: "Inhouse session not found." }, { status: 404 });
  }

  if (!isReportableInhouseStatus(session.status)) {
    return NextResponse.json(
      { message: `${session.gameLabel ?? "Session"} is already ${session.status}.` },
      { status: 409 },
    );
  }

  const cancelled = await prisma.$transaction(async (tx) => {
    const changed = await tx.inhouseSession.updateMany({
      where: {
        id,
        status: { in: ["ASSIGNED", "REPORTING"] },
      },
      data: { status: "CANCELLED" },
    });
    if (changed.count !== 1) return null;

    await tx.inhouseReportJob.updateMany({
      where: {
        sessionId: id,
        status: {
          in: [
            "PENDING",
            "PROCESSING",
            "FOUND",
            "CONFIRM_PENDING",
            "CONFIRM_PROCESSING",
            "CONFIRM_FAILED",
          ],
        },
      },
      data: {
        status: "CANCELLED",
        lockedAt: null,
        lockedBy: null,
        completedAt: new Date(),
      },
    });

    return tx.inhouseSession.findUnique({
      where: { id },
      select: {
        id: true,
        gameLabel: true,
        status: true,
      },
    });
  });

  if (!cancelled) {
    return NextResponse.json(
      { message: `${session.gameLabel ?? "Session"} changed before it could be cancelled.` },
      { status: 409 },
    );
  }

  return NextResponse.json({
    ok: true,
    session: cancelled,
    message: `${cancelled.gameLabel ?? "Session"} cancelled.`,
  });
}
