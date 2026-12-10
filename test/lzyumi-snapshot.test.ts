import assert from "node:assert/strict";
import test from "node:test";
import { knownRankedDetailKeys, rankedMatchKey } from "../lib/lzyumi-ranked-detail-cache";

import {
  isValidatedLzyumiSnapshot,
  LzyumiSnapshotValidationError,
  normalizeLzyumiRankedGames,
  resolveLzyumiSnapshotRefresh,
  shouldRefreshLzyumiSnapshots,
  toStoredLzyumiProfileSnapshot,
  toStoredLzyumiRecentStatSnapshot,
  validateLzyumiSnapshotIdentity,
} from "../lib/lzyumi-snapshot";

const validProfile = {
  code: 1,
  battleInfo: {
    nameInfoNew: "ContractTester#T100",
    openId: "synthetic-open-id",
    areaId: 1,
    mapOneInfoList: [],
  },
  data: [],
};

test("accepts a snapshot for the saved Riot identity and openId", () => {
  assert.deepEqual(
    validateLzyumiSnapshotIdentity({
      rawProfile: validProfile,
      riotName: " ContractTester ",
      riotTag: "#T100",
      areaId: 1,
      existingOpenId: "synthetic-open-id",
    }),
    { openId: "synthetic-open-id", resolvedName: "ContractTester#T100" },
  );
});

test("rejects a provider response for a different Riot tag", () => {
  assert.throws(
    () =>
      validateLzyumiSnapshotIdentity({
        rawProfile: {
          ...validProfile,
          battleInfo: { ...validProfile.battleInfo, nameInfoNew: "ContractTester#T200" },
        },
        riotName: "ContractTester",
        riotTag: "T100",
        areaId: 1,
      }),
    (error) =>
      error instanceof LzyumiSnapshotValidationError && error.code === "IDENTITY_MISMATCH",
  );
});

test("an identity mismatch preserves the previous coherent snapshot", () => {
  const previous = {
    rawProfile: { marker: "previous-profile" },
    recentStat: { marker: "previous-recent" },
    rankedGames: { marker: "previous-history" },
    lastLookupAt: "2026-11-09T10:00:00.000Z",
  };
  const result = resolveLzyumiSnapshotRefresh(previous, {
    profileResponse: {
      ...validProfile,
      battleInfo: { ...validProfile.battleInfo, nameInfoNew: "AnotherPlayer#T200" },
    },
    soloResponse: { code: 1, data: [] },
    flexResponse: { code: 1, data: [] },
    recentStat: { status: "unavailable", reason: "not-found" },
    riotName: "ContractTester",
    riotTag: "T100",
    areaId: 1,
    existingOpenId: "synthetic-open-id",
    fetchedAt: new Date("2026-11-10T10:00:00.000Z"),
  });

  assert.equal(result.status, "rejected");
  if (result.status !== "rejected") return;
  assert.ok(result.error instanceof LzyumiSnapshotValidationError);
  assert.equal(result.error.code, "IDENTITY_MISMATCH");
  assert.equal(result.previous, previous);
  assert.equal(result.previous.lastLookupAt, "2026-11-09T10:00:00.000Z");
});

test("rejects a changed openId during an automatic refresh", () => {
  assert.throws(
    () =>
      validateLzyumiSnapshotIdentity({
        rawProfile: validProfile,
        riotName: "ContractTester",
        riotTag: "T100",
        areaId: 1,
        existingOpenId: "different-synthetic-open-id",
      }),
    (error) =>
      error instanceof LzyumiSnapshotValidationError && error.code === "OPEN_ID_MISMATCH",
  );
});

test("rejects a snapshot from another China server", () => {
  assert.throws(
    () =>
      validateLzyumiSnapshotIdentity({
        rawProfile: validProfile,
        riotName: "ContractTester",
        riotTag: "T100",
        areaId: 14,
      }),
    (error) =>
      error instanceof LzyumiSnapshotValidationError && error.code === "SERVER_MISMATCH",
  );
});

test("requires complete bounded ranked-game arrays", () => {
  assert.deepEqual(normalizeLzyumiRankedGames([], []), {
    _eclSnapshotVersion: 2,
    soloGames: [],
    flexGames: [],
  });
  assert.throws(() => normalizeLzyumiRankedGames(undefined, []), LzyumiSnapshotValidationError);
  assert.throws(
    () => normalizeLzyumiRankedGames(Array.from({ length: 21 }), []),
    LzyumiSnapshotValidationError,
  );
});

test("stores only rendered profile fields after identity validation", () => {
  assert.equal(isValidatedLzyumiSnapshot(validProfile), false);
  const marked = toStoredLzyumiProfileSnapshot({
    ...validProfile,
    providerEnvelope: "drop",
    battleInfo: {
      ...validProfile.battleInfo,
      privateIdentity: "drop",
      mapOneInfoList: [{ type: "Solo", tier: "Gold I", winPoint: 20, secret: "drop" }],
    },
    data: [{
      gameId: "opaque-provider-game-id",
      championId: 1,
      isWin: 1,
      titleTime: "synthetic timestamp",
      privateParticipant: "drop",
    }],
  }, new Date("2026-11-06T14:00:00.000Z"));
  assert.equal(isValidatedLzyumiSnapshot(marked), true);
  assert.equal(marked._eclFetchedAt, "2026-11-06T14:00:00.000Z");
  assert.deepEqual(marked, {
    _eclSnapshotVersion: 2,
    _eclFetchedAt: "2026-11-06T14:00:00.000Z",
    data: [{ championId: 1, isWin: 1, titleTime: "synthetic timestamp" }],
    battleInfo: {
      mapOneInfoList: [{ type: "Solo", tier: "Gold I", winPoint: 20 }],
    },
  });
  assert.doesNotMatch(JSON.stringify(marked), /openId|nameInfoNew|providerEnvelope|gameId|private|secret/);
});

test("stores only rendered recent-stat fields", () => {
  const stored = toStoredLzyumiRecentStatSnapshot({
    code: 1,
    data: {
      recentState: {
        kda: 4.2,
        common_use_champions: [{ key: 1, value: 3, internal: "drop" }],
        last_game_time: "drop",
      },
      gameCareer: { total_kills: 999 },
    },
  }, new Date("2026-11-06T14:00:00.000Z"));

  assert.deepEqual(stored, {
    _eclSnapshotVersion: 2,
    _eclFetchedAt: "2026-11-06T14:00:00.000Z",
    data: {
      recentState: {
        kda: 4.2,
        common_use_champions: [{ key: 1, value: 3 }],
      },
    },
  });

  assert.deepEqual(toStoredLzyumiRecentStatSnapshot({ code: 1, data: {} }, new Date(
    "2026-11-06T14:00:00.000Z",
  )), {
    _eclSnapshotVersion: 2,
    _eclFetchedAt: "2026-11-06T14:00:00.000Z",
    data: { recentState: { common_use_champions: [] } },
  });
});

test("refreshes missing, legacy, and stale snapshots but keeps a fresh pair", () => {
  const now = new Date("2026-11-07T12:00:00.000Z").getTime();
  const raw = toStoredLzyumiProfileSnapshot(validProfile);
  const ranked = normalizeLzyumiRankedGames([], []);

  assert.equal(shouldRefreshLzyumiSnapshots(null, ranked, new Date(now), now), true);
  assert.equal(shouldRefreshLzyumiSnapshots(validProfile, ranked, new Date(now), now), true);
  assert.equal(
    shouldRefreshLzyumiSnapshots(raw, ranked, "2026-11-07T01:00:01.000Z", now),
    false,
  );
  assert.equal(
    shouldRefreshLzyumiSnapshots(raw, ranked, "2026-11-07T00:00:00.000Z", now),
    true,
  );
});

test("keeps the previous snapshot and timestamp when required history is rejected", () => {
  const previous = {
    rawProfile: { marker: "previous-profile" },
    recentStat: { marker: "previous-recent" },
    rankedGames: { marker: "previous-history" },
    lastLookupAt: "2026-11-09T10:00:00.000Z",
  };
  const result = resolveLzyumiSnapshotRefresh(previous, {
    profileResponse: validProfile,
    soloResponse: { code: 7, data: [] },
    flexResponse: { code: 1, data: [] },
    recentStat: { status: "unavailable", reason: "throttled" },
    riotName: "ContractTester",
    riotTag: "T100",
    areaId: 1,
    existingOpenId: "synthetic-open-id",
    fetchedAt: new Date("2026-11-10T10:00:00.000Z"),
  });

  assert.equal(result.status, "rejected");
  if (result.status !== "rejected") return;
  assert.equal(result.previous, previous);
  assert.equal(result.previous.lastLookupAt, "2026-11-09T10:00:00.000Z");
  assert.deepEqual(result.previous.rawProfile, { marker: "previous-profile" });
  assert.equal(result.error.message.includes("code 7"), true);
});

test("accepts a complete core snapshot while marking optional recent stats unavailable", () => {
  const previous = {
    rawProfile: { marker: "previous-profile" },
    recentStat: { marker: "stale-recent-must-not-survive" },
    rankedGames: { marker: "previous-history" },
    lastLookupAt: "2026-11-09T10:00:00.000Z",
  };
  const result = resolveLzyumiSnapshotRefresh(previous, {
    profileResponse: validProfile,
    soloResponse: {
      code: 1,
      data: [{
        gameId: "synthetic-solo-game",
        championId: "1",
        isWin: 1,
        title: "Synthetic ranked game",
        providerInternal: "drop",
      }],
    },
    flexResponse: { code: 1, data: [] },
    recentStat: { status: "unavailable", reason: "http-error" },
    riotName: "ContractTester",
    riotTag: "T100",
    areaId: 1,
    existingOpenId: "synthetic-open-id",
    fetchedAt: new Date("2026-11-10T10:00:00.000Z"),
  });

  assert.equal(result.status, "accepted");
  if (result.status !== "accepted") return;
  assert.equal(result.recentStatStatus, "unavailable");
  assert.equal(result.recentStat, null);
  assert.deepEqual(result.rankedGames.soloGames, [{
    _eclMatchKey: rankedMatchKey({ areaId: 1, openId: "synthetic-open-id" }, "solo", {
      gameId: "synthetic-solo-game", championId: "1",
    }),
    championId: "1",
    isWin: 1,
    title: "Synthetic ranked game",
  }]);
  assert.doesNotMatch(JSON.stringify(result.rankedGames), /gameId|providerInternal/);
  assert.equal(result.rawProfile._eclFetchedAt, "2026-11-10T10:00:00.000Z");
});

test("keeps verified ranked fields on the same match across refreshes and a rolling-window gap", () => {
  const scope = { areaId: 1, openId: "example-open" };
  const original = { gameId: "same-game", championId: "11", isWin: 1 };
  const items = ["1001", null, null, null, null, null, "3340"];
  const partial = normalizeLzyumiRankedGames(
    [{ ...original, rankedDetail: { kda: "4/2/9", private: "drop" } }], [],
    { ...scope, previous: null, source: "verified-worker" },
  );
  assert.deepEqual(knownRankedDetailKeys(partial), []);
  const verified = normalizeLzyumiRankedGames([
    { ...original, rankedDetail: { kda: "invalid", itemIds: items } },
  ], [], { ...scope, previous: partial, source: "verified-worker" });
  const key = rankedMatchKey(scope, "solo", original);
  assert.deepEqual(knownRankedDetailKeys(verified), [key]);
  const missing = normalizeLzyumiRankedGames([], [], { ...scope, previous: verified });
  assert.deepEqual(missing.soloGames, []);
  assert.deepEqual(knownRankedDetailKeys(missing), [key]);

  const restored = normalizeLzyumiRankedGames([
    { ...original, gameId: "different-game", _eclMatchKey: key, rankedDetail: { kda: "9/9/9" } },
    { ...original, rankedDetail: { kda: "9/9/9", itemIds: Array(7).fill("1234") } },
  ], [original], { ...scope, previous: missing });
  assert.equal(restored.soloGames[0].rankedDetail, undefined);
  assert.equal(restored.flexGames[0].rankedDetail, undefined);
  assert.deepEqual(restored.soloGames[1].rankedDetail, { kda: "4/2/9", itemIds: items });
  assert.doesNotMatch(JSON.stringify(restored), /same-game|different-game|example-open|9\/9\/9|private/);

  for (const other of [{ ...scope, openId: "new-open" }, { ...scope, areaId: 2 }]) {
    const changed = normalizeLzyumiRankedGames([original], [], { ...other, previous: verified });
    assert.equal(changed.soloGames[0].rankedDetail, undefined);
    assert.deepEqual(knownRankedDetailKeys(changed), []);
  }
  const otherChampion = normalizeLzyumiRankedGames([{ ...original, championId: 13 }], [], {
    ...scope, previous: verified,
  });
  assert.equal(otherChampion.soloGames[0].rankedDetail, undefined);
});

test("bounds displaced matches and ignores unsafely correlated legacy details", () => {
  const scope = { areaId: 1, openId: "example-open" };
  let previous: unknown = null;
  const page = (offset: number) => Array.from({ length: 20 }, (_, index) => ({
    gameId: String(offset + index), championId: 11,
    rankedDetail: { kda: "0/0/0", itemIds: Array(7).fill(null) },
  }));
  for (const start of [0, 40, 80]) {
    previous = normalizeLzyumiRankedGames(page(start), page(start + 20), {
      ...scope, previous, source: "verified-worker",
    });
  }
  const keys = knownRankedDetailKeys(previous);
  assert.equal(keys.length, 80);
  assert.ok(!keys.includes(rankedMatchKey(scope, "solo", page(0)[0])!));
  assert.ok(keys.includes(rankedMatchKey(scope, "solo", page(40)[0])!));
  const legacy = { _eclSnapshotVersion: 2, soloGames: [page(80)[0]] };
  const sanitized = normalizeLzyumiRankedGames(page(80), [], { ...scope, previous: legacy });
  assert.equal(sanitized.soloGames[0].rankedDetail, undefined);
  assert.deepEqual(knownRankedDetailKeys(sanitized), []);
});
