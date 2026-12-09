"use strict";

const assert = require("node:assert/strict");
const http = require("node:http");
const test = require("node:test");
const {
  ChinaStatsBrokerError,
  SEARCHED_PLAYER_MARKER,
  createChinaStatsBroker,
  getBrokerTiming,
  parseDetailReferenceInput,
  parseGameFinderInput,
  parseHistoryInput,
  parseLookupInput,
  secretMatches,
} = require("../china-stats-broker.cjs");
const {
  createChinaStatsBrokerRequestHandler,
  serverTimingHeader,
} = require("../china-stats-broker-server.cjs");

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

function providerDetail({ riotId = "Synthetic Player#LAB", areaId = 1, openId = "private-open-id", gameType = "MATCHED_GAME" } = {}) {
  const roles = ["TOP", "JUNGLE", "MID", "ADC", "SUPPORT"];
  return {
    code: 1,
    providerEnvelope: "must-not-leave-broker",
    data: {
      gameType,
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
        scoreInfoNum: 8.5 + index,
        wasMvp: index === 0 ? 1 : 0,
        wasSvp: index === 5 ? 1 : 0,
        win: index < 5 ? "win" : "loss",
        zhuangbei1: 1001 + index,
        zhuangbei2: 2001 + index,
        zhuangbei3: 3001 + index,
        zhuangbei4: 4001 + index,
        zhuangbei5: 5001 + index,
        zhuangbei6: 6001 + index,
        zhuangbei7: 7001 + index,
        echartsMap: { goldEarned: 10_000 + index, totalDamageDealt: 20_000 + index },
        privateProviderField: "must-not-leave-broker",
      })),
      teamDetails: [
        { teamId: 100, win: "win", totalKills: 15, totalDeaths: 10, totalAssists: 15, totalGoldEarned: 50_010, totalTurretsKilled: 8, totalDragonKills: 3, totalBaronKills: 1 },
        { teamId: 200, win: "loss", totalKills: 40, totalDeaths: 10, totalAssists: 15, totalGoldEarned: 50_035, totalTurretsKilled: 3, totalDragonKills: 1, totalBaronKills: 0 },
      ],
    },
  };
}

function providerNon5Detail(teamSize, { riotId = "Synthetic Player#LAB", areaId = 1, openId = "private-open-id" } = {}) {
  const players = Array.from({ length: teamSize * 2 }, (_, index) => {
    const won = index < teamSize;
    return {
      nickNameStr: index === 0 ? riotId : `NonFive${index}#LAB`,
      openIdNow: index === 0 ? openId : `non-five-open-${index}`,
      translateAreaId: areaId,
      detailChampionId: 100 + index,
      teamId: won ? 100 : 200,
      position: "TOP",
      scoreInfo: won ? "5/1/8" : "1/5/2",
      win: won ? "win" : "loss",
      goldEarned: won ? 10_000 : 8_000,
    };
  });
  return {
    code: 1,
    data: {
      gameType: "CUSTOM_GAME",
      gameMode: "CLASSIC",
      wgBattleDetailInfo: players,
      teamDetails: [
        { teamId: 100, win: "win", totalKills: 5 * teamSize, totalDeaths: teamSize, totalAssists: 8 * teamSize, totalGoldEarned: 10_000 * teamSize },
        { teamId: 200, win: "loss", totalKills: teamSize, totalDeaths: 5 * teamSize, totalAssists: 2 * teamSize, totalGoldEarned: 8_000 * teamSize },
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
    lookupProfile: async () => providerLookup(),
    loadHistory: async ({ riotId, areaId, openId }) => {
      const result = providerLookup({ riotId, areaId, openId });
      return {
        resolvedRiotId: result.resolvedRiotId,
        areaId: result.areaId,
        openId: result.openId,
        recent: result.recent,
        queues: result.queues,
        timings: { soloMs: 12, flexMs: 8, recentMs: 4 },
      };
    },
    fetchDetail: async (input) => {
      detailCalls.push(input);
      return providerDetail();
    },
    findCustomGames: async ({ riotId, areaId }) => {
      const result = providerLookup({ riotId, areaId });
      return {
        resolvedRiotId: result.resolvedRiotId,
        areaId: result.areaId,
        openId: result.openId,
        profile: result.profile,
        historyCount: result.queues.SOLO_DUO.value.data.length,
        detailsChecked: 1,
        failedDetails: 0,
        games: [{
          game: result.queues.SOLO_DUO.value.data[0],
          detail: providerDetail({ riotId, areaId, openId: result.openId, gameType: "CUSTOM_GAME" }),
        }],
      };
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
  assert.deepEqual(parseHistoryInput({ capability: Buffer.alloc(32, 1).toString("base64url") }), {
    capability: Buffer.alloc(32, 1).toString("base64url"),
  });
  assert.deepEqual(parseGameFinderInput({
    riotId: "Synthetic Player#LAB",
    areaId: 14,
    targetDate: "2026-11-23",
    dayWindow: 1,
  }), {
    riotId: "Synthetic Player#LAB",
    areaId: 14,
    targetDate: "2026-11-23",
    dayWindow: 1,
  });
  assert.throws(() => parseGameFinderInput({ riotId: "Synthetic Player#LAB", areaId: 1, targetDate: "2026-02-30", dayWindow: 1 }), /valid approximate China date/);
});

test("progressive profile returns before history and preserves the bounded capability contract", async () => {
  let profileCalls = 0;
  let historyCalls = 0;
  const { broker } = createFixture({
    lookupProfile: async () => {
      profileCalls += 1;
      return providerLookup();
    },
    loadHistory: async ({ riotId, areaId, openId }) => {
      historyCalls += 1;
      const result = providerLookup({ riotId, areaId, openId });
      return {
        resolvedRiotId: result.resolvedRiotId,
        areaId: result.areaId,
        openId: result.openId,
        recent: result.recent,
        queues: result.queues,
        timings: { soloMs: 12, flexMs: 8, recentMs: 4 },
      };
    },
  });
  const profile = await broker.profile({
    authorization: AUTHORIZATION,
    subject: SUBJECT,
    body: { riotId: "Synthetic Player#LAB", areaId: 1 },
  });
  assert.equal(profileCalls, 1);
  assert.equal(historyCalls, 0);
  assert.equal(profile.resolvedRiotId, "Synthetic Player#LAB");
  assert.equal("queues" in profile, false);
  assert.equal("recent" in profile, false);
  assert.doesNotMatch(JSON.stringify(profile), /private-open-id|private-game-|openId/i);

  const history = await broker.history({
    authorization: AUTHORIZATION,
    subject: SUBJECT,
    body: { capability: profile.capability },
  });
  assert.equal(historyCalls, 1);
  assert.equal(history.queues.SOLO_DUO.status, "available");
  assert.equal(history.queues.SOLO_DUO.value.data.length, 6);
  assert.notEqual(history.queues.SOLO_DUO.value.data[0].gameId, "private-game-1");
  assert.doesNotMatch(JSON.stringify(history), /private-open-id|private-game-|openId/i);
  assert.deepEqual(getBrokerTiming(history).map((entry) => entry.name), [
    "solo_provider",
    "flex_provider",
    "recent_provider",
    "history_cache",
    "broker_total",
  ]);
  const serverTiming = serverTimingHeader(getBrokerTiming(history));
  assert.match(serverTiming, /solo_provider;dur=/);
  assert.match(serverTiming, /history_cache;desc="miss"/);
  assert.doesNotMatch(serverTiming, /Synthetic|private|openId|game/i);
});

test("snapshot-only broker methods expose private references server-to-server without changing public history", async () => {
  const { broker, detailCalls } = createFixture();
  const profile = await broker.profile({
    authorization: AUTHORIZATION,
    subject: SUBJECT,
    body: { riotId: "Synthetic Player#LAB", areaId: 1 },
  });
  const history = await broker.snapshotHistory({
    authorization: AUTHORIZATION,
    subject: SUBJECT,
    body: { capability: profile.capability },
  });
  assert.equal(history.snapshotIdentity.openId, "private-open-id");
  assert.equal(history.references.length, 6);
  assert.deepEqual(history.references[0], {
    matchHandle: history.queues.SOLO_DUO.value.data[0].gameId,
    providerGameId: "private-game-1",
    queue: "SOLO_DUO",
  });
  assert.equal(getBrokerTiming(history).some((entry) => entry.name === "history_cache"), true);

  const publicProfile = await broker.profile({
    authorization: AUTHORIZATION,
    subject: SUBJECT,
    body: { riotId: "Synthetic Player#LAB", areaId: 1 },
  });
  const publicHistory = await broker.history({
    authorization: AUTHORIZATION,
    subject: SUBJECT,
    body: { capability: publicProfile.capability },
  });
  assert.equal("snapshotIdentity" in publicHistory, false);
  assert.equal("references" in publicHistory, false);
  assert.doesNotMatch(JSON.stringify(publicHistory), /private-open-id|private-game-/);

  const detail = await broker.detailReference({
    authorization: AUTHORIZATION,
    subject: SUBJECT,
    body: {
      riotId: "Synthetic Player#LAB",
      areaId: 1,
      openId: "private-open-id",
      providerGameId: "private-game-1",
    },
  });
  assert.equal(detailCalls.at(-1).gameId, "private-game-1");
  assert.equal(detail.detail.data.wgBattleDetailInfo[0].openIdNow, SEARCHED_PLAYER_MARKER);
  assert.doesNotMatch(JSON.stringify(detail), /private-open-id|private-game-|must-not-leave-broker/);
});

test("private detail-reference input stays bounded to an exact verified identity", () => {
  assert.deepEqual(parseDetailReferenceInput({
    riotId: "Synthetic Player#LAB",
    areaId: 1,
    openId: "private-open-id",
    providerGameId: "private-game-1",
  }), {
    riotId: "Synthetic Player#LAB",
    areaId: 1,
    openId: "private-open-id",
    providerGameId: "private-game-1",
  });
  assert.throws(() => parseDetailReferenceInput({
    riotId: "Synthetic Player#LAB",
    areaId: 1,
    openId: "",
    providerGameId: "private-game-1",
  }), /private match reference/);
});

test("HTTP broker fails closed when its runtime feature flag is disabled", async (t) => {
  const handler = createChinaStatsBrokerRequestHandler({
    secret: SECRET,
    isEnabled: () => false,
    lookupPlayer: async () => providerLookup(),
    fetchDetail: async () => providerDetail(),
  });
  const server = http.createServer(handler);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const port = server.address().port;
  const response = await fetch(`http://127.0.0.1:${port}/china-stats/lookup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ riotId: "Synthetic Player#LAB", areaId: 1 }),
  });

  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    code: "broker_disabled",
    message: "The China Stats broker is disabled.",
  });
});

test("progressive HTTP routes keep authorization, projection, and sanitized timing boundaries", async (t) => {
  const handler = createChinaStatsBrokerRequestHandler({
    secret: SECRET,
    lookupProfile: async () => providerLookup(),
    loadHistory: async ({ riotId, areaId, openId }) => {
      const result = providerLookup({ riotId, areaId, openId });
      return {
        resolvedRiotId: riotId,
        areaId,
        openId,
        recent: result.recent,
        queues: result.queues,
        timings: { soloMs: 12, flexMs: 8, recentMs: 4 },
      };
    },
    fetchDetail: async () => providerDetail(),
    findCustomGames: async ({ riotId, areaId }) => {
      const result = providerLookup({ riotId, areaId });
      return {
        resolvedRiotId: result.resolvedRiotId,
        areaId,
        openId: result.openId,
        profile: result.profile,
        historyCount: 1,
        detailsChecked: 1,
        failedDetails: 0,
        games: [{
          game: result.queues.SOLO_DUO.value.data[0],
          detail: providerDetail({ riotId, areaId, openId: result.openId, gameType: "CUSTOM_GAME" }),
        }],
      };
    },
    randomToken: deterministicTokens(),
  });
  const server = http.createServer(handler);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const port = server.address().port;
  const post = (path, body) => fetch(`http://127.0.0.1:${port}${path}`, {
    method: "POST",
    headers: {
      Authorization: AUTHORIZATION,
      "Content-Type": "application/json",
      "X-ECL-Subject": SUBJECT,
    },
    body: JSON.stringify(body),
  });

  const profileResponse = await post("/china-stats/profile", { riotId: "Synthetic Player#LAB", areaId: 1 });
  assert.equal(profileResponse.status, 200);
  assert.match(profileResponse.headers.get("server-timing"), /profile_phase;dur=/);
  const profile = await profileResponse.json();
  assert.doesNotMatch(JSON.stringify(profile), /private-open-id|private-game-|openId/i);

  const historyResponse = await post("/china-stats/history", { capability: profile.capability });
  assert.equal(historyResponse.status, 200);
  assert.match(historyResponse.headers.get("server-timing"), /solo_provider;dur=/);
  const history = await historyResponse.json();
  assert.doesNotMatch(JSON.stringify(history), /private-open-id|private-game-|openId/i);

  const finderResponse = await post("/game-finder/search", {
    riotId: "Synthetic Player#LAB",
    areaId: 1,
    targetDate: "2026-11-23",
    dayWindow: 1,
  });
  assert.equal(finderResponse.status, 200);
  const finder = await finderResponse.json();
  assert.equal(finder.games[0].game.gameId, "private-game-1");
  assert.equal(finder.games[0].detail.data.gameType, "CUSTOM_GAME");
  assert.equal(finder.games[0].detail.data.wgBattleDetailInfo[0].openIdNow, SEARCHED_PLAYER_MARKER);
  assert.doesNotMatch(JSON.stringify(finder), /private-open-id|must-not-leave-broker/i);
});

test("game finder returns only bounded custom-game evidence for the verified identity", async () => {
  const { broker } = createFixture();
  const result = await broker.finder({
    authorization: AUTHORIZATION,
    subject: SUBJECT,
    body: {
      riotId: "Synthetic Player#LAB",
      areaId: 1,
      targetDate: "2026-11-23",
      dayWindow: 1,
    },
  });

  assert.equal(result.resolvedRiotId, "Synthetic Player#LAB");
  assert.equal(result.historyCount, 6);
  assert.equal(result.detailsChecked, 1);
  assert.equal(result.failedDetails, 0);
  assert.equal(result.games.length, 1);
  assert.equal(result.games[0].game.gameId, "private-game-1");
  assert.equal(result.games[0].detail.data.gameType, "CUSTOM_GAME");
  const searchedPlayer = result.games[0].detail.data.wgBattleDetailInfo[0];
  assert.equal(searchedPlayer.openIdNow, SEARCHED_PLAYER_MARKER);
  assert.equal(searchedPlayer.scoreInfoNum, 8.5);
  assert.equal(searchedPlayer.wasMvp, 1);
  assert.equal(searchedPlayer.wasSvp, 0);
  assert.deepEqual(
    Array.from({ length: 7 }, (_, index) => searchedPlayer[`zhuangbei${index + 1}`]),
    [1001, 2001, 3001, 4001, 5001, 6001, 7001],
  );
  assert.doesNotMatch(JSON.stringify(result), /private-open-id|must-not-leave-broker/i);
});

test("game finder projects complete 3v3 and 4v4 details as explicit non-ranked evidence", async () => {
  for (const teamSize of [3, 4]) {
    const lookup = providerLookup();
    const { broker } = createFixture({
      findCustomGames: async () => ({
        resolvedRiotId: lookup.resolvedRiotId,
        areaId: lookup.areaId,
        openId: lookup.openId,
        profile: lookup.profile,
        historyCount: 1,
        detailsChecked: 1,
        failedDetails: 0,
        games: [{
          game: lookup.queues.SOLO_DUO.value.data[0],
          detail: providerNon5Detail(teamSize),
        }],
      }),
    });
    const result = await broker.finder({
      authorization: AUTHORIZATION,
      subject: SUBJECT,
      body: { riotId: "Synthetic Player#LAB", areaId: 1, targetDate: "2026-11-23", dayWindow: 1 },
    });
    assert.equal(result.games.length, 1);
    assert.equal(result.games[0].detail.data.rosterShape, `${teamSize}v${teamSize}`);
    assert.equal(result.games[0].detail.data.rankedInhouseEligible, false);
  }
});

test("progressive lookup cache is short-lived and issues fresh caller-bound capabilities", async () => {
  let currentTime = 1_000;
  let profileCalls = 0;
  let historyCalls = 0;
  const { broker } = createFixture({
    now: () => currentTime,
    lookupCacheTtlMs: 100,
    lookupProfile: async () => {
      profileCalls += 1;
      return providerLookup();
    },
    loadHistory: async ({ riotId, areaId, openId }) => {
      historyCalls += 1;
      const result = providerLookup({ riotId, areaId, openId });
      return { ...result, profile: undefined };
    },
  });
  const first = await broker.profile({ authorization: AUTHORIZATION, subject: SUBJECT, body: { riotId: "Synthetic Player#LAB", areaId: 1 } });
  const second = await broker.profile({ authorization: AUTHORIZATION, subject: SUBJECT, body: { riotId: "Synthetic Player#LAB", areaId: 1 } });
  assert.equal(profileCalls, 1);
  assert.notEqual(first.capability, second.capability);
  assert.equal(getBrokerTiming(second).find((entry) => entry.name === "profile_cache")?.description, "hit");

  const firstHistory = await broker.history({ authorization: AUTHORIZATION, subject: SUBJECT, body: { capability: first.capability } });
  const secondHistory = await broker.history({ authorization: AUTHORIZATION, subject: SUBJECT, body: { capability: second.capability } });
  assert.equal(historyCalls, 1);
  assert.notEqual(firstHistory.queues.SOLO_DUO.value.data[0].gameId, secondHistory.queues.SOLO_DUO.value.data[0].gameId);
  assert.equal(getBrokerTiming(secondHistory).some((entry) => entry.name.endsWith("_provider")), false);
  assert.equal(getBrokerTiming(secondHistory).find((entry) => entry.name === "history_cache")?.description, "hit");
  await assert.rejects(
    broker.history({ authorization: AUTHORIZATION, subject: "account:other", body: { capability: first.capability } }),
    (error) => error instanceof ChinaStatsBrokerError && error.code === "capability_subject_mismatch",
  );

  currentTime = 1_101;
  await broker.profile({ authorization: AUTHORIZATION, subject: SUBJECT, body: { riotId: "Synthetic Player#LAB", areaId: 1 } });
  assert.equal(profileCalls, 2);
});

test("progressive profile cache evicts entries at its configured bound", async () => {
  let profileCalls = 0;
  const { broker } = createFixture({
    lookupCacheMaxEntries: 1,
    lookupProfile: async ({ riotId, areaId }) => {
      profileCalls += 1;
      return providerLookup({ riotId, areaId, openId: `private-open-id-${riotId}` });
    },
  });

  for (const riotId of ["First Player#LAB", "Second Player#LAB", "First Player#LAB"]) {
    await broker.profile({ authorization: AUTHORIZATION, subject: SUBJECT, body: { riotId, areaId: 1 } });
  }
  assert.equal(profileCalls, 3);
});

test("progressive cache never retains an identity-mismatched provider response", async () => {
  let profileCalls = 0;
  let historyCalls = 0;
  const { broker } = createFixture({
    lookupProfile: async () => {
      profileCalls += 1;
      return providerLookup({ riotId: profileCalls === 1 ? "Other#LAB" : "Synthetic Player#LAB" });
    },
    loadHistory: async ({ riotId, areaId, openId }) => {
      historyCalls += 1;
      const result = providerLookup({
        riotId,
        areaId,
        openId: historyCalls === 1 ? "different-open-id" : openId,
      });
      return { ...result, profile: undefined };
    },
  });

  await assert.rejects(
    broker.profile({ authorization: AUTHORIZATION, subject: SUBJECT, body: { riotId: "Synthetic Player#LAB", areaId: 1 } }),
    (error) => error instanceof ChinaStatsBrokerError && error.code === "identity_not_found",
  );
  const firstProfile = await broker.profile({
    authorization: AUTHORIZATION,
    subject: SUBJECT,
    body: { riotId: "Synthetic Player#LAB", areaId: 1 },
  });
  assert.equal(profileCalls, 2);

  await assert.rejects(
    broker.history({ authorization: AUTHORIZATION, subject: SUBJECT, body: { capability: firstProfile.capability } }),
    (error) => error instanceof ChinaStatsBrokerError && error.code === "identity_mismatch",
  );
  const secondProfile = await broker.profile({
    authorization: AUTHORIZATION,
    subject: SUBJECT,
    body: { riotId: "Synthetic Player#LAB", areaId: 1 },
  });
  await broker.history({ authorization: AUTHORIZATION, subject: SUBJECT, body: { capability: secondProfile.capability } });
  assert.equal(historyCalls, 2);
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
