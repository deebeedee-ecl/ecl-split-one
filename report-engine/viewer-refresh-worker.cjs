"use strict";

const { createHash } = require("node:crypto");

class ViewerRefreshWorkerError extends Error {
  constructor(message, terminalCode = "PROVIDER_UNAVAILABLE") {
    super(message);
    this.name = "ViewerRefreshWorkerError";
    this.terminalCode = terminalCode;
  }
}

function clean(value) {
  return typeof value === "string" ? value.trim() : "";
}

function viewerRefreshPreviewHeaders({ viewerOnly, siteUrl, pathname, automationSecret }) {
  if (!viewerOnly || !automationSecret || pathname !== "/api/jobs/lzyumi-viewer-refresh") return {};
  if (!URL.canParse(siteUrl)) return {};
  const site = new URL(siteUrl);
  if (
    site.protocol !== "https:" || !/^[a-z0-9-]+\.vercel\.app$/.test(site.hostname) ||
    site.port || site.username || site.password || site.pathname !== "/" || site.search || site.hash
  ) return {};
  return { "x-vercel-protection-bypass": automationSecret };
}

function record(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : null;
}

function riotIdKey(value) {
  const normalized = clean(value).normalize("NFKC");
  const marker = normalized.lastIndexOf("#");
  if (marker <= 0 || marker === normalized.length - 1) return "";
  return `${normalized.slice(0, marker).trim().toLocaleLowerCase()}#${normalized.slice(marker + 1).trim().toLocaleLowerCase()}`;
}

function validateViewerRefreshClaim(value) {
  const job = record(value);
  const target = record(job?.target);
  if (
    !job ||
    !clean(job.id) ||
    !/^[0-9a-f]{64}$/i.test(clean(job.leaseToken)) ||
    !target ||
    !clean(target.profileId) ||
    !clean(target.riotName) ||
    !clean(target.riotTag) ||
    !Number.isSafeInteger(target.chinaServerId) ||
    target.chinaServerId <= 0 ||
    !clean(target.openId) ||
    !(typeof target.expectedLastLookupAt === "string" || target.expectedLastLookupAt === null)
  ) {
    throw new ViewerRefreshWorkerError("The viewer refresh claim is malformed.", "INTERNAL_ERROR");
  }
  return job;
}

function optionalString(source, key) {
  return typeof source?.[key] === "string" ? source[key] : undefined;
}

function optionalNumber(source, key) {
  return typeof source?.[key] === "number" && Number.isFinite(source[key])
    ? source[key]
    : undefined;
}

function compact(source) {
  return Object.fromEntries(Object.entries(source).filter(([, value]) => value !== undefined));
}

function projectGame(value) {
  const game = record(value);
  const gameId = clean(game?.gameId);
  if (!gameId) {
    throw new ViewerRefreshWorkerError("The provider returned malformed history.");
  }
  return compact({
    gameId,
    championId:
      typeof game.championId === "string" || typeof game.championId === "number"
        ? game.championId
        : undefined,
    isWin: optionalNumber(game, "isWin"),
    wasMvp: optionalString(game, "wasMvp"),
    wasSvp: optionalString(game, "wasSvp"),
    title: optionalString(game, "title"),
    titleTime: optionalString(game, "titleTime"),
  });
}

function projectGames(value) {
  if (!Array.isArray(value) || value.length > 20) {
    throw new ViewerRefreshWorkerError("The provider returned malformed history.");
  }
  return value.map(projectGame);
}

function projectRanks(value) {
  if (!Array.isArray(value)) {
    throw new ViewerRefreshWorkerError("The provider returned malformed rank data.");
  }
  return value.slice(0, 8).map((entry) => {
    const row = record(entry);
    if (!row) throw new ViewerRefreshWorkerError("The provider returned malformed rank data.");
    return compact({
      type: optionalString(row, "type"),
      tier: optionalString(row, "tier"),
      winPoint: optionalNumber(row, "winPoint"),
      wins: optionalNumber(row, "wins"),
      losses: optionalNumber(row, "losses"),
      total: optionalNumber(row, "total"),
      rate: optionalNumber(row, "rate"),
    });
  });
}

function projectProfile(value, identity) {
  const profile = record(value);
  const battleInfo = record(profile?.battleInfo);
  if (!profile || !battleInfo) {
    throw new ViewerRefreshWorkerError("The provider returned a malformed profile.");
  }
  return {
    code: 1,
    battleInfo: {
      nameInfoNew: identity.resolvedRiotId,
      openId: identity.openId,
      areaId: identity.areaId,
      mapOneInfoList: projectRanks(battleInfo.mapOneInfoList),
    },
    data: projectGames(profile.data),
  };
}

function projectHistory(value) {
  const history = record(value);
  if (!history || Number(history.code) !== 1) {
    throw new ViewerRefreshWorkerError("The provider queue is unavailable.");
  }
  return { code: 1, data: projectGames(history.data) };
}

function projectRecent(value) {
  const outcome = record(value);
  if (outcome?.status !== "available") {
    return { status: "unavailable", reason: "network-rejected" };
  }
  const response = record(outcome.value);
  const data = record(response?.data);
  const recentState = record(data?.recentState);
  if (!response || Number(response.code) !== 1 || !data || !recentState) {
    return { status: "unavailable", reason: "malformed" };
  }
  const champions = Array.isArray(recentState.common_use_champions)
    ? recentState.common_use_champions.slice(0, 32).map((value) => {
        const champion = record(value);
        return compact({
          key: optionalNumber(champion, "key"),
          value: optionalNumber(champion, "value"),
        });
      }).filter((entry) => Number.isFinite(entry.key) && Number.isFinite(entry.value))
    : [];
  return {
    status: "available",
    value: {
      code: 1,
      data: {
        recentState: compact({
          kda: optionalNumber(recentState, "kda"),
          common_use_champions: champions,
        }),
      },
    },
  };
}

function projectViewerRefreshSnapshot(job, providerResult) {
  const claim = validateViewerRefreshClaim(job);
  const provider = record(providerResult);
  const expectedRiotId = `${claim.target.riotName}#${claim.target.riotTag}`;
  const resolvedRiotId = clean(provider?.resolvedRiotId);
  const areaId = Number(provider?.areaId);
  const openId = clean(provider?.openId);
  if (
    !provider ||
    riotIdKey(resolvedRiotId) !== riotIdKey(expectedRiotId) ||
    areaId !== claim.target.chinaServerId ||
    openId !== claim.target.openId
  ) {
    throw new ViewerRefreshWorkerError(
      "The provider resolved a different identity.",
      "IDENTITY_MISMATCH",
    );
  }

  const queues = record(provider.queues);
  const solo = record(queues?.SOLO_DUO);
  const flex = record(queues?.FLEX);
  if (solo?.status !== "available" || flex?.status !== "available") {
    throw new ViewerRefreshWorkerError("The provider queue history is unavailable.");
  }

  return {
    profileResponse: projectProfile(provider.profile, {
      resolvedRiotId,
      areaId,
      openId,
    }),
    soloResponse: projectHistory(solo.value),
    flexResponse: projectHistory(flex.value),
    recentStat: projectRecent(provider.recent),
  };
}

function rankedPlayerDetail(response, target, game, queue) {
  const data = record(response?.data);
  if (!data || !Array.isArray(data.wgBattleDetailInfo) || data.wgBattleDetailInfo.length !== 10) return null;
  // Some responses echo the match ID; all calls are scoped to the exact queue-list ID.
  if (data.gameId != null && String(data.gameId) !== game.gameId) return null;
  if (data.gameType != null && clean(data.gameType).toUpperCase() !== "MATCHED_GAME") return null;
  if (data.queueId != null && Number(data.queueId) !== (queue === "solo" ? 420 : 440)) return null;
  if (data.areaId != null && Number(data.areaId) !== target.chinaServerId) return null;

  const participants = data.wgBattleDetailInfo.filter(player => player?.openIdNow === target.openId);
  if (participants.length !== 1) return null;
  const player = participants[0];
  const playerArea = player.translateAreaId ?? player.areaId;
  if (Number(playerArea) !== target.chinaServerId || String(player.detailChampionId) !== String(game.championId).trim()) return null;
  const name = clean(player.nickNameStr) || clean(player.nickName);
  if (name.includes("#") && riotIdKey(name) !== riotIdKey(`${target.riotName}#${target.riotTag}`)) return null;

  const score = clean(player.scoreInfo).match(/^(\d{1,3})\s*\/\s*(\d{1,3})\s*\/\s*(\d{1,3})$/);
  const detail = {};
  if (score) detail.kda = score.slice(1).map(Number).join("/");
  const slots = Array.from({ length: 7 }, (_, index) => player[`zhuangbei${index + 1}`]);
  if (slots.every(value => value === null || (
    (typeof value === "number" || typeof value === "string") && /^\d{1,6}$/.test(String(value).trim())
  ))) {
    detail.itemIds = slots.map(value => Number(value) === 0 ? null : String(Number(value)));
  }
  return Object.keys(detail).length ? detail : null;
}

function uncachedRankedRows(rows, target, queue, known, ambiguousIds, rotation) {
  const candidates = rows.slice(0, 20).filter(game => {
    const champion = String(game.championId ?? "").trim();
    if (!/^[1-9]\d{0,5}$/.test(champion) || ambiguousIds.has(game.gameId)) return false;
    const identity = [target.chinaServerId, target.openId, queue, champion, game.gameId];
    return !known.has(createHash("sha256").update(JSON.stringify(identity)).digest("hex"));
  });
  const olderFirst = (rotation >>> 1) % 4 === 0;
  if (candidates.length < 3) return olderFirst ? candidates.reverse() : candidates;

  // Short leases still give recent and older/partial games a chance early in the list.
  // With time available, visit the entire queue returned by the verified refresh.
  const [latest, second, ...older] = candidates;
  const start = rotation % older.length;
  const backlog = [...older.slice(start), ...older.slice(0, start)];
  return olderFirst
    ? [backlog[0], latest, second, ...backlog.slice(1)]
    : [latest, backlog[0], second, ...backlog.slice(1)];
}

async function enrichRankedHistory(claim, snapshot, fetchDetail, now = Date.now) {
  if (!Array.isArray(claim.knownRankedDetails)) return;
  const deadline = Math.min(now() + 45_000, Date.parse(claim.leaseExpiresAt) - 15_000);
  if (!Number.isFinite(deadline) || now() >= deadline) return;
  const known = new Set(claim.knownRankedDetails);
  const ids = new Set();
  const ambiguousIds = new Set();
  for (const game of [...snapshot.soloResponse.data, ...snapshot.flexResponse.data]) {
    if (ids.has(game.gameId)) ambiguousIds.add(game.gameId);
    ids.add(game.gameId);
  }
  const rotation = createHash("sha256").update(claim.id).digest().readUInt32BE(0);
  const solo = uncachedRankedRows(snapshot.soloResponse.data, claim.target, "solo", known, ambiguousIds, rotation);
  const flex = uncachedRankedRows(snapshot.flexResponse.data, claim.target, "flex", known, ambiguousIds, rotation);
  const queues = rotation % 2 ? [["flex", flex], ["solo", solo]] : [["solo", solo], ["flex", flex]];
  // Alternate queues so a slow first queue cannot spend the entire budget.
  for (let i = 0; i < Math.max(solo.length, flex.length); i++) {
    for (const [queue, rows] of queues) {
      const game = rows[i];
      if (!game) continue;
      const callStarted = now();
      const timeoutMs = Math.min(4_000, deadline - callStarted);
      if (timeoutMs <= 0) return;
      const controller = new AbortController();
      let timer;
      try {
        const timeout = new Promise((_, reject) => {
          timer = setTimeout(() => {
            controller.abort();
            reject(new Error("Ranked detail deadline exceeded"));
          }, timeoutMs);
        });
        const response = await Promise.race([timeout, fetchDetail({
          areaId: claim.target.chinaServerId,
          openId: claim.target.openId,
          gameId: game.gameId,
          deadline: callStarted + timeoutMs,
          signal: controller.signal,
        })]);
        if (now() >= callStarted + timeoutMs) return;
        const code = String(response?.code);
        if (code !== "1" && code !== "2") return;
        const detail = code === "1" && rankedPlayerDetail(response, claim.target, game, queue);
        if (detail) game.rankedDetail = detail;
      } catch {
        // Retry on a later refresh. Detail failures never discard the queue list.
        return;
      } finally {
        clearTimeout(timer);
      }
    }
  }
}

function failureTerminalCode(error) {
  if (error instanceof ViewerRefreshWorkerError) return error.terminalCode;
  return clean(error?.code).toLowerCase() === "identity_mismatch"
    ? "IDENTITY_MISMATCH"
    : "PROVIDER_UNAVAILABLE";
}

async function finalizeWithReplay(finalize, input) {
  try {
    return await finalize(input);
  } catch (error) {
    const status = Number(error?.response?.status);
    if (Number.isInteger(status) && status > 0 && status < 500) throw error;
    return finalize(input);
  }
}

async function processViewerRefreshJob({ job, lookupProvider, fetchDetail, finalize }) {
  const claim = validateViewerRefreshClaim(job);
  let snapshot;
  try {
    const providerResult = await lookupProvider({
      riotId: `${claim.target.riotName}#${claim.target.riotTag}`,
      areaId: claim.target.chinaServerId,
    });
    snapshot = projectViewerRefreshSnapshot(claim, providerResult);
    if (fetchDetail && Array.isArray(claim.knownRankedDetails)) {
      await enrichRankedHistory(claim, snapshot, fetchDetail);
    }
  } catch (error) {
    return finalizeWithReplay(finalize, {
      jobId: claim.id,
      leaseToken: claim.leaseToken,
      outcome: {
        status: "FAILED",
        terminalCode: failureTerminalCode(error),
      },
    });
  }

  return finalizeWithReplay(finalize, {
    jobId: claim.id,
    leaseToken: claim.leaseToken,
    outcome: {
      status: "SUCCEEDED",
      expectedTarget: claim.target,
      snapshot,
    },
  });
}

module.exports = {
  ViewerRefreshWorkerError,
  failureTerminalCode,
  enrichRankedHistory,
  finalizeWithReplay,
  processViewerRefreshJob,
  projectViewerRefreshSnapshot,
  validateViewerRefreshClaim,
  viewerRefreshPreviewHeaders,
};
