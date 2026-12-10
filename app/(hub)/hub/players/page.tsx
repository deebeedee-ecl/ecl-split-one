import { headers } from "next/headers";
import { prisma } from "@/lib/prisma";
import { normalizeHubRole } from "@/lib/hub-profile";
import { getFrozenInhouseLeaderboardRows } from "@/lib/inhouse-leaderboard";
import { getDirectoryQueueRanks } from "@/lib/player-directory-ranks";
import { getRankedSeason } from "@/lib/ranked-season";
import {
  PERFORMANCE_REQUEST_HEADER,
  withPerformanceTrace,
} from "@/lib/performance-timing";
import { publicRiotId } from "@/lib/account-profile-dto";
import { HubShell } from "../_components/HubShell";
import { PlayerDirectory, type DirectoryPlayer } from "./PlayerDirectory";
import { compareDirectoryNames, directoryStandingsByProfileId } from "./standings";

export const dynamic = "force-dynamic";
const description = "Verified ECL player profiles, roles, KOOK verification, and League identity records.";

export default async function PlayersPage() {
  const requestHeaders = await headers();
  return withPerformanceTrace({
    route: "hub.players.page",
    requestId: requestHeaders.get(PERFORMANCE_REQUEST_HEADER),
  }, async (trace) => {
    const [profiles, standings, queueRanks] = await Promise.all([
      trace.phase("database.profiles", () =>
        prisma.accountProfile.findMany({
          where: {
            verificationStatus: "VERIFIED",
            accountStatus: "ACTIVE",
          },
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
      ),
      trace.phase("database.inhouse-standings", async () => {
        const season = getRankedSeason();
        return season ? getFrozenInhouseLeaderboardRows(season) : [];
      }).catch(() => {
        console.warn("Player directory season standings are unavailable.");
        return [];
      }),
      trace.phase("database.queue-ranks", () => getDirectoryQueueRanks()).catch(() => {
        console.warn("Player directory queue ranks are unavailable.");
        return null;
      }),
    ]);

    const players = trace.phaseSync("transform.rows", () => {
      const inhouseById = directoryStandingsByProfileId(profiles, standings);
      return profiles.map((profile): DirectoryPlayer => {
        const ranked = queueRanks?.get(profile.id);
        return {
          id: profile.id,
          name: profile.displayName,
          riotId: publicRiotId(profile),
          primaryRole: normalizeHubRole(profile.primaryRole),
          secondaryRole: normalizeHubRole(profile.secondaryRole),
          inhouse: inhouseById.get(profile.id) ?? null,
          solo: ranked?.solo ?? null,
          flex: ranked?.flex ?? null,
        };
      }).sort(compareDirectoryNames);
    });

    return (
      <HubShell
        active="players"
        eyebrow="Player Directory"
        title="Players"
        description={description}
        hideHeader
      >
        <PlayerDirectory players={players} description={description} />
      </HubShell>
    );
  });
}
