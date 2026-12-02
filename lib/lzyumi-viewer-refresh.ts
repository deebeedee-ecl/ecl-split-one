export type LzyumiViewerRefreshPolicy = {
  targetCooldownMs: number;
  targetWindowMs: number;
  targetMaxAttemptsPerWindow: number;
  requesterCooldownMs: number;
  requesterWindowMs: number;
  requesterMaxAttemptsPerWindow: number;
  maxPendingJobs: number;
};

export type LzyumiViewerRefreshWindowFacts = {
  count: number;
  oldestAt: Date | null;
  latestAt: Date | null;
};

export type LzyumiViewerRefreshRequestInput = {
  now: Date;
  requester: {
    profileId: string | null;
    active: boolean;
    verified: boolean;
    hasKookId: boolean;
  };
  target: {
    profileId: string;
    active: boolean;
    verified: boolean;
    riotName: string;
    riotTag: string;
    chinaServerId: number | null;
    openId: string | null;
    snapshotIsStale: boolean;
  };
  activeJob: {
    id: string;
    status: "PENDING" | "PROCESSING";
  } | null;
  targetWindow: LzyumiViewerRefreshWindowFacts;
  requesterWindow: LzyumiViewerRefreshWindowFacts;
  pendingJobCount: number;
};

export type LzyumiViewerRefreshRequestDecision =
  | { status: "allowed" }
  | {
      status: "deduplicated";
      jobId: string;
      jobStatus: "PENDING" | "PROCESSING";
    }
  | {
      status: "rejected";
      code:
        | "REQUESTER_UNAVAILABLE"
        | "REQUESTER_INELIGIBLE"
        | "OWNER_PATH_REQUIRED"
        | "TARGET_UNAVAILABLE"
        | "IDENTITY_INCOMPLETE"
        | "SNAPSHOT_FRESH"
        | "TARGET_COOLDOWN"
        | "TARGET_BUDGET_EXHAUSTED"
        | "REQUESTER_COOLDOWN"
        | "REQUESTER_BUDGET_EXHAUSTED"
        | "QUEUE_FULL";
      retryAt: Date | null;
    };

function positiveSafeInteger(value: number, name: string) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive safe integer.`);
  }
}

function validatePolicy(policy: LzyumiViewerRefreshPolicy) {
  for (const [name, value] of Object.entries(policy)) {
    positiveSafeInteger(value, name);
  }
  if (policy.targetCooldownMs > policy.targetWindowMs) {
    throw new Error("targetCooldownMs must not exceed targetWindowMs.");
  }
  if (policy.requesterCooldownMs > policy.requesterWindowMs) {
    throw new Error("requesterCooldownMs must not exceed requesterWindowMs.");
  }
}

function validDate(value: Date | null) {
  return value === null || Number.isFinite(value.getTime());
}

function validateWindow(
  facts: LzyumiViewerRefreshWindowFacts,
  windowMs: number,
  now: Date,
  name: string,
) {
  if (!Number.isSafeInteger(facts.count) || facts.count < 0) {
    throw new Error(`${name}.count must be a non-negative safe integer.`);
  }
  if (!validDate(facts.oldestAt) || !validDate(facts.latestAt)) {
    throw new Error(`${name} contains an invalid timestamp.`);
  }
  if (facts.count === 0 && (facts.oldestAt || facts.latestAt)) {
    throw new Error(`${name} must not contain timestamps when count is zero.`);
  }
  if (facts.count > 0 && (!facts.oldestAt || !facts.latestAt)) {
    throw new Error(`${name} must contain oldestAt and latestAt when count is positive.`);
  }
  const windowStart = now.getTime() - windowMs;
  if (facts.oldestAt && facts.oldestAt.getTime() < windowStart) {
    throw new Error(`${name}.oldestAt must fall inside the rolling window.`);
  }
  if (facts.latestAt && facts.latestAt.getTime() > now.getTime()) {
    throw new Error(`${name}.latestAt must not be in the future.`);
  }
}

function cooldownDecision(
  latestAt: Date | null,
  cooldownMs: number,
  now: Date,
  code: "TARGET_COOLDOWN" | "REQUESTER_COOLDOWN",
): LzyumiViewerRefreshRequestDecision | null {
  if (!latestAt) return null;
  const retryAt = new Date(latestAt.getTime() + cooldownMs);
  return retryAt > now ? { status: "rejected", code, retryAt } : null;
}

function budgetDecision(
  facts: LzyumiViewerRefreshWindowFacts,
  limit: number,
  windowMs: number,
  code: "TARGET_BUDGET_EXHAUSTED" | "REQUESTER_BUDGET_EXHAUSTED",
): LzyumiViewerRefreshRequestDecision | null {
  if (facts.count < limit) return null;
  if (!facts.oldestAt) throw new Error(`${code} requires an oldest attempt timestamp.`);
  return {
    status: "rejected",
    code,
    retryAt: new Date(facts.oldestAt.getTime() + windowMs),
  };
}

export function evaluateLzyumiViewerRefreshRequest(
  input: LzyumiViewerRefreshRequestInput,
  policy: LzyumiViewerRefreshPolicy,
): LzyumiViewerRefreshRequestDecision {
  validatePolicy(policy);
  if (!Number.isFinite(input.now.getTime())) throw new Error("now must be a valid date.");
  validateWindow(input.targetWindow, policy.targetWindowMs, input.now, "targetWindow");
  validateWindow(input.requesterWindow, policy.requesterWindowMs, input.now, "requesterWindow");
  if (!Number.isSafeInteger(input.pendingJobCount) || input.pendingJobCount < 0) {
    throw new Error("pendingJobCount must be a non-negative safe integer.");
  }

  if (!input.requester.profileId) {
    return { status: "rejected", code: "REQUESTER_UNAVAILABLE", retryAt: null };
  }
  if (!input.requester.active || !input.requester.verified || !input.requester.hasKookId) {
    return { status: "rejected", code: "REQUESTER_INELIGIBLE", retryAt: null };
  }
  if (input.requester.profileId === input.target.profileId) {
    return { status: "rejected", code: "OWNER_PATH_REQUIRED", retryAt: null };
  }
  if (!input.target.profileId || !input.target.active || !input.target.verified) {
    return { status: "rejected", code: "TARGET_UNAVAILABLE", retryAt: null };
  }
  if (
    !input.target.riotName.trim() ||
    !input.target.riotTag.trim() ||
    !Number.isSafeInteger(input.target.chinaServerId) ||
    Number(input.target.chinaServerId) <= 0 ||
    !input.target.openId?.trim()
  ) {
    return { status: "rejected", code: "IDENTITY_INCOMPLETE", retryAt: null };
  }
  if (!input.target.snapshotIsStale) {
    return { status: "rejected", code: "SNAPSHOT_FRESH", retryAt: null };
  }
  if (input.activeJob) {
    return {
      status: "deduplicated",
      jobId: input.activeJob.id,
      jobStatus: input.activeJob.status,
    };
  }

  const targetCooldown = cooldownDecision(
    input.targetWindow.latestAt,
    policy.targetCooldownMs,
    input.now,
    "TARGET_COOLDOWN",
  );
  if (targetCooldown) return targetCooldown;
  const targetBudget = budgetDecision(
    input.targetWindow,
    policy.targetMaxAttemptsPerWindow,
    policy.targetWindowMs,
    "TARGET_BUDGET_EXHAUSTED",
  );
  if (targetBudget) return targetBudget;

  const requesterCooldown = cooldownDecision(
    input.requesterWindow.latestAt,
    policy.requesterCooldownMs,
    input.now,
    "REQUESTER_COOLDOWN",
  );
  if (requesterCooldown) return requesterCooldown;
  const requesterBudget = budgetDecision(
    input.requesterWindow,
    policy.requesterMaxAttemptsPerWindow,
    policy.requesterWindowMs,
    "REQUESTER_BUDGET_EXHAUSTED",
  );
  if (requesterBudget) return requesterBudget;

  if (input.pendingJobCount >= policy.maxPendingJobs) {
    return { status: "rejected", code: "QUEUE_FULL", retryAt: null };
  }
  return { status: "allowed" };
}
