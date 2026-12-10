export const LZYUMI_SNAPSHOT_VERSION = 2;
export const LZYUMI_REFRESH_INTERVAL_MS = 1000 * 60 * 60 * 12;

export function isValidatedLzyumiSnapshot(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  return (value as Record<string, unknown>)._eclSnapshotVersion === LZYUMI_SNAPSHOT_VERSION;
}

export function shouldRefreshLzyumiSnapshots(
  rawProfile: unknown,
  rankedGames: unknown,
  lastLookupAt: Date | string | null | undefined,
  now = Date.now(),
) {
  if (
    !isValidatedLzyumiSnapshot(rawProfile) ||
    !isValidatedLzyumiSnapshot(rankedGames)
  ) return true;
  if (!lastLookupAt) return true;

  const timestamp = lastLookupAt instanceof Date
    ? lastLookupAt.getTime()
    : new Date(lastLookupAt).getTime();
  if (!Number.isFinite(timestamp)) return true;

  return now - timestamp >= LZYUMI_REFRESH_INTERVAL_MS;
}
