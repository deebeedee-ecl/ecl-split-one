import { resolveBooleanFeatureFlag } from "@/lib/feature-flags";

type PlayerProfileLayoutEnvironment = Readonly<Record<string, string | undefined>>;

/**
 * V2 is the default presentation. An explicit false keeps the existing
 * profile layout available as a release rollback while both consume the same
 * profile and inhouse DTOs.
 */
export function isPlayerProfileLayoutV2Enabled(
  environment?: PlayerProfileLayoutEnvironment,
) {
  return resolveBooleanFeatureFlag("hub.player-profile-v2", {
    ...(environment ? { environment } : {}),
    runtime: "web",
  });
}
