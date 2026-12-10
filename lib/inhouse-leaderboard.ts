import { performance } from "node:perf_hooks";
import { Prisma } from "@prisma/client";
import { STARTING_ELO, applyInactivityDecay, getInactivityStatus } from "@/lib/elo";
import { prisma } from "@/lib/prisma";
import { recordActiveDatabaseQuery } from "@/lib/performance-timing";
import { getRankedSeason, type RankedSeason } from "@/lib/ranked-season";
import { compareLadderPositions, seasonPeakRanks, type SeasonRankHistory } from "@/lib/season-peak-ranks";

export type InhouseLeaderboardRow = {
  rank: number;
  playerId: string;
  name: string;
  riotName: string | null;
  riotTag: string | null;
  elo: number;
  wins: number;
  losses: number;
  gamesPlayed: number;
  winRate: string;
  streak: string;
  teamName: string | null;
  kda: string;
  mvpCount: number;
};

export type StoredPlayerLeaderboardRow = {
  playerId: string;
  name: string;
  riotName: string | null;
  riotTag: string | null;
  teamName: string | null;
  elo: number;
  gamesPlayed: number;
  wins: number;
  winRate: string;
  kda: string;
  mvpCount: number;
  streak: string;
};

type InhouseLeaderboardAggregate = {
  playerId: string;
  name: string;
  riotName: string | null;
  riotTag: string | null;
  teamName: string | null;
  gamesPlayed: number | bigint | null;
  wins: number | bigint | null;
  totalKills: number | bigint | null;
  totalDeaths: number | bigint | null;
  totalAssists: number | bigint | null;
  mvpCount: number | bigint | null;
  totalLpChange: number | bigint | null;
  latestEloAfter: number | null;
  lastPlayedAt: Date | null;
  firstResult: boolean | null;
  streakLength: number | bigint | null;
  firstRankedAt?: Date;
  seasonResults?: SeasonRankHistory["seasonResults"];
};

type StoredPlayerLeaderboardAggregate = {
  playerId: string;
  name: string;
  riotName: string | null;
  riotTag: string | null;
  teamName: string | null;
  elo: number;
  winStreak: number;
  lossStreak: number;
  gamesPlayed: number | bigint;
  wins: number | bigint;
  totalKills: number | bigint;
  totalDeaths: number | bigint;
  totalAssists: number | bigint;
  mvpCount: number | bigint;
};

type LeaderboardDatabase = Pick<typeof prisma, "$queryRaw">;

function integer(value: number | bigint | null) {
  return value === null ? 0 : Number(value);
}

function formatKda(kills: number, deaths: number, assists: number) {
  if (kills === 0 && deaths === 0 && assists === 0) return "-";
  return ((kills + assists) / Math.max(1, deaths)).toFixed(2);
}

function formatStreak(firstResult: boolean | null, streakLength: number) {
  if (firstResult === null || streakLength === 0) return "-";
  return `${firstResult ? "W" : "L"}${streakLength}`;
}

async function loadInhouseLeaderboardAggregates(
  season: RankedSeason | null,
  database: LeaderboardDatabase,
  withSeasonHistory = false,
) {
  const seasonStart = season?.startedAt ?? null;
  const startedAt = performance.now();
  try {
    return await database.$queryRaw<InhouseLeaderboardAggregate[]>(Prisma.sql`
      WITH ranked_stats AS (
        SELECT
          stat."id",
          stat."playerId",
          ${withSeasonHistory ? Prisma.sql`stat."matchGameId",` : Prisma.empty}
          stat."createdAt",
          stat."isWin",
          stat."isMVP",
          stat."kills",
          stat."deaths",
          stat."assists",
          stat."lpChange",
          stat."eloAfter"
        FROM "MatchGamePlayerStat" AS stat
        INNER JOIN "MatchGame" AS game ON game."id" = stat."matchGameId"
        INNER JOIN "Match" AS match ON match."id" = game."matchId"
        WHERE
          match."roundLabel" LIKE 'IH%'
          OR match."roundLabel" LIKE 'Manual IH%'
          OR match."roundLabel" = 'Ranked Inhouse'
      ),
      current_stats AS (
        SELECT ranked_stats.*
        FROM ranked_stats
        WHERE ${seasonStart}::timestamptz IS NULL
          OR ranked_stats."createdAt" >= ${seasonStart}::timestamptz
      ),
      ordered_current AS (
        SELECT
          current_stats.*,
          ROW_NUMBER() OVER (
            PARTITION BY current_stats."playerId"
            ORDER BY current_stats."createdAt" DESC, current_stats."id" DESC
          ) AS sequence_number,
          FIRST_VALUE(current_stats."isWin") OVER (
            PARTITION BY current_stats."playerId"
            ORDER BY current_stats."createdAt" DESC, current_stats."id" DESC
          ) AS first_result
        FROM current_stats
      ),
      current_aggregate AS (
        SELECT
          ordered_current."playerId",
          ${withSeasonHistory ? Prisma.sql`JSONB_AGG(JSONB_BUILD_ARRAY(
            ordered_current."matchGameId",
            (EXTRACT(EPOCH FROM ordered_current."createdAt") * 1000)::bigint,
            ordered_current."lpChange"
          )) AS "seasonResults",` : Prisma.empty}
          COUNT(*)::int AS "gamesPlayed",
          COUNT(*) FILTER (WHERE ordered_current."isWin")::int AS "wins",
          COALESCE(SUM(ordered_current."kills"), 0)::int AS "totalKills",
          COALESCE(SUM(ordered_current."deaths"), 0)::int AS "totalDeaths",
          COALESCE(SUM(ordered_current."assists"), 0)::int AS "totalAssists",
          COUNT(*) FILTER (WHERE ordered_current."isMVP")::int AS "mvpCount",
          COALESCE(SUM(ordered_current."lpChange"), 0)::int AS "totalLpChange",
          (ARRAY_AGG(
            ordered_current."eloAfter"
            ORDER BY ordered_current."createdAt" DESC, ordered_current."id" DESC
          ))[1] AS "latestEloAfter",
          (ARRAY_AGG(
            ordered_current."createdAt"
            ORDER BY ordered_current."createdAt" DESC, ordered_current."id" DESC
          ))[1] AS "lastPlayedAt",
          (ARRAY_AGG(
            ordered_current.first_result
            ORDER BY ordered_current."createdAt" DESC, ordered_current."id" DESC
          ))[1] AS "firstResult",
          COALESCE(
            MIN(ordered_current.sequence_number) FILTER (
              WHERE ordered_current."isWin" IS DISTINCT FROM ordered_current.first_result
            ) - 1,
            COUNT(*)
          )::int AS "streakLength"
        FROM ordered_current
        GROUP BY ordered_current."playerId"
      ),
      historical_players AS (
        SELECT ranked_stats."playerId"
          ${withSeasonHistory ? Prisma.sql`, MIN(ranked_stats."createdAt") AS "firstRankedAt"` : Prisma.empty}
        FROM ranked_stats
        GROUP BY ranked_stats."playerId"
      )
      SELECT
        player."id" AS "playerId",
        player."name",
        ${withSeasonHistory ? Prisma.sql`historical_players."firstRankedAt", aggregate."seasonResults",` : Prisma.empty}
        player."riotName",
        player."riotTag",
        team."name" AS "teamName",
        aggregate."gamesPlayed",
        aggregate."wins",
        aggregate."totalKills",
        aggregate."totalDeaths",
        aggregate."totalAssists",
        aggregate."mvpCount",
        aggregate."totalLpChange",
        aggregate."latestEloAfter",
        aggregate."lastPlayedAt",
        aggregate."firstResult",
        aggregate."streakLength"
      FROM historical_players
      INNER JOIN "Player" AS player ON player."id" = historical_players."playerId"
      LEFT JOIN "Team" AS team ON team."id" = player."teamId"
      LEFT JOIN current_aggregate AS aggregate ON aggregate."playerId" = player."id"
    `);
  } finally {
    recordActiveDatabaseQuery(
      "Leaderboard",
      "aggregate",
      performance.now() - startedAt,
    );
  }
}

export async function getInhouseLeaderboardRows(
  season = getRankedSeason(),
  database: LeaderboardDatabase = prisma,
  now = new Date(),
) {
  const aggregates = await loadInhouseLeaderboardAggregates(season, database);
  return rankInhouseLeaderboardRows(aggregates, season, now);
}

export async function getInhouseLeaderboardRowsWithPeaks(
  season = getRankedSeason(),
  database: LeaderboardDatabase = prisma,
  now = new Date(),
) {
  // Current placements and their replay must see the same version of the match ledger.
  const aggregates = await loadInhouseLeaderboardAggregates(season, database, season !== null);
  const standings = rankInhouseLeaderboardRows(aggregates, season, now);
  const lastGameByPlayer = new Map(aggregates.map(row => [row.playerId, row.lastPlayedAt]));
  const peaks = season ? seasonPeakRanks(aggregates.map(row => ({
    playerId: row.playerId,
    name: row.name,
    playedBeforeSeason: Boolean(row.firstRankedAt && row.firstRankedAt < season.startedAt),
    seasonResults: row.seasonResults ?? null,
  })), now) : new Map<string, number>();
  return standings.map(row => ({
    ...row,
    inactivity: getInactivityStatus(row.elo, lastGameByPlayer.get(row.playerId) ?? null, now),
    peakRank: season && row.gamesPlayed > 0
      ? Math.min(row.rank, peaks.get(row.playerId) ?? row.rank)
      : null,
  }));
}

function rankInhouseLeaderboardRows(
  aggregates: InhouseLeaderboardAggregate[],
  season: RankedSeason | null,
  now: Date,
) {

  return aggregates
    .map((aggregate) => {
      const gamesPlayed = integer(aggregate.gamesPlayed);
      const wins = integer(aggregate.wins);
      const losses = gamesPlayed - wins;
      const totalLpChange = integer(aggregate.totalLpChange);
      const storedElo = season
        ? STARTING_ELO + totalLpChange
        : aggregate.latestEloAfter ?? STARTING_ELO + totalLpChange;

      return {
        rank: 0,
        playerId: aggregate.playerId,
        name: aggregate.name,
        riotName: aggregate.riotName,
        riotTag: aggregate.riotTag,
        elo: applyInactivityDecay(storedElo, aggregate.lastPlayedAt, now),
        wins,
        losses,
        gamesPlayed,
        winRate: gamesPlayed === 0 ? "-" : `${Math.round((wins / gamesPlayed) * 100)}%`,
        streak: formatStreak(aggregate.firstResult, integer(aggregate.streakLength)),
        teamName: aggregate.teamName,
        kda: formatKda(
          integer(aggregate.totalKills),
          integer(aggregate.totalDeaths),
          integer(aggregate.totalAssists),
        ),
        mvpCount: integer(aggregate.mvpCount),
      };
    })
    .sort(compareLadderPositions)
    .map((row, index): InhouseLeaderboardRow => ({
      ...row,
      rank: index + 1,
    }));
}

export async function getStoredPlayerLeaderboardRows(
  database: LeaderboardDatabase = prisma,
) {
  const startedAt = performance.now();
  let aggregates: StoredPlayerLeaderboardAggregate[];
  try {
    aggregates = await database.$queryRaw<StoredPlayerLeaderboardAggregate[]>(Prisma.sql`
      SELECT
        player."id" AS "playerId",
        player."name",
        player."riotName",
        player."riotTag",
        player."elo",
        player."winStreak",
        player."lossStreak",
        team."name" AS "teamName",
        COUNT(stat."id")::int AS "gamesPlayed",
        COUNT(stat."id") FILTER (WHERE stat."isWin")::int AS "wins",
        COALESCE(SUM(stat."kills"), 0)::int AS "totalKills",
        COALESCE(SUM(stat."deaths"), 0)::int AS "totalDeaths",
        COALESCE(SUM(stat."assists"), 0)::int AS "totalAssists",
        COUNT(stat."id") FILTER (WHERE stat."isMVP")::int AS "mvpCount"
      FROM "Player" AS player
      LEFT JOIN "Team" AS team ON team."id" = player."teamId"
      LEFT JOIN "MatchGamePlayerStat" AS stat ON stat."playerId" = player."id"
      GROUP BY player."id", team."name"
    `);
  } finally {
    recordActiveDatabaseQuery(
      "Leaderboard",
      "storedAggregate",
      performance.now() - startedAt,
    );
  }

  return aggregates.map((aggregate): StoredPlayerLeaderboardRow => {
    const gamesPlayed = integer(aggregate.gamesPlayed);
    const wins = integer(aggregate.wins);
    const streak = aggregate.winStreak > 0
      ? `W${aggregate.winStreak}`
      : aggregate.lossStreak > 0
        ? `L${aggregate.lossStreak}`
        : "-";

    return {
      playerId: aggregate.playerId,
      name: aggregate.name,
      riotName: aggregate.riotName,
      riotTag: aggregate.riotTag,
      teamName: aggregate.teamName,
      elo: aggregate.elo,
      gamesPlayed,
      wins,
      winRate: gamesPlayed === 0 ? "-" : `${Math.round((wins / gamesPlayed) * 100)}%`,
      kda: formatKda(
        integer(aggregate.totalKills),
        integer(aggregate.totalDeaths),
        integer(aggregate.totalAssists),
      ),
      mvpCount: integer(aggregate.mvpCount),
      streak,
    };
  }).sort((a, b) => {
    if (b.elo !== a.elo) return b.elo - a.elo;
    if (b.gamesPlayed !== a.gamesPlayed) return b.gamesPlayed - a.gamesPlayed;
    return a.name.localeCompare(b.name);
  });
}

export const getFrozenInhouseLeaderboardRows = getInhouseLeaderboardRows;
