"use strict";

const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const http = require("node:http");
const path = require("node:path");
const test = require("node:test");

test("default worker polls inhouse and viewer refresh, even with the retired refresh flag set", async (t) => {
  const paths = [];
  let finish;
  const enoughRequests = new Promise((resolve) => { finish = resolve; });
  const server = http.createServer((req, res) => {
    paths.push(req.url.split("?")[0]);
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ job: null }));
    if (paths.length === 4) finish();
  });
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const child = spawn(process.execPath, ["worker.js"], {
    cwd: path.resolve(__dirname, ".."),
    env: {
      ...process.env,
      ECL_SITE_URL: base,
      ECL_REPORT_ENGINE_SECRET: "synthetic-job-credential",
      ECL_FEATURE_FLAG_PROVIDER: "environment",
      CHINA_STATS_BROKER_ENABLED: "false",
      CHINA_STATS_SNAPSHOT_REFRESH_ENABLED: "true",
      LZYUMI_VIEWER_REFRESH_ENABLED: "true",
      REPORT_ENGINE_MATCH_SOURCE: "lzyumi",
      REPORT_ENGINE_LZYUMI_BASE: base,
      REPORT_ENGINE_LZYUMI_TOKENSTR: "synthetic-provider-credential",
      REPORT_ENGINE_FETCH_MODE: "direct",
      REPORT_ENGINE_POLL_MS: "20",
      NO_PROXY: "127.0.0.1",
    },
    stdio: "ignore",
  });
  const stopped = new Promise((resolve) => child.once("close", resolve));
  let timeout;
  t.after(async () => {
    clearTimeout(timeout);
    child.kill();
    await stopped;
    await new Promise((resolve) => server.close(resolve));
  });
  await Promise.race([
    enoughRequests,
    stopped.then(() => { throw new Error("Worker exited before polling both queues."); }),
    new Promise((_, reject) => {
      timeout = setTimeout(() => reject(new Error("Timed out waiting for two full idle polls.")), 10_000);
      child.once("error", reject);
    }),
  ]);
  assert.deepEqual(paths.slice(0, 4), [
    "/api/jobs/inhouse-report", "/api/jobs/lzyumi-viewer-refresh",
    "/api/jobs/inhouse-report", "/api/jobs/lzyumi-viewer-refresh",
  ]);
});
