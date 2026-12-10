import type { InhouseLeaderboardRow } from "@/lib/inhouse-leaderboard";
import { riotIdKey } from "@/lib/riot-id";

type RiotIdentity = Pick<InhouseLeaderboardRow, "riotName" | "riotTag">;
type DirectoryStanding = Pick<InhouseLeaderboardRow, "rank" | "elo" | "gamesPlayed">;
type StandingSource = RiotIdentity & DirectoryStanding;

function uniqueByRiotId<T extends RiotIdentity>(rows: readonly T[]) {
  const unique = new Map<string, T | null>();
  for (const row of rows) {
    const key = riotIdKey(row.riotName, row.riotTag);
    if (key) unique.set(key, unique.has(key) ? null : row);
  }
  return unique;
}

export function directoryStandingsByProfileId(
  profiles: readonly (RiotIdentity & { id: string })[],
  standings: readonly StandingSource[],
) {
  const byProfileId = new Map<string, DirectoryStanding>();
  const standingsByRiotId = uniqueByRiotId(standings);
  // A full Riot ID can match more than one profile or ladder player. Do not
  // assign the standing unless both sides of the association are unambiguous.
  for (const [key, profile] of uniqueByRiotId(profiles)) {
    const standing = standingsByRiotId.get(key);
    if (profile && standing) {
      const { rank, elo, gamesPlayed } = standing;
      byProfileId.set(profile.id, { rank, elo, gamesPlayed });
    }
  }
  return byProfileId;
}

const byName = new Intl.Collator("en", { sensitivity: "base", numeric: true });

export function compareDirectoryNames(a: { name: string; id: string }, b: { name: string; id: string }) {
  return byName.compare(a.name, b.name) || a.id.localeCompare(b.id, "en");
}
