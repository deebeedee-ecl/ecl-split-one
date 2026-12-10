"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const http = require("node:http");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");

const {
  enrichRankedHistory,
  finalizeWithReplay,
  processViewerRefreshJob,
  projectViewerRefreshSnapshot,
  validateViewerRefreshClaim,
  viewerRefreshPreviewHeaders,
} = require("../viewer-refresh-worker.cjs");
const { createHash } = require("node:crypto");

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

function detailResponse(champion, overrides = {}) {
  const player = {
    openIdNow: job.target.openId, translateAreaId: 1, detailChampionId: champion,
    nickNameStr: "SyntheticTarget#T100", scoreInfo: "01 / 0 / 9",
    zhuangbei1: 1001, zhuangbei2: 0, zhuangbei3: null, zhuangbei4: "1234",
    zhuangbei5: 0, zhuangbei6: 0, zhuangbei7: 3340, secret: "exclude",
    ...overrides,
  };
  const others = Array.from({ length: 9 }, (_, index) => ({ openIdNow: `other-${index}` }));
  return { code: 1, data: { gameType: "MATCHED_GAME", wgBattleDetailInfo: [...others, player] } };
}

function openClaim(knownRankedDetails = []) {
  return { ...job, leaseExpiresAt: new Date(Date.now() + 120_000).toISOString(), knownRankedDetails };
}

async function processWithDetail(claim, raw, fetchDetail) {
  return processViewerRefreshJob({
    job: claim, lookupProvider: async () => raw, fetchDetail,
    finalize: async input => input.outcome,
  });
}

test("collects only verified participant K/D/A and seven final slots for both queues", async () => {
  const raw = provider();
  raw.queues.SOLO_DUO.value.data[0].rankedDetail = { kda: "99/1/1" };
  raw.profile.data[0].rankedDetail = { kda: "99/1/1" };
  const calls = [];
  const result = await processWithDetail(openClaim(), raw, async input => {
    calls.push(input.gameId);
    assert.equal(input.areaId, job.target.chinaServerId);
    assert.equal(input.openId, job.target.openId);
    assert.ok(input.signal instanceof AbortSignal);
    const isSolo = input.gameId === "solo-game";
    const response = detailResponse(isSolo ? 1 : 2);
    response.data.queueId = isSolo ? 420 : 440;
    response.data.gameId = input.gameId;
    return response;
  });
  assert.equal(result.status, "SUCCEEDED");
  assert.deepEqual(calls, ["solo-game", "flex-game"]);
  for (const queue of [result.snapshot.soloResponse, result.snapshot.flexResponse]) {
    assert.deepEqual(queue.data[0].rankedDetail, {
      kda: "1/0/9", itemIds: ["1001", null, null, "1234", null, null, "3340"],
    });
  }
  assert.equal(result.snapshot.profileResponse.data[0].rankedDetail, undefined);
  assert.equal(JSON.stringify(result).includes('"secret"'), false);
});

test("keeps genuine score and equipment independently and never fills absent slots", async () => {
  const result = await processWithDetail(openClaim(), provider(), async ({ gameId }) =>
    gameId === "solo-game"
      ? detailResponse(1, { zhuangbei4: undefined, scoreInfo: "0/0/0" })
      : detailResponse(2, { scoreInfo: "4.5" }));
  assert.deepEqual(result.snapshot.soloResponse.data[0].rankedDetail, { kda: "0/0/0" });
  assert.deepEqual(result.snapshot.flexResponse.data[0].rankedDetail, {
    itemIds: ["1001", null, null, "1234", null, null, "3340"],
  });
});

test("omits ambiguous, mismatched, incomplete or unsuccessful match evidence", async () => {
  const alterations = [
    response => { response.data.gameId = "wrong-match"; },
    response => { response.data.queueId = 440; },
    response => { response.data.areaId = 2; },
    response => { response.data.gameType = "CUSTOM_GAME"; },
    response => { response.data.wgBattleDetailInfo.pop(); },
    response => { response.data.wgBattleDetailInfo[0].openIdNow = job.target.openId; },
    response => { response.data.wgBattleDetailInfo[9].detailChampionId = 2; },
    response => { response.data.wgBattleDetailInfo[9].openIdNow = "another"; },
    response => { response.data.wgBattleDetailInfo[9].translateAreaId = 2; },
    response => { response.data.wgBattleDetailInfo[9].nickNameStr = "Different#100"; },
    response => { response.code = 5; },
  ];
  for (const alter of alterations) {
    const raw = provider();
    raw.queues.FLEX.value.data = [];
    raw.queues.SOLO_DUO.value.data[0].rankedDetail = { kda: "9/9/9" };
    const result = await processWithDetail(openClaim(), raw, async () => {
      const response = detailResponse(1);
      alter(response);
      return response;
    });
    assert.equal(result.status, "SUCCEEDED");
    assert.equal(result.snapshot.soloResponse.data[0].rankedDetail, undefined);
  }
});

test("skips complete exact matches and ambiguous queue rows, then fills newer and missing games", async () => {
  const completeKey = createHash("sha256")
    .update(JSON.stringify([1, job.target.openId, "solo", "1", "solo-game"])).digest("hex");
  const raw = provider();
  raw.queues.SOLO_DUO.value.data.push({ gameId: "in-both", championId: 1 }, { gameId: "new", championId: 1 });
  raw.queues.FLEX.value.data.push({ gameId: "in-both", championId: 1 });
  const calls = [];
  const result = await processWithDetail(openClaim([completeKey]), raw, async ({ gameId }) => {
    calls.push(gameId);
    return detailResponse(gameId === "new" ? 1 : 2);
  });
  assert.deepEqual(calls, ["new", "flex-game"]);
  assert.equal(result.snapshot.soloResponse.data[0].rankedDetail, undefined);
  assert.equal(result.snapshot.soloResponse.data[2].rankedDetail.kda, "1/0/9");
});

test("bounds per-queue calls, lease margin, elapsed time and provider outages", async () => {
  const raw = provider();
  for (const queue of ["SOLO_DUO", "FLEX"]) {
    raw.queues[queue].value.data = Array.from({ length: 20 }, (_, i) => ({ gameId: queue + i, championId: 1 }));
  }
  const claim = openClaim();
  let count = 0;
  await processWithDetail(claim, raw, async () => { count++; return detailResponse(1); });
  assert.equal(count, 40);
  for (const failure of [async () => ({ code: 5 }), async () => { throw new Error("offline"); }]) {
    count = 0;
    const result = await processWithDetail(claim, raw, async () => { count++; return failure(); });
    assert.equal(result.status, "SUCCEEDED");
    assert.equal(count, 1);
  }
  count = 0;
  await processWithDetail(claim, raw, async () => { count++; return { code: 2 }; });
  assert.equal(count, 40);
  let time = Date.now();
  const snapshot = projectViewerRefreshSnapshot(claim, raw);
  count = 0;
  await enrichRankedHistory(claim, snapshot, async () => {
    count++;
    time += 3_000;
    return detailResponse(1);
  }, () => time);
  assert.equal(count, 15);
  const collected = [...snapshot.soloResponse.data, ...snapshot.flexResponse.data].filter(game => game.rankedDetail);
  assert.equal(collected.length, 14);
  count = 0;
  const shortLease = { ...claim, leaseExpiresAt: new Date(Date.now() + 5_000).toISOString() };
  for (const skipped of [job, { ...claim, knownRankedDetails: undefined }, shortLease]) {
    const result = await processWithDetail(skipped, raw, async () => { count++; return detailResponse(1); });
    assert.equal(result.status, "SUCCEEDED");
  }
  assert.equal(count, 0);
});

test("aborts a stalled optional request and does not start another after the deadline", async () => {
  const time = Date.now();
  const claim = { ...openClaim(), leaseExpiresAt: new Date(time + 15_025).toISOString() };
  const snapshot = projectViewerRefreshSnapshot(claim, provider());
  let signal;
  let calls = 0;
  await enrichRankedHistory(claim, snapshot, input => {
    calls++;
    signal = input.signal;
    return new Promise(() => {});
  }, () => time);
  assert.equal(signal.aborted, true);
  assert.equal(calls, 1);
  assert.equal(snapshot.soloResponse.data[0].rankedDetail, undefined);
});

test("rotates overdue games and queue priority while continuing past match-specific misses", async () => {
  const raw = provider();
  for (const queue of ["SOLO_DUO", "FLEX"]) {
    raw.queues[queue].value.data = Array.from({ length: 20 }, (_, i) => ({ gameId: queue + i, championId: 1 }));
  }
  const seen = new Set();
  const startingQueues = new Set();
  for (let i = 0; i < 32; i++) {
    const claim = { ...openClaim(), id: "synthetic-job-" + i };
    const calls = [];
    const snapshot = projectViewerRefreshSnapshot(claim, raw);
    let time = Date.now();
    await enrichRankedHistory(claim, snapshot, async ({ gameId }) => {
      calls.push(gameId);
      seen.add(gameId);
      time += 3_000;
      return gameId.endsWith("0") ? { code: 2 } : detailResponse(1);
    }, () => time);
    assert.equal(calls.length, 15);
    assert.ok(snapshot.soloResponse.data.some(game => game.rankedDetail));
    assert.ok(snapshot.flexResponse.data.some(game => game.rankedDetail));
    startingQueues.add(calls[0].startsWith("FLEX") ? "flex" : "solo");
  }
  assert.equal(startingQueues.size, 2);
  assert.equal(seen.size, 40);
});

test("viewer-only worker claims and finalizes one refresh against isolated site and provider fixtures", async t => {
  const raw = provider();
  const claim = openClaim();
  const siteCalls = [];
  const detailCalls = [];
  const previewHeaders = [];
  let finalized;
  const server = http.createServer(async (request, response) => {
    previewHeaders.push(request.headers["x-vercel-protection-bypass"]);
    const url = new URL(request.url, "http://localhost");
    let payload;
    if (url.pathname === "/api/jobs/lzyumi-viewer-refresh") {
      siteCalls.push([request.method, request.headers["x-ecl-report-engine-secret"]]);
      if (request.method === "POST") {
        let body = "";
        for await (const chunk of request) body += chunk;
        finalized = JSON.parse(body);
        payload = { result: { status: "COMPLETED", terminalCode: "SNAPSHOT_REPLACED" } };
      } else {
        payload = { job: claim };
      }
    } else if (url.pathname === "/fixture/info") {
      const filter = url.searchParams.get("filter");
      payload = filter === "1" ? raw.profile : raw.queues[filter === "2" ? "SOLO_DUO" : "FLEX"].value;
    } else if (url.pathname === "/fixture/info/getPlayerRecentStat") {
      payload = raw.recent.value;
    } else if (url.pathname === "/fixture/info/findOrderDetailInfoAll") {
      const id = url.searchParams.get("gameId");
      detailCalls.push([id, url.searchParams.get("areaId"), url.searchParams.get("openId")]);
      payload = detailResponse(id === "solo-game" ? 1 : 2);
    } else {
      siteCalls.push([request.method, url.pathname]);
      response.statusCode = 404;
      payload = {};
    }
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify(payload));
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = "http://127.0.0.1:" + server.address().port;
  await promisify(execFile)(process.execPath, ["worker.js", "--viewer-refresh-only", "--once"], {
    cwd: path.resolve(__dirname, ".."),
    timeout: 10_000,
    env: {
      ...process.env,
      ECL_SITE_URL: origin,
      ECL_REPORT_ENGINE_SECRET: "worker-test-secret",
      VERCEL_AUTOMATION_BYPASS_SECRET: "synthetic-automation-credential",
      ECL_FEATURE_FLAG_PROVIDER: "",
      LZYUMI_VIEWER_REFRESH_ENABLED: "true",
      REPORT_ENGINE_FETCH_MODE: "direct",
      REPORT_ENGINE_LZYUMI_BASE: origin + "/fixture",
      REPORT_ENGINE_LZYUMI_TOKENSTR: "fixture-token",
      REPORT_ENGINE_PROXY_URL: "", REPORT_ENGINE_PROXY_SERVER: "",
      NO_PROXY: "127.0.0.1",
      CHINA_STATS_BROKER_ENABLED: "false",
    },
  });
  assert.deepEqual(siteCalls, [["GET", "worker-test-secret"], ["POST", "worker-test-secret"]]);
  assert.ok(previewHeaders.every(value => value === undefined));
  assert.deepEqual(detailCalls, [
    ["solo-game", "1", claim.target.openId], ["flex-game", "1", claim.target.openId],
  ]);
  assert.equal(finalized.outcome.status, "SUCCEEDED");
  assert.equal(finalized.outcome.snapshot.flexResponse.data[0].rankedDetail.kda, "1/0/9");
  assert.equal(finalized.outcome.snapshot.soloResponse.data[0].rankedDetail.itemIds[6], "3340");
});

test("attaches the Vercel credential only to the isolated viewer job endpoint on the configured HTTPS deployment", () => {
  const options = {
    viewerOnly: true,
    siteUrl: "https://fixture-branch-team.vercel.app",
    pathname: "/api/jobs/lzyumi-viewer-refresh",
    automationSecret: "synthetic-automation-credential",
  };
  assert.deepEqual(viewerRefreshPreviewHeaders(options), {
    "x-vercel-protection-bypass": "synthetic-automation-credential",
  });
  for (const override of [
    { viewerOnly: false }, { automationSecret: "" },
    { pathname: "/api/jobs/inhouse-report" }, { pathname: "https://another.vercel.app" },
    { siteUrl: "http://fixture-branch.vercel.app" }, { siteUrl: "https://fixture.vercel.app.evil.test" },
    { siteUrl: "https://fixture.vercel.app@external.test" }, { siteUrl: "https://user@fixture.vercel.app" },
    { siteUrl: "https://fixture.vercel.app:444" }, { siteUrl: "https://fixture.vercel.app/path" },
    { siteUrl: "https://fixture.vercel.app?query" }, { siteUrl: "https://fixture.vercel.app#fragment" },
    { siteUrl: "https://external.test" }, { siteUrl: "" },
  ]) {
    assert.deepEqual(viewerRefreshPreviewHeaders({ ...options, ...override }), {});
  }
});

test("viewer-only requests stop at a protection redirect", async t => {
  const paths = [];
  const server = http.createServer((request, response) => {
    paths.push(request.url);
    response.writeHead(302, { Location: "/redirect-destination" }).end();
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const env = {
    ...process.env,
    ECL_SITE_URL: "http://127.0.0.1:" + server.address().port,
    ECL_FEATURE_FLAG_PROVIDER: "",
    ECL_REPORT_ENGINE_SECRET: "synthetic-worker-credential",
    VERCEL_AUTOMATION_BYPASS_SECRET: "synthetic-automation-credential",
    REPORT_ENGINE_FETCH_MODE: "direct", REPORT_ENGINE_LZYUMI_TOKENSTR: "synthetic-service-credential",
    LZYUMI_VIEWER_REFRESH_ENABLED: "true", NO_PROXY: "127.0.0.1",
  };
  await assert.rejects(promisify(execFile)(process.execPath, ["worker.js", "--viewer-refresh-only", "--once"], {
    cwd: path.resolve(__dirname, ".."), env, timeout: 10_000,
  }), error => error.code === 1 && error.stderr.includes("302"));
  assert.deepEqual(paths, ["/api/jobs/lzyumi-viewer-refresh"]);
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
