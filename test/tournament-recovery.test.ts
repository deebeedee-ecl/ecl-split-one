import assert from "node:assert/strict";
import test from "node:test";
import type { PrismaClient } from "@prisma/client";
import { parseReport } from "../lib/tournaments/match-policy";
import { normalizedReport, type TournamentRecoveryApproval } from "../lib/tournaments/matches";
import { parseTournamentRecovery, preflightTournamentRecovery } from "../lib/tournaments/recovery";

function report() {
  return {
    fixtureId: "event:SF01",
    gameNumber: 1,
    platform: "HN1",
    leagueGameId: null,
    providerId: "opaque-provider-id",
    source: "JSON",
    payload: {
      winnerTeamId: "event:home",
      durationSeconds: 1800,
      playedAt: "2026-11-15T20:51:40+08:00",
      note: "Owner-approved recovery.",
      players: Array.from({ length: 10 }, (_, index) => ({
        profileId: `profile-${index}`,
        teamId: index < 5 ? "event:home" : "event:away",
        kills: 1,
        deaths: 1,
        assists: 1,
        mvp: false,
      })),
    },
  };
}

function approval(): TournamentRecoveryApproval {
  return {
    fixtureCode: "SF01",
    reason: "The owner confirmed that the actual semifinal lineup was intentional.",
    allowCrossTeamProfileIds: ["profile-4"],
    allowRepeatAppearanceProfileIds: [],
    allowIdentityDriftProfileIds: [],
    allowMissingProviderKeyProfileIds: [],
    allowExistingRankedCollision: false,
  };
}

test("recovery approval parsing is bounded, sorted and fixture-scoped", () => {
  const parsed = parseTournamentRecovery({
    report: report(),
    approval: {
      ...approval(),
      fixtureCode: "sf01",
      allowCrossTeamProfileIds: ["profile-4", "profile-2"],
      allowMissingProviderKeyProfileIds: ["profile-9"],
      allowExistingRankedCollision: true,
    },
  });
  assert.equal(parsed.approval.fixtureCode, "SF01");
  assert.deepEqual(parsed.approval.allowCrossTeamProfileIds, ["profile-2", "profile-4"]);
  assert.deepEqual(parsed.approval.allowMissingProviderKeyProfileIds, ["profile-9"]);
  assert.equal(parsed.approval.allowExistingRankedCollision, true);
  assert.throws(() => parseTournamentRecovery({
    report: report(),
    approval: { ...approval(), allowCrossTeamProfileIds: ["profile-4", "profile-4"] },
  }), /duplicate profile ID/);
});

test("recovery collision exceptions default closed", () => {
  const parsed = parseTournamentRecovery({
    report: report(),
    approval: {
      fixtureCode: "SF01",
      reason: "Exact recovery without collision exceptions.",
      allowCrossTeamProfileIds: [],
      allowRepeatAppearanceProfileIds: [],
      allowIdentityDriftProfileIds: [],
    },
  });
  assert.deepEqual(parsed.approval.allowMissingProviderKeyProfileIds, []);
  assert.equal(parsed.approval.allowExistingRankedCollision, false);
});

test("normal report validation rejects cross-team players unless the recovery approval names that stable profile", async () => {
  const registrations = Array.from({ length: 10 }, (_, index) => ({
    profileId: `profile-${index}`,
    pool: "MAIN",
    displayNameSnapshot: `Player ${index}`,
    riotNameSnapshot: `Player${index}`,
    riotTagSnapshot: String(index).padStart(5, "0"),
    profile: { riotName: `Player${index}`, riotTag: String(index).padStart(5, "0"), chinaServerId: 1 },
    memberships: [{ teamId: index === 4 ? "event:other" : index < 5 ? "event:home" : "event:away" }],
  }));
  const fakeDb = {
    tournamentFixture: { findFirst: async () => ({ id: "event:SF01", tournamentId: "event", bestOf: 3, homeTeamId: "event:home", awayTeamId: "event:away" }) },
    tournamentRegistration: { findMany: async () => registrations },
  } as unknown as PrismaClient;

  const ordinary = parseReport(report());
  await assert.rejects(() => normalizedReport(fakeDb, "event", ordinary), /player from another team/);

  const recovered = parseReport(report());
  await normalizedReport(fakeDb, "event", recovered, approval());
  assert.equal(recovered.payload.players[4].profileId, "profile-4");
  assert.equal(recovered.payload.players[4].substitute, true);
  assert.equal(recovered.payload.players[4].riotId, "Player4#00004");
});

function preflightDatabase({ collision = false, missingProviderProfileId }: { collision?: boolean; missingProviderProfileId?: string } = {}) {
  const registrations = Array.from({ length: 10 }, (_, index) => ({
    id: `registration-${index}`,
    profileId: `profile-${index}`,
    pool: "MAIN",
    displayNameSnapshot: `Player ${index}`,
    riotNameSnapshot: `Player${index}`,
    riotTagSnapshot: String(index).padStart(5, "0"),
    chinaServerIdSnapshot: 1,
    gameIdentityKey: missingProviderProfileId === `profile-${index}` ? "" : `1:open-${index}`,
    profile: {
      riotName: `Player${index}`,
      riotTag: String(index).padStart(5, "0"),
      chinaServerId: 1,
      openId: missingProviderProfileId === `profile-${index}` ? null : `open-${index}`,
    },
    memberships: [{ teamId: index < 5 ? "event:home" : "event:away" }],
  }));
  const fixture = {
    id: "event:SF01",
    tournamentId: "event",
    code: "SF01",
    revision: 0,
    bestOf: 3,
    homeTeamId: "event:home",
    awayTeamId: "event:away",
    homeTeam: { name: "Home" },
    awayTeam: { name: "Away" },
  };
  return {
    tournament: { findUnique: async () => ({ id: "event" }) },
    tournamentFixture: { findFirst: async () => fixture },
    tournamentRegistration: { findMany: async () => registrations },
    tournamentReport: { findMany: async () => [] },
    tournamentFloaterAppearance: { findMany: async () => [] },
    inhouseReportJob: { findFirst: async () => collision ? { id: "ranked-job" } : null },
    matchGame: { findFirst: async () => collision ? { id: "ranked-game" } : null },
    inhouseSession: { findFirst: async () => collision ? { id: "ranked-session" } : null },
  } as unknown as PrismaClient;
}

function exactRecovery(overrides: Partial<TournamentRecoveryApproval> = {}) {
  return {
    report: report(),
    approval: {
      fixtureCode: "SF01",
      reason: "Owner-approved exact tournament recovery.",
      allowCrossTeamProfileIds: [],
      allowRepeatAppearanceProfileIds: [],
      allowIdentityDriftProfileIds: [],
      allowMissingProviderKeyProfileIds: [],
      allowExistingRankedCollision: false,
      ...overrides,
    },
  };
}

test("ranked collision exception is exact, visible and preserves tournament-only invariants", async () => {
  const plan = await preflightTournamentRecovery(
    preflightDatabase({ collision: true }),
    { admin: true },
    exactRecovery({ allowExistingRankedCollision: true }),
  );
  assert.equal(plan.clean, true);
  assert.equal(plan.invariants.rankedLp, false);
  assert.equal(plan.invariants.inhouseWrite, false);
  assert.equal(plan.invariants.existingRankedRowsPreserved, true);
  assert.match(plan.warnings.join(" "), /preserving the existing ranked\/inhouse rows unchanged/);

  const unused = await preflightTournamentRecovery(
    preflightDatabase(),
    { admin: true },
    exactRecovery({ allowExistingRankedCollision: true }),
  );
  assert.equal(unused.clean, false);
  assert.match(unused.blockers.join(" "), /broader than the current database state/);
});

test("missing provider key exception is stable-profile scoped and does not rewrite identity", async () => {
  const profileId = "profile-3";
  const plan = await preflightTournamentRecovery(
    preflightDatabase({ missingProviderProfileId: profileId }),
    { admin: true },
    exactRecovery({ allowMissingProviderKeyProfileIds: [profileId] }),
  );
  assert.equal(plan.clean, true);
  assert.equal(plan.invariants.durableRiotIdentityWrite, false);
  assert.match(plan.warnings.join(" "), /without changing the profile's missing provider key/);
});
