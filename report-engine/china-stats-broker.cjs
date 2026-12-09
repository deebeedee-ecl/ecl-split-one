"use strict";

const crypto = require("crypto");
const { classifyLzyumiDetailRoster } = require("./lzyumi-detail-roster.cjs");

const SEARCHED_PLAYER_MARKER = "ecl-searched-player";
const ALLOWED_AREA_IDS = new Set([1, 31]);
const GAME_FINDER_AREA_IDS = new Set([1, 3, 4, 14, 16, 30, 31]);
const GAME_FINDER_WINDOWS = new Set([0, 1, 3]);
const MAX_RIOT_ID_LENGTH = 160;
const MAX_SUBJECT_LENGTH = 128;
const BROKER_TIMING = Symbol("china-stats-broker-timing");

class ChinaStatsBrokerError extends Error {
  constructor(message, { status = 500, code = "broker_error", retryAfterSeconds = 0 } = {}) {
    super(message);
    this.name = "ChinaStatsBrokerError";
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

function parseLookupInput(value) {
  const body = asRecord(value);
  const riotId = clean(body?.riotId);
  const areaId = Number(body?.areaId);
  if (!riotId || riotId.length > MAX_RIOT_ID_LENGTH || !riotIdKey(riotId)) {
    throw new ChinaStatsBrokerError("A valid full Riot ID is required.", { status: 400, code: "invalid_identity" });
  }
  if (!Number.isInteger(areaId) || !ALLOWED_AREA_IDS.has(areaId)) {
    throw new ChinaStatsBrokerError("Select Ionia or Super Server.", { status: 400, code: "invalid_server" });
  }
  return { riotId, areaId };
}

function parseDetailInput(value) {
  const body = asRecord(value);
  const capability = parseCapability(body?.capability);
  const matchHandle = clean(body?.matchHandle);
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(matchHandle)) {
    throw new ChinaStatsBrokerError("The match handle is invalid.", { status: 400, code: "invalid_match" });
  }
  return { capability, matchHandle };
}

function parseDetailReferenceInput(value) {
  const lookup = parseLookupInput(value);
  const body = asRecord(value);
  const openId = clean(body?.openId);
  const providerGameId = clean(body?.providerGameId);
  if (!openId || openId.length > 512 || !providerGameId || providerGameId.length > 256) {
    throw new ChinaStatsBrokerError("The private match reference is invalid.", { status: 400, code: "invalid_match" });
  }
  return { ...lookup, openId, providerGameId };
}

function parseCapability(value) {
  const capability = clean(value);
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(capability)) {
    throw new ChinaStatsBrokerError("The lookup capability is invalid.", { status: 400, code: "invalid_capability" });
  }
  return capability;
}

function parseHistoryInput(value) {
  const body = asRecord(value);
  return { capability: parseCapability(body?.capability) };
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
    throw new ChinaStatsBrokerError("A valid full Riot ID is required.", { status: 400, code: "invalid_identity" });
  }
  if (!Number.isInteger(areaId) || !GAME_FINDER_AREA_IDS.has(areaId)) {
    throw new ChinaStatsBrokerError("Select a supported China server.", { status: 400, code: "invalid_server" });
  }
  if (!validCalendarDate(targetDate)) {
    throw new ChinaStatsBrokerError("Choose a valid approximate China date.", { status: 400, code: "invalid_date" });
  }
  if (!Number.isInteger(dayWindow) || !GAME_FINDER_WINDOWS.has(dayWindow)) {
    throw new ChinaStatsBrokerError("Choose a supported date window.", { status: 400, code: "invalid_date_window" });
  }
  return { riotId, areaId, targetDate, dayWindow };
}

function requireSubject(value) {
  const subject = clean(value);
  if (!subject || subject.length > MAX_SUBJECT_LENGTH || !/^[A-Za-z0-9:_-]+$/.test(subject)) {
    throw new ChinaStatsBrokerError("The caller subject is invalid.", { status: 401, code: "unauthorized" });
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

function consumeRate(store, key, { now, limit, windowMs }) {
  const current = store.get(key);
  const bucket = !current || now - current.startedAt >= windowMs
    ? { startedAt: now, used: 0 }
    : current;
  if (bucket.used >= limit) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((bucket.startedAt + windowMs - now) / 1000)),
    };
  }
  bucket.used += 1;
  store.set(key, bucket);
  return { allowed: true, retryAfterSeconds: 0 };
}

function projectRankRow(value) {
  const row = asRecord(value);
  if (!row) return null;
  return {
    wins: finiteNumber(row.wins),
    total: finiteNumber(row.total),
    tier: clean(row.tier),
    rate: finiteNumber(row.rate),
    losses: finiteNumber(row.losses),
    type: clean(row.type),
    winPoint: finiteNumber(row.winPoint),
  };
}

function projectProfile(value) {
  const root = asRecord(value);
  const battleInfo = asRecord(root?.battleInfo);
  if (!battleInfo) {
    throw new ChinaStatsBrokerError("The provider profile response is incomplete.", { status: 502, code: "provider_malformed" });
  }
  const rankRows = Array.isArray(battleInfo.mapOneInfoList)
    ? battleInfo.mapOneInfoList.map(projectRankRow).filter(Boolean).slice(0, 8)
    : [];
  return {
    battleInfo: {
      nameInfoNew: clean(battleInfo.nameInfoNew),
      areaId: finiteNumber(battleInfo.areaId ?? battleInfo.area ?? battleInfo.translateAreaId),
      level: finiteNumber(battleInfo.level),
      mapOneInfoList: rankRows,
    },
  };
}

function projectRecent(value) {
  const recent = asRecord(asRecord(asRecord(value)?.data)?.recentState);
  if (!recent) return null;
  const champions = Array.isArray(recent.common_use_champions)
    ? recent.common_use_champions.flatMap((entry) => {
        const row = asRecord(entry);
        const key = finiteNumber(row?.key);
        const games = finiteNumber(row?.value);
        return key && games ? [{ key, value: games }] : [];
      }).slice(0, 5)
    : [];
  return {
    data: {
      recentState: {
        kda: finiteNumber(recent.kda),
        play_times: finiteNumber(recent.play_times),
        win_times: finiteNumber(recent.win_times),
        kill_30days: finiteNumber(recent.kill_30days),
        death_30days: finiteNumber(recent.death_30days),
        assist_30days: finiteNumber(recent.assist_30days),
        common_use_champions: champions,
      },
    },
  };
}

function projectHistoryRow(value, matchHandle) {
  const row = asRecord(value);
  if (!row) return null;
  return {
    gameId: matchHandle,
    championId: optionalScalar(row.championId),
    isWin: optionalScalar(row.isWin),
    win: optionalScalar(row.win),
    title: clean(row.title),
    titleTime: clean(row.titleTime),
    wasMvp: optionalScalar(row.wasMvp),
    wasSvp: optionalScalar(row.wasSvp),
  };
}

function projectHistory(value, state, randomToken, queue) {
  const root = asRecord(value);
  const rows = Array.isArray(root?.data) ? root.data : [];
  const projected = [];
  for (const entry of rows) {
    const row = asRecord(entry);
    const providerGameId = clean(row?.gameId);
    if (!providerGameId) continue;
    let matchHandle = state.providerToHandle.get(providerGameId);
    if (!matchHandle) {
      matchHandle = randomToken(18);
      state.providerToHandle.set(providerGameId, matchHandle);
      state.matches.set(matchHandle, providerGameId);
    }
    state.matchQueues.set(matchHandle, queue);
    const safe = projectHistoryRow(row, matchHandle);
    if (safe) projected.push(safe);
    if (projected.length >= 20) break;
  }
  return { data: projected };
}

function projectQueue(outcome, state, randomToken, queue) {
  if (!outcome || outcome.status !== "available") {
    return { status: "unavailable", reason: "provider-unavailable" };
  }
  return { status: "available", value: projectHistory(outcome.value, state, randomToken, queue) };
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
    throw new ChinaStatsBrokerError("The provider could not verify the exact Riot ID.", { status: 404, code: "identity_not_found" });
  }
  if (areaId !== expected.areaId || resolvedAreaId(profile) !== expected.areaId) {
    throw new ChinaStatsBrokerError("The provider resolved a different China server.", { status: 409, code: "identity_mismatch" });
  }
  if (clean(battleInfo.openId) !== openId) {
    throw new ChinaStatsBrokerError("The provider resolved a different player identity.", { status: 409, code: "identity_mismatch" });
  }
  return { profile, resolvedRiotId, openId, areaId };
}

function detailParticipantAreaId(player) {
  const value = player?.translateAreaId ?? player?.areaId ?? player?.area;
  if (value === undefined || value === null || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function projectDetail(value, state, { allowCompleteNon5v5 = false } = {}) {
  const root = asRecord(value);
  const data = asRecord(root?.data);
  const players = Array.isArray(data?.wgBattleDetailInfo) ? data.wgBattleDetailInfo : [];
  const teams = Array.isArray(data?.teamDetails) ? data.teamDetails : [];
  const rosterShape = classifyLzyumiDetailRoster(value);
  if (rosterShape.kind === "incomplete"
      || (rosterShape.kind === "complete-non-5v5" && !allowCompleteNon5v5)) {
    throw new ChinaStatsBrokerError("The provider match detail is incomplete.", { status: 502, code: "provider_malformed" });
  }

  const searched = players.filter((entry) => {
    const player = asRecord(entry);
    if (!player || clean(player.openIdNow) !== state.openId) return false;
    const resolvedRiotId = clean(player.nickNameStr) || clean(player.nickName);
    const areaId = detailParticipantAreaId(player);
    return riotIdKey(resolvedRiotId) === riotIdKey(state.riotId)
      && (areaId === null || areaId === state.areaId);
  });
  if (searched.length !== 1) {
    throw new ChinaStatsBrokerError("The match detail did not contain the verified player identity.", { status: 409, code: "identity_mismatch" });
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

function defaultRandomToken(bytes) {
  return crypto.randomBytes(bytes).toString("base64url");
}

function attachBrokerTiming(value, metrics) {
  Object.defineProperty(value, BROKER_TIMING, {
    configurable: false,
    enumerable: false,
    value: metrics,
    writable: false,
  });
  return value;
}

function getBrokerTiming(value) {
  return Array.isArray(value?.[BROKER_TIMING]) ? value[BROKER_TIMING] : [];
}

function createChinaStatsBroker({
  secret,
  lookupPlayer,
  lookupProfile,
  loadHistory,
  fetchDetail,
  findCustomGames,
  now = () => Date.now(),
  monotonicNow = () => performance.now(),
  randomToken = defaultRandomToken,
  capabilityTtlMs = 5 * 60_000,
  lookupCacheTtlMs = 2 * 60_000,
  lookupCacheMaxEntries = 50,
  maxUniqueDetails = 5,
  lookupRateLimit = 6,
  detailRateLimit = 20,
  finderRateLimit = 3,
  rateWindowMs = 60_000,
} = {}) {
  const progressiveConfigured = typeof lookupProfile === "function" && typeof loadHistory === "function";
  if (!clean(secret) || typeof fetchDetail !== "function" || (typeof lookupPlayer !== "function" && !progressiveConfigured)) {
    throw new TypeError("China Stats broker requires a secret and provider adapters.");
  }
  for (const [label, value] of [
    ["capability TTL", capabilityTtlMs],
    ["lookup cache TTL", lookupCacheTtlMs],
    ["lookup cache size", lookupCacheMaxEntries],
    ["detail limit", maxUniqueDetails],
    ["lookup rate limit", lookupRateLimit],
    ["detail rate limit", detailRateLimit],
    ["game finder rate limit", finderRateLimit],
    ["rate window", rateWindowMs],
  ]) {
    if (!Number.isFinite(value) || value <= 0) {
      throw new TypeError(`China Stats broker ${label} must be positive.`);
    }
  }
  const capabilities = new Map();
  const rateStore = new Map();
  const profileCache = new Map();
  const historyCache = new Map();

  function authorize(authorization) {
    if (!secretMatches(secret, authorization)) {
      throw new ChinaStatsBrokerError("Unauthorized.", { status: 401, code: "unauthorized" });
    }
  }

  function cleanup(timestamp) {
    for (const [token, state] of capabilities) {
      if (state.expiresAt <= timestamp) capabilities.delete(token);
    }
    for (const [key, bucket] of rateStore) {
      if (timestamp - bucket.startedAt >= rateWindowMs) rateStore.delete(key);
    }
    for (const cache of [profileCache, historyCache]) {
      for (const [key, entry] of cache) {
        if (entry.expiresAt <= timestamp && !entry.promise) cache.delete(key);
      }
    }
  }

  async function cachedProviderRead(cache, key, loader, timestamp) {
    const current = cache.get(key);
    if (current?.value && current.expiresAt > timestamp) {
      return { value: current.value, cache: "hit" };
    }
    if (current?.promise) {
      return { value: await current.promise, cache: "shared" };
    }
    if (cache.size >= lookupCacheMaxEntries) {
      const settled = [...cache.entries()].find(([, entry]) => !entry.promise);
      if (settled) cache.delete(settled[0]);
    }
    if (cache.size >= lookupCacheMaxEntries) {
      return { value: await loader(), cache: "miss" };
    }
    const entry = { expiresAt: timestamp + lookupCacheTtlMs, promise: null, value: null };
    entry.promise = Promise.resolve().then(loader);
    cache.set(key, entry);
    try {
      entry.value = await entry.promise;
      entry.expiresAt = now() + lookupCacheTtlMs;
      return { value: entry.value, cache: "miss" };
    } catch (error) {
      cache.delete(key);
      throw error;
    } finally {
      entry.promise = null;
    }
  }

  function enforceRate(subject, kind, limit, timestamp) {
    const outcome = consumeRate(rateStore, `${kind}:${subject}`, {
      now: timestamp,
      limit,
      windowMs: rateWindowMs,
    });
    if (!outcome.allowed) {
      throw new ChinaStatsBrokerError("Too many requests.", {
        status: 429,
        code: "rate_limited",
        retryAfterSeconds: outcome.retryAfterSeconds,
      });
    }
  }

  function capabilityState(subject, identity, timestamp, providerProfile = identity.profile) {
    return {
      subject,
      riotId: identity.resolvedRiotId,
      areaId: identity.areaId,
      openId: identity.openId,
      providerProfile,
      expiresAt: timestamp + capabilityTtlMs,
      matches: new Map(),
      matchQueues: new Map(),
      providerToHandle: new Map(),
      requestedDetails: new Set(),
    };
  }

  function requireCapabilityState(input, subject, timestamp) {
    const state = capabilities.get(input.capability);
    if (!state || state.expiresAt <= timestamp) {
      capabilities.delete(input.capability);
      throw new ChinaStatsBrokerError("The lookup capability expired.", { status: 410, code: "capability_expired" });
    }
    if (state.subject !== subject) {
      throw new ChinaStatsBrokerError("The lookup capability belongs to another caller.", { status: 403, code: "capability_subject_mismatch" });
    }
    return state;
  }

  function progressiveAdapterRequired() {
    if (!progressiveConfigured) {
      throw new ChinaStatsBrokerError("The progressive lookup adapter is unavailable.", { status: 503, code: "broker_unavailable" });
    }
  }

  async function lookup({ authorization, subject: rawSubject, body }) {
    authorize(authorization);
    const subject = requireSubject(rawSubject);
    const input = parseLookupInput(body);
    const timestamp = now();
    cleanup(timestamp);
    enforceRate(subject, "lookup", lookupRateLimit, timestamp);

    let providerResult;
    try {
      providerResult = await lookupPlayer(input);
    } catch (error) {
      if (error instanceof ChinaStatsBrokerError) throw error;
      throw new ChinaStatsBrokerError("The provider lookup is temporarily unavailable.", { status: 502, code: "provider_unavailable" });
    }
    const identity = validateLookupResult(input, providerResult);
    const capability = randomToken(32);
    const state = capabilityState(subject, identity, timestamp);
    const queues = providerResult?.queues || {};
    const response = {
      capability,
      expiresAt: new Date(state.expiresAt).toISOString(),
      resolvedRiotId: identity.resolvedRiotId,
      areaId: identity.areaId,
      profile: projectProfile(identity.profile),
      recent: providerResult?.recent?.status === "available" ? projectRecent(providerResult.recent.value) : null,
      queues: {
        SOLO_DUO: projectQueue(queues.SOLO_DUO, state, randomToken, "SOLO_DUO"),
        FLEX: projectQueue(queues.FLEX, state, randomToken, "FLEX"),
      },
    };
    capabilities.set(capability, state);
    return response;
  }

  async function profile({ authorization, subject: rawSubject, body }) {
    authorize(authorization);
    progressiveAdapterRequired();
    const subject = requireSubject(rawSubject);
    const input = parseLookupInput(body);
    const timestamp = now();
    cleanup(timestamp);
    enforceRate(subject, "lookup", lookupRateLimit, timestamp);

    const startedAt = monotonicNow();
    let cached;
    try {
      cached = await cachedProviderRead(
        profileCache,
        `${input.areaId}:${riotIdKey(input.riotId)}`,
        async () => {
          const result = await lookupProfile(input);
          validateLookupResult(input, result);
          return result;
        },
        timestamp,
      );
    } catch (error) {
      if (error instanceof ChinaStatsBrokerError) throw error;
      throw new ChinaStatsBrokerError("The provider lookup is temporarily unavailable.", { status: 502, code: "provider_unavailable" });
    }
    const providerDurationMs = Math.max(0, monotonicNow() - startedAt);
    const identity = validateLookupResult(input, cached.value);
    const capability = randomToken(32);
    const state = capabilityState(subject, identity, now(), identity.profile);
    capabilities.set(capability, state);
    return attachBrokerTiming({
      capability,
      expiresAt: new Date(state.expiresAt).toISOString(),
      resolvedRiotId: identity.resolvedRiotId,
      areaId: identity.areaId,
      profile: projectProfile(identity.profile),
    }, [
      { name: "profile_phase", durationMs: providerDurationMs },
      { name: "profile_cache", description: cached.cache },
      { name: "broker_total", durationMs: Math.max(0, monotonicNow() - startedAt) },
    ]);
  }

  async function history({ authorization, subject: rawSubject, body }) {
    authorize(authorization);
    progressiveAdapterRequired();
    const subject = requireSubject(rawSubject);
    const input = parseHistoryInput(body);
    const timestamp = now();
    cleanup(timestamp);
    enforceRate(subject, "history", lookupRateLimit, timestamp);
    const state = requireCapabilityState(input, subject, timestamp);
    const startedAt = monotonicNow();
    const openIdDigest = crypto.createHash("sha256").update(state.openId).digest("hex");
    let cached;
    try {
      cached = await cachedProviderRead(
        historyCache,
        `${state.areaId}:${riotIdKey(state.riotId)}:${openIdDigest}`,
        async () => {
          const result = await loadHistory({
            riotId: state.riotId,
            areaId: state.areaId,
            openId: state.openId,
            profile: state.providerProfile,
          });
          if (riotIdKey(result?.resolvedRiotId) !== riotIdKey(state.riotId)
              || Number(result?.areaId) !== state.areaId
              || clean(result?.openId) !== state.openId) {
            throw new ChinaStatsBrokerError("The provider resolved a different player identity.", { status: 409, code: "identity_mismatch" });
          }
          return result;
        },
        timestamp,
      );
    } catch (error) {
      if (error instanceof ChinaStatsBrokerError) throw error;
      throw new ChinaStatsBrokerError("The provider history is temporarily unavailable.", { status: 502, code: "provider_unavailable" });
    }
    const result = cached.value;
    if (riotIdKey(result?.resolvedRiotId) !== riotIdKey(state.riotId)
        || Number(result?.areaId) !== state.areaId
        || clean(result?.openId) !== state.openId) {
      throw new ChinaStatsBrokerError("The provider resolved a different player identity.", { status: 409, code: "identity_mismatch" });
    }
    const queues = result?.queues || {};
    const response = {
      resolvedRiotId: state.riotId,
      areaId: state.areaId,
      profile: projectProfile(state.providerProfile),
      recent: result?.recent?.status === "available" ? projectRecent(result.recent.value) : null,
      queues: {
        SOLO_DUO: projectQueue(queues.SOLO_DUO, state, randomToken, "SOLO_DUO"),
        FLEX: projectQueue(queues.FLEX, state, randomToken, "FLEX"),
      },
    };
    const adapterTimings = asRecord(result?.timings) || {};
    const providerTimings = cached.cache === "hit" ? [] : ["soloMs", "flexMs", "recentMs"].flatMap((key) => {
      const durationMs = finiteNumber(adapterTimings[key]);
      return durationMs === null ? [] : [{ name: key.replace(/Ms$/, "_provider"), durationMs }];
    });
    return attachBrokerTiming(response, [
      ...providerTimings,
      { name: "history_cache", description: cached.cache },
      { name: "broker_total", durationMs: Math.max(0, monotonicNow() - startedAt) },
    ]);
  }

  async function snapshotHistory(input) {
    const response = await history(input);
    const subject = requireSubject(input.subject);
    const parsed = parseHistoryInput(input.body);
    const state = requireCapabilityState(parsed, subject, now());
    return attachBrokerTiming({
      ...response,
      snapshotIdentity: { openId: state.openId },
      references: [...state.matches].map(([matchHandle, providerGameId]) => ({
        matchHandle,
        providerGameId,
        queue: state.matchQueues.get(matchHandle),
      })),
    }, getBrokerTiming(response));
  }

  async function detailReference({ authorization, subject: rawSubject, body }) {
    authorize(authorization);
    const subject = requireSubject(rawSubject);
    const input = parseDetailReferenceInput(body);
    const timestamp = now();
    cleanup(timestamp);
    enforceRate(subject, "detail", detailRateLimit, timestamp);
    const state = {
      riotId: input.riotId,
      areaId: input.areaId,
      openId: input.openId,
    };
    let rawDetail;
    try {
      rawDetail = await fetchDetail({
        riotId: input.riotId,
        areaId: input.areaId,
        openId: input.openId,
        gameId: input.providerGameId,
      });
    } catch (error) {
      if (error instanceof ChinaStatsBrokerError) throw error;
      throw new ChinaStatsBrokerError("The match detail is temporarily unavailable.", { status: 502, code: "provider_unavailable" });
    }
    return { detail: projectDetail(rawDetail, state) };
  }

  async function detail({ authorization, subject: rawSubject, body }) {
    authorize(authorization);
    const subject = requireSubject(rawSubject);
    const input = parseDetailInput(body);
    const timestamp = now();
    cleanup(timestamp);
    enforceRate(subject, "detail", detailRateLimit, timestamp);
    const state = requireCapabilityState(input, subject, timestamp);
    const providerGameId = state.matches.get(input.matchHandle);
    if (!providerGameId) {
      throw new ChinaStatsBrokerError("The match is not part of this lookup.", { status: 404, code: "match_not_found" });
    }
    if (!state.requestedDetails.has(input.matchHandle) && state.requestedDetails.size >= maxUniqueDetails) {
      throw new ChinaStatsBrokerError("The five-match detail limit is used.", { status: 429, code: "detail_budget_exhausted" });
    }
    state.requestedDetails.add(input.matchHandle);

    let rawDetail;
    try {
      rawDetail = await fetchDetail({
        riotId: state.riotId,
        areaId: state.areaId,
        openId: state.openId,
        gameId: providerGameId,
      });
    } catch (error) {
      if (error instanceof ChinaStatsBrokerError) throw error;
      throw new ChinaStatsBrokerError("The match detail is temporarily unavailable.", { status: 502, code: "provider_unavailable" });
    }
    return {
      detail: projectDetail(rawDetail, state),
      detailBudget: {
        used: state.requestedDetails.size,
        remaining: Math.max(0, maxUniqueDetails - state.requestedDetails.size),
        maximum: maxUniqueDetails,
      },
    };
  }

  async function finder({ authorization, subject: rawSubject, body }) {
    authorize(authorization);
    if (typeof findCustomGames !== "function") {
      throw new ChinaStatsBrokerError("The custom-game finder is unavailable.", { status: 503, code: "broker_unavailable" });
    }
    const subject = requireSubject(rawSubject);
    const input = parseGameFinderInput(body);
    const timestamp = now();
    cleanup(timestamp);
    enforceRate(subject, "finder", finderRateLimit, timestamp);

    let providerResult;
    try {
      providerResult = await findCustomGames(input);
    } catch (error) {
      if (error instanceof ChinaStatsBrokerError) throw error;
      throw new ChinaStatsBrokerError("The custom-game lookup is temporarily unavailable.", { status: 502, code: "provider_unavailable" });
    }

    const identity = validateLookupResult(input, providerResult);
    const state = capabilityState(subject, identity, timestamp);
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
        detail = projectDetail(entry?.detail, state, { allowCompleteNon5v5: true });
      } catch (error) {
        if (error instanceof ChinaStatsBrokerError && error.code === "identity_mismatch") throw error;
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
  }

  return { lookup, profile, history, snapshotHistory, detail, detailReference, finder };
}

module.exports = {
  ChinaStatsBrokerError,
  SEARCHED_PLAYER_MARKER,
  createChinaStatsBroker,
  getBrokerTiming,
  parseDetailInput,
  parseDetailReferenceInput,
  parseGameFinderInput,
  parseHistoryInput,
  parseLookupInput,
  riotIdKey,
  secretMatches,
};
