import { NextResponse } from "next/server";
import { adminAuthorizationFailure, authorizeAdminRequest } from "@/lib/admin-session";
import { REPORTABLE_INHOUSE_STATUSES } from "@/lib/inhouse-report-lifecycle";
import { prisma } from "@/lib/prisma";
import { normalizeRiotTag } from "@/lib/riot-id";

export const dynamic = "force-dynamic";

const DUPLICATE_SESSION_WINDOW_MS = 5 * 60 * 1000;

function rosterKey(session: {
  players: Array<{
    kookUserId: string;
  }>;
}) {
  return session.players.map((player) => player.kookUserId).sort().join("|");
}

export async function GET(request: Request) {
  const authorization = await authorizeAdminRequest(request);
  if (!authorization.ok) return adminAuthorizationFailure(authorization);

  const rawSessions = await prisma.inhouseSession.findMany({
    where: { status: { in: [...REPORTABLE_INHOUSE_STATUSES, "COMPLETED"] } },
    include: { players: true },
    orderBy: { createdAt: "desc" },
  });

  const completedSessions = rawSessions.filter((session) => session.status === "COMPLETED");
  const seenAssignedKeys = new Set<string>();
  const sessions = rawSessions.filter((session) => {
    if (!REPORTABLE_INHOUSE_STATUSES.includes(
      session.status as (typeof REPORTABLE_INHOUSE_STATUSES)[number],
    )) return false;

    const key = rosterKey(session);
    const completedDuplicate = completedSessions.some(
      (completedSession) =>
        rosterKey(completedSession) === key &&
        Math.abs(completedSession.createdAt.getTime() - session.createdAt.getTime()) <=
          DUPLICATE_SESSION_WINDOW_MS,
    );
    if (completedDuplicate) return false;

    if (session.status === "REPORTING") return true;

    const duplicateKey = `${session.sourceChannelId ?? ""}:${key}`;
    if (seenAssignedKeys.has(duplicateKey)) return false;
    seenAssignedKeys.add(duplicateKey);
    return true;
  });

  if (sessions.length === 0) {
    return NextResponse.json({ sessions: [] });
  }

  // Batch load from AccountProfile — by profileId AND by kookId fallback
  const profileIds = sessions
    .flatMap((s) => s.players.map((p) => p.profileId))
    .filter((id): id is string => Boolean(id));

  const kookIds = sessions
    .flatMap((s) => s.players.filter((p) => !p.profileId).map((p) => p.kookUserId))
    .filter(Boolean);

  const [profilesById, profilesByKook] = await Promise.all([
    profileIds.length > 0
      ? prisma.accountProfile.findMany({
          where: { id: { in: profileIds } },
          select: { id: true, chinaServerId: true, riotName: true, riotTag: true },
        })
      : Promise.resolve([]),
    kookIds.length > 0
      ? prisma.accountProfile.findMany({
          where: { kookId: { in: kookIds } },
          select: { kookId: true, chinaServerId: true, riotName: true, riotTag: true },
        })
      : Promise.resolve([]),
  ]);

  const profileMap = new Map(profilesById.map((p) => [p.id, p]));
  const kookMap = new Map(profilesByKook.map((p) => [p.kookId!, p]));

  const enriched = sessions.map((session) => ({
    id: session.id,
    gameLabel: session.gameLabel,
    status: session.status,
    createdAt: session.createdAt.toISOString(),
    players: session.players.map((p) => {
      const prof = (p.profileId ? profileMap.get(p.profileId) : null) ?? kookMap.get(p.kookUserId) ?? null;
      const riotName = p.riotName || prof?.riotName || null;
      const rawTag = p.riotTag || prof?.riotTag || null;
      const riotTag = normalizeRiotTag(rawTag) || null;
      return {
        id: p.id,
        kookUserId: p.kookUserId,
        displayName: p.displayName,
        riotName,
        riotTag,
        side: p.side,
        eloAtReady: p.eloAtReady,
        chinaServerId: prof?.chinaServerId ?? null,
      };
    }),
  }));

  return NextResponse.json({ sessions: enriched });
}
