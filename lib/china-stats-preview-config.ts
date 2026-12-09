import "server-only";

import { resolveBooleanFeatureFlag } from "@/lib/feature-flags";

export function isChinaStatsPreviewEnabled(
  environment?: Partial<Record<"NODE_ENV" | "CHINA_STATS_PREVIEW_ENABLED", string | undefined>>,
) {
  return resolveBooleanFeatureFlag("china-stats.preview", {
    ...(environment ? { environment } : {}),
    runtime: "web",
  });
}
