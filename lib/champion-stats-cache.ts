import { revalidateTag, unstable_cache } from "next/cache";
import { getChampionStatsRowsUncached } from "@/lib/champion-stats";

export const CHAMPION_STATS_CACHE_TAG = "champion-stats-read-model-v1";
export const CHAMPION_STATS_CACHE_SECONDS = 300;

const fetchCachedChampionStatsRows = unstable_cache(
  getChampionStatsRowsUncached,
  [CHAMPION_STATS_CACHE_TAG],
  {
    tags: [CHAMPION_STATS_CACHE_TAG],
    revalidate: CHAMPION_STATS_CACHE_SECONDS,
  },
);

export function getChampionStatsRows() {
  return fetchCachedChampionStatsRows();
}

/** Call only after an accepted report, correction, or deletion has committed. */
export function invalidateChampionStatsCache() {
  try {
    revalidateTag(CHAMPION_STATS_CACHE_TAG, { expire: 0 });
    return true;
  } catch {
    // The durable write already committed. Do not turn success into a retry;
    // the bounded five-minute cache lifetime remains the recovery fallback.
    console.error("[champion-stats-cache] tag invalidation failed after commit");
    return false;
  }
}
