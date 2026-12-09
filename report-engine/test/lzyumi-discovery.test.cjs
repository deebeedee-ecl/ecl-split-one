"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");

const {
  LzyumiDiscoveryBudgetError,
  LzyumiDiscoveryCooldownError,
  classifyLzyumiDiscoveryResult,
  createDiscoveryRequestBudget,
  createProviderPressureCooldown,
  detailConfirmsCustomGame,
  detailParticipantMatchesExpectedIdentity,
  findBoundedLzyumiMatch,
  formatIncompleteLzyumiDiscovery,
  formatNon5v5LzyumiDiscovery,
  historyCandidatePriority,
  sourceMatchesExpectedIdentity,
} = require("../lzyumi-discovery.cjs");

function game(gameId, battleTypeInfo, distance = 0) {
  return { gameId, battleTypeInfo, distance };
}

function detail(gameType, matched = 10, teamSize = 5) {
  const players = Array.from({ length: teamSize * 2 }, (_, index) => {
    const won = index < teamSize;
    return {
      nickNameStr: `Player${index}#ECL`,
      openIdNow: `open-${index}`,
      teamId: won ? "100" : "200",
      win: won ? "1" : "0",
      scoreInfo: won ? "5/1/8" : "1/5/2",
      goldEarned: won ? 10_000 : 8_000,
    };
  });
  return {
    data: {
      gameType,
      matched,
      wgBattleDetailInfo: players,
      teamDetails: [
        { teamId: "100", win: "1", totalKills: 5 * teamSize, totalDeaths: teamSize, totalAssists: 8 * teamSize, totalGoldEarned: 10_000 * teamSize },
        { teamId: "200", win: "0", totalKills: teamSize, totalDeaths: 5 * teamSize, totalAssists: 2 * teamSize, totalGoldEarned: 8_000 * teamSize },
      ],
    },
  };
}

test("classifies only observed history types as a prefilter and requires detail confirmation", () => {
  assert.equal(historyCandidatePriority(game("custom-0", 0)), 0);
  assert.equal(historyCandidatePriority(game("custom-7", "7")), 0);
  assert.equal(historyCandidatePriority(game("custom-10", 10)), 0);
  assert.equal(historyCandidatePriority(game("matched", 9)), null);
  assert.equal(historyCandidatePriority(game("unknown", 42)), 1);
  assert.equal(historyCandidatePriority(game("missing")), 1);
  assert.equal(detailConfirmsCustomGame(detail("CUSTOM_GAME")), true);
  assert.equal(detailConfirmsCustomGame(detail("MATCHED_GAME")), false);
  assert.equal(detailConfirmsCustomGame({ data: {} }), false);
});

test("provider failures take priority over stale or partial negative matches", () => {
  const incomplete = classifyLzyumiDiscoveryResult({
    match: null,
    best: { rosterMatch: { matched: ["p1"] } },
    closestOutOfWindow: { game: game("stale", 10, 214) },
    historyFailures: 2,
    detailFailures: 1,
  });

  assert.deepEqual(incomplete, {
    kind: "provider-incomplete",
    historyFailures: 2,
    detailFailures: 1,
  });
  assert.equal(
    formatIncompleteLzyumiDiscovery(incomplete),
    "Lzyumi could not complete the inhouse lookup because 2 history requests and 1 match-detail request failed. " +
      "This is a provider failure, not evidence that the game is missing. " +
      "Wait a few minutes and type !report again if the inhouse is still active.",
  );

  const match = { game: game("exact", 10, 1) };
  assert.deepEqual(
    classifyLzyumiDiscoveryResult({ match, historyFailures: 3, detailFailures: 2 }),
    { kind: "match", match },
  );
  assert.equal(
    classifyLzyumiDiscoveryResult({
      best: null,
      closestOutOfWindow: { game: game("stale", 10, 214) },
      historyFailures: 0,
      detailFailures: 0,
    }).kind,
    "out-of-window",
  );
});

test("complete 3v3 and 4v4 games are terminal exclusions without provider retries", async () => {
  const detailCalls = [];
  const lookupErrors = [];
  const budget = createDiscoveryRequestBudget({ historyLimit: 1, detailLimit: 2 });
  const result = await findBoundedLzyumiMatch({
    players: ["reporter"],
    filters: [1],
    budget,
    fetchHistory: async (_player, _filter, requestBudget) => {
      requestBudget.consumeHistory();
      return { games: [game("three", 10, 1), game("four", 10, 2)] };
    },
    fetchDetail: async (_source, candidate, requestBudget) => {
      requestBudget.consumeDetail();
      detailCalls.push(candidate.gameId);
      return detail("CUSTOM_GAME", 10, candidate.gameId === "three" ? 3 : 4);
    },
    isInWindow: () => true,
    sortValue: (candidate) => candidate.distance,
    matchRoster: () => assert.fail("non-5v5 games must not reach roster matching"),
    requiredMatches: 8,
    onLookupError: (failure) => lookupErrors.push(failure),
  });

  assert.deepEqual(detailCalls, ["three", "four"]);
  assert.equal(result.detailFailures, 0);
  assert.equal(result.excludedNon5v5.length, 2);
  assert.deepEqual(result.excludedNon5v5.map((entry) => entry.rosterShape.rosterShape), ["3v3", "4v4"]);
  assert.equal(lookupErrors.length, 0);
  const outcome = classifyLzyumiDiscoveryResult(result);
  assert.equal(outcome.kind, "non-5v5");
  assert.match(formatNon5v5LzyumiDiscovery(outcome), /no LP or result was applied/);
  assert.equal(classifyLzyumiDiscoveryResult({
    ...result,
    historyFailures: 1,
    detailFailures: 1,
  }).kind, "non-5v5");
});

test("a detail timeout cannot be reported as only a stale closest candidate", async () => {
  const lookupErrors = [];
  const budget = createDiscoveryRequestBudget({ historyLimit: 1, detailLimit: 1 });
  const result = await findBoundedLzyumiMatch({
    players: ["reporter"],
    filters: [1],
    budget,
    fetchHistory: async (_player, _filter, requestBudget) => {
      requestBudget.consumeHistory();
      return {
        games: [
          game("stale", 10, 214),
          game("current", 10, 1),
        ],
      };
    },
    fetchDetail: async (_source, _candidate, requestBudget) => {
      requestBudget.consumeDetail();
      throw new Error("provider detail timed out");
    },
    isInWindow: (candidate) => candidate.gameId === "current",
    sortValue: (candidate) => candidate.distance,
    matchRoster: () => assert.fail("detail never resolved"),
    requiredMatches: 8,
    onLookupError: (failure) => lookupErrors.push(failure),
  });

  assert.equal(result.closestOutOfWindow.game.gameId, "stale");
  assert.equal(result.detailFailures, 1);
  assert.equal(lookupErrors.length, 1);
  assert.deepEqual(classifyLzyumiDiscoveryResult(result), {
    kind: "provider-incomplete",
    historyFailures: 0,
    detailFailures: 1,
  });
});

test("source identity requires the full Riot ID and rejects server or openId mismatches", () => {
  const player = {
    riotName: "Synthetic Player",
    riotTag: "TEST",
    chinaServerId: 1,
    openId: "synthetic-open-id",
  };
  const matches = (resolved, name, tag) => resolved === `${name}#${tag}`;
  const valid = {
    player,
    profile: { battleInfo: { nameInfoNew: "Synthetic Player#TEST", openId: "synthetic-open-id", areaId: 1 } },
    openId: "synthetic-open-id",
    areaId: 1,
    resolvedRiotIdMatches: matches,
  };

  assert.equal(sourceMatchesExpectedIdentity(valid), true);
  assert.equal(sourceMatchesExpectedIdentity({ ...valid, player: { ...player, openId: null } }), false);
  assert.equal(sourceMatchesExpectedIdentity({ ...valid, openId: "other-open-id" }), false);
  assert.equal(sourceMatchesExpectedIdentity({ ...valid, areaId: 14 }), false);
  assert.equal(sourceMatchesExpectedIdentity({
    ...valid,
    profile: { battleInfo: { ...valid.profile.battleInfo, areaId: 14 } },
  }), false);
  assert.equal(sourceMatchesExpectedIdentity({
    ...valid,
    profile: { battleInfo: { ...valid.profile.battleInfo, areaId: undefined } },
  }), false);
  assert.equal(sourceMatchesExpectedIdentity({
    ...valid,
    player: { ...player, chinaServerId: null },
  }), false);
  assert.equal(sourceMatchesExpectedIdentity({
    ...valid,
    profile: { battleInfo: { ...valid.profile.battleInfo, nameInfoNew: "Other Player#TEST" } },
  }), false);
});

test("detail roster identity uses stable openId and server across Riot ID changes", () => {
  const player = { chinaServerId: 1, openId: "synthetic-open-id" };
  const valid = {
    player,
    detailPlayer: { openIdNow: "synthetic-open-id", translateAreaId: 1, identityOk: true },
  };

  assert.equal(detailParticipantMatchesExpectedIdentity(valid), true);
  assert.equal(detailParticipantMatchesExpectedIdentity({
    ...valid,
    player: { ...player, openId: null },
  }), false);
  assert.equal(detailParticipantMatchesExpectedIdentity({
    ...valid,
    detailPlayer: { ...valid.detailPlayer, identityOk: false },
  }), true);
  assert.equal(detailParticipantMatchesExpectedIdentity({
    ...valid,
    detailPlayer: { ...valid.detailPlayer, translateAreaId: 14 },
  }), false);
  assert.equal(detailParticipantMatchesExpectedIdentity({
    ...valid,
    detailPlayer: { ...valid.detailPlayer, translateAreaId: undefined },
  }), false);
  assert.equal(detailParticipantMatchesExpectedIdentity({
    ...valid,
    player: { ...player, chinaServerId: null },
  }), false);
  assert.equal(detailParticipantMatchesExpectedIdentity({
    ...valid,
    detailPlayer: { ...valid.detailPlayer, openIdNow: "other-open-id" },
  }), false);
});

test("request budget counts actual attempts and fails closed at each ceiling", () => {
  const budget = createDiscoveryRequestBudget({ historyLimit: 2, detailLimit: 1 });
  budget.consumeHistory();
  budget.consumeHistory();
  budget.consumeDetail();
  assert.throws(() => budget.consumeHistory(), (error) =>
    error instanceof LzyumiDiscoveryBudgetError && error.kind === "history" && error.limit === 2);
  assert.throws(() => budget.consumeDetail(), (error) =>
    error instanceof LzyumiDiscoveryBudgetError && error.kind === "detail" && error.limit === 1);
  assert.deepEqual(budget.snapshot(), {
    history: { used: 2, limit: 2 },
    detail: { used: 1, limit: 1 },
  });
});

test("bounded discovery dedupes and filters before detail, confirms custom, and stops early", async () => {
  const historyCalls = [];
  const detailCalls = [];
  const budget = createDiscoveryRequestBudget({ historyLimit: 8, detailLimit: 4 });

  const result = await findBoundedLzyumiMatch({
    players: ["reporter", "unused-fallback"],
    filters: [1, 2, 3, 4, 5, 6],
    historyConcurrency: 2,
    budget,
    reportedGameIds: ["reported"],
    fetchHistory: async (player, filter, requestBudget) => {
      requestBudget.consumeHistory();
      historyCalls.push({ player, filter });
      const games = filter === 1
        ? [game("reported", 0), game("outside", 0, 999), game("matched", 9), game("not-custom", 0, 1)]
        : filter === 2
          ? [game("not-custom", 0, 1), game("winner", 10, 2)]
          : [game(`late-${filter}`, 0, filter)];
      return { player, games };
    },
    fetchDetail: async (_source, candidate, requestBudget) => {
      requestBudget.consumeDetail();
      detailCalls.push(candidate.gameId);
      return candidate.gameId === "winner" ? detail("CUSTOM_GAME", 10) : detail("MATCHED_GAME", 10);
    },
    isInWindow: (candidate) => candidate.gameId !== "outside",
    sortValue: (candidate) => candidate.distance,
    matchRoster: (candidateDetail) => ({
      matched: Array.from({ length: candidateDetail.data.matched }, (_, index) => `p${index}`),
      missing: [],
    }),
    requiredMatches: 8,
  });

  assert.equal(result.match.game.gameId, "winner");
  assert.deepEqual(historyCalls, [
    { player: "reporter", filter: 1 },
    { player: "unused-fallback", filter: 1 },
    { player: "reporter", filter: 2 },
    { player: "unused-fallback", filter: 2 },
  ]);
  assert.deepEqual(detailCalls, ["not-custom", "winner"]);
  assert.deepEqual(result.budget, {
    history: { used: 4, limit: 8 },
    detail: { used: 2, limit: 4 },
  });
});

test("bounded discovery never exceeds two concurrent player histories", async () => {
  let active = 0;
  let peak = 0;
  const budget = createDiscoveryRequestBudget({ historyLimit: 4, detailLimit: 1 });

  await findBoundedLzyumiMatch({
    players: ["reporter", "fallback-1", "fallback-2", "fallback-3"],
    filters: [1],
    historyConcurrency: 10,
    budget,
    fetchHistory: async (_player, _filter, requestBudget) => {
      requestBudget.consumeHistory();
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      return { games: [] };
    },
    fetchDetail: async () => assert.fail("no detail expected"),
    isInWindow: () => true,
    sortValue: () => 0,
    matchRoster: () => ({ matched: [], missing: [] }),
    requiredMatches: 8,
  });

  assert.equal(peak, 2);
  assert.equal(budget.snapshot().history.used, 4);
});

test("checks roster breadth before later filters when reporter history is stale", async () => {
  const historyCalls = [];
  const detailCalls = [];
  const players = ["reporter", "fallback", "p3", "p4", "p5", "p6", "p7", "p8", "p9", "p10"];
  const budget = createDiscoveryRequestBudget({ historyLimit: 8, detailLimit: 2 });

  const result = await findBoundedLzyumiMatch({
    players,
    filters: [1, 2, 3, 4, 5, 6, 7, 8],
    historyConcurrency: 2,
    budget,
    fetchHistory: async (player, filter, requestBudget) => {
      requestBudget.consumeHistory();
      historyCalls.push({ player, filter });
      if (player === "reporter") return { player, games: [game("stale", 10, 1_293)] };
      if (player === "fallback") return { player, games: [game("shared-inhouse", 10, 1)] };
      return { player, games: [] };
    },
    fetchDetail: async (_source, candidate, requestBudget) => {
      requestBudget.consumeDetail();
      detailCalls.push(candidate.gameId);
      return detail("CUSTOM_GAME", 10);
    },
    isInWindow: (candidate) => candidate.gameId !== "stale",
    sortValue: (candidate) => candidate.distance,
    matchRoster: (candidateDetail) => ({
      matched: Array.from({ length: candidateDetail.data.matched }, (_, index) => `p${index}`),
      missing: [],
    }),
    requiredMatches: 8,
  });

  assert.equal(result.match.game.gameId, "shared-inhouse");
  assert.deepEqual(detailCalls, ["shared-inhouse"]);
  assert.equal(historyCalls.length, 8);
  assert.equal(historyCalls.every((call) => call.filter === 1), true);
  assert.deepEqual(historyCalls.map((call) => call.player), players.slice(0, 8));
});

test("prioritizes observed custom candidates across concurrent history outcomes", async () => {
  const detailCalls = [];
  const budget = createDiscoveryRequestBudget({ historyLimit: 2, detailLimit: 1 });

  const result = await findBoundedLzyumiMatch({
    players: ["reporter"],
    filters: [1, 2],
    historyConcurrency: 2,
    budget,
    fetchHistory: async (_player, filter, requestBudget) => {
      requestBudget.consumeHistory();
      return {
        games: filter === 1
          ? [game("unknown-first", 42, 0)]
          : [game("observed-custom", 10, 1)],
      };
    },
    fetchDetail: async (_source, candidate, requestBudget) => {
      requestBudget.consumeDetail();
      detailCalls.push(candidate.gameId);
      return detail(candidate.gameId === "observed-custom" ? "CUSTOM_GAME" : "MATCHED_GAME", 10);
    },
    isInWindow: () => true,
    sortValue: (candidate) => candidate.distance,
    matchRoster: (candidateDetail) => ({
      matched: Array.from({ length: candidateDetail.data.matched }, (_, index) => `p${index}`),
      missing: [],
    }),
    requiredMatches: 8,
  });

  assert.equal(result.match.game.gameId, "observed-custom");
  assert.deepEqual(detailCalls, ["observed-custom"]);
});

test("stops before the next history filter after the detail budget is exhausted", async () => {
  let historyCalls = 0;
  const budget = createDiscoveryRequestBudget({ historyLimit: 8, detailLimit: 1 });

  const result = await findBoundedLzyumiMatch({
    players: ["reporter"],
    filters: [1, 2, 3, 4, 5, 6, 7, 8],
    historyConcurrency: 2,
    budget,
    fetchHistory: async (_player, filter, requestBudget) => {
      requestBudget.consumeHistory();
      historyCalls += 1;
      return { games: [game(`candidate-${filter}`, 10, filter)] };
    },
    fetchDetail: async (_source, _candidate, requestBudget) => {
      requestBudget.consumeDetail();
      return detail("MATCHED_GAME", 10);
    },
    isInWindow: () => true,
    sortValue: (candidate) => candidate.distance,
    matchRoster: () => ({ matched: [], missing: [] }),
    requiredMatches: 8,
  });

  assert.equal(result.match, null);
  assert.equal(historyCalls, 1);
  assert.deepEqual(result.budget, {
    history: { used: 1, limit: 8 },
    detail: { used: 1, limit: 1 },
  });
});

test("provider pressure starts a cooldown without exposing provider data", () => {
  let now = 1_000;
  const cooldown = createProviderPressureCooldown({ cooldownMs: 5_000, now: () => now });
  assert.equal(cooldown.record(Object.assign(new Error("busy"), { code: "7" })), true);
  assert.throws(() => cooldown.assertAvailable(), (error) =>
    error instanceof LzyumiDiscoveryCooldownError && error.retryAfterMs === 5_000);
  now = 6_000;
  assert.doesNotThrow(() => cooldown.assertAvailable());
  assert.equal(cooldown.record(Object.assign(new Error("network rejected"), { code: "8" })), true);
  assert.throws(() => cooldown.assertAvailable(), LzyumiDiscoveryCooldownError);
  now = 11_000;
  assert.equal(cooldown.record(Object.assign(new Error("auth"), { code: "6" })), false);
});
