export const SHADOW_TEAM_SIZE = 5;
export const SHADOW_INHOUSE_SIZE = SHADOW_TEAM_SIZE * 2;

export type BalanceConfidence = "LOW" | "MEDIUM" | "HIGH";
export type ApexTier = "MASTER" | "GRANDMASTER" | "CHALLENGER";

export type SoloQueueBalanceSnapshot = {
  rank: string | null;
  observedAt: Date | string | null;
  verified: boolean;
};

export type InhouseBalanceCandidate = {
  id: string;
  displayName: string;
  leaderboardLp: number;
  /** Current-season rating before leaderboard inactivity display decay. */
  earnedInhouseRating: number;
  seasonGames: number;
  soloQueue: SoloQueueBalanceSnapshot | null;
};

export type InhouseBalanceShadowConfig = {
  apexRatingAnchors: Partial<Record<ApexTier, number>>;
  maximumSnapshotAgeDays: number;
  fullPriorThroughGames: number;
  priorFadesOutAtGames: number;
  mediumConfidenceGames: number;
  highConfidenceGames: number;
};

export const DEFAULT_INHOUSE_BALANCE_SHADOW_CONFIG: InhouseBalanceShadowConfig = {
  // Rank-to-rating anchors stay empty until historical evidence calibrates them.
  // The default shadow model therefore flags and distributes apex players
  // without claiming a numeric skill conversion.
  apexRatingAnchors: {},
  maximumSnapshotAgeDays: 30,
  fullPriorThroughGames: 30,
  priorFadesOutAtGames: 60,
  mediumConfidenceGames: 10,
  highConfidenceGames: 30,
};

export type InhouseBalanceShadowConfigOverrides = Partial<
  Omit<InhouseBalanceShadowConfig, "apexRatingAnchors">
> & {
  apexRatingAnchors?: Partial<Record<ApexTier, number>>;
};

export type InhouseBalanceAssessment = InhouseBalanceCandidate & {
  apexTier: ApexTier | null;
  apex: boolean;
  balanceRating: number;
  confidence: BalanceConfidence;
  priorAdjustment: number;
  snapshotAgeDays: number | null;
  reasons: string[];
};

export type InhouseBalanceTeam = {
  players: InhouseBalanceAssessment[];
  leaderboardLpTotal: number;
  balanceRatingTotal: number;
  apexCount: number;
  uncertaintyPoints: number;
};

export type InhouseBalanceResult = {
  blueTeam: InhouseBalanceTeam;
  redTeam: InhouseBalanceTeam;
  metrics: {
    leaderboardLpDelta: number;
    balanceRatingDelta: number;
    apexCountDelta: number;
    uncertaintyDelta: number;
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
  nonNegativeInteger(config.fullPriorThroughGames, "fullPriorThroughGames");
  nonNegativeInteger(config.priorFadesOutAtGames, "priorFadesOutAtGames");
  nonNegativeInteger(config.mediumConfidenceGames, "mediumConfidenceGames");
  nonNegativeInteger(config.highConfidenceGames, "highConfidenceGames");
  for (const [tier, anchor] of Object.entries(config.apexRatingAnchors)) {
    nonNegativeInteger(anchor, `${tier} apex rating anchor`);
  }
  if (config.priorFadesOutAtGames <= config.fullPriorThroughGames) {
    throw new Error("priorFadesOutAtGames must be greater than fullPriorThroughGames.");
  }
  if (config.highConfidenceGames < config.mediumConfidenceGames) {
    throw new Error("highConfidenceGames must be at least mediumConfidenceGames.");
  }
}

function resolvedConfig(overrides: InhouseBalanceShadowConfigOverrides | undefined) {
  const config: InhouseBalanceShadowConfig = {
    ...DEFAULT_INHOUSE_BALANCE_SHADOW_CONFIG,
    ...overrides,
    apexRatingAnchors: {
      ...DEFAULT_INHOUSE_BALANCE_SHADOW_CONFIG.apexRatingAnchors,
      ...overrides?.apexRatingAnchors,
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

function priorWeight(
  seasonGames: number,
  config: InhouseBalanceShadowConfig,
) {
  if (seasonGames <= config.fullPriorThroughGames) return 1;
  if (seasonGames >= config.priorFadesOutAtGames) return 0;
  const fadeWindow = config.priorFadesOutAtGames - config.fullPriorThroughGames;
  return (config.priorFadesOutAtGames - seasonGames) / fadeWindow;
}

function confidenceFor(candidate: InhouseBalanceCandidate, config: InhouseBalanceShadowConfig) {
  if (candidate.seasonGames < config.mediumConfidenceGames) return "LOW" as const;
  if (candidate.seasonGames < config.highConfidenceGames) return "MEDIUM" as const;
  return "HIGH" as const;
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
  const earnedInhouseRating = finiteInteger(input.earnedInhouseRating, "earnedInhouseRating");
  const seasonGames = nonNegativeInteger(input.seasonGames, "seasonGames");
  const candidate = { ...input, leaderboardLp, earnedInhouseRating, seasonGames };
  const apexTier = apexTierFromRank(candidate.soloQueue?.rank);
  const ageDays = snapshotAgeDays(candidate.soloQueue, now);
  const snapshotIsUsable = Boolean(
    candidate.soloQueue?.verified &&
    apexTier &&
    ageDays !== null &&
    ageDays <= config.maximumSnapshotAgeDays,
  );
  const reasons: string[] = ["Uses current-season earned rating without leaderboard inactivity decay."];
  let priorAdjustment = 0;

  if (snapshotIsUsable && apexTier) {
    const anchor = config.apexRatingAnchors[apexTier];
    reasons.push(`${apexTier} verified SoloQ apex flag is active (${ageDays}d old).`);
    if (anchor !== undefined) {
      const missingToAnchor = Math.max(0, anchor - earnedInhouseRating);
      priorAdjustment = Math.round(missingToAnchor * priorWeight(seasonGames, config));
      if (priorAdjustment > 0) {
        reasons.push(`Configured apex anchor adds ${priorAdjustment} balance-rating points.`);
      } else {
        reasons.push("Earned inhouse rating already meets the configured apex anchor.");
      }
    } else {
      reasons.push("No numeric apex anchor is configured; apex distribution is flag-only.");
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
    balanceRating: earnedInhouseRating + priorAdjustment,
    confidence: confidenceFor(candidate, config),
    priorAdjustment,
    snapshotAgeDays: ageDays,
    reasons,
  };
}

function uncertaintyPoints(confidence: BalanceConfidence) {
  if (confidence === "LOW") return 2;
  if (confidence === "MEDIUM") return 1;
  return 0;
}

function team(players: InhouseBalanceAssessment[]): InhouseBalanceTeam {
  return {
    players,
    leaderboardLpTotal: players.reduce((sum, player) => sum + player.leaderboardLp, 0),
    balanceRatingTotal: players.reduce((sum, player) => sum + player.balanceRating, 0),
    apexCount: players.filter((player) => player.apex).length,
    uncertaintyPoints: players.reduce((sum, player) => sum + uncertaintyPoints(player.confidence), 0),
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
      uncertaintyDelta: Math.abs(blueTeam.uncertaintyPoints - redTeam.uncertaintyPoints),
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
          compareNumbers(candidate.metrics.uncertaintyDelta, best.metrics.uncertaintyDelta),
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
