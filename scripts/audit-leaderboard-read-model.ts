import { STARTING_ELO, applyInactivityDecay } from "../lib/elo";
import { INHOUSE_MATCH_FILTER } from "../lib/inhouse-filter";
import {
  getInhouseLeaderboardRows,
  getStoredPlayerLeaderboardRows,
} from "../lib/inhouse-leaderboard";
import { prisma } from "../lib/prisma";
import { getRankedSeason, rankedSeasonState } from "../lib/ranked-season";

function streak(stats: { isWin: boolean }[]) {
  let wins = 0;
  let losses = 0;
  for (const stat of stats) {
    if (stat.isWin) {
      if (losses > 0) break;
      wins += 1;
    } else {
      if (wins > 0) break;
      losses += 1;
    }
  }
  return wins > 0 ? `W${wins}` : losses > 0 ? `L${losses}` : "-";
}

function kda(kills: number, deaths: number, assists: number) {
  if (kills === 0 && deaths === 0 && assists === 0) return "-";
  return ((kills + assists) / Math.max(1, deaths)).toFixed(2);
}

async function legacyRankedRows(now: Date) {
  const season = getRankedSeason();
  const players = await prisma.player.findMany({
    include: {
      team: { select: { name: true } },
      gameStats: { where: INHOUSE_MATCH_FILTER, orderBy: { createdAt: "desc" } },
    },
  });

  return players.map((player) => {
    const state = season ? rankedSeasonState(player.gameStats, season, now) : null;
    const stats = state?.stats ?? player.gameStats;
    const gamesPlayed = stats.length;
    const wins = stats.filter((stat) => stat.isWin).length;
    const latest = stats[0];
    const fallback = stats.slice().reverse()
      .reduce((elo, stat) => elo + stat.lpChange, STARTING_ELO);
    const storedElo = state?.elo ?? latest?.eloAfter ?? fallback;
    const kills = stats.reduce((sum, stat) => sum + stat.kills, 0);
    const deaths = stats.reduce((sum, stat) => sum + stat.deaths, 0);
    const assists = stats.reduce((sum, stat) => sum + stat.assists, 0);

    return {
      playerId: player.id,
      name: player.name,
      riotName: player.riotName,
      riotTag: player.riotTag,
      elo: applyInactivityDecay(storedElo, latest?.createdAt, now),
      wins,
      losses: gamesPlayed - wins,
      gamesPlayed,
      winRate: gamesPlayed === 0 ? "-" : `${Math.round((wins / gamesPlayed) * 100)}%`,
      streak: streak(stats),
      teamName: player.team?.name ?? null,
      kda: kda(kills, deaths, assists),
      mvpCount: stats.filter((stat) => stat.isMVP).length,
      hasRankedHistory: player.gameStats.length > 0,
    };
  }).filter((row) => row.hasRankedHistory).sort((a, b) => {
    if (b.elo !== a.elo) return b.elo - a.elo;
    if (b.gamesPlayed !== a.gamesPlayed) return b.gamesPlayed - a.gamesPlayed;
    return a.name.localeCompare(b.name);
  }).map((row, index) => {
    const { hasRankedHistory, ...displayRow } = row;
    void hasRankedHistory;
    return { ...displayRow, rank: index + 1 };
  });
}

async function legacyPublicRows() {
  const players = await prisma.player.findMany({
    include: {
      team: { select: { name: true } },
      gameStats: true,
    },
  });

  return players.map((player) => {
    const gamesPlayed = player.gameStats.length;
    const wins = player.gameStats.filter((stat) => stat.isWin).length;
    return {
      playerId: player.id,
      name: player.name,
      riotName: player.riotName,
      riotTag: player.riotTag,
      teamName: player.team?.name ?? null,
      elo: player.elo,
      gamesPlayed,
      wins,
      winRate: gamesPlayed === 0 ? "-" : `${Math.round((wins / gamesPlayed) * 100)}%`,
      kda: kda(
        player.gameStats.reduce((sum, stat) => sum + stat.kills, 0),
        player.gameStats.reduce((sum, stat) => sum + stat.deaths, 0),
        player.gameStats.reduce((sum, stat) => sum + stat.assists, 0),
      ),
      mvpCount: player.gameStats.filter((stat) => stat.isMVP).length,
      streak: player.winStreak > 0
        ? `W${player.winStreak}`
        : player.lossStreak > 0
          ? `L${player.lossStreak}`
          : "-",
    };
  }).sort((a, b) => {
    if (b.elo !== a.elo) return b.elo - a.elo;
    if (b.gamesPlayed !== a.gamesPlayed) return b.gamesPlayed - a.gamesPlayed;
    return a.name.localeCompare(b.name);
  });
}

function mismatchCount<T extends Record<string, unknown>>(
  expected: T[],
  actual: T[],
  fields: readonly (keyof T)[],
) {
  return expected.reduce((count, row, index) => {
    const next = actual[index];
    return count + (!next || fields.some((field) => row[field] !== next[field]) ? 1 : 0);
  }, Math.max(0, actual.length - expected.length));
}

async function main() {
  if (!process.env.DATABASE_URL && !process.env.POSTGRES_PRISMA_URL) {
    throw new Error("DATABASE_URL or POSTGRES_PRISMA_URL is required for a read-only audit.");
  }

  const now = new Date();
  // Run sequentially so the audit also works through a one-connection pool.
  const legacyRanked = await legacyRankedRows(now);
  const aggregateRanked = await getInhouseLeaderboardRows(getRankedSeason(), prisma, now);
  const legacyPublic = await legacyPublicRows();
  const aggregatePublic = await getStoredPlayerLeaderboardRows(prisma);
  const rankedFields = [
    "rank", "playerId", "name", "riotName", "riotTag", "elo", "wins",
    "losses", "gamesPlayed", "winRate", "streak", "teamName", "kda", "mvpCount",
  ] as const;
  const publicFields = [
    "playerId", "name", "riotName", "riotTag", "teamName", "elo",
    "gamesPlayed", "wins", "winRate", "kda", "mvpCount", "streak",
  ] as const;
  const rankedMismatches = mismatchCount(legacyRanked, aggregateRanked, rankedFields);
  const publicMismatches = mismatchCount(legacyPublic, aggregatePublic, publicFields);
  const exact = rankedMismatches === 0 && publicMismatches === 0;

  console.log(JSON.stringify({
    ranked: {
      legacyRows: legacyRanked.length,
      aggregateRows: aggregateRanked.length,
      mismatches: rankedMismatches,
    },
    publicStats: {
      legacyRows: legacyPublic.length,
      aggregateRows: aggregatePublic.length,
      mismatches: publicMismatches,
    },
    exact,
  }));
  if (!exact) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : "Leaderboard audit failed.");
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
