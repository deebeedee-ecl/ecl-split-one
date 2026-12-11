import { NextRequest, NextResponse } from "next/server";
import { getAccountFromRequest } from "@/lib/account-auth";
import { STARTING_ELO, applyInactivityDecay } from "@/lib/elo";
import { INHOUSE_MATCH_FILTER } from "@/lib/inhouse-filter";
import { readFinalItemSlots } from "@/lib/final-item-slots";
import { describeFinalBuild, readOlderInhouseBuilds } from "@/lib/inhouse-history-items";
import { prisma } from "@/lib/prisma";
import { buildProfileScoreboard } from "@/lib/profile-inhouse-scoreboard";
import { getRankedSeason, rankedSeasonState, type RankedSeason } from "@/lib/ranked-season";
import { inhouseRawPlayer, inhouseChampionId, normalizeInhouseRole, inhouseScoreboardMetrics } from "@/lib/inhouse-player-display";
import {
  normalizeRiotPart,
  normalizeRiotTag,
} from "@/lib/riot-id";
import {
  PERFORMANCE_REQUEST_HEADER,
  withPerformanceTrace,
} from "@/lib/performance-timing";

export const dynamic = "force-dynamic";
export const preferredRegion = "icn1";

const ROLES = ["TOP", "JGL", "MID", "ADC", "SUP"] as const;

function responseCacheHeaders(isPublicProfile: boolean): Record<string, string> {
  return isPublicProfile
    ? {
        "Cache-Control": "public, max-age=0, must-revalidate",
        "CDN-Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
      }
    : { "Cache-Control": "private, no-store" };
}

function clamp(value: number) {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function average(values: number[]) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
}

async function getLightweightRank(playerId: string, season: RankedSeason | null) {
  const stats = await prisma.matchGamePlayerStat.findMany({
    where: {
      ...INHOUSE_MATCH_FILTER,
      ...(season ? { createdAt: { gte: season.startedAt } } : {}),
    },
    select: {
      id: true,
      playerId: true,
      createdAt: true,
      isWin: true,
      lpChange: true,
      eloAfter: true,
      player: { select: { name: true } },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });

  const grouped = new Map<string, typeof stats>();
  for (const stat of stats) {
    const playerStats = grouped.get(stat.playerId) ?? [];
    playerStats.push(stat);
    grouped.set(stat.playerId, playerStats);
  }

  const ladder = [...grouped.entries()]
    .map(([id, playerStats]) => {
      const state = season ? rankedSeasonState(playerStats, season) : null;
      const latest = playerStats[0];
      const storedElo = latest?.eloAfter ?? playerStats
        .slice()
        .reverse()
        .reduce((elo, stat) => elo + stat.lpChange, STARTING_ELO);
      return {
        playerId: id,
        name: latest?.player.name ?? "",
        games: state?.gamesPlayed ?? playerStats.length,
        elo: state?.displayElo ?? applyInactivityDecay(storedElo, latest?.createdAt),
      };
    })
    .sort((a, b) => b.elo - a.elo || b.games - a.games || a.name.localeCompare(b.name));

  const index = ladder.findIndex((entry) => entry.playerId === playerId);
  return index >= 0 ? index + 1 : null;
}

export async function GET(request: NextRequest) {
  return withPerformanceTrace({
    route: "api.hub.my-inhouse-history.get",
    requestId: request.headers.get(PERFORMANCE_REQUEST_HEADER),
  }, async (trace) => {
    const requestedProfileId = request.nextUrl.searchParams.get("profileId")?.trim();
    const statId = request.nextUrl.searchParams.get("statId");
    const scoreboardId = request.nextUrl.searchParams.get("scoreboardId");
    if (scoreboardId !== null && (statId !== null || !/^[a-zA-Z0-9_-]{1,128}$/.test(scoreboardId))) {
      return NextResponse.json({ message: "Invalid scoreboard request" }, { status: 400 });
    }
    if (statId && (requestedProfileId || !/^[a-zA-Z0-9_-]{1,128}$/.test(statId))) return NextResponse.json({ message: "Invalid match request" }, { status: 400 });
    const account = requestedProfileId
      ? null
      : await trace.phase("api.authentication", () => getAccountFromRequest(request));
    if (!requestedProfileId && !account) {
      return NextResponse.json({ message: "Not authenticated" }, { status: 401 });
    }

  const profile = await prisma.accountProfile.findFirst({
    where: requestedProfileId
      ? { id: requestedProfileId, verificationStatus: "VERIFIED", accountStatus: "ACTIVE" }
      : { userId: account!.id },
    select: { id: true, email: true, riotName: true, riotTag: true },
  });

  function missingHistory() {
    return scoreboardId
      ? NextResponse.json({ message: "Match not found in this history" }, { status: 404 })
      : NextResponse.json({ games: [], summary: null });
  }
  if (!profile?.riotName) return missingHistory();

  const riotName = normalizeRiotPart(profile.riotName);
  const cleanTag = normalizeRiotTag(profile.riotTag);
  const player = await prisma.player.findFirst({
    where: {
      OR: [
        {
          riotName: { equals: riotName, mode: "insensitive" },
          ...(cleanTag ? { riotTag: { equals: cleanTag, mode: "insensitive" } } : {}),
        },
        ...(profile.email
          ? [{ email: { equals: profile.email, mode: "insensitive" as const } }]
          : []),
      ],
    },
  });

  if (!player) return missingHistory();

  if (scoreboardId) {
    const stat = await prisma.matchGamePlayerStat.findFirst({
      where: { id: scoreboardId, playerId: player.id, ...INHOUSE_MATCH_FILTER },
      select: {
        matchGame: {
          select: {
            ocrRawJson: true,
            playerStats: {
              select: {
                id: true, riotName: true, riotTag: true, isWin: true,
                kills: true, deaths: true, assists: true, damage: true, lpChange: true,
                player: { select: { name: true, riotName: true, riotTag: true } },
              },
            },
          },
        },
      },
    });
    if (!stat) return missingHistory();
    const scoreboard = buildProfileScoreboard(scoreboardId, stat.matchGame.playerStats, stat.matchGame.ocrRawJson);
    return NextResponse.json({ scoreboard }, { headers: responseCacheHeaders(Boolean(requestedProfileId)) });
  }

  const season = getRankedSeason();
  // Start independent reads together. The history query contains OCR payloads,
  // so waiting for season totals and ladder rank afterwards added several DB
  // round trips to every profile visit.
  const rankPromise = statId
    ? Promise.resolve<number | null>(null)
    : getLightweightRank(player.id, season);
  const seasonStatsPromise = !statId && season
    ? prisma.matchGamePlayerStat.findMany({
        where: { playerId: player.id, ...INHOUSE_MATCH_FILTER, createdAt: { gte: season.startedAt } },
        select: {
          id: true,
          createdAt: true,
          isWin: true,
          lpChange: true,
          eloBefore: true,
          eloAfter: true,
          kills: true,
          deaths: true,
          assists: true,
          isMVP: true,
          isSVP: true,
          matchGame: {
            select: {
              match: { select: { id: true, roundLabel: true, matchLabel: true } },
            },
          },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      })
    : Promise.resolve(null);

  const stats = await prisma.matchGamePlayerStat.findMany({
    where: { playerId: player.id, ...INHOUSE_MATCH_FILTER },
    select: {
      id: true,
      matchGameId: true,
      riotName: true,
      riotTag: true,
      isWin: true,
      kills: true,
      deaths: true,
      assists: true,
      gold: true,
      damage: true,
      visionScore: true,
      lpChange: true,
      eloBefore: true,
      eloAfter: true,
      isMVP: true,
      isSVP: true,
      createdAt: true,
      matchGame: {
        select: {
          ocrRawJson: true,
          match: { select: { id: true, roundLabel: true, matchLabel: true } },
        },
      },
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  if (statId) {
    const own = stats.find(stat => stat.id === statId);
    if (!own) return NextResponse.json({ message: "Match not found in your history" }, { status: 404 });
    const players = await prisma.matchGamePlayerStat.findMany({
      where: { ...INHOUSE_MATCH_FILTER, matchGameId: own.matchGameId },
      take: 10,
      select: { riotName: true, riotTag: true, kills: true, deaths: true, assists: true, damage: true, gold: true, visionScore: true, cs: true, isWin: true, isMVP: true, isSVP: true, player: { select: { name: true, riotName: true, riotTag: true } } },
    });
    return NextResponse.json({ scoreboard: { id: own.id, metricsVersion: 2, label: own.matchGame.match.roundLabel ?? own.matchGame.match.matchLabel ?? "IH Game", date: own.createdAt.toISOString(), players: players.map(stat => {
      const raw = inhouseRawPlayer(own.matchGame.ocrRawJson, stat.riotName ?? stat.player.riotName, stat.riotTag ?? stat.player.riotTag);
      return { name: stat.player.name, championId: inhouseChampionId(raw), role: normalizeInhouseRole(raw?.position), isWin: stat.isWin, isMVP: stat.isMVP, isSVP: stat.isSVP, kills: stat.kills, deaths: stat.deaths, assists: stat.assists, cs: stat.cs, ...inhouseScoreboardMetrics(own.matchGame.ocrRawJson, raw, stat) };
    }) } }, { headers: { "Cache-Control": "private, no-store" } });
  }

  // History stays at its existing latest-100 limit across seasons. Season totals
  // use all current-season metadata; role/champion samples use the latest 100.
  const seasonStats = await seasonStatsPromise;
  const seasonState = season && seasonStats ? rankedSeasonState(seasonStats, season) : null;
  const enriched = stats.map((stat) => {
    const raw = inhouseRawPlayer(stat.matchGame.ocrRawJson, stat.riotName ?? player.riotName, stat.riotTag ?? player.riotTag);
    return {
      stat,
      raw,
      role: normalizeInhouseRole(raw?.position),
      championId: inhouseChampionId(raw),
      score: Number(raw?.scoreInfoNum) || 0,
      gold: Number(raw?.echartsMap?.goldEarned ?? stat.gold ?? 0),
      damage: Number(raw?.echartsMap?.totalDamageDealt ?? stat.damage ?? 0),
      participation: Number(raw?.echartsMap?.killAssisScore ?? 0),
    };
  });

  const games = enriched.map(({ stat, role, championId }) => ({
    id: stat.id,
    matchId: stat.matchGame.match.id,
    gameLabel: stat.matchGame.match.roundLabel ?? stat.matchGame.match.matchLabel ?? "IH Game",
    date: stat.createdAt.toISOString(),
    isWin: stat.isWin,
    kills: stat.kills,
    deaths: stat.deaths,
    assists: stat.assists,
    lpChange: stat.lpChange,
    eloBefore: stat.eloBefore,
    eloAfter: stat.eloAfter,
    isMVP: stat.isMVP,
    isSVP: stat.isSVP,
    role,
    championId,
  }));

  const summaryStats = seasonStats ?? stats;
  const summaryEnriched = season ? enriched.filter(game => game.stat.createdAt >= season.startedAt) : enriched;
  const wins = summaryStats.filter((stat) => stat.isWin).length;
  const losses = summaryStats.length - wins;
  const roleStats = ROLES.map((role) => {
    const roleGames = summaryEnriched.filter((game) => game.role === role);
    const roleWins = roleGames.filter((game) => game.stat.isWin).length;
    return {
      role,
      games: roleGames.length,
      pct: summaryEnriched.length ? Math.round((roleGames.length / summaryEnriched.length) * 100) : 0,
      winRate: roleGames.length ? Math.round((roleWins / roleGames.length) * 100) : 0,
    };
  });

  const championCounts = new Map<string, { games: number; wins: number }>();
  for (const game of summaryEnriched) {
    if (!game.championId) continue;
    const current = championCounts.get(game.championId) ?? { games: 0, wins: 0 };
    current.games += 1;
    current.wins += game.stat.isWin ? 1 : 0;
    championCounts.set(game.championId, current);
  }
  const topChampions = [...championCounts.entries()]
    .map(([championId, values]) => ({ championId, ...values }))
    .sort((a, b) => b.games - a.games || b.wins - a.wins)
    .slice(0, 5);

  const rank = await rankPromise;

  const winStreak = seasonState?.winStreak ?? player.winStreak;
  const lossStreak = seasonState?.lossStreak ?? player.lossStreak;
  const currentStreak = winStreak > 0 ? winStreak : lossStreak;
  const streakLabel = winStreak > 0 ? `W${winStreak}` : lossStreak > 0 ? `L${lossStreak}` : "-";
  const kdas = summaryStats.map((stat) => (stat.kills + stat.assists) / Math.max(1, stat.deaths));
  const scores = summaryEnriched.map((game) => game.score).filter((value) => value > 0);
  const scoreAverage = average(scores);
  const scoreVariance = average(scores.map((score) => (score - scoreAverage) ** 2));
  const confidence = Math.min(1, summaryStats.length / 5);
  const earnedElo = seasonState?.elo ?? STARTING_ELO;
  const displayedElo = seasonState?.displayElo ?? player.elo;
  const recentBuilds = new Map(enriched.map(({ stat, raw }) => [stat.id, readFinalItemSlots(raw)]));
  const olderBuilds = await readOlderInhouseBuilds(
    prisma,
    (seasonStats ?? []).filter(stat => !recentBuilds.has(stat.id)).map(stat => stat.id),
    player,
  );
  const lpLedger = season && seasonStats ? {
    startingElo: STARTING_ELO,
    gameLp: earnedElo - STARTING_ELO,
    earnedElo,
    inactivityDecay: Math.max(0, earnedElo - displayedElo),
    displayedElo,
    entries: seasonStats.map((stat) => ({
      id: stat.id,
      items: describeFinalBuild(recentBuilds.get(stat.id) ?? olderBuilds.get(stat.id) ?? null),
      matchId: stat.matchGame.match.id,
      gameLabel: stat.matchGame.match.roundLabel ?? stat.matchGame.match.matchLabel ?? "IH Game",
      date: stat.createdAt.toISOString(),
      isWin: stat.isWin,
      kills: stat.kills,
      deaths: stat.deaths,
      assists: stat.assists,
      lpChange: stat.lpChange,
      eloBefore: stat.eloBefore,
      eloAfter: stat.eloAfter,
      isMVP: stat.isMVP,
      isSVP: stat.isSVP,
    })),
  } : null;

    return trace.phaseSync("api.serialization", () => NextResponse.json({
      games,
      lpLedger,
      season: season ? { id: season.id, name: season.name, startedAt: season.startedAt.toISOString(), historyScope: "all-time", summaryScope: "season" } : null,
      summary: {
        elo: seasonState?.displayElo ?? player.elo,
        rank,
        games: summaryStats.length,
        wins,
        losses,
        averageKda: Number(average(kdas).toFixed(2)),
        mvps: summaryStats.filter((stat) => stat.isMVP).length,
        svps: summaryStats.filter((stat) => stat.isSVP).length,
        currentStreak,
        streakLabel,
        roleStats,
        topChampions,
        performance: [
          { label: "Mechanics", value: clamp(average(kdas) * 18) },
          { label: "Damage", value: clamp(average(summaryEnriched.map((game) => game.damage)) / 300) },
          { label: "Teamplay", value: clamp(average(summaryEnriched.map((game) => game.participation))) },
          { label: "Economy", value: clamp(average(summaryEnriched.map((game) => game.gold)) / 150) },
          {
            label: "Consistency",
            value: clamp((100 - Math.sqrt(scoreVariance) * 15) * confidence),
          },
        ],
      },
    }, { headers: responseCacheHeaders(Boolean(requestedProfileId)) }));
  });
}
