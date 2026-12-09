import "server-only";

import { resolveBooleanFeatureFlag } from "@/lib/feature-flags";

type ChinaStatsSnapshotEnvironment = Readonly<Record<string, string | undefined>>;

export function isChinaStatsSnapshotReadEnabled(
  environment: ChinaStatsSnapshotEnvironment = process.env,
) {
  return resolveBooleanFeatureFlag("china-stats.snapshot-read", { environment, runtime: "web" });
}

export function isChinaStatsSnapshotRefreshEnabled(
  environment: ChinaStatsSnapshotEnvironment = process.env,
) {
  return isChinaStatsSnapshotReadEnabled(environment)
    && resolveBooleanFeatureFlag("china-stats.snapshot-refresh", { environment, runtime: "web" });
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
