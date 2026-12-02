export const LZYUMI_OWNER_REFRESH_FAILURE_CODES = [
  "IDENTITY_NOT_FOUND",
  "IDENTITY_MISMATCH",
  "INCOMPLETE_LOOKUP",
  "THROTTLED",
  "AUTH_FAILURE",
  "INVALID_PERMIT_RESPONSE",
  "PROVIDER_CORE_UNAVAILABLE",
] as const;

export type LzyumiOwnerRefreshFailureCode =
  (typeof LZYUMI_OWNER_REFRESH_FAILURE_CODES)[number];

const failureCodes = new Set<string>(LZYUMI_OWNER_REFRESH_FAILURE_CODES);

export function isLzyumiOwnerRefreshFailureCode(
  value: unknown,
): value is LzyumiOwnerRefreshFailureCode {
  return typeof value === "string" && failureCodes.has(value);
}

function boundedInteger(value: unknown, maximum: number) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return Math.min(maximum, Math.max(0, Math.round(parsed)));
}

export function lzyumiOwnerRefreshEvent({
  operation,
  terminalCode,
  durationMs,
  identityAttempts = 0,
  changed,
}: {
  operation: "issue" | "browser" | "consume";
  terminalCode: string;
  durationMs: number;
  identityAttempts?: number;
  changed?: boolean;
}) {
  return {
    schemaVersion: 1,
    event: "ecl.lzyumi.owner-refresh",
    operation,
    terminalCode,
    durationMs: boundedInteger(durationMs, 300_000),
    identityAttempts: boundedInteger(identityAttempts, 5),
    ...(changed === undefined ? {} : { changed }),
  };
}

export function recordLzyumiOwnerRefreshEvent(
  input: Parameters<typeof lzyumiOwnerRefreshEvent>[0],
) {
  console.info(JSON.stringify(lzyumiOwnerRefreshEvent(input)));
}
