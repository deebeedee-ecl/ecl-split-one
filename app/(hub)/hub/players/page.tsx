import { headers } from "next/headers";
import { prisma } from "@/lib/prisma";
import { normalizeHubRole } from "@/lib/hub-profile";
import {
  PERFORMANCE_REQUEST_HEADER,
  withPerformanceTrace,
} from "@/lib/performance-timing";
import { publicRiotId } from "@/lib/account-profile-dto";
import { HubShell } from "../_components/HubShell";
import { PlayerDirectory, type DirectoryPlayer } from "./PlayerDirectory";

export const dynamic = "force-dynamic";

export default async function PlayersPage() {
  const requestHeaders = await headers();
  return withPerformanceTrace({
    route: "hub.players.page",
    requestId: requestHeaders.get(PERFORMANCE_REQUEST_HEADER),
  }, async (trace) => {
    const profiles = await trace.phase("database.profiles", () =>
      prisma.accountProfile.findMany({
        where: {
          verificationStatus: "VERIFIED",
          accountStatus: "ACTIVE",
        },
        orderBy: [{ updatedAt: "asc" }],
        select: {
          id: true,
          displayName: true,
          riotName: true,
          riotTag: true,
          privacySettings: true,
          primaryRole: true,
          secondaryRole: true,
        },
      }),
    );

    const players = trace.phaseSync("transform.rows", () =>
      profiles.map((profile): DirectoryPlayer => ({
        id: profile.id,
        name: profile.displayName,
        riotId: publicRiotId(profile),
        primaryRole: normalizeHubRole(profile.primaryRole),
        secondaryRole: normalizeHubRole(profile.secondaryRole),
      })),
    );

    return (
      <HubShell
        active="players"
        eyebrow="Player Directory"
        title="Players"
        description="Verified ECL player profiles and roles."
        hideHeader
      >
        <PlayerDirectory players={players} />
      </HubShell>
    );
  });
}
