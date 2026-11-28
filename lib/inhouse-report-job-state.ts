export const DISCOVERY_PENDING_STATUSES = ["PENDING", "PROCESSING"] as const;
export const CONFIRMATION_PENDING_STATUSES = ["CONFIRM_PENDING", "CONFIRM_PROCESSING"] as const;
export const REPORT_DISCOVERY_MAX_ATTEMPTS = 5;

const REPORT_DISCOVERY_RETRY_DELAYS_MS = [
  60 * 1000,
  2 * 60 * 1000,
  4 * 60 * 1000,
  4 * 60 * 1000,
] as const;

export type ReportJobAction = "DISCOVER" | "CONFIRM";

export function reportJobAction(status: string): ReportJobAction | null {
  if (status === "PENDING" || status === "PROCESSING") return "DISCOVER";
  if (status === "CONFIRM_PENDING" || status === "CONFIRM_PROCESSING") return "CONFIRM";
  return null;
}

export function claimedReportJobStatus(action: ReportJobAction) {
  return action === "CONFIRM" ? "CONFIRM_PROCESSING" : "PROCESSING";
}

export function reportDiscoveryRetryDelayMs(completedAttempts: number) {
  const index = Math.min(
    Math.max(Math.floor(completedAttempts) - 1, 0),
    REPORT_DISCOVERY_RETRY_DELAYS_MS.length - 1,
  );
  return REPORT_DISCOVERY_RETRY_DELAYS_MS[index];
}

export function shouldRetryReportDiscovery(completedAttempts: number) {
  return completedAttempts < REPORT_DISCOVERY_MAX_ATTEMPTS;
}
