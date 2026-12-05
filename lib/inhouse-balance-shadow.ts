export const SHADOW_TEAM_SIZE = 5;
export const SHADOW_INHOUSE_SIZE = SHADOW_TEAM_SIZE * 2;

export type ApexTier = "MASTER" | "GRANDMASTER" | "CHALLENGER";

export type CalibratedSoloQueuePrior = {
  rating: number;
  equivalentGames: number;
  calibrationId: string;
};

export type SoloQueueBalanceSnapshot = {
  rank: string | null;
  observedAt: Date | string | null;
  verified: boolean;
};

export type InhouseBalanceCandidate = {
  id: string;
  displayName: string;
  leaderboardLp: number;
  /** Matchmaking-only estimate derived from accepted inhouse evidence. */
  inhouseSkillRating: number;
  inhouseSkillGames: number;
  soloQueue: SoloQueueBalanceSnapshot | null;
};

export type InhouseBalanceShadowConfig = {
  soloQueueSkillPriors: Partial<Record<ApexTier, CalibratedSoloQueuePrior>>;
  maximumSnapshotAgeDays: number;
};

export const DEFAULT_INHOUSE_BALANCE_SHADOW_CONFIG: InhouseBalanceShadowConfig = {
  // No rank-to-skill conversion exists until historical replay produces a
  // versioned calibration. The apex guard still works without one.
  soloQueueSkillPriors: {},
  maximumSnapshotAgeDays: 30,
};

export type InhouseBalanceShadowConfigOverrides = Partial<
  Omit<InhouseBalanceShadowConfig, "soloQueueSkillPriors">
> & {
  soloQueueSkillPriors?: Partial<Record<ApexTier, CalibratedSoloQueuePrior>>;
};

export type InhouseBalanceAssessment = InhouseBalanceCandidate & {
  apexTier: ApexTier | null;
  apex: boolean;
  balanceRating: number;
  priorAdjustment: number;
  priorWeight: number;
  priorCalibrationId: string | null;
  snapshotAgeDays: number | null;
  reasons: string[];
};

export type InhouseBalanceTeam = {
  players: InhouseBalanceAssessment[];
  leaderboardLpTotal: number;
  balanceRatingTotal: number;
  apexCount: number;
};

export type InhouseBalanceResult = {
  blueTeam: InhouseBalanceTeam;
  redTeam: InhouseBalanceTeam;
  metrics: {
    leaderboardLpDelta: number;
    balanceRatingDelta: number;
    apexCountDelta: number;
  };
};

export type InhouseBalanceShadowComparison = {
  currentLpOnly: InhouseBalanceResult;
  proposedShadow: InhouseBalanceResult;
};

const DAY_MS = 24 * 60 * 60 * 1000;

function finiteInteger(value: number, label: string) {
  if (!Number.isFinite(value)) throw new Error(`${label} must be finite.`);
  return Math.round(value);
}

function nonNegativeInteger(value: number, label: string) {
  const integer = finiteInteger(value, label);
  if (integer < 0) throw new Error(`${label} must be non-negative.`);
  return integer;
}

function validateConfig(config: InhouseBalanceShadowConfig) {
  nonNegativeInteger(config.maximumSnapshotAgeDays, "maximumSnapshotAgeDays");
  for (const [tier, prior] of Object.entries(config.soloQueueSkillPriors)) {
    nonNegativeInteger(prior.rating, `${tier} SoloQ prior rating`);
    if (nonNegativeInteger(prior.equivalentGames, `${tier} SoloQ prior equivalentGames`) === 0) {
      throw new Error(`${tier} SoloQ prior equivalentGames must be positive.`);
    }
    if (!prior.calibrationId.trim()) {
      throw new Error(`${tier} SoloQ prior calibrationId must be non-empty.`);
    }
  }
}

function resolvedConfig(overrides: InhouseBalanceShadowConfigOverrides | undefined) {
  const config: InhouseBalanceShadowConfig = {
    ...DEFAULT_INHOUSE_BALANCE_SHADOW_CONFIG,
    ...overrides,
    soloQueueSkillPriors: {
      ...DEFAULT_INHOUSE_BALANCE_SHADOW_CONFIG.soloQueueSkillPriors,
      ...overrides?.soloQueueSkillPriors,
    },
  };
  validateConfig(config);
  return config;
}

function normalizedDate(value: Date | string | null) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

export function apexTierFromRank(rank: string | null | undefined): ApexTier | null {
  const normalized = rank?.normalize("NFKC").trim().toUpperCase() ?? "";
  if (normalized.includes("CHALLENGER")) return "CHALLENGER";
  if (normalized.includes("GRANDMASTER")) return "GRANDMASTER";
  if (normalized.includes("MASTER")) return "MASTER";
  return null;
}

function snapshotAgeDays(snapshot: SoloQueueBalanceSnapshot | null, now: Date) {
  const observedAt = normalizedDate(snapshot?.observedAt ?? null);
  if (!observedAt) return null;
  const ageMs = now.getTime() - observedAt.getTime();
  if (ageMs < 0) return null;
  return Math.floor(ageMs / DAY_MS);
}

function calibratedPriorWeight(inhouseSkillGames: number, equivalentGames: number) {
  return equivalentGames / (equivalentGames + inhouseSkillGames);
}

export function assessInhouseBalanceCandidate(
  input: InhouseBalanceCandidate,
  options: {
    now?: Date;
    config?: InhouseBalanceShadowConfigOverrides;
  } = {},
): InhouseBalanceAssessment {
  const now = options.now ?? new Date();
  const config = resolvedConfig(options.config);
  const leaderboardLp = finiteInteger(input.leaderboardLp, "leaderboardLp");
  const inhouseSkillRating = finiteInteger(input.inhouseSkillRating, "inhouseSkillRating");
  const inhouseSkillGames = nonNegativeInteger(input.inhouseSkillGames, "inhouseSkillGames");
  const candidate = { ...input, leaderboardLp, inhouseSkillRating, inhouseSkillGames };
  const apexTier = apexTierFromRank(candidate.soloQueue?.rank);
  const ageDays = snapshotAgeDays(candidate.soloQueue, now);
  const snapshotIsUsable = Boolean(
    candidate.soloQueue?.verified &&
    apexTier &&
    ageDays !== null &&
    ageDays <= config.maximumSnapshotAgeDays,
  );
  const reasons: string[] = ["Uses a matchmaking-only inhouse skill estimate, separate from leaderboard LP."];
  let priorAdjustment = 0;
  let priorWeight = 0;
  let priorCalibrationId: string | null = null;

  if (snapshotIsUsable && apexTier) {
    const prior = config.soloQueueSkillPriors[apexTier];
    reasons.push(`${apexTier} verified SoloQ apex flag is active (${ageDays}d old).`);
    if (prior) {
      priorWeight = calibratedPriorWeight(inhouseSkillGames, prior.equivalentGames);
      priorCalibrationId = prior.calibrationId;
      const missingToPrior = Math.max(0, prior.rating - inhouseSkillRating);
      priorAdjustment = Math.round(missingToPrior * priorWeight);
      if (priorAdjustment > 0) {
        reasons.push(
          `Calibrated SoloQ prior ${prior.calibrationId} adds ${priorAdjustment} balance-rating points ` +
          `at ${(priorWeight * 100).toFixed(1)}% weight.`,
        );
      } else {
        reasons.push("The inhouse skill estimate already meets or exceeds the calibrated SoloQ prior.");
      }
    } else {
      reasons.push("No calibrated SoloQ prior is configured; only the apex anti-stacking guard applies.");
    }
  } else if (apexTier && candidate.soloQueue?.verified) {
    reasons.push("Apex rank exists but its snapshot is missing, invalid, or too old for apex classification.");
  } else {
    reasons.push("No verified apex SoloQ prior is active.");
  }

  return {
    ...candidate,
    apexTier,
    apex: snapshotIsUsable,
    balanceRating: inhouseSkillRating + priorAdjustment,
    priorAdjustment,
    priorWeight,
    priorCalibrationId,
    snapshotAgeDays: ageDays,
    reasons,
  };
}

function team(players: InhouseBalanceAssessment[]): InhouseBalanceTeam {
  return {
    players,
    leaderboardLpTotal: players.reduce((sum, player) => sum + player.leaderboardLp, 0),
    balanceRatingTotal: players.reduce((sum, player) => sum + player.balanceRating, 0),
    apexCount: players.filter((player) => player.apex).length,
  };
}

function result(bluePlayers: InhouseBalanceAssessment[], redPlayers: InhouseBalanceAssessment[]): InhouseBalanceResult {
  const blueTeam = team(bluePlayers);
  const redTeam = team(redPlayers);
  return {
    blueTeam,
    redTeam,
    metrics: {
      leaderboardLpDelta: Math.abs(blueTeam.leaderboardLpTotal - redTeam.leaderboardLpTotal),
      balanceRatingDelta: Math.abs(blueTeam.balanceRatingTotal - redTeam.balanceRatingTotal),
      apexCountDelta: Math.abs(blueTeam.apexCount - redTeam.apexCount),
    },
  };
}

function compositionKey(players: InhouseBalanceAssessment[]) {
  return players.map((player) => player.id).sort().join("|");
}

function validateCandidates(players: InhouseBalanceCandidate[]) {
  if (players.length !== SHADOW_INHOUSE_SIZE) {
    throw new Error(`Expected ${SHADOW_INHOUSE_SIZE} players for an inhouse balance preview.`);
  }
  const ids = players.map((player) => player.id.trim());
  if (ids.some((id) => !id)) throw new Error("Every balance candidate needs a stable id.");
  if (new Set(ids).size !== players.length) throw new Error("Balance candidate ids must be unique.");
}

function combinations(size: number, pick: number) {
  const rows: number[][] = [];
  function visit(start: number, selected: number[]) {
    if (selected.length === pick) {
      rows.push(selected);
      return;
    }
    for (let index = start; index < size; index += 1) visit(index + 1, [...selected, index]);
  }
  visit(0, []);
  return rows;
}

function compareNumbers(left: number, right: number) {
  return left === right ? 0 : left < right ? -1 : 1;
}

function optimize(
  assessed: InhouseBalanceAssessment[],
  mode: "LP_ONLY" | "SHADOW",
) {
  const canonical = [...assessed].sort((left, right) => left.id.localeCompare(right.id));
  let best: InhouseBalanceResult | null = null;
  let bestKey = "";

  for (const selected of combinations(canonical.length, SHADOW_TEAM_SIZE)) {
    // A split and its complement are equivalent. Pinning the first stable id to
    // Blue evaluates each unique split once and removes KOOK input-order bias.
    if (!selected.includes(0)) continue;
    const indexes = new Set(selected);
    const candidate = result(
      canonical.filter((_, index) => indexes.has(index)),
      canonical.filter((_, index) => !indexes.has(index)),
    );
    const candidateKey = compositionKey(candidate.blueTeam.players);

    if (!best) {
      best = candidate;
      bestKey = candidateKey;
      continue;
    }

    const comparisons = mode === "LP_ONLY"
      ? [
          compareNumbers(candidate.metrics.leaderboardLpDelta, best.metrics.leaderboardLpDelta),
          candidateKey.localeCompare(bestKey),
        ]
      : [
          compareNumbers(candidate.metrics.apexCountDelta, best.metrics.apexCountDelta),
          compareNumbers(candidate.metrics.balanceRatingDelta, best.metrics.balanceRatingDelta),
          candidateKey.localeCompare(bestKey),
        ];
    const firstDifference = comparisons.find((value) => value !== 0) ?? 0;
    if (firstDifference < 0) {
      best = candidate;
      bestKey = candidateKey;
    }
  }

  if (!best) throw new Error("No five-versus-five split could be generated.");
  return best;
}

export function previewInhouseBalanceShadow(
  players: InhouseBalanceCandidate[],
  options: {
    now?: Date;
    config?: InhouseBalanceShadowConfigOverrides;
  } = {},
): InhouseBalanceShadowComparison {
  validateCandidates(players);
  const assessed = players.map((player) => assessInhouseBalanceCandidate(player, options));
  return {
    currentLpOnly: optimize(assessed, "LP_ONLY"),
    proposedShadow: optimize(assessed, "SHADOW"),
  };
}
