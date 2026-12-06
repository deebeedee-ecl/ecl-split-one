import { createHash } from "node:crypto";

import type {
  ChinaStatsLiveDetail,
  ChinaStatsLiveDetailPlayer,
  ChinaStatsLiveMatch,
  ChinaStatsLiveProfile,
  ChinaStatsLiveQueue,
} from "./china-stats-live.ts";

const MATCH_HANDLE_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;
const SNAPSHOT_CAPABILITY_PATTERN = /^css_([0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i;

export type ChinaStatsSnapshotQueue =
  | { status: "available"; matches: ChinaStatsLiveMatch[] }
  | { status: "unavailable"; message: string };

export type ChinaStatsSnapshotPayload = {
  profile: ChinaStatsLiveProfile;
  queues: Record<ChinaStatsLiveQueue, ChinaStatsSnapshotQueue>;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function clean(value: unknown, maximum = 160) {
  if (typeof value !== "string") return null;
  const result = value.trim();
  return result && result.length <= maximum ? result : null;
}

function nullableFiniteNumber(value: unknown) {
  return value === null || (typeof value === "number" && Number.isFinite(value))
    ? value as number | null
    : undefined;
}

function nullableString(value: unknown, maximum = 160) {
  return value === null ? null : clean(value, maximum) ?? undefined;
}

function parseRank(value: unknown): ChinaStatsLiveProfile["ranks"]["solo"] | null {
  const row = asRecord(value);
  if (!row) return null;
  const label = clean(row.label, 80);
  const lp = nullableFiniteNumber(row.lp);
  const wins = nullableFiniteNumber(row.wins);
  const losses = nullableFiniteNumber(row.losses);
  const winRate = nullableFiniteNumber(row.winRate);
  if (!label || lp === undefined || wins === undefined || losses === undefined || winRate === undefined) {
    return null;
  }
  return { label, lp, wins, losses, winRate };
}

function parseProfile(value: unknown): ChinaStatsLiveProfile | null {
  const row = asRecord(value);
  const ranks = asRecord(row?.ranks);
  const solo = parseRank(ranks?.solo);
  const flex = parseRank(ranks?.flex);
  const riotId = clean(row?.riotId);
  const serverName = clean(row?.serverName, 80);
  const areaId = Number(row?.areaId);
  const level = nullableFiniteNumber(row?.level);
  const recentStatus = row?.recentStatus;
  const fetchedAt = clean(row?.fetchedAt, 64);
  if (!riotId || !serverName || ![1, 31].includes(areaId) || level === undefined ||
      !solo || !flex || !["available", "unavailable"].includes(String(recentStatus)) ||
      !fetchedAt || !Number.isFinite(Date.parse(fetchedAt))) {
    return null;
  }

  let recent: ChinaStatsLiveProfile["recent"] = null;
  if (row?.recent !== null) {
    const source = asRecord(row?.recent);
    const champions = Array.isArray(source?.champions) ? source.champions : null;
    const kda = nullableFiniteNumber(source?.kda);
    const games = nullableFiniteNumber(source?.games);
    const wins = nullableFiniteNumber(source?.wins);
    const kills = nullableFiniteNumber(source?.kills);
    const deaths = nullableFiniteNumber(source?.deaths);
    const assists = nullableFiniteNumber(source?.assists);
    if (!source || !champions || champions.length > 5 ||
        [kda, games, wins, kills, deaths, assists].some((entry) => entry === undefined)) {
      return null;
    }
    const projectedChampions = champions.flatMap((entry) => {
      const champion = asRecord(entry);
      const championId = clean(champion?.championId, 32);
      const championName = clean(champion?.champion, 80);
      const championGames = Number(champion?.games);
      return championId && championName && Number.isFinite(championGames)
        ? [{ championId, champion: championName, games: championGames }]
        : [];
    });
    if (projectedChampions.length !== champions.length) return null;
    recent = {
      kda: kda as number | null,
      games: games as number | null,
      wins: wins as number | null,
      kills: kills as number | null,
      deaths: deaths as number | null,
      assists: assists as number | null,
      champions: projectedChampions,
    };
  }
  if ((recentStatus === "available") !== (recent !== null)) return null;

  return {
    riotId,
    serverName,
    areaId,
    level,
    ranks: { solo, flex },
    recent,
    recentStatus: recentStatus as ChinaStatsLiveProfile["recentStatus"],
    fetchedAt,
  };
}

function parseMatch(value: unknown, queue: ChinaStatsLiveQueue): ChinaStatsLiveMatch | null {
  const row = asRecord(value);
  const matchHandle = clean(row?.matchHandle, 128);
  const championId = nullableString(row?.championId, 32);
  const champion = clean(row?.champion, 80);
  const result = row?.result;
  const title = nullableString(row?.title, 160);
  const titleTime = nullableString(row?.titleTime, 80);
  const role = nullableString(row?.role, 32);
  if (!matchHandle || !MATCH_HANDLE_PATTERN.test(matchHandle) || row?.queue !== queue ||
      championId === undefined || !champion || !["W", "L", null].includes(result as "W" | "L" | null) ||
      title === undefined || titleTime === undefined || role === undefined ||
      typeof row?.wasMvp !== "boolean" || typeof row?.wasSvp !== "boolean") {
    return null;
  }
  return {
    matchHandle,
    queue,
    championId,
    champion,
    result: result as ChinaStatsLiveMatch["result"],
    title,
    titleTime,
    role,
    wasMvp: row.wasMvp,
    wasSvp: row.wasSvp,
  };
}

function parseQueue(value: unknown, queue: ChinaStatsLiveQueue): ChinaStatsSnapshotQueue | null {
  const row = asRecord(value);
  if (row?.status === "unavailable") {
    const message = clean(row.message, 200);
    return message ? { status: "unavailable", message } : null;
  }
  if (row?.status !== "available" || !Array.isArray(row.matches) || row.matches.length > 20) {
    return null;
  }
  const matches = row.matches.flatMap((entry) => {
    const match = parseMatch(entry, queue);
    return match ? [match] : [];
  });
  return matches.length === row.matches.length ? { status: "available", matches } : null;
}

export function parseChinaStatsSnapshotPayload(value: unknown): ChinaStatsSnapshotPayload | null {
  const row = asRecord(value);
  const queues = asRecord(row?.queues);
  const profile = parseProfile(row?.profile);
  const solo = parseQueue(queues?.SOLO_DUO, "SOLO_DUO");
  const flex = parseQueue(queues?.FLEX, "FLEX");
  if (!profile || !solo || !flex) return null;
  return { profile, queues: { SOLO_DUO: solo, FLEX: flex } };
}

function parseDetailPlayer(value: unknown): ChinaStatsLiveDetailPlayer | null {
  const row = asRecord(value);
  const riotId = clean(row?.riotId);
  const profileRiotId = nullableString(row?.profileRiotId);
  const championId = nullableString(row?.championId, 32);
  const champion = clean(row?.champion, 80);
  const role = clean(row?.role, 32);
  const kda = nullableString(row?.kda, 32);
  const kills = nullableFiniteNumber(row?.kills);
  const deaths = nullableFiniteNumber(row?.deaths);
  const assists = nullableFiniteNumber(row?.assists);
  const gold = nullableFiniteNumber(row?.gold);
  const damage = nullableFiniteNumber(row?.damage);
  const score = nullableFiniteNumber(row?.score);
  const items = Array.isArray(row?.items) ? row.items.map((item) => nullableString(item, 32)) : null;
  if (!riotId || profileRiotId === undefined || championId === undefined || !champion || !role ||
      kda === undefined || [kills, deaths, assists, gold, damage, score].some((entry) => entry === undefined) ||
      !items || items.length > 7 || items.some((item) => item === undefined) ||
      typeof row?.wasMvp !== "boolean" || typeof row?.wasSvp !== "boolean" ||
      typeof row?.searchedPlayer !== "boolean") {
    return null;
  }
  return {
    riotId,
    profileRiotId,
    championId,
    champion,
    role,
    kda,
    kills: kills as number | null,
    deaths: deaths as number | null,
    assists: assists as number | null,
    gold: gold as number | null,
    damage: damage as number | null,
    score: score as number | null,
    wasMvp: row.wasMvp,
    wasSvp: row.wasSvp,
    items: items as Array<string | null>,
    searchedPlayer: row.searchedPlayer,
  };
}

export function parseChinaStatsSnapshotDetail(value: unknown): ChinaStatsLiveDetail | null {
  const row = asRecord(value);
  const gameType = row?.gameType;
  const gameMode = nullableString(row?.gameMode, 80);
  const durationSeconds = nullableFiniteNumber(row?.durationSeconds);
  if (!["CUSTOM_GAME", "MATCHED_GAME", "OTHER"].includes(String(gameType)) ||
      gameMode === undefined || durationSeconds === undefined || !Array.isArray(row?.teams) ||
      row.teams.length !== 2) {
    return null;
  }
  const teams = row.teams.flatMap((entry) => {
    const team = asRecord(entry);
    const context = asRecord(team?.context);
    const id = clean(team?.id, 32);
    const result = team?.result;
    const kills = nullableFiniteNumber(context?.kills);
    const gold = nullableFiniteNumber(context?.gold);
    const turrets = nullableFiniteNumber(context?.turrets);
    const dragons = nullableFiniteNumber(context?.dragons);
    const barons = nullableFiniteNumber(context?.barons);
    const sourcePlayers = Array.isArray(team?.players) ? team.players : null;
    const players = sourcePlayers?.flatMap((player) => {
      const parsed = parseDetailPlayer(player);
      return parsed ? [parsed] : [];
    });
    return id && ["Win", "Loss", "Unknown"].includes(String(result)) &&
      [kills, gold, turrets, dragons, barons].every((value) => value !== undefined) &&
      sourcePlayers && sourcePlayers.length === 5 && players?.length === sourcePlayers.length
      ? [{
          id,
          result: result as "Win" | "Loss" | "Unknown",
          context: {
            kills: kills as number | null,
            gold: gold as number | null,
            turrets: turrets as number | null,
            dragons: dragons as number | null,
            barons: barons as number | null,
          },
          players,
        }]
      : [];
  });
  if (teams.length !== 2 || teams.flatMap((team) => team.players).filter((player) => player.searchedPlayer).length !== 1) {
    return null;
  }
  return {
    gameType: gameType as ChinaStatsLiveDetail["gameType"],
    gameMode,
    durationSeconds,
    teams,
  };
}

export function chinaStatsSnapshotContentHash(payload: ChinaStatsSnapshotPayload) {
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

export function chinaStatsSnapshotCapability(sessionId: string) {
  if (!SNAPSHOT_CAPABILITY_PATTERN.test(`css_${sessionId}`)) {
    throw new TypeError("A UUID snapshot session is required.");
  }
  return `css_${sessionId}`;
}

export function parseChinaStatsSnapshotCapability(value: string) {
  return SNAPSHOT_CAPABILITY_PATTERN.exec(value.trim())?.[1]?.toLowerCase() ?? null;
}
