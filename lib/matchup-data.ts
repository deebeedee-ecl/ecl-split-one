import { Prisma } from "@prisma/client";
import { cache } from "react";
import { prisma } from "./prisma";
import { getRankedSeason } from "./ranked-season";
import {
  matchupDirectory, normalizeMatchupGame, summarizeMatchup, summarizeProfileMatchups,
  type RecordedMatchupGame,
} from "./matchup-model";
import { MATCHUP_ROLES, type MatchupQuery, type MatchupResult, type ProfileMatchups } from "./matchup-types";

type Database = Pick<Prisma.TransactionClient, "accountProfile" | "player" | "$queryRaw">;
const publicProfiles = cache((db: Database) => db.accountProfile.findMany({
  where: { accountStatus: "ACTIVE", verificationStatus: "VERIFIED" },
  select: { id: true, displayName: true, riotName: true, riotTag: true },
}));
const identities = cache(async (db: Database) => {
  const [profiles, players] = await Promise.all([
    publicProfiles(db),
    db.player.findMany({ select: { id: true, riotName: true, riotTag: true } }),
  ]);
  return matchupDirectory(profiles, players);
});

export async function listMatchupPlayers(db: Database = prisma) {
  const byName = new Intl.Collator("en", { sensitivity: "base", numeric: true });
  return (await publicProfiles(db)).map(({ id, displayName }) => ({ id, name: displayName }))
    .sort((a, b) => byName.compare(a.name, b.name) || a.id.localeCompare(b.id, "en"));
}

async function readGames(
  db: Database, directory: Awaited<ReturnType<typeof identities>>, profileA: string,
  period: "season" | "all", profileB?: string,
) {
  const a = directory.byProfileId.get(profileA);
  const b = profileB ? directory.byProfileId.get(profileB) : undefined;
  if (!a || (profileB && !b)) return [];
  const season = period === "season" ? getRankedSeason() : null;
  if (period === "season" && !season) return [];

  // The match date gives both perspectives the same season boundary, including
  // retroactive imports that preserve the original date of play.
  // Use the indexed stat link to only examine A's games (shared games for an
  // Explorer query). Extract allowlisted scoreboard columns once per game in
  // PostgreSQL: neither full OCR payloads nor private Riot IDs leave this module.
  const rows = await db.$queryRaw<RecordedMatchupGame[]>(Prisma.sql`
    SELECT m."homeTeamId" AS home, m."awayTeamId" AS away, g."winnerTeamId" AS winner,
      (coalesce(g."ocrRawJson" #>> '{recentMatch,gameMode}', 'CLASSIC') = 'CLASSIC'
        AND coalesce(g."ocrRawJson" #>> '{detail,data,gameMode}', 'CLASSIC') = 'CLASSIC'
        AND coalesce(g."ocrRawJson" #>> '{detail,data,mapId}', '11') = '11') AS "standardMap",
      coalesce((
        SELECT jsonb_agg(jsonb_build_object(
          'identity', coalesce(entry ->> 'nickNameStr', entry ->> 'nickName'),
          'position', entry ->> 'position', 'team', entry ->> 'teamId'
        ))
        FROM jsonb_array_elements(CASE WHEN jsonb_typeof(g."ocrRawJson" #> '{detail,data,wgBattleDetailInfo}') = 'array'
          THEN g."ocrRawJson" #> '{detail,data,wgBattleDetailInfo}' ELSE '[]'::jsonb END) AS roster(entry)
      ), '[]'::jsonb) AS scoreboard,
      (SELECT jsonb_agg(jsonb_build_object(
          'playerId', s."playerId", 'isWin', s."isWin", 'teamId', s."teamId",
          'riotName', s."riotName", 'riotTag', s."riotTag",
          'playerRiotName', p."riotName", 'playerRiotTag', p."riotTag"
        ))
        FROM "MatchGamePlayerStat" s
        INNER JOIN "Player" p ON p.id = s."playerId"
        WHERE s."matchGameId" = g.id) AS stats
    FROM "MatchGamePlayerStat" subject
    INNER JOIN "MatchGame" g ON g.id = subject."matchGameId"
    INNER JOIN "Match" m ON m.id = g."matchId"
    WHERE subject."playerId" = ${a}
      AND m.status = 'COMPLETED'
      AND (m."roundLabel" LIKE 'IH%' OR m."roundLabel" LIKE 'Manual IH%' OR m."roundLabel" = 'Ranked Inhouse')
      ${season ? Prisma.sql`AND m."createdAt" >= ${season.startedAt}` : Prisma.empty}
      ${b ? Prisma.sql`AND EXISTS (SELECT 1 FROM "MatchGamePlayerStat" opponent
        WHERE opponent."matchGameId" = g.id AND opponent."playerId" = ${b})` : Prisma.empty}
  `);
  return rows.map(game => normalizeMatchupGame(game, directory.byPlayerId));
}

export async function lookupMatchup(query: MatchupQuery, db: Database = prisma): Promise<MatchupResult | null> {
  if (query.a === query.b || !["with", "against"].includes(query.relationship)
    || (query.period !== undefined && query.period !== "season" && query.period !== "all")
    || ((query.roleA === undefined) !== (query.roleB === undefined))
    || (query.roleA !== undefined && !MATCHUP_ROLES.includes(query.roleA))
    || (query.roleB !== undefined && !MATCHUP_ROLES.includes(query.roleB))) return null;
  const directory = await identities(db);
  if (!directory.publicPlayers.has(query.a) || !directory.publicPlayers.has(query.b)) return null;
  return summarizeMatchup(await readGames(db, directory, query.a, query.period ?? "season", query.b), query);
}

export async function getProfileMatchups(profileId: string, db: Database = prisma): Promise<ProfileMatchups | null> {
  const directory = await identities(db);
  if (!directory.publicPlayers.has(profileId)) return null;
  return summarizeProfileMatchups(await readGames(db, directory, profileId, "season"), profileId);
}
