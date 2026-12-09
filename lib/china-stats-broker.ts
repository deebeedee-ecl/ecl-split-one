import "server-only";

import { createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  normalizeChinaStatsLiveDetail,
  normalizeChinaStatsLiveHistory,
  normalizeChinaStatsLiveProfile,
  type ChinaStatsLiveDetail,
  type ChinaStatsLiveMatch,
  type ChinaStatsLiveProfile,
  type ChinaStatsLiveQueue,
} from "./china-stats-live.ts";
import { CHINA_STATS_SERVERS, type ChinaStatsServerKey } from "./china-stats-servers.ts";
import { riotIdKey, splitRiotId } from "./riot-id.ts";
import type { FinderDetail, FinderHistoryGame } from "./lzyumi-custom-game-finder.ts";

const SEARCHED_PLAYER_MARKER = "ecl-searched-player";
const BROKER_LOOKUP_TIMEOUT_MS = 50_000;
const BROKER_HISTORY_TIMEOUT_MS = 45_000;
const BROKER_DETAIL_TIMEOUT_MS = 25_000;
const BROKER_GAME_FINDER_TIMEOUT_MS = 120_000;
const BROKER_SERVER_TIMING = Symbol("china-stats-server-timing");

type BrokerQueue =
  | { status: "available"; value: unknown }
  | { status: "unavailable"; reason?: string };

type BrokerLookupResponse = {
  capability: string;
  expiresAt: string;
  resolvedRiotId: string;
  areaId: number;
  profile: unknown;
  recent: unknown | null;
  queues: Record<ChinaStatsLiveQueue, BrokerQueue>;
};

type BrokerProfileResponse = Omit<BrokerLookupResponse, "recent" | "queues">;
type BrokerHistoryResponse = Omit<BrokerLookupResponse, "capability" | "expiresAt">;

type BrokerSnapshotHistoryResponse = BrokerHistoryResponse & {
  snapshotIdentity: { openId: string };
  references: Array<{
    matchHandle: string;
    providerGameId: string;
    queue: ChinaStatsLiveQueue;
  }>;
};

type BrokerDetailResponse = {
  detail: unknown;
  detailBudget: { used: number; remaining: number; maximum: number };
};

type BrokerDetailReferenceResponse = Pick<BrokerDetailResponse, "detail">;

export type GameFinderBrokerResponse = {
  resolvedRiotId: string;
  areaId: number;
  historyCount: number;
  detailsChecked: number;
  failedDetails: number;
  games: Array<{ game: FinderHistoryGame; detail: FinderDetail }>;
};

export type ChinaStatsBrokerLookup = {
  capability: string;
  expiresAt: string;
  profile: ChinaStatsLiveProfile;
  queues: Record<ChinaStatsLiveQueue,
    | { status: "available"; matches: ChinaStatsLiveMatch[] }
    | { status: "unavailable"; message: string }>;
};

export type ChinaStatsBrokerProfileLookup = {
  capability: string;
  expiresAt: string;
  profile: ChinaStatsLiveProfile;
};

export type ChinaStatsBrokerHistory = {
  profile: ChinaStatsLiveProfile;
  queues: ChinaStatsBrokerLookup["queues"];
};

export type ChinaStatsBrokerSnapshotPersistence = {
  openId: string;
  references: BrokerSnapshotHistoryResponse["references"];
};

export class ChinaStatsBrokerClientError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly retryAfterSeconds = 0,
  ) {
    super(message);
    this.name = "ChinaStatsBrokerClientError";
  }
}

function clean(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function enabled(value: string | undefined) {
  return ["1", "true", "yes", "on"].includes(clean(value).toLowerCase());
}

function sanitizeServerTiming(value: string | null) {
  const timing = clean(value);
  return timing.length <= 512 && /^[A-Za-z0-9_.;,=" -]+$/.test(timing) ? timing : "";
}

function attachServerTiming<T extends object>(value: T, serverTiming: string) {
  Object.defineProperty(value, BROKER_SERVER_TIMING, {
    configurable: false,
    enumerable: false,
    value: serverTiming,
    writable: false,
  });
  return value;
}

export function chinaStatsBrokerServerTiming(value: object) {
  return clean((value as { [BROKER_SERVER_TIMING]?: unknown })[BROKER_SERVER_TIMING]);
}

export function chinaStatsBrokerConfigured() {
  return enabled(process.env.CHINA_STATS_BROKER_ENABLED)
    && Boolean(clean(process.env.CHINA_STATS_BROKER_URL))
    && Boolean(clean(process.env.CHINA_STATS_BROKER_SECRET));
}

function brokerConfiguration() {
  if (!enabled(process.env.CHINA_STATS_BROKER_ENABLED)) {
    throw new ChinaStatsBrokerClientError("Player search is temporarily unavailable.", 503, "broker_disabled");
  }
  const rawUrl = clean(process.env.CHINA_STATS_BROKER_URL);
  const secret = clean(process.env.CHINA_STATS_BROKER_SECRET);
  if (!rawUrl || !secret) {
    throw new ChinaStatsBrokerClientError("Player search is temporarily unavailable.", 503, "broker_unconfigured");
  }
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new ChinaStatsBrokerClientError("Player search is temporarily unavailable.", 503, "broker_unconfigured");
  }
  const localDevelopment = process.env.NODE_ENV === "development"
    && ["localhost", "127.0.0.1", "::1"].includes(url.hostname);
  if (url.protocol !== "https:" && !(localDevelopment && url.protocol === "http:")) {
    throw new ChinaStatsBrokerClientError("Player search is temporarily unavailable.", 503, "broker_unconfigured");
  }
  url.pathname = `${url.pathname.replace(/\/+$/, "")}/`;
  url.search = "";
  url.hash = "";
  return { url, secret };
}

export function chinaStatsBrokerSubject(accountId: string) {
  const { secret } = brokerConfiguration();
  return `account:${createHmac("sha256", secret).update(accountId).digest("hex")}`;
}

let championNamesPromise: Promise<ReadonlyMap<string, string>> | null = null;

function loadChampionNames() {
  championNamesPromise ??= readFile(
    path.join(process.cwd(), "public", "lol", "champions", "champions.json"),
    "utf8",
  ).then((text) => {
    const rows = JSON.parse(text.replace(/^\uFEFF/, "")) as Array<{ id?: unknown; name?: unknown }>;
    return new Map(rows.flatMap((row) => {
      const id = String(row.id ?? "").trim();
      const name = clean(row.name);
      return id && name ? [[id, name] as const] : [];
    }));
  });
  return championNamesPromise;
}

function errorMessage(code: string, fallback: string) {
  const messages: Record<string, string> = {
    identity_not_found: "That exact Riot ID could not be found on the selected server.",
    identity_mismatch: "The lookup returned a different player identity.",
    provider_unavailable: "Player data is temporarily unavailable. Try again shortly.",
    provider_malformed: "Some player data was incomplete. Try again shortly.",
    rate_limited: "Too many lookups right now. Try again in a moment.",
    capability_expired: "This player lookup expired. Search for the player again.",
    detail_budget_exhausted: "The five-match detail limit is used.",
    match_not_found: "That match is not part of this player lookup.",
  };
  return messages[code] ?? fallback;
}

async function brokerRequest<T>({
  pathName,
  subject,
  body,
  timeoutMs,
  fetchImpl = fetch,
}: {
  pathName: "china-stats/lookup" | "china-stats/profile" | "china-stats/history" | "china-stats/snapshot-history" | "china-stats/detail" | "china-stats/detail-reference" | "game-finder/search";
  subject: string;
  body: unknown;
  timeoutMs: number;
  fetchImpl?: typeof fetch;
}) {
  const configuration = brokerConfiguration();
  const url = new URL(pathName, configuration.url);
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${configuration.secret}`,
        "Content-Type": "application/json",
        "X-ECL-Subject": subject,
      },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new ChinaStatsBrokerClientError(
      "Player data is temporarily unavailable. Try again shortly.",
      503,
      "broker_unreachable",
    );
  }
  const value = await response.json().catch(() => null);
  if (!response.ok) {
    const record = asRecord(value);
    const code = clean(record?.code) || "broker_error";
    const fallback = clean(record?.message) || "Player data is temporarily unavailable.";
    const retryAfterSeconds = Number(response.headers.get("retry-after")) || 0;
    throw new ChinaStatsBrokerClientError(
      errorMessage(code, fallback),
      response.status >= 500 ? 503 : response.status,
      code,
      retryAfterSeconds,
    );
  }
  return {
    value: value as T,
    serverTiming: sanitizeServerTiming(response.headers.get("server-timing")),
  };
}

function validateBrokerIdentity(response: Pick<BrokerLookupResponse, "areaId" | "resolvedRiotId"> & { capability?: string }, {
  riotId,
  server,
  requireCapability = false,
}: {
  riotId: string;
  server: ChinaStatsServerKey;
  requireCapability?: boolean;
}) {
  const serverInfo = CHINA_STATS_SERVERS[server];
  const requestedIdentity = splitRiotId(riotId);
  const resolvedIdentity = splitRiotId(response?.resolvedRiotId);
  if (!response || response.areaId !== serverInfo.areaId || (requireCapability && !clean(response.capability)) ||
      riotIdKey(requestedIdentity.riotName, requestedIdentity.riotTag) !==
        riotIdKey(resolvedIdentity.riotName, resolvedIdentity.riotTag)) {
    throw new ChinaStatsBrokerClientError("Some player data was incomplete. Try again shortly.", 503, "broker_malformed");
  }
  return serverInfo;
}

async function normalizeBrokerProfile(response: Pick<BrokerLookupResponse, "profile" | "recent" | "resolvedRiotId" | "areaId">, server: ChinaStatsServerKey) {
  const serverInfo = CHINA_STATS_SERVERS[server];
  const championNames = await loadChampionNames();
  return normalizeChinaStatsLiveProfile({
    profileResponse: response.profile,
    recentResponse: response.recent,
    riotId: response.resolvedRiotId,
    serverName: serverInfo.name,
    areaId: serverInfo.areaId,
    championNames,
  });
}

export async function normalizeChinaStatsBrokerProfilePreview(value: unknown) {
  const response = asRecord(value) as BrokerProfileResponse | null;
  const server = (Object.entries(CHINA_STATS_SERVERS) as Array<[ChinaStatsServerKey, (typeof CHINA_STATS_SERVERS)[ChinaStatsServerKey]]>)
    .find(([, serverInfo]) => serverInfo.areaId === Number(response?.areaId))?.[0];
  if (!response || !server || !clean(response.resolvedRiotId) || !asRecord(response.profile)) {
    throw new ChinaStatsBrokerClientError("Some player data was incomplete. Try again shortly.", 503, "broker_malformed");
  }
  return normalizeBrokerProfile({ ...response, recent: null }, server);
}

function queueProjection(value: BrokerQueue | undefined, queueName: ChinaStatsLiveQueue, championNames: ReadonlyMap<string, string>) {
  return value?.status === "available"
    ? { status: "available" as const, matches: normalizeChinaStatsLiveHistory(value.value, queueName, championNames) }
    : { status: "unavailable" as const, message: `${queueName === "SOLO_DUO" ? "Solo / Duo" : "Flex"} history is temporarily unavailable.` };
}

export async function lookupChinaStatsThroughBroker({
  riotId,
  server,
  subject,
  fetchImpl,
}: {
  riotId: string;
  server: ChinaStatsServerKey;
  subject: string;
  fetchImpl?: typeof fetch;
}): Promise<ChinaStatsBrokerLookup> {
  const serverInfo = CHINA_STATS_SERVERS[server];
  const brokerResponse = await brokerRequest<BrokerLookupResponse>({
    pathName: "china-stats/lookup",
    subject,
    body: { riotId, areaId: serverInfo.areaId },
    timeoutMs: BROKER_LOOKUP_TIMEOUT_MS,
    fetchImpl,
  });
  const response = brokerResponse.value;
  validateBrokerIdentity(response, { riotId, server, requireCapability: true });
  const championNames = await loadChampionNames();
  return attachServerTiming({
    capability: response.capability,
    expiresAt: response.expiresAt,
    profile: await normalizeBrokerProfile(response, server),
    queues: {
      SOLO_DUO: queueProjection(response.queues?.SOLO_DUO, "SOLO_DUO", championNames),
      FLEX: queueProjection(response.queues?.FLEX, "FLEX", championNames),
    },
  }, brokerResponse.serverTiming);
}

export async function lookupChinaStatsProfileThroughBroker({
  riotId,
  server,
  subject,
  fetchImpl,
}: {
  riotId: string;
  server: ChinaStatsServerKey;
  subject: string;
  fetchImpl?: typeof fetch;
}): Promise<ChinaStatsBrokerProfileLookup> {
  const serverInfo = CHINA_STATS_SERVERS[server];
  const brokerResponse = await brokerRequest<BrokerProfileResponse>({
    pathName: "china-stats/profile",
    subject,
    body: { riotId, areaId: serverInfo.areaId },
    timeoutMs: BROKER_LOOKUP_TIMEOUT_MS,
    fetchImpl,
  });
  const response = brokerResponse.value;
  validateBrokerIdentity(response, { riotId, server, requireCapability: true });
  return attachServerTiming({
    capability: response.capability,
    expiresAt: response.expiresAt,
    profile: await normalizeBrokerProfile({ ...response, recent: null }, server),
  }, brokerResponse.serverTiming);
}

export async function loadChinaStatsHistoryThroughBroker({
  capability,
  subject,
  fetchImpl,
}: {
  capability: string;
  subject: string;
  fetchImpl?: typeof fetch;
}): Promise<ChinaStatsBrokerHistory> {
  const brokerResponse = await brokerRequest<BrokerHistoryResponse>({
    pathName: "china-stats/history",
    subject,
    body: { capability },
    timeoutMs: BROKER_HISTORY_TIMEOUT_MS,
    fetchImpl,
  });
  const response = brokerResponse.value;
  const server = (Object.entries(CHINA_STATS_SERVERS) as Array<[ChinaStatsServerKey, (typeof CHINA_STATS_SERVERS)[ChinaStatsServerKey]]>)
    .find(([, value]) => value.areaId === response?.areaId)?.[0];
  if (!server || !clean(response?.resolvedRiotId)) {
    throw new ChinaStatsBrokerClientError("Some player data was incomplete. Try again shortly.", 503, "broker_malformed");
  }
  const championNames = await loadChampionNames();
  return attachServerTiming({
    profile: await normalizeBrokerProfile(response, server),
    queues: {
      SOLO_DUO: queueProjection(response.queues?.SOLO_DUO, "SOLO_DUO", championNames),
      FLEX: queueProjection(response.queues?.FLEX, "FLEX", championNames),
    },
  }, brokerResponse.serverTiming);
}

export async function loadChinaStatsSnapshotHistoryThroughBroker({
  capability,
  subject,
  fetchImpl,
}: {
  capability: string;
  subject: string;
  fetchImpl?: typeof fetch;
}): Promise<{
  result: ChinaStatsBrokerHistory;
  persistence: ChinaStatsBrokerSnapshotPersistence;
}> {
  const brokerResponse = await brokerRequest<BrokerSnapshotHistoryResponse>({
    pathName: "china-stats/snapshot-history",
    subject,
    body: { capability },
    timeoutMs: BROKER_HISTORY_TIMEOUT_MS,
    fetchImpl,
  });
  const normalized = await normalizeChinaStatsBrokerSnapshotResult(brokerResponse.value);
  return {
    result: attachServerTiming(normalized.result, brokerResponse.serverTiming),
    persistence: normalized.persistence,
  };
}

export async function normalizeChinaStatsBrokerSnapshotResult(value: unknown): Promise<{
  result: ChinaStatsBrokerHistory;
  persistence: ChinaStatsBrokerSnapshotPersistence;
}> {
  const response = asRecord(value) as BrokerSnapshotHistoryResponse | null;
  const server = (Object.entries(CHINA_STATS_SERVERS) as Array<[ChinaStatsServerKey, (typeof CHINA_STATS_SERVERS)[ChinaStatsServerKey]]>)
    .find(([, value]) => value.areaId === response?.areaId)?.[0];
  const openId = clean(response?.snapshotIdentity?.openId);
  const references = Array.isArray(response?.references) ? response.references.flatMap((reference) => {
    const matchHandle = clean(reference?.matchHandle);
    const providerGameId = clean(reference?.providerGameId);
    const queue = reference?.queue;
    return /^[A-Za-z0-9_-]{16,128}$/.test(matchHandle) && providerGameId && providerGameId.length <= 256 &&
      (queue === "SOLO_DUO" || queue === "FLEX")
      ? [{ matchHandle, providerGameId, queue }]
      : [];
  }) : [];
  if (!server || !clean(response?.resolvedRiotId) || !openId || references.length !== response?.references?.length) {
    throw new ChinaStatsBrokerClientError("Some player data was incomplete. Try again shortly.", 503, "broker_malformed");
  }
  const championNames = await loadChampionNames();
  const result = {
    profile: await normalizeBrokerProfile(response, server),
    queues: {
      SOLO_DUO: queueProjection(response.queues?.SOLO_DUO, "SOLO_DUO", championNames),
      FLEX: queueProjection(response.queues?.FLEX, "FLEX", championNames),
    },
  };
  const publicHandles = new Set(Object.values(result.queues).flatMap((queue) =>
    queue.status === "available" ? queue.matches.map((match) => match.matchHandle) : []));
  if (references.length !== publicHandles.size || references.some((reference) => !publicHandles.has(reference.matchHandle))) {
    throw new ChinaStatsBrokerClientError("Some player data was incomplete. Try again shortly.", 503, "broker_malformed");
  }
  return { result, persistence: { openId, references } };
}

export async function loadChinaStatsDetailThroughBroker({
  capability,
  matchHandle,
  subject,
  fetchImpl,
}: {
  capability: string;
  matchHandle: string;
  subject: string;
  fetchImpl?: typeof fetch;
}): Promise<{ detail: ChinaStatsLiveDetail; detailBudget: BrokerDetailResponse["detailBudget"] }> {
  const brokerResponse = await brokerRequest<BrokerDetailResponse>({
    pathName: "china-stats/detail",
    subject,
    body: { capability, matchHandle },
    timeoutMs: BROKER_DETAIL_TIMEOUT_MS,
    fetchImpl,
  });
  const response = brokerResponse.value;
  const championNames = await loadChampionNames();
  return attachServerTiming({
    detail: normalizeChinaStatsLiveDetail({
      value: response.detail,
      searchedOpenId: SEARCHED_PLAYER_MARKER,
      championNames,
    }),
    detailBudget: response.detailBudget,
  }, brokerResponse.serverTiming);
}

export async function loadChinaStatsDetailReferenceThroughBroker({
  riotId,
  areaId,
  openId,
  providerGameId,
  subject,
  fetchImpl,
}: {
  riotId: string;
  areaId: number;
  openId: string;
  providerGameId: string;
  subject: string;
  fetchImpl?: typeof fetch;
}): Promise<ChinaStatsLiveDetail> {
  const brokerResponse = await brokerRequest<BrokerDetailReferenceResponse>({
    pathName: "china-stats/detail-reference",
    subject,
    body: { riotId, areaId, openId, providerGameId },
    timeoutMs: BROKER_DETAIL_TIMEOUT_MS,
    fetchImpl,
  });
  return normalizeChinaStatsBrokerDetailResult(brokerResponse.value);
}

export async function normalizeChinaStatsBrokerDetailResult(value: unknown) {
  const response = asRecord(value);
  if (!response || !("detail" in response)) {
    throw new ChinaStatsBrokerClientError("Some match data was incomplete. Try again shortly.", 503, "broker_malformed");
  }
  const championNames = await loadChampionNames();
  return normalizeChinaStatsLiveDetail({
    value: response.detail,
    searchedOpenId: SEARCHED_PLAYER_MARKER,
    championNames,
  });
}

export async function searchCustomGamesThroughBroker({
  riotId,
  areaId,
  targetDate,
  dayWindow,
  subject,
  fetchImpl,
}: {
  riotId: string;
  areaId: number;
  targetDate: string;
  dayWindow: number;
  subject: string;
  fetchImpl?: typeof fetch;
}): Promise<GameFinderBrokerResponse> {
  const brokerResponse = await brokerRequest<GameFinderBrokerResponse>({
    pathName: "game-finder/search",
    subject,
    body: { riotId, areaId, targetDate, dayWindow },
    timeoutMs: BROKER_GAME_FINDER_TIMEOUT_MS,
    fetchImpl,
  });
  const response = brokerResponse.value;
  const requested = splitRiotId(riotId);
  const resolved = splitRiotId(response?.resolvedRiotId);
  if (
    !response
    || response.areaId !== areaId
    || riotIdKey(requested.riotName, requested.riotTag) !== riotIdKey(resolved.riotName, resolved.riotTag)
    || !Array.isArray(response.games)
    || response.games.length > 12
    || response.games.some(({ game, detail }) => {
      const data = asRecord(detail?.data);
      const rosterShape = clean(data?.rosterShape);
      const rankedInhouseEligible = data?.rankedInhouseEligible;
      return !clean(game?.gameId)
        || !data
        || !["3v3", "4v4", "5v5"].includes(rosterShape)
        || typeof rankedInhouseEligible !== "boolean"
        || rankedInhouseEligible !== (rosterShape === "5v5");
    })
  ) {
    throw new ChinaStatsBrokerClientError("Some custom-game evidence was incomplete. Try again shortly.", 503, "broker_malformed");
  }
  return response;
}
