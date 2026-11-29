"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const {
  ChinaStatsBrokerError,
  SEARCHED_PLAYER_MARKER,
  createChinaStatsBroker,
  parseLookupInput,
  secretMatches,
} = require("../china-stats-broker.cjs");

const SECRET = "synthetic-broker-secret";
const AUTHORIZATION = `Bearer ${SECRET}`;
const SUBJECT = "account:synthetic-hash";

function deterministicTokens() {
  let value = 1;
  return (bytes) => Buffer.alloc(bytes, value++).toString("base64url");
}

function providerLookup({
  riotId = "Synthetic Player#LAB",
  areaId = 1,
  openId = "private-open-id",
  games = 6,
} = {}) {
  const history = Array.from({ length: games }, (_, index) => ({
    gameId: `private-game-${index + 1}`,
    championId: index % 2 ? 64 : 103,
    isWin: index % 2 ? 2 : 1,
    title: `Synthetic match ${index + 1}`,
    titleTime: `11-29 10:0${index} \u3010\u4e2d\u3011`,
  }));
  return {
    resolvedRiotId: riotId,
    areaId,
    openId,
    profile: {
      code: 1,
      battleInfo: {
        nameInfoNew: riotId,
        openId,
        areaId,
        level: 321,
        mapOneInfoList: [
          { type: "Solo", tier: "Master", winPoint: 402, wins: 12, losses: 8 },
        ],
        privateProviderField: "must-not-leave-broker",
      },
    },
    recent: {
      status: "available",
      value: {
        code: 1,
        data: {
          recentState: {
            kda: 4.2,
            play_times: 10,
            win_times: 6,
            common_use_champions: [{ key: 103, value: 4 }],
            privateProviderField: "must-not-leave-broker",
          },
        },
      },
    },
    queues: {
      SOLO_DUO: { status: "available", value: { code: 1, data: history } },
      FLEX: { status: "unavailable" },
    },
  };
}

function providerDetail({ riotId = "Synthetic Player#LAB", areaId = 1, openId = "private-open-id" } = {}) {
  const roles = ["TOP", "JUNGLE", "MID", "ADC", "SUPPORT"];
  return {
    code: 1,
    providerEnvelope: "must-not-leave-broker",
    data: {
      gameType: "MATCHED_GAME",
      gameMode: "CLASSIC",
      gameTime: 1800,
      wgBattleDetailInfo: Array.from({ length: 10 }, (_, index) => ({
        nickNameStr: index === 0 ? riotId : `Synthetic${index}#LAB`,
        openIdNow: index === 0 ? openId : `other-private-open-id-${index}`,
        translateAreaId: areaId,
        detailChampionId: index % 2 ? 64 : 103,
        teamId: index < 5 ? 100 : 200,
        position: roles[index % 5],
        scoreInfo: `${index + 1}/2/3`,
        win: index < 5 ? "win" : "loss",
        echartsMap: { goldEarned: 10_000 + index, totalDamageDealt: 20_000 + index },
        privateProviderField: "must-not-leave-broker",
      })),
      teamDetails: [
        { teamId: 100, win: "win", totalKills: 20, totalGoldEarned: 55_000, totalTurretsKilled: 8, totalDragonKills: 3, totalBaronKills: 1 },
        { teamId: 200, win: "loss", totalKills: 12, totalGoldEarned: 48_000, totalTurretsKilled: 3, totalDragonKills: 1, totalBaronKills: 0 },
      ],
    },
  };
}

function createFixture(overrides = {}) {
  let currentTime = 1_000;
  const detailCalls = [];
  const broker = createChinaStatsBroker({
    secret: SECRET,
    lookupPlayer: async () => providerLookup(),
    fetchDetail: async (input) => {
      detailCalls.push(input);
      return providerDetail();
    },
    randomToken: deterministicTokens(),
    now: () => currentTime,
    ...overrides,
  });
  return {
    broker,
    detailCalls,
    setTime(value) { currentTime = value; },
  };
}

test("broker accepts only full Riot IDs and supported China servers", () => {
  assert.deepEqual(parseLookupInput({ riotId: "Synthetic Player#LAB", areaId: 1 }), {
    riotId: "Synthetic Player#LAB",
    areaId: 1,
  });
  assert.throws(() => parseLookupInput({ riotId: "Synthetic Player", areaId: 1 }), /full Riot ID/);
  assert.throws(() => parseLookupInput({ riotId: "Synthetic Player#LAB", areaId: 14 }), /Ionia or Super Server/);
  assert.equal(secretMatches(SECRET, AUTHORIZATION), true);
  assert.equal(secretMatches(SECRET, "Bearer wrong"), false);
});

test("lookup verifies identity and returns only an opaque bounded projection", async () => {
  const { broker } = createFixture();
  const result = await broker.lookup({
    authorization: AUTHORIZATION,
    subject: SUBJECT,
    body: { riotId: "Synthetic Player#LAB", areaId: 1 },
  });
  assert.equal(result.resolvedRiotId, "Synthetic Player#LAB");
  assert.equal(result.areaId, 1);
  assert.match(result.capability, /^[A-Za-z0-9_-]+$/);
  assert.equal(result.queues.SOLO_DUO.status, "available");
  assert.equal(result.queues.SOLO_DUO.value.data.length, 6);
  assert.notEqual(result.queues.SOLO_DUO.value.data[0].gameId, "private-game-1");
  assert.equal(result.queues.FLEX.status, "unavailable");
  const serialized = JSON.stringify(result);
  assert.doesNotMatch(serialized, /private-open-id|private-game-|must-not-leave-broker|lzyumitokenstr/i);
  assert.doesNotMatch(serialized, /openId/i);
});

test("lookup rejects a mismatched full Riot ID, server, or openId", async () => {
  for (const lookupPlayer of [
    async () => providerLookup({ riotId: "Other#LAB" }),
    async () => providerLookup({ areaId: 31 }),
    async () => {
      const result = providerLookup();
      result.openId = "different-open-id";
      return result;
    },
  ]) {
    const { broker } = createFixture({ lookupPlayer });
    await assert.rejects(
      broker.lookup({ authorization: AUTHORIZATION, subject: SUBJECT, body: { riotId: "Synthetic Player#LAB", areaId: 1 } }),
      (error) => error instanceof ChinaStatsBrokerError && [404, 409].includes(error.status),
    );
  }
});

test("detail stays bound to the capability identity and strips provider identifiers", async () => {
  const { broker, detailCalls } = createFixture();
  const lookup = await broker.lookup({
    authorization: AUTHORIZATION,
    subject: SUBJECT,
    body: { riotId: "Synthetic Player#LAB", areaId: 1 },
  });
  const matchHandle = lookup.queues.SOLO_DUO.value.data[0].gameId;
  const result = await broker.detail({
    authorization: AUTHORIZATION,
    subject: SUBJECT,
    body: { capability: lookup.capability, matchHandle },
  });
  assert.equal(detailCalls.length, 1);
  assert.deepEqual(detailCalls[0], {
    riotId: "Synthetic Player#LAB",
    areaId: 1,
    openId: "private-open-id",
    gameId: "private-game-1",
  });
  assert.equal(result.detail.data.wgBattleDetailInfo[0].openIdNow, SEARCHED_PLAYER_MARKER);
  assert.ok(result.detail.data.wgBattleDetailInfo.slice(1).every((player) => player.openIdNow === ""));
  assert.deepEqual(result.detailBudget, { used: 1, remaining: 4, maximum: 5 });
  const serialized = JSON.stringify(result);
  assert.doesNotMatch(serialized, /private-open-id|private-game-|must-not-leave-broker/i);
});

test("five unique detail handles are allowed, retries stay allowed, and a sixth is rejected", async () => {
  const { broker, detailCalls } = createFixture();
  const lookup = await broker.lookup({ authorization: AUTHORIZATION, subject: SUBJECT, body: { riotId: "Synthetic Player#LAB", areaId: 1 } });
  const handles = lookup.queues.SOLO_DUO.value.data.map((row) => row.gameId);
  for (const matchHandle of handles.slice(0, 5)) {
    await broker.detail({ authorization: AUTHORIZATION, subject: SUBJECT, body: { capability: lookup.capability, matchHandle } });
  }
  await broker.detail({ authorization: AUTHORIZATION, subject: SUBJECT, body: { capability: lookup.capability, matchHandle: handles[0] } });
  await assert.rejects(
    broker.detail({ authorization: AUTHORIZATION, subject: SUBJECT, body: { capability: lookup.capability, matchHandle: handles[5] } }),
    (error) => error instanceof ChinaStatsBrokerError && error.code === "detail_budget_exhausted",
  );
  assert.equal(detailCalls.length, 6);
});

test("capabilities are short-lived, caller-bound, and independently rate-limited", async () => {
  const fixture = createFixture({ capabilityTtlMs: 100, lookupRateLimit: 1, detailRateLimit: 1, rateWindowMs: 1_000 });
  const lookup = await fixture.broker.lookup({ authorization: AUTHORIZATION, subject: SUBJECT, body: { riotId: "Synthetic Player#LAB", areaId: 1 } });
  const matchHandle = lookup.queues.SOLO_DUO.value.data[0].gameId;
  await assert.rejects(
    fixture.broker.lookup({ authorization: AUTHORIZATION, subject: SUBJECT, body: { riotId: "Synthetic Player#LAB", areaId: 1 } }),
    (error) => error instanceof ChinaStatsBrokerError && error.code === "rate_limited",
  );
  await assert.rejects(
    fixture.broker.detail({ authorization: AUTHORIZATION, subject: "account:other", body: { capability: lookup.capability, matchHandle } }),
    (error) => error instanceof ChinaStatsBrokerError && error.code === "capability_subject_mismatch",
  );
  await fixture.broker.detail({ authorization: AUTHORIZATION, subject: SUBJECT, body: { capability: lookup.capability, matchHandle } });
  await assert.rejects(
    fixture.broker.detail({ authorization: AUTHORIZATION, subject: SUBJECT, body: { capability: lookup.capability, matchHandle } }),
    (error) => error instanceof ChinaStatsBrokerError && error.code === "rate_limited",
  );
  fixture.setTime(2_001);
  await assert.rejects(
    fixture.broker.detail({ authorization: AUTHORIZATION, subject: SUBJECT, body: { capability: lookup.capability, matchHandle } }),
    (error) => error instanceof ChinaStatsBrokerError && error.code === "capability_expired",
  );
});

test("detail rejects a provider response whose openId, Riot ID, or server does not match", async () => {
  for (const rawDetail of [
    providerDetail({ openId: "other-open-id" }),
    providerDetail({ riotId: "Other#LAB" }),
    providerDetail({ areaId: 31 }),
  ]) {
    const { broker } = createFixture({ fetchDetail: async () => rawDetail });
    const lookup = await broker.lookup({ authorization: AUTHORIZATION, subject: SUBJECT, body: { riotId: "Synthetic Player#LAB", areaId: 1 } });
    const matchHandle = lookup.queues.SOLO_DUO.value.data[0].gameId;
    await assert.rejects(
      broker.detail({ authorization: AUTHORIZATION, subject: SUBJECT, body: { capability: lookup.capability, matchHandle } }),
      (error) => error instanceof ChinaStatsBrokerError && error.code === "identity_mismatch",
    );
  }
});
