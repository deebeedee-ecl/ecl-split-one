import { resolveBooleanFeatureFlag } from "@/lib/feature-flags";

type RiotIdPublicationEnvironment = Readonly<Record<string, string | undefined>>;

/**
 * Riot ID privacy remains enabled unless an operator explicitly disables it.
 * This makes a missing or malformed deployment variable fail closed.
 */
export function isRiotIdPrivacyEnabled(
  environment: RiotIdPublicationEnvironment = process.env,
) {
  return resolveBooleanFeatureFlag("riot-id.privacy", { environment, runtime: "web" });
}
