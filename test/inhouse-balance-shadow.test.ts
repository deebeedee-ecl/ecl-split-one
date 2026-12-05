import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_INHOUSE_BALANCE_SHADOW_CONFIG,
  apexTierFromRank,
  assessInhouseBalanceCandidate,
  previewInhouseBalanceShadow,
  type InhouseBalanceCandidate,
} from "../lib/inhouse-balance-shadow";

const NOW = new Date("2026-12-05T12:00:00.000Z");
const TEST_APEX_ANCHORS = {
  ...DEFAULT_INHOUSE_BALANCE_SHADOW_CONFIG,
  // Test-only values prove configurable uplift behavior. They are not product defaults.
  apexRatingAnchors: { MASTER: 1337 },
};

function player(
  id: string,
  overrides: Partial<InhouseBalanceCandidate> = {},
): InhouseBalanceCandidate {
  return {
    id,
    displayName: id,
    leaderboardLp: 1200,
    earnedInhouseRating: 1200,
    seasonGames: 40,
    soloQueue: null,
    ...overrides,
  };
}

test("rank parsing recognizes apex tiers without treating lower ranks as apex", () => {
  assert.equal(apexTierFromRank("Master Ⅰ"), "MASTER");
  assert.equal(apexTierFromRank("Grandmaster 620 LP"), "GRANDMASTER");
  assert.equal(apexTierFromRank("CHALLENGER"), "CHALLENGER");
  assert.equal(apexTierFromRank("Diamond I"), null);
  assert.equal(apexTierFromRank(null), null);
});

test("default apex handling is flag-only and never invents a numeric rating conversion", () => {
  const assessed = assessInhouseBalanceCandidate(player("flag-only", {
    leaderboardLp: 1171,
    earnedInhouseRating: 1171,
    seasonGames: 16,
    soloQueue: { rank: "Master I", observedAt: "2026-11-25T12:00:00.000Z", verified: true },
  }), { now: NOW });

  assert.equal(assessed.apex, true);
  assert.equal(assessed.balanceRating, 1171);
  assert.equal(assessed.priorAdjustment, 0);
  assert.match(assessed.reasons.join(" "), /flag-only/);
});

test("configured low-sample Master anchor raises balance rating without changing leaderboard LP", () => {
  const assessed = assessInhouseBalanceCandidate(player("apex", {
    leaderboardLp: 1171,
    earnedInhouseRating: 1171,
    seasonGames: 16,
    soloQueue: { rank: "Master I", observedAt: "2026-11-25T12:00:00.000Z", verified: true },
  }), { now: NOW, config: TEST_APEX_ANCHORS });

  assert.equal(assessed.leaderboardLp, 1171);
  assert.equal(assessed.balanceRating, 1337);
  assert.equal(assessed.priorAdjustment, 166);
  assert.equal(assessed.apex, true);
  assert.equal(assessed.confidence, "MEDIUM");
});

test("stale or unverified rank never activates the apex prior", () => {
  const stale = assessInhouseBalanceCandidate(player("stale", {
    earnedInhouseRating: 1100,
    seasonGames: 8,
    soloQueue: { rank: "Master I", observedAt: "2026-09-01T00:00:00.000Z", verified: true },
  }), { now: NOW, config: TEST_APEX_ANCHORS });
  const unverified = assessInhouseBalanceCandidate(player("unverified", {
    earnedInhouseRating: 1100,
    seasonGames: 8,
    soloQueue: { rank: "Challenger", observedAt: "2026-12-01T00:00:00.000Z", verified: false },
  }), { now: NOW, config: TEST_APEX_ANCHORS });

  assert.equal(stale.balanceRating, 1100);
  assert.equal(stale.apex, false);
  assert.equal(unverified.balanceRating, 1100);
  assert.equal(unverified.apex, false);
});

test("future-dated rank evidence fails closed while a large inhouse sample stays high confidence", () => {
  const assessed = assessInhouseBalanceCandidate(player("future", {
    earnedInhouseRating: 1500,
    seasonGames: 45,
    soloQueue: { rank: "Challenger", observedAt: "2026-12-06T00:00:00.000Z", verified: true },
  }), { now: NOW, config: TEST_APEX_ANCHORS });

  assert.equal(assessed.apex, false);
  assert.equal(assessed.priorAdjustment, 0);
  assert.equal(assessed.snapshotAgeDays, null);
  assert.equal(assessed.confidence, "HIGH");
});

test("configured apex anchor fades only after a substantial inhouse sample", () => {
  const base = {
    earnedInhouseRating: 1200,
    soloQueue: { rank: "Master I", observedAt: "2026-12-01T00:00:00.000Z", verified: true },
  } as const;
  const full = assessInhouseBalanceCandidate(player("full", { ...base, seasonGames: 30 }), { now: NOW, config: TEST_APEX_ANCHORS });
  const fading = assessInhouseBalanceCandidate(player("fading", { ...base, seasonGames: 45 }), { now: NOW, config: TEST_APEX_ANCHORS });
  const earnedOnly = assessInhouseBalanceCandidate(player("earned", { ...base, seasonGames: 60 }), { now: NOW, config: TEST_APEX_ANCHORS });

  assert.equal(full.balanceRating, 1337);
  assert.equal(fading.balanceRating, 1269);
  assert.equal(earnedOnly.balanceRating, 1200);
});

test("shadow optimizer separates apex players before minimizing rating delta", () => {
  const players = Array.from({ length: 10 }, (_, index) => player(`player-${index}`));
  players[0] = player("apex-a", {
    leaderboardLp: 1050,
    earnedInhouseRating: 1050,
    seasonGames: 12,
    soloQueue: { rank: "Master I", observedAt: "2026-12-01T00:00:00.000Z", verified: true },
  });
  players[1] = player("apex-b", {
    leaderboardLp: 1060,
    earnedInhouseRating: 1060,
    seasonGames: 15,
    soloQueue: { rank: "Master I", observedAt: "2026-12-01T00:00:00.000Z", verified: true },
  });

  const preview = previewInhouseBalanceShadow(players, { now: NOW });
  assert.equal(preview.proposedShadow.blueTeam.apexCount, 1);
  assert.equal(preview.proposedShadow.redTeam.apexCount, 1);
  assert.equal(preview.proposedShadow.metrics.apexCountDelta, 0);
  assert.equal(preview.currentLpOnly.blueTeam.apexCount + preview.currentLpOnly.redTeam.apexCount, 2);
});

test("shadow preview is stable when KOOK input order changes", () => {
  const players = Array.from({ length: 10 }, (_, index) => player(`stable-${index}`, {
    leaderboardLp: 900 + index * 50,
    earnedInhouseRating: 900 + index * 50,
    seasonGames: 10 + index,
  }));
  const forward = previewInhouseBalanceShadow(players, { now: NOW });
  const reverse = previewInhouseBalanceShadow([...players].reverse(), { now: NOW });
  const ids = (value: typeof forward.proposedShadow.blueTeam) => value.players.map((entry) => entry.id).sort();

  assert.deepEqual(ids(forward.currentLpOnly.blueTeam), ids(reverse.currentLpOnly.blueTeam));
  assert.deepEqual(ids(forward.proposedShadow.blueTeam), ids(reverse.proposedShadow.blueTeam));
});

test("shadow preview fails closed on ambiguous or incomplete rosters", () => {
  assert.throws(
    () => previewInhouseBalanceShadow(Array.from({ length: 9 }, (_, index) => player(`short-${index}`))),
    /Expected 10 players/,
  );
  assert.throws(
    () => previewInhouseBalanceShadow(Array.from({ length: 10 }, () => player("duplicate"))),
    /ids must be unique/,
  );
});

test("invalid provisional configuration fails closed", () => {
  assert.throws(
    () => assessInhouseBalanceCandidate(player("config"), {
      now: NOW,
      config: {
        apexRatingAnchors: { MASTER: 1337 },
        maximumSnapshotAgeDays: 30,
        fullPriorThroughGames: 60,
        priorFadesOutAtGames: 30,
        mediumConfidenceGames: 10,
        highConfidenceGames: 30,
      },
    }),
    /priorFadesOutAtGames must be greater/,
  );
});
