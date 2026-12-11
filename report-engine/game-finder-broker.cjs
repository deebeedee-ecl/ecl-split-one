"use strict";

const crypto = require("crypto");
const { classifyLzyumiDetailRoster } = require("./lzyumi-detail-roster.cjs");

const SEARCHED_PLAYER_MARKER = "ecl-searched-player";
const GAME_FINDER_AREA_IDS = new Set([1, 3, 4, 14, 16, 30, 31]);
const GAME_FINDER_WINDOWS = new Set([0, 1, 3]);
const MAX_RIOT_ID_LENGTH = 160;
const MAX_SUBJECT_LENGTH = 128;

class GameFinderBrokerError extends Error {
  constructor(message, { status = 500, code = "broker_error", retryAfterSeconds = 0 } = {}) {
    super(message);
    this.name = "GameFinderBrokerError";
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function clean(value) {
  return typeof value === "string" ? value.trim() : "";
}

function asRecord(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}

function finiteNumber(value) {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function optionalScalar(value) {
  return ["string", "number", "boolean"].includes(typeof value) ? value : null;
}

function normalizeRiotPart(value) {
  return clean(value).normalize("NFKC").replace(/[\p{Cc}\p{Cf}]/gu, "").replace(/[\s\p{Zs}\u1160\uFFA0]+/gu, "").toLowerCase();
}

function riotIdKey(value) {
  const normalized = clean(value).normalize("NFKC").replace(/[\p{Cc}\p{Cf}]/gu, "");
  const index = normalized.lastIndexOf("#");
  if (index <= 0 || index !== normalized.indexOf("#")) return "";
  const name = normalizeRiotPart(normalized.slice(0, index));
  const tag = normalizeRiotPart(normalized.slice(index + 1)).replace(/^#+/, "");
  return name && tag ? `${name}#${tag}` : "";
}

function validCalendarDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day;
}

function parseGameFinderInput(value) {
  const body = asRecord(value);
  const riotId = clean(body?.riotId);
  const areaId = Number(body?.areaId);
  const targetDate = clean(body?.targetDate);
  const dayWindow = Number(body?.dayWindow);
  if (!riotId || riotId.length > MAX_RIOT_ID_LENGTH || !riotIdKey(riotId)) {
    throw new GameFinderBrokerError("A valid full Riot ID is required.", { status: 400, code: "invalid_identity" });
  }
  if (!Number.isInteger(areaId) || !GAME_FINDER_AREA_IDS.has(areaId)) {
    throw new GameFinderBrokerError("Select a supported China server.", { status: 400, code: "invalid_server" });
  }
  if (!validCalendarDate(targetDate)) {
    throw new GameFinderBrokerError("Choose a valid approximate China date.", { status: 400, code: "invalid_date" });
  }
  if (!Number.isInteger(dayWindow) || !GAME_FINDER_WINDOWS.has(dayWindow)) {
    throw new GameFinderBrokerError("Choose a supported date window.", { status: 400, code: "invalid_date_window" });
  }
  return { riotId, areaId, targetDate, dayWindow };
}

function requireSubject(value) {
  const subject = clean(value);
  if (!subject || subject.length > MAX_SUBJECT_LENGTH || !/^[A-Za-z0-9:_-]+$/.test(subject)) {
    throw new GameFinderBrokerError("The caller subject is invalid.", { status: 401, code: "unauthorized" });
  }
  return subject;
}

function secretMatches(expected, authorization) {
  const provided = clean(authorization).replace(/^Bearer\s+/i, "");
  if (!clean(expected) || !provided) return false;
  const expectedDigest = crypto.createHash("sha256").update(clean(expected)).digest();
  const providedDigest = crypto.createHash("sha256").update(provided).digest();
  return crypto.timingSafeEqual(expectedDigest, providedDigest);
}

function resolvedAreaId(profile) {
  const battleInfo = asRecord(asRecord(profile)?.battleInfo);
  return Number(battleInfo?.areaId ?? battleInfo?.area ?? battleInfo?.translateAreaId);
}

function validateLookupResult(expected, result) {
  const profile = asRecord(result?.profile);
  const battleInfo = asRecord(profile?.battleInfo);
  const resolvedRiotId = clean(result?.resolvedRiotId || battleInfo?.nameInfoNew);
  const openId = clean(result?.openId || battleInfo?.openId);
  const areaId = Number(result?.areaId ?? resolvedAreaId(profile));
  if (!profile || !battleInfo || !openId || riotIdKey(resolvedRiotId) !== riotIdKey(expected.riotId)) {
    throw new GameFinderBrokerError("The provider could not verify the exact Riot ID.", { status: 404, code: "identity_not_found" });
  }
  if (areaId !== expected.areaId || resolvedAreaId(profile) !== expected.areaId) {
    throw new GameFinderBrokerError("The provider resolved a different China server.", { status: 409, code: "identity_mismatch" });
  }
  if (clean(battleInfo.openId) !== openId) {
    throw new GameFinderBrokerError("The provider resolved a different player identity.", { status: 409, code: "identity_mismatch" });
  }
  return { profile, resolvedRiotId, openId, areaId };
}

function detailParticipantAreaId(player) {
  const value = player?.translateAreaId ?? player?.areaId ?? player?.area;
  if (value === undefined || value === null || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function projectDetail(value, identity) {
  const root = asRecord(value);
  const data = asRecord(root?.data);
  const players = Array.isArray(data?.wgBattleDetailInfo) ? data.wgBattleDetailInfo : [];
  const teams = Array.isArray(data?.teamDetails) ? data.teamDetails : [];
  const rosterShape = classifyLzyumiDetailRoster(value);
  if (rosterShape.kind === "incomplete") {
    throw new GameFinderBrokerError("The provider match detail is incomplete.", { status: 502, code: "provider_malformed" });
  }

  const searched = players.filter((entry) => {
    const player = asRecord(entry);
    if (!player || clean(player.openIdNow) !== identity.openId) return false;
    const resolvedRiotId = clean(player.nickNameStr) || clean(player.nickName);
    const areaId = detailParticipantAreaId(player);
    return riotIdKey(resolvedRiotId) === riotIdKey(identity.resolvedRiotId)
      && (areaId === null || areaId === identity.areaId);
  });
  if (searched.length !== 1) {
    throw new GameFinderBrokerError("The match detail did not contain the verified player identity.", { status: 409, code: "identity_mismatch" });
  }
  const searchedPlayer = searched[0];

  const safePlayers = players.map((entry) => {
    const player = asRecord(entry) || {};
    const isSearched = player === searchedPlayer;
    const chart = asRecord(player.echartsMap);
    return {
      nickNameStr: clean(player.nickNameStr) || clean(player.nickName),
      openIdNow: isSearched ? SEARCHED_PLAYER_MARKER : "",
      detailChampionId: optionalScalar(player.detailChampionId),
      teamId: optionalScalar(player.teamId),
      position: clean(player.position),
      scoreInfo: clean(player.scoreInfo),
      scoreInfoNum: finiteNumber(player.scoreInfoNum),
      wasMvp: optionalScalar(player.wasMvp),
      wasSvp: optionalScalar(player.wasSvp),
      win: optionalScalar(player.win),
      goldEarned: finiteNumber(player.goldEarned),
      totalDamageDealt: finiteNumber(player.totalDamageDealt),
      zhuangbei1: finiteNumber(player.zhuangbei1),
      zhuangbei2: finiteNumber(player.zhuangbei2),
      zhuangbei3: finiteNumber(player.zhuangbei3),
      zhuangbei4: finiteNumber(player.zhuangbei4),
      zhuangbei5: finiteNumber(player.zhuangbei5),
      zhuangbei6: finiteNumber(player.zhuangbei6),
      zhuangbei7: finiteNumber(player.zhuangbei7),
      echartsMap: {
        goldEarned: finiteNumber(chart?.goldEarned),
        totalDamageDealt: finiteNumber(chart?.totalDamageDealt),
      },
    };
  });
  const safeTeams = teams.map((entry) => {
    const team = asRecord(entry) || {};
    return {
      teamId: optionalScalar(team.teamId),
      win: optionalScalar(team.win),
      totalKills: finiteNumber(team.totalKills),
      totalGoldEarned: finiteNumber(team.totalGoldEarned),
      totalTurretsKilled: finiteNumber(team.totalTurretsKilled),
      totalDragonKills: finiteNumber(team.totalDragonKills),
      totalBaronKills: finiteNumber(team.totalBaronKills),
    };
  });
  return {
    data: {
      gameType: clean(data.gameType),
      gameMode: clean(data.gameMode),
      mapId: optionalScalar(data.mapId ?? data.map_id ?? data.mapIdNow),
      endOfGameResult: clean(data.endOfGameResult ?? data.end_of_game_result),
      gameTime: finiteNumber(data.gameTime ?? data.duration ?? data.gameDuration),
      rosterShape: rosterShape.rosterShape,
      rankedInhouseEligible: rosterShape.kind === "standard-5v5",
      wgBattleDetailInfo: safePlayers,
      teamDetails: safeTeams,
    },
  };
}

function createGameFinderBroker({ secret, findCustomGames, now = Date.now, finderRateLimit = 3, rateWindowMs = 60_000 }) {
  if (!clean(secret) || typeof findCustomGames !== "function") {
    throw new TypeError("Game Finder requires a broker secret and provider adapter.");
  }
  if (![finderRateLimit, rateWindowMs].every((limit) => Number.isFinite(limit) && limit > 0)) {
    throw new TypeError("Game Finder rate limits must be positive.");
  }
  const requests = new Map();

  function enforceRate(subject) {
    const timestamp = now();
    for (const [key, bucket] of requests) {
      if (timestamp - bucket.startedAt >= rateWindowMs) requests.delete(key);
    }
    const bucket = requests.get(subject) || { startedAt: timestamp, used: 0 };
    if (bucket.used >= finderRateLimit) {
      throw new GameFinderBrokerError("Too many requests.", {
        status: 429,
        code: "rate_limited",
        retryAfterSeconds: Math.max(1, Math.ceil((bucket.startedAt + rateWindowMs - timestamp) / 1000)),
      });
    }
    bucket.used += 1;
    requests.set(subject, bucket);
  }

  return async function searchCustomGames({ authorization, subject: rawSubject, body }) {
    if (!secretMatches(secret, authorization)) {
      throw new GameFinderBrokerError("Unauthorized.", { status: 401, code: "unauthorized" });
    }
    const subject = requireSubject(rawSubject);
    const input = parseGameFinderInput(body);
    enforceRate(subject);

    let providerResult;
    try {
      providerResult = await findCustomGames(input);
    } catch (error) {
      if (error instanceof GameFinderBrokerError) throw error;
      throw new GameFinderBrokerError("The custom-game lookup is temporarily unavailable.", { status: 502, code: "provider_unavailable" });
    }

    const identity = validateLookupResult(input, providerResult);
    const rows = Array.isArray(providerResult?.games) ? providerResult.games.slice(0, 12) : [];
    const seen = new Set();
    const games = [];
    let projectionFailures = 0;
    for (const entry of rows) {
      const game = asRecord(entry?.game);
      const gameId = clean(game?.gameId);
      if (!gameId || seen.has(gameId)) continue;
      seen.add(gameId);
      let detail;
      try {
        detail = projectDetail(entry?.detail, identity);
      } catch (error) {
        if (error instanceof GameFinderBrokerError && error.code === "identity_mismatch") throw error;
        projectionFailures += 1;
        continue;
      }
      if (clean(detail.data?.gameType).toUpperCase() !== "CUSTOM_GAME") continue;
      games.push({
        game: {
          gameId,
          title: clean(game?.title),
          titleTime: clean(game?.titleTime),
        },
        detail,
      });
    }

    return {
      resolvedRiotId: identity.resolvedRiotId,
      areaId: identity.areaId,
      historyCount: Math.max(0, Number(providerResult?.historyCount) || 0),
      detailsChecked: Math.max(0, Number(providerResult?.detailsChecked) || rows.length),
      failedDetails: Math.max(0, Number(providerResult?.failedDetails) || 0) + projectionFailures,
      games,
    };
  };
}

module.exports = { GameFinderBrokerError, createGameFinderBroker };
