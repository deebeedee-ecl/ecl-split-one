import test from "node:test";
import assert from "node:assert/strict";
import { previewSplitTwoFinal, publishSplitTwoFinal } from "../lib/tournaments/matches";
import { buildSplitTwoFinalPlan } from "../lib/tournaments/split-ii-playoffs";

const teams = [
  ["bb-id", "ballbreakers", "BallBreakers"],
  ["zero-id", "zero", "Zero"],
  ["exo-id", "exodus", "Exodus"],
  ["phx-id", "phoenix", "Phoenix"],
  ["ng-id", "nextgen", "NextGen"],
].map(([id, key, name]) => ({ id, key, name }));

const semifinals = [
  { id: "event:SF01", code: "SF01", stage: "SEMIFINAL", week: 3, bestOf: 3, pairKey: "ballbreakers:phoenix", homeTeamId: "bb-id", awayTeamId: "phx-id", schedule: null, revision: 0 },
  { id: "event:SF02", code: "SF02", stage: "SEMIFINAL", week: 3, bestOf: 3, pairKey: "exodus:zero", homeTeamId: "zero-id", awayTeamId: "exo-id", schedule: null, revision: 0 },
];

function approvedReports() {
  return [
    ["sf01-g1", "event:SF01", "bb-id"],
    ["sf01-g2", "event:SF01", "phx-id"],
    ["sf01-g3", "event:SF01", "bb-id"],
    ["sf02-g1", "event:SF02", "exo-id"],
    ["sf02-g2", "event:SF02", "zero-id"],
    ["sf02-g3", "event:SF02", "zero-id"],
  ].map(([id, fixtureId, winnerTeamId], index) => ({
    id,
    fixtureId,
    reviewedAt: new Date(`2026-11-2${index}T12:00:00.000Z`),
    payload: { winnerTeamId },
  }));
}

test("builds F01 as the approved Bo5 final between the two semifinal winners", () => {
  assert.deepEqual(buildSplitTwoFinalPlan("event", teams, semifinals, approvedReports()).map(row => ({
    code: row.code,
    stage: row.stage,
    week: row.week,
    bestOf: row.bestOf,
    home: row.homeTeam,
    away: row.awayTeam,
  })), [{ code: "F01", stage: "FINAL", week: 4, bestOf: 5, home: "BallBreakers", away: "Zero" }]);
});

test("blocks the final until both semifinals have exactly one winner", () => {
  assert.throws(() => buildSplitTwoFinalPlan("event", teams, semifinals, approvedReports().slice(0, 5)), /SF02.*confirmed semifinal winner/);
  const invalid = [...approvedReports(), { id: "sf01-g4", fixtureId: "event:SF01", reviewedAt: new Date(), payload: { winnerTeamId: "bb-id" } }];
  assert.throws(() => buildSplitTwoFinalPlan("event", teams, semifinals, invalid), /too many approved games/);
});

function workflow(existing: Record<string, unknown>[] = [], reports = approvedReports()) {
  const fixtures = [...semifinals.map(fixture => ({ ...fixture })), ...existing] as Record<string, unknown>[];
  const created: Record<string, unknown>[] = [];
  const tx = {
    $queryRaw: async () => [{ id: "event" }],
    tournament: { findUniqueOrThrow: async () => ({ id: "event" }) },
    tournamentTeam: { findMany: async () => teams },
    tournamentFixture: {
      findMany: async () => fixtures,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const stored = { ...data, schedule: null };
        fixtures.push(stored);
        created.push(stored);
        return stored;
      },
    },
    tournamentReport: { findMany: async () => reports },
  };
  return { db: { ...tx, $transaction: async (run: (client: typeof tx) => unknown) => run(tx) }, fixtures, reports, created };
}

test("publishes F01 atomically, without notification, and is idempotent", async () => {
  const state = workflow();
  const preview = await previewSplitTwoFinal(state.db as never, { admin: true });
  assert.equal(preview.status, "ready");
  assert.match(preview.fingerprint, /^[a-f0-9]{64}$/);
  const first = await publishSplitTwoFinal(state.db as never, { admin: true }, preview.fingerprint);
  assert.deepEqual(first.inserted, ["F01"]);
  assert.equal(first.notificationQueued, false);
  assert.match(first.auditId, /^split-ii-final-v1:[a-f0-9]{12}$/);
  assert.equal(state.created[0].bestOf, 5);
  const applied = await previewSplitTwoFinal(state.db as never, { admin: true });
  assert.equal(applied.status, "applied");
  const second = await publishSplitTwoFinal(state.db as never, { admin: true }, applied.fingerprint);
  assert.deepEqual(second.inserted, []);
  assert.equal(second.alreadyApplied, true);
});

test("requires admin, a fresh fingerprint, and an exact existing final fixture", async () => {
  const denied = workflow();
  await assert.rejects(previewSplitTwoFinal(denied.db as never, { admin: false }), /Admin access required/);
  await assert.rejects(publishSplitTwoFinal(denied.db as never, { admin: false }, "a".repeat(64)), /Admin access required/);
  const state = workflow();
  const preview = await previewSplitTwoFinal(state.db as never, { admin: true });
  state.reports[0].payload.winnerTeamId = "phx-id";
  await assert.rejects(publishSplitTwoFinal(state.db as never, { admin: true }, preview.fingerprint), /state changed after preview|confirmed semifinal winner/);
  const mismatched = workflow([{ id: "event:F01", code: "F01", stage: "FINAL", week: 4, bestOf: 3, pairKey: "ballbreakers:zero", homeTeamId: "bb-id", awayTeamId: "zero-id", schedule: null, revision: 0 }]);
  const blocked = await previewSplitTwoFinal(mismatched.db as never, { admin: true });
  assert.equal(blocked.status, "blocked");
  assert.match(blocked.blockers.join(" "), /needs review/);
});

test("final publication fingerprint includes semifinal fixture state", async () => {
  const state = workflow();
  const preview = await previewSplitTwoFinal(state.db as never, { admin: true });
  state.fixtures[0].revision = 1;
  await assert.rejects(
    publishSplitTwoFinal(state.db as never, { admin: true }, preview.fingerprint),
    /state changed after preview/,
  );
  assert.equal(state.created.length, 0);
});
