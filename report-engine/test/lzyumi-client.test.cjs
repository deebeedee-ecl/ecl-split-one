"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");

const {
  LzyumiResponseError,
  assertLzyumiDetailResponse,
  assertLzyumiHistoryResponse,
  assertLzyumiRecentResponse,
  createLzyumiSignature,
  lzyumiDetailUrl,
  lzyumiEndpoints,
  lzyumiInfoUrl,
  lzyumiRecentUrl,
  lzyumiResponseShape,
} = require("../lzyumi-client.cjs");

const CAPTURE_TIME = new Date("2026-11-04T00:42:31.000Z");

function completeDetail(teamSize = 5) {
  return {
    code: "1",
    data: {
      gameType: "CUSTOM_GAME",
      wgBattleDetailInfo: Array.from({ length: teamSize * 2 }, (_, index) => {
        const won = index < teamSize;
        return {
          nickNameStr: `Player${index + 1}#ECL`,
          openIdNow: `open-${index}`,
          teamId: won ? "100" : "200",
          win: won ? "1" : "0",
          scoreInfo: won ? "5/1/8" : "1/5/2",
          goldEarned: won ? 10_000 : 8_000,
        };
      }),
      teamDetails: [
        { teamId: "100", win: "1", totalKills: 5 * teamSize, totalDeaths: teamSize, totalAssists: 8 * teamSize, totalGoldEarned: 10_000 * teamSize },
        { teamId: "200", win: "0", totalKills: teamSize, totalDeaths: 5 * teamSize, totalAssists: 2 * teamSize, totalGoldEarned: 8_000 * teamSize },
      ],
    },
  };
}

test("replacement signing uses fixed China time and the observed source formula", () => {
  assert.deepEqual(createLzyumiSignature(CAPTURE_TIME), {
    lzyumiSign: "affde3b4ad9f3fdda94f86d6a4b85338",
    signStr: "1148423163366",
  });
});

test("endpoint resolution accepts either the API root or the history URL", () => {
  const root = lzyumiEndpoints("https://provider.example/lzyumi/lol");
  const history = lzyumiEndpoints("https://provider.example/lzyumi/lol/info");

  assert.equal(root.info.toString(), "https://provider.example/lzyumi/lol/info");
  assert.equal(root.recent.toString(), "https://provider.example/lzyumi/lol/info/getPlayerRecentStat");
  assert.equal(root.detail.toString(), "https://provider.example/lzyumi/lol/info/findOrderDetailInfoAll");
  assert.equal(history.info.toString(), root.info.toString());
  assert.equal(history.recent.toString(), root.recent.toString());
  assert.equal(history.detail.toString(), root.detail.toString());
});

test("history URL contains the signed lookup contract and authorized session", () => {
  const url = new URL(lzyumiInfoUrl({
    baseUrl: "https://provider.example/lzyumi/lol/info",
    nickname: "ParticipantName#12345",
    openId: "openid-value",
    areaId: 1,
    areaName: "Ionia",
    filter: 2,
    allCount: 20,
    sessionToken: "session-value",
    timestamp: CAPTURE_TIME,
  }));

  assert.equal(url.pathname, "/lzyumi/lol/info");
  assert.equal(url.searchParams.get("nickname"), "ParticipantName*~*~*12345");
  assert.equal(url.searchParams.get("openId"), "openid-value");
  assert.equal(url.searchParams.get("areaId"), "1");
  assert.equal(url.searchParams.get("areaName"), "Ionia");
  assert.equal(url.searchParams.get("seleMe"), "1");
  assert.equal(url.searchParams.get("filter"), "2");
  assert.equal(url.searchParams.get("allCount"), "20");
  assert.equal(url.searchParams.get("modelId"), "1");
  assert.equal(url.searchParams.get("lzyumitokenstr"), "session-value");
  assert.equal(url.searchParams.get("signStr"), "1148423163366");
});

test("match-details URL preserves opaque IDs and includes the authorized session", () => {
  const url = new URL(lzyumiDetailUrl({
    baseUrl: "https://provider.example/lzyumi/lol",
    openId: "open/id+value",
    gameId: "opaque/provider+game=id",
    areaId: 14,
    sessionToken: "session-value",
    timestamp: CAPTURE_TIME,
  }));

  assert.equal(url.pathname, "/lzyumi/lol/info/findOrderDetailInfoAll");
  assert.equal(url.searchParams.get("openId"), "open/id+value");
  assert.equal(url.searchParams.get("gameId"), "opaque/provider+game=id");
  assert.equal(url.searchParams.get("areaId"), "14");
  assert.equal(url.searchParams.get("lzyumitokenstr"), "session-value");
  assert.throws(() => lzyumiDetailUrl({ openId: "open-id" }), /openId and provider gameId/);
});

test("recent-stat URL contains the authorized session", () => {
  const url = new URL(lzyumiRecentUrl({
    baseUrl: "https://provider.example/lzyumi/lol",
    openId: "opaque-player",
    areaId: 31,
    sessionToken: "session-value",
    timestamp: CAPTURE_TIME,
  }));
  assert.equal(url.pathname, "/lzyumi/lol/info/getPlayerRecentStat");
  assert.equal(url.searchParams.get("openId"), "opaque-player");
  assert.equal(url.searchParams.get("areaId"), "31");
  assert.equal(url.searchParams.get("lzyumitokenstr"), "session-value");
});

test("response validation accepts complete payloads and rejects provider failures", () => {
  const history = { code: 1, battleInfo: { openId: "open-id" }, data: [] };
  const detail = completeDetail();

  assert.equal(assertLzyumiHistoryResponse(history), history);
  assert.equal(assertLzyumiDetailResponse(detail), detail);
  const recent = { code: 1, data: { recentState: { kda: 3.2 } } };
  assert.equal(assertLzyumiRecentResponse(recent), recent);
  assert.throws(
    () => assertLzyumiHistoryResponse({ code: 2, data: [] }),
    (error) => error instanceof LzyumiResponseError && error.code === "2",
  );
  const emptyHistory = { code: 1, data: null, battleInfo: null };
  const normalizedEmptyHistory = assertLzyumiHistoryResponse(emptyHistory);
  assert.deepEqual(normalizedEmptyHistory, { code: 1, data: [], battleInfo: null });
  assert.equal(emptyHistory.data, null);
  assert.throws(
    () => assertLzyumiHistoryResponse({ code: 1, message: "private provider detail" }),
    (error) => {
      assert.equal(error.reason, "malformed-history");
      assert.deepEqual(error.responseShape, {
        type: "object",
        keys: ["code", "message"],
        code: "1",
        dataType: "undefined",
        hasBattleInfo: false,
      });
      assert.doesNotMatch(JSON.stringify(error.responseShape), /private provider detail/);
      return true;
    },
  );
  assert.throws(
    () => assertLzyumiDetailResponse({ code: 1, data: { wgBattleDetailInfo: Array(9).fill({}) } }),
    (error) => error instanceof LzyumiResponseError
      && error.reason === "incomplete-detail-unsupported-participant-count"
      && /incomplete or internally inconsistent/.test(error.message),
  );
  assert.equal(assertLzyumiDetailResponse(completeDetail(3)).data.wgBattleDetailInfo.length, 6);
  assert.throws(() => assertLzyumiRecentResponse({ code: 1, data: null }), /missing its summary/);
});

test("response shape diagnostics never include provider values", () => {
  assert.deepEqual(
    lzyumiResponseShape({
      code: 1,
      message: "do not log this",
      battleInfo: { openId: "private-open-id" },
      nested: { token: "private-token" },
    }),
    {
      type: "object",
      keys: ["battleInfo", "code", "message", "nested"],
      code: "1",
      dataType: "undefined",
      hasBattleInfo: true,
    },
  );

  assert.equal(lzyumiResponseShape({ code: 1, data: null }).dataType, "null");
});
