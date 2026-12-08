import { revalidateTag, unstable_cache } from "next/cache";
import {
  fetchInhouseArchivePage,
  fetchRecentInhouseMatches,
} from "@/lib/inhouse-matches";

export const INHOUSE_READ_CACHE_TAG = "inhouse-read-model-v2";
export const INHOUSE_READ_CACHE_SECONDS = 300;

const cacheOptions = {
  tags: [INHOUSE_READ_CACHE_TAG],
  revalidate: INHOUSE_READ_CACHE_SECONDS,
};

const fetchCachedRecentInhouseMatches = unstable_cache(
  fetchRecentInhouseMatches,
  ["inhouse-recent-five-v2"],
  cacheOptions,
);

const fetchCachedFirstInhouseArchivePage = unstable_cache(
  () => fetchInhouseArchivePage(),
  ["inhouse-archive-first-page-v2"],
  cacheOptions,
);

export function fetchRecentInhouseMatchesCached() {
  return fetchCachedRecentInhouseMatches();
}

export function fetchInhouseArchivePageCached(after: string | null = null) {
  // Do not create an unbounded cache key for every possible user cursor.
  return after ? fetchInhouseArchivePage(after) : fetchCachedFirstInhouseArchivePage();
}

/** Call only after an accepted result transaction has committed successfully. */
export function invalidateInhouseReadCache() {
  try {
    revalidateTag(INHOUSE_READ_CACHE_TAG, { expire: 0 });
    return true;
  } catch {
    // The durable result already committed. Do not disguise success or trigger
    // a duplicate retry; the five-minute cache lifetime remains the fallback.
    console.error("[inhouse-read-cache] tag invalidation failed after commit");
    return false;
  }
}
