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
const TEST_SOLO_QUEUE_PRIORS = {
  ...DEFAULT_INHOUSE_BALANCE_SHADOW_CONFIG,
  // Test-only calibration proves prior blending. It is not a product default.
  soloQueueSkillPriors: {
    MASTER: { rating: 1500, equivalentGames: 20, calibrationId: "fixture-v1" },
  },
};

function player(
  id: string,
  overrides: Partial<InhouseBalanceCandidate> = {},
): InhouseBalanceCandidate {
  return {
    id,
    displayName: id,
    leaderboardLp: 1200,
    inhouseSkillRating: 1200,
    inhouseSkillGames: 40,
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

test("default apex handling is an anti-stacking flag without an invented skill conversion", () => {
  const assessed = assessInhouseBalanceCandidate(player("flag-only", {
    leaderboardLp: 1171,
    inhouseSkillRating: 1171,
    inhouseSkillGames: 16,
    soloQueue: { rank: "Master I", observedAt: "2026-11-25T12:00:00.000Z", verified: true },
  }), { now: NOW });

  assert.equal(assessed.apex, true);
  assert.equal(assessed.balanceRating, 1171);
  assert.equal(assessed.priorAdjustment, 0);
  assert.equal(assessed.priorWeight, 0);
  assert.equal(assessed.priorCalibrationId, null);
  assert.match(assessed.reasons.join(" "), /anti-stacking guard/);
});

test("a calibrated low-sample SoloQ prior raises balance rating without changing leaderboard LP", () => {
  const assessed = assessInhouseBalanceCandidate(player("apex", {
    leaderboardLp: 1171,
    inhouseSkillRating: 1100,
    inhouseSkillGames: 10,
    soloQueue: { rank: "Master I", observedAt: "2026-11-25T12:00:00.000Z", verified: true },
  }), { now: NOW, config: TEST_SOLO_QUEUE_PRIORS });

  assert.equal(assessed.leaderboardLp, 1171);
  assert.equal(assessed.balanceRating, 1367);
  assert.equal(assessed.priorAdjustment, 267);
  assert.equal(assessed.priorWeight, 2 / 3);
  assert.equal(assessed.priorCalibrationId, "fixture-v1");
  assert.equal(assessed.apex, true);
});

test("stale or unverified rank never activates the apex prior", () => {
  const stale = assessInhouseBalanceCandidate(player("stale", {
    inhouseSkillRating: 1100,
    inhouseSkillGames: 8,
    soloQueue: { rank: "Master I", observedAt: "2026-09-01T00:00:00.000Z", verified: true },
  }), { now: NOW, config: TEST_SOLO_QUEUE_PRIORS });
  const unverified = assessInhouseBalanceCandidate(player("unverified", {
    inhouseSkillRating: 1100,
    inhouseSkillGames: 8,
    soloQueue: { rank: "Challenger", observedAt: "2026-12-01T00:00:00.000Z", verified: false },
  }), { now: NOW, config: TEST_SOLO_QUEUE_PRIORS });

  assert.equal(stale.balanceRating, 1100);
  assert.equal(stale.apex, false);
  assert.equal(unverified.balanceRating, 1100);
  assert.equal(unverified.apex, false);
});

test("future-dated rank evidence fails closed", () => {
  const assessed = assessInhouseBalanceCandidate(player("future", {
    inhouseSkillRating: 1500,
    inhouseSkillGames: 45,
    soloQueue: { rank: "Challenger", observedAt: "2026-12-06T00:00:00.000Z", verified: true },
  }), { now: NOW, config: TEST_SOLO_QUEUE_PRIORS });

  assert.equal(assessed.apex, false);
  assert.equal(assessed.priorAdjustment, 0);
  assert.equal(assessed.snapshotAgeDays, null);
});

test("calibrated SoloQ influence fades smoothly as inhouse evidence grows", () => {
  const base = {
    inhouseSkillRating: 1100,
    soloQueue: { rank: "Master I", observedAt: "2026-12-01T00:00:00.000Z", verified: true },
  } as const;
  const fresh = assessInhouseBalanceCandidate(player("fresh", { ...base, inhouseSkillGames: 0 }), { now: NOW, config: TEST_SOLO_QUEUE_PRIORS });
  const growing = assessInhouseBalanceCandidate(player("growing", { ...base, inhouseSkillGames: 20 }), { now: NOW, config: TEST_SOLO_QUEUE_PRIORS });
  const established = assessInhouseBalanceCandidate(player("established", { ...base, inhouseSkillGames: 60 }), { now: NOW, config: TEST_SOLO_QUEUE_PRIORS });

  assert.equal(fresh.balanceRating, 1500);
  assert.equal(growing.balanceRating, 1300);
  assert.equal(established.balanceRating, 1200);
  assert.ok(fresh.priorWeight > growing.priorWeight);
  assert.ok(growing.priorWeight > established.priorWeight);
});

test("a calibrated SoloQ prior never lowers stronger inhouse evidence", () => {
  const assessed = assessInhouseBalanceCandidate(player("stronger-inhouse", {
    inhouseSkillRating: 1600,
    inhouseSkillGames: 5,
    soloQueue: { rank: "Master I", observedAt: "2026-12-01T00:00:00.000Z", verified: true },
  }), { now: NOW, config: TEST_SOLO_QUEUE_PRIORS });

  assert.equal(assessed.balanceRating, 1600);
  assert.equal(assessed.priorAdjustment, 0);
});

test("shadow optimizer separates apex players before minimizing rating delta", () => {
  const players = Array.from({ length: 10 }, (_, index) => player(`player-${index}`));
  players[0] = player("apex-a", {
    leaderboardLp: 1050,
    inhouseSkillRating: 1050,
    inhouseSkillGames: 12,
    soloQueue: { rank: "Master I", observedAt: "2026-12-01T00:00:00.000Z", verified: true },
  });
  players[1] = player("apex-b", {
    leaderboardLp: 1060,
    inhouseSkillRating: 1060,
    inhouseSkillGames: 15,
    soloQueue: { rank: "Master I", observedAt: "2026-12-01T00:00:00.000Z", verified: true },
  });

  const preview = previewInhouseBalanceShadow(players, { now: NOW });
  assert.equal(preview.proposedShadow.blueTeam.apexCount, 1);
  assert.equal(preview.proposedShadow.redTeam.apexCount, 1);
  assert.equal(preview.proposedShadow.metrics.apexCountDelta, 0);
  assert.equal(preview.currentLpOnly.blueTeam.apexCount + preview.currentLpOnly.redTeam.apexCount, 2);
});

test("a calibrated prior changes the split for one underestimated apex player", () => {
  const players = [
    player("a-apex", {
      leaderboardLp: 1000,
      inhouseSkillRating: 1000,
      inhouseSkillGames: 0,
      soloQueue: { rank: "Master I", observedAt: "2026-12-01T00:00:00.000Z", verified: true },
    }),
    player("b-strong", { leaderboardLp: 1600, inhouseSkillRating: 1600 }),
    ...Array.from({ length: 8 }, (_, index) => player(`c-regular-${index}`, {
      leaderboardLp: 1000,
      inhouseSkillRating: 1000,
    })),
  ];

  const preview = previewInhouseBalanceShadow(players, { now: NOW, config: TEST_SOLO_QUEUE_PRIORS });
  const sideFor = (result: typeof preview.currentLpOnly, id: string) =>
    result.blueTeam.players.some((entry) => entry.id === id) ? "BLUE" : "RED";

  assert.equal(sideFor(preview.currentLpOnly, "a-apex"), sideFor(preview.currentLpOnly, "b-strong"));
  assert.notEqual(sideFor(preview.proposedShadow, "a-apex"), sideFor(preview.proposedShadow, "b-strong"));
  assert.equal(preview.proposedShadow.metrics.balanceRatingDelta, 100);
  assert.ok(preview.proposedShadow.metrics.balanceRatingDelta < preview.currentLpOnly.metrics.leaderboardLpDelta);
});

test("shadow preview is stable when KOOK input order changes", () => {
  const players = Array.from({ length: 10 }, (_, index) => player(`stable-${index}`, {
    leaderboardLp: 900 + index * 50,
    inhouseSkillRating: 900 + index * 50,
    inhouseSkillGames: 10 + index,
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
        soloQueueSkillPriors: {
          MASTER: { rating: 1500, equivalentGames: 0, calibrationId: "fixture-v1" },
        },
      },
    }),
    /equivalentGames must be positive/,
  );
});
