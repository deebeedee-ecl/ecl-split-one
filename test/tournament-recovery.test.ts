import assert from "node:assert/strict";
import test from "node:test";
import type { PrismaClient } from "@prisma/client";
import { parseReport } from "../lib/tournaments/match-policy";
import { normalizedReport, type TournamentRecoveryApproval } from "../lib/tournaments/matches";
import { parseTournamentRecovery } from "../lib/tournaments/recovery";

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
  };
}

test("recovery approval parsing is bounded, sorted and fixture-scoped", () => {
  const parsed = parseTournamentRecovery({
    report: report(),
    approval: {
      ...approval(),
      fixtureCode: "sf01",
      allowCrossTeamProfileIds: ["profile-4", "profile-2"],
    },
  });
  assert.equal(parsed.approval.fixtureCode, "SF01");
  assert.deepEqual(parsed.approval.allowCrossTeamProfileIds, ["profile-2", "profile-4"]);
  assert.throws(() => parseTournamentRecovery({
    report: report(),
    approval: { ...approval(), allowCrossTeamProfileIds: ["profile-4", "profile-4"] },
  }), /duplicate profile ID/);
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
