type RiotIdPublicationEnvironment = Readonly<Record<string, string | undefined>>;

/**
 * Riot ID privacy remains enabled unless an operator explicitly disables it.
 * This makes a missing or malformed deployment variable fail closed.
 */
export function isRiotIdPrivacyEnabled(
  environment: RiotIdPublicationEnvironment = process.env,
) {
  return environment.RIOT_ID_PRIVACY_ENABLED !== "false";
}
