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

const SEARCHED_PLAYER_MARKER = "ecl-searched-player";
const BROKER_LOOKUP_TIMEOUT_MS = 50_000;
const BROKER_DETAIL_TIMEOUT_MS = 25_000;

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

type BrokerDetailResponse = {
  detail: unknown;
  detailBudget: { used: number; remaining: number; maximum: number };
};

export type ChinaStatsBrokerLookup = {
  capability: string;
  expiresAt: string;
  profile: ChinaStatsLiveProfile;
  queues: Record<ChinaStatsLiveQueue,
    | { status: "available"; matches: ChinaStatsLiveMatch[] }
    | { status: "unavailable"; message: string }>;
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
    identity_mismatch: "The provider returned a different player identity.",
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
  pathName: "china-stats/lookup" | "china-stats/detail";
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
  return value as T;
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
  const response = await brokerRequest<BrokerLookupResponse>({
    pathName: "china-stats/lookup",
    subject,
    body: { riotId, areaId: serverInfo.areaId },
    timeoutMs: BROKER_LOOKUP_TIMEOUT_MS,
    fetchImpl,
  });
  const requestedIdentity = splitRiotId(riotId);
  const resolvedIdentity = splitRiotId(response?.resolvedRiotId);
  if (!response || response.areaId !== serverInfo.areaId || !clean(response.capability) ||
      riotIdKey(requestedIdentity.riotName, requestedIdentity.riotTag) !==
        riotIdKey(resolvedIdentity.riotName, resolvedIdentity.riotTag)) {
    throw new ChinaStatsBrokerClientError("Some player data was incomplete. Try again shortly.", 503, "broker_malformed");
  }
  const championNames = await loadChampionNames();
  const profile = normalizeChinaStatsLiveProfile({
    profileResponse: response.profile,
    recentResponse: response.recent,
    riotId: response.resolvedRiotId,
    serverName: serverInfo.name,
    areaId: serverInfo.areaId,
    championNames,
  });
  const queue = (value: BrokerQueue | undefined, queueName: ChinaStatsLiveQueue) => value?.status === "available"
    ? { status: "available" as const, matches: normalizeChinaStatsLiveHistory(value.value, queueName, championNames) }
    : { status: "unavailable" as const, message: `${queueName === "SOLO_DUO" ? "Solo / Duo" : "Flex"} history is temporarily unavailable.` };
  return {
    capability: response.capability,
    expiresAt: response.expiresAt,
    profile,
    queues: {
      SOLO_DUO: queue(response.queues?.SOLO_DUO, "SOLO_DUO"),
      FLEX: queue(response.queues?.FLEX, "FLEX"),
    },
  };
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
  const response = await brokerRequest<BrokerDetailResponse>({
    pathName: "china-stats/detail",
    subject,
    body: { capability, matchHandle },
    timeoutMs: BROKER_DETAIL_TIMEOUT_MS,
    fetchImpl,
  });
  const championNames = await loadChampionNames();
  return {
    detail: normalizeChinaStatsLiveDetail({
      value: response.detail,
      searchedOpenId: SEARCHED_PLAYER_MARKER,
      championNames,
    }),
    detailBudget: response.detailBudget,
  };
}
