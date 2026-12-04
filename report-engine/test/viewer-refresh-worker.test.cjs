"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");

const {
  finalizeWithReplay,
  processViewerRefreshJob,
  projectViewerRefreshSnapshot,
  validateViewerRefreshClaim,
} = require("../viewer-refresh-worker.cjs");

const job = {
  id: "00000000-0000-4000-8000-000000000010",
  leaseToken: "a".repeat(64),
  leaseExpiresAt: "2026-12-03T00:05:00.000Z",
  target: {
    profileId: "00000000-0000-4000-8000-000000000002",
    riotName: "SyntheticTarget",
    riotTag: "T100",
    chinaServerId: 1,
    openId: "synthetic-open-id",
    expectedLastLookupAt: null,
  },
};

function provider(overrides = {}) {
  return {
    resolvedRiotId: "SyntheticTarget#T100",
    areaId: 1,
    openId: "synthetic-open-id",
    profile: {
      code: 1,
      secretProviderField: "must-not-cross-boundary",
      battleInfo: {
        nameInfoNew: "SyntheticTarget#T100",
        openId: "synthetic-open-id",
        areaId: 1,
        mapOneInfoList: [{
          type: "RANKED_SOLO_5x5",
          tier: "EMERALD II",
          winPoint: 76,
          wins: 10,
          losses: 5,
          secret: "drop",
        }],
      },
      data: [{ gameId: "profile-game", championId: 99, isWin: 1, secret: "drop" }],
    },
    queues: {
      SOLO_DUO: {
        status: "available",
        value: { code: 1, data: [{ gameId: "solo-game", championId: 1, isWin: 1 }] },
      },
      FLEX: {
        status: "available",
        value: { code: 1, data: [{ gameId: "flex-game", championId: 2, isWin: 0 }] },
      },
    },
    recent: {
      status: "available",
      value: {
        code: 1,
        data: {
          recentState: {
            kda: 4.25,
            common_use_champions: [{ key: 99, value: 7, secret: "drop" }],
            secret: "drop",
          },
          secret: "drop",
        },
      },
    },
    timings: { soloMs: 1, flexMs: 2, recentMs: 3 },
    ...overrides,
  };
}

test("validates the internal claim before any provider work", () => {
  assert.equal(validateViewerRefreshClaim(job), job);
  assert.throws(
    () => validateViewerRefreshClaim({ ...job, leaseToken: "short" }),
    /claim is malformed/,
  );
  assert.throws(
    () => validateViewerRefreshClaim({ ...job, target: { ...job.target, openId: "" } }),
    /claim is malformed/,
  );
});

test("projects only the provider fields required by the snapshot contract", () => {
  const snapshot = projectViewerRefreshSnapshot(job, provider());
  assert.deepEqual(snapshot.profileResponse, {
    code: 1,
    battleInfo: {
      nameInfoNew: "SyntheticTarget#T100",
      openId: "synthetic-open-id",
      areaId: 1,
      mapOneInfoList: [{
        type: "RANKED_SOLO_5x5",
        tier: "EMERALD II",
        winPoint: 76,
        wins: 10,
        losses: 5,
      }],
    },
    data: [{ gameId: "profile-game", championId: 99, isWin: 1 }],
  });
  assert.equal(JSON.stringify(snapshot).includes("must-not-cross-boundary"), false);
  assert.equal(JSON.stringify(snapshot).includes('"secret"'), false);
  assert.equal(snapshot.soloResponse.data[0].gameId, "solo-game");
  assert.equal(snapshot.flexResponse.data[0].gameId, "flex-game");
});

test("rejects any Riot ID, server, or saved openId mismatch", () => {
  for (const mismatch of [
    { resolvedRiotId: "SomebodyElse#T100" },
    { areaId: 14 },
    { openId: "different-open-id" },
  ]) {
    assert.throws(
      () => projectViewerRefreshSnapshot(job, provider(mismatch)),
      (error) => error.terminalCode === "IDENTITY_MISMATCH",
    );
  }
});

test("keeps recent stats optional but requires both ranked queues", () => {
  const snapshot = projectViewerRefreshSnapshot(job, provider({
    recent: { status: "unavailable" },
  }));
  assert.deepEqual(snapshot.recentStat, {
    status: "unavailable",
    reason: "network-rejected",
  });

  const unavailable = provider();
  unavailable.queues.FLEX = { status: "unavailable" };
  assert.throws(
    () => projectViewerRefreshSnapshot(job, unavailable),
    (error) => error.terminalCode === "PROVIDER_UNAVAILABLE",
  );
});

test("finalizes a successful lookup with the exact claimed target version", async () => {
  let finalized;
  const result = await processViewerRefreshJob({
    job,
    lookupProvider: async (input) => {
      assert.deepEqual(input, { riotId: "SyntheticTarget#T100", areaId: 1 });
      return provider();
    },
    finalize: async (input) => {
      finalized = input;
      return { status: "COMPLETED", terminalCode: "SNAPSHOT_REPLACED" };
    },
  });
  assert.equal(result.terminalCode, "SNAPSHOT_REPLACED");
  assert.equal(finalized.outcome.status, "SUCCEEDED");
  assert.deepEqual(finalized.outcome.expectedTarget, job.target);
  assert.equal(finalized.jobId, job.id);
  assert.equal(finalized.leaseToken, job.leaseToken);
});

test("maps provider failures to a sanitized one-attempt terminal result", async () => {
  let finalized;
  await processViewerRefreshJob({
    job,
    lookupProvider: async () => {
      const error = new Error("raw provider secret detail");
      error.response = { data: { token: "secret" } };
      throw error;
    },
    finalize: async (input) => {
      finalized = input;
      return { status: "FAILED", terminalCode: input.outcome.terminalCode };
    },
  });
  assert.deepEqual(finalized, {
    jobId: job.id,
    leaseToken: job.leaseToken,
    outcome: { status: "FAILED", terminalCode: "PROVIDER_UNAVAILABLE" },
  });
  assert.equal(JSON.stringify(finalized).includes("raw provider"), false);
  assert.equal(JSON.stringify(finalized).includes("token"), false);
});

test("maps explicit provider identity conflicts without exposing provider details", async () => {
  let finalized;
  await processViewerRefreshJob({
    job,
    lookupProvider: async () => {
      const error = new Error("private identity details");
      error.code = "identity_mismatch";
      throw error;
    },
    finalize: async (input) => {
      finalized = input;
      return input.outcome;
    },
  });
  assert.equal(finalized.outcome.terminalCode, "IDENTITY_MISMATCH");
  assert.equal(JSON.stringify(finalized).includes("private identity"), false);
});

test("retries one lost finalization response with the identical lease payload", async () => {
  const attempts = [];
  const input = {
    jobId: job.id,
    leaseToken: job.leaseToken,
    outcome: { status: "FAILED", terminalCode: "PROVIDER_UNAVAILABLE" },
  };
  const result = await finalizeWithReplay(async (received) => {
    attempts.push(received);
    if (attempts.length === 1) throw new Error("lost response");
    return { status: "FAILED", terminalCode: "PROVIDER_UNAVAILABLE", replayed: true };
  }, input);
  assert.equal(attempts.length, 2);
  assert.equal(attempts[0], input);
  assert.equal(attempts[1], input);
  assert.equal(result.replayed, true);

  const conflict = new Error("conflict");
  conflict.response = { status: 409 };
  let conflictAttempts = 0;
  await assert.rejects(finalizeWithReplay(async () => {
    conflictAttempts += 1;
    throw conflict;
  }, input), /conflict/);
  assert.equal(conflictAttempts, 1);
});
