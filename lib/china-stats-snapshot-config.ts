import "server-only";

type ChinaStatsSnapshotEnvironment = Readonly<Record<string, string | undefined>>;

function enabled(value: string | undefined) {
  return value?.trim().toLowerCase() === "true";
}

export function isChinaStatsSnapshotReadEnabled(
  environment: ChinaStatsSnapshotEnvironment = process.env,
) {
  return enabled(environment.CHINA_STATS_SNAPSHOT_READ_ENABLED);
}

export function isChinaStatsSnapshotRefreshEnabled(
  environment: ChinaStatsSnapshotEnvironment = process.env,
) {
  return isChinaStatsSnapshotReadEnabled(environment)
    && enabled(environment.CHINA_STATS_SNAPSHOT_REFRESH_ENABLED);
}

export function chinaStatsSnapshotSecret(
  environment: ChinaStatsSnapshotEnvironment = process.env,
) {
  const secret = environment.CHINA_STATS_SNAPSHOT_SECRET?.trim() ?? "";
  if (secret.length < 32) {
    throw new Error("China Stats snapshot storage is not configured.");
  }
  return secret;
}
