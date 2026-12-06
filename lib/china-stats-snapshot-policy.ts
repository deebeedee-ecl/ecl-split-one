import { formatRiotId, riotIdKey, splitRiotId } from "./riot-id.ts";

export const CHINA_STATS_SNAPSHOT_FRESH_MS = 6 * 60 * 60 * 1000;
export const CHINA_STATS_SNAPSHOT_DISPLAY_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
export const CHINA_STATS_RESEARCH_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
export const CHINA_STATS_LOOKUP_SESSION_TTL_MS = 15 * 60 * 1000;
export const CHINA_STATS_LOOKUP_MAX_UNCACHED_DETAILS = 5;
export const CHINA_STATS_SNAPSHOT_PROJECTION_VERSION = 1;

export type ChinaStatsSnapshotFreshness = "missing" | "fresh" | "stale" | "expired";

export type ChinaStatsSubjectIdentity = {
  areaId: 1 | 31;
  riotId: string;
  normalizedRiotId: string;
};

export function normalizeChinaStatsSubjectIdentity(
  riotId: string,
  areaId: number,
): ChinaStatsSubjectIdentity | null {
  if (areaId !== 1 && areaId !== 31) return null;
  const { riotName, riotTag } = splitRiotId(riotId);
  const formatted = formatRiotId(riotName, riotTag);
  const normalized = riotIdKey(riotName, riotTag);
  if (!formatted || !normalized || formatted.length > 160) return null;
  return { areaId, riotId: formatted, normalizedRiotId: normalized };
}

export function chinaStatsSnapshotFreshness(
  capturedAt: Date | string | null | undefined,
  now: Date = new Date(),
): ChinaStatsSnapshotFreshness {
  if (!capturedAt) return "missing";
  const capturedTime = capturedAt instanceof Date
    ? capturedAt.getTime()
    : Date.parse(capturedAt);
  const nowTime = now.getTime();
  if (!Number.isFinite(capturedTime) || capturedTime > nowTime + 60_000) return "expired";
  const ageMs = nowTime - capturedTime;
  if (ageMs <= CHINA_STATS_SNAPSHOT_FRESH_MS) return "fresh";
  if (ageMs <= CHINA_STATS_SNAPSHOT_DISPLAY_MAX_AGE_MS) return "stale";
  return "expired";
}

export function shouldQueueChinaStatsSnapshotRefresh(
  freshness: ChinaStatsSnapshotFreshness,
) {
  return freshness !== "fresh";
}

export function canDisplayChinaStatsSnapshot(
  freshness: ChinaStatsSnapshotFreshness,
) {
  return freshness === "fresh" || freshness === "stale";
}

export function chinaStatsResearchRetentionExpired(
  lastAccessedAt: Date | string,
  now: Date = new Date(),
) {
  const accessedTime = lastAccessedAt instanceof Date
    ? lastAccessedAt.getTime()
    : Date.parse(lastAccessedAt);
  return !Number.isFinite(accessedTime)
    || now.getTime() - accessedTime > CHINA_STATS_RESEARCH_RETENTION_MS;
}

