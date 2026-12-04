import assert from "node:assert/strict";
import test from "node:test";
import type { PrismaClient } from "@prisma/client";
import { parseReport } from "../lib/tournaments/match-policy";
import { normalizedReport, type TournamentRecoveryApproval } from "../lib/tournaments/matches";
import { parseTournamentRecovery, preflightTournamentRecovery } from "../lib/tournaments/recovery";
import {
  parseTournamentRecoveryCliArgs,
  PRODUCTION_CONFIRMATION,
} from "../scripts/tournament-recovery";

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
    allowScreenshotOnlyAwardCorrection: false,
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
      allowScreenshotOnlyAwardCorrection: true,
    },
  });
  assert.equal(parsed.approval.fixtureCode, "SF01");
  assert.deepEqual(parsed.approval.allowCrossTeamProfileIds, ["profile-2", "profile-4"]);
  assert.deepEqual(parsed.approval.allowMissingProviderKeyProfileIds, ["profile-9"]);
  assert.equal(parsed.approval.allowExistingRankedCollision, true);
  assert.equal(parsed.approval.allowScreenshotOnlyAwardCorrection, true);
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
  assert.equal(parsed.approval.allowScreenshotOnlyAwardCorrection, false);
});

test("ordinary reports still require an external game identity", () => {
  const missingIdentity = { ...report(), leagueGameId: null, providerId: null };
  assert.throws(() => parseReport(missingIdentity), /exact League Game ID or verified Lzyumi provider ID/);
  assert.doesNotThrow(() => parseReport(missingIdentity, { allowMissingExternalGameIdentity: true }));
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

function preflightDatabase({
  collision = false,
  missingProviderProfileId,
  approvedReports = [],
}: {
  collision?: boolean;
  missingProviderProfileId?: string;
  approvedReports?: Array<Record<string, unknown>>;
} = {}) {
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
    tournamentReport: {
      findMany: async (args: { where?: Record<string, unknown> }) => {
        const where = args?.where ?? {};
        if (where.fixtureId && where.status === "APPROVED") {
          return approvedReports.filter((candidate) => candidate.status === "APPROVED");
        }
        if (where.OR || (where.tournamentId && !where.status)) return approvedReports;
        return [];
      },
    },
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
      allowScreenshotOnlyAwardCorrection: false,
      ...overrides,
    },
  };
}

function storedPayload() {
  const payload = structuredClone(parseReport(report()).payload);
  payload.players.forEach((player, index) => {
    player.name = `Player ${index}`;
    player.riotId = `Player${index}#${String(index).padStart(5, "0")}`;
    player.substitute = false;
  });
  return payload;
}

function screenshotAwardCorrection({ mutate = false, evidence = true }: { mutate?: boolean; evidence?: boolean } = {}) {
  const currentPayload = storedPayload();
  const current = {
    id: "approved-screenshot-current",
    fixtureId: "event:SF01",
    gameNumber: 1,
    status: "APPROVED",
    platform: "HN1",
    source: "JSON",
    leagueGameId: null,
    payload: currentPayload,
    raw: evidence ? { previousScreenshotDraft: { attachment: { name: "score.png" } } } : {},
    evidence: null,
    reviewedAt: new Date("2026-11-15T13:00:00Z"),
  };
  const proposedPlayers = report().payload.players.map((player, index) => ({
    ...player,
    svp: index === 7,
    ...(mutate && index === 0 ? { kills: 2 } : {}),
  }));
  return {
    current,
    recovery: {
      report: {
        ...report(),
        leagueGameId: null,
        providerId: null,
        replacesId: current.id,
        payload: { ...report().payload, players: proposedPlayers },
      },
      approval: {
        ...approval(),
        allowCrossTeamProfileIds: [],
        allowScreenshotOnlyAwardCorrection: true,
        reason: "Owner supplied the retained scoreboard screenshot for an SVP-only correction.",
      },
    },
  };
}

test("screenshot-only recovery permits exactly one losing-side SVP on an otherwise identical approved result", async () => {
  const { current, recovery } = screenshotAwardCorrection();
  const plan = await preflightTournamentRecovery(
    preflightDatabase({ approvedReports: [current] }),
    { admin: true },
    recovery,
  );
  assert.equal(plan.clean, true);
  assert.equal(plan.invariants.screenshotOnlyAwardCorrection, true);
  assert.equal(plan.invariants.rankedLp, false);
  assert.equal(plan.invariants.inhouseWrite, false);
  assert.match(plan.warnings.join(" "), /SVP-only correction from retained screenshot evidence/);
});

test("screenshot-only recovery rejects any non-SVP payload change or missing retained screenshot", async () => {
  const mutated = screenshotAwardCorrection({ mutate: true });
  const changedPlan = await preflightTournamentRecovery(
    preflightDatabase({ approvedReports: [mutated.current] }),
    { admin: true },
    mutated.recovery,
  );
  assert.equal(changedPlan.clean, false);
  assert.match(changedPlan.blockers.join(" "), /may change only the SVP flag/);

  const missingEvidence = screenshotAwardCorrection({ evidence: false });
  const evidencePlan = await preflightTournamentRecovery(
    preflightDatabase({ approvedReports: [missingEvidence.current] }),
    { admin: true },
    missingEvidence.recovery,
  );
  assert.equal(evidencePlan.clean, false);
  assert.match(evidencePlan.blockers.join(" "), /no retained screenshot evidence/);
});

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

test("recovery preflight permits only the exact current approved report as a correction", async () => {
  const current = {
    id: "approved-current",
    fixtureId: "event:SF01",
    gameNumber: 1,
    status: "APPROVED",
    leagueGameId: null,
    payload: report().payload,
    reviewedAt: new Date("2026-11-15T13:00:00Z"),
  };
  const correction = { ...exactRecovery(), report: { ...report(), replacesId: current.id } };
  const plan = await preflightTournamentRecovery(
    preflightDatabase({ approvedReports: [current] }),
    { admin: true },
    correction,
  );
  assert.equal(plan.clean, true);
  assert.equal(plan.duplicateChecks.tournament, true);

  const stale = structuredClone(correction);
  stale.report.replacesId = "approved-stale";
  const blocked = await preflightTournamentRecovery(
    preflightDatabase({ approvedReports: [current] }),
    { admin: true },
    stale,
  );
  assert.equal(blocked.clean, false);
  assert.match(blocked.blockers.join(" "), /no longer the current approved fixture game/);
});

test("recovery preflight preserves historical reports without treating them as active collisions", async () => {
  const current = {
    id: "approved-current",
    fixtureId: "event:SF01",
    gameNumber: 1,
    status: "APPROVED",
    leagueGameId: null,
    payload: report().payload,
    reviewedAt: new Date("2026-11-15T13:00:00Z"),
  };
  const historical = ["REPLACED", "REJECTED"].map((status) => ({
    ...current,
    id: `historical-${status.toLowerCase()}`,
    status,
  }));
  const correction = { ...exactRecovery(), report: { ...report(), replacesId: current.id } };
  const plan = await preflightTournamentRecovery(
    preflightDatabase({ approvedReports: [current, ...historical] }),
    { admin: true },
    correction,
  );
  assert.equal(plan.clean, true);
  assert.equal(plan.duplicateChecks.tournament, true);

  const pending = { ...current, id: "pending-duplicate", status: "PENDING" };
  const blocked = await preflightTournamentRecovery(
    preflightDatabase({ approvedReports: [current, ...historical, pending] }),
    { admin: true },
    correction,
  );
  assert.equal(blocked.clean, false);
  assert.match(blocked.blockers.join(" "), /external game identity already exists/);
});

test("tournament recovery CLI requires an explicit production fingerprint and confirmation", () => {
  assert.deepEqual(
    parseTournamentRecoveryCliArgs(["--input=.tmp/recovery.json", "--target=production-read-only"]),
    { input: ".tmp/recovery.json", target: "production-read-only", apply: false, fingerprint: undefined, confirmation: undefined, auditOutput: undefined },
  );
  assert.throws(
    () => parseTournamentRecoveryCliArgs(["--input=.tmp/recovery.json", "--target=production", "--apply"]),
    /fingerprint/,
  );
  const fingerprint = "a".repeat(64);
  assert.deepEqual(
    parseTournamentRecoveryCliArgs([
      "--input=.tmp/recovery.json",
      "--target=production",
      "--apply",
      `--fingerprint=${fingerprint}`,
      `--confirm=${PRODUCTION_CONFIRMATION}`,
      "--audit-output=.tmp/recovery-audit.json",
    ]),
    {
      input: ".tmp/recovery.json",
      target: "production",
      apply: true,
      fingerprint,
      confirmation: PRODUCTION_CONFIRMATION,
      auditOutput: ".tmp/recovery-audit.json",
    },
  );
});
