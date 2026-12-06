import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("China Stats durable refresh jobs are leased, bounded, retryable, and atomically finalized", async () => {
  const [runtime, migration] = await Promise.all([
    readFile("lib/china-stats-refresh-jobs.ts", "utf8"),
    readFile("prisma/migrations/20261206143000_add_china_stats_snapshot_foundation/migration.sql", "utf8"),
  ]);
  assert.match(runtime, /PROFILE_JOB_REQUESTER_LIMIT = 6/);
  assert.match(runtime, /PROFILE_JOB_QUEUE_LIMIT = 50/);
  assert.match(runtime, /PROFILE_JOB_MAX_ATTEMPTS = 3/);
  assert.ok((runtime.match(/requesterCount >= PROFILE_JOB_REQUESTER_LIMIT/g) ?? []).length >= 2);
  assert.match(runtime, /pg_advisory_xact_lock/);
  assert.match(runtime, /FOR UPDATE OF job SKIP LOCKED/);
  assert.match(runtime, /lease_token_hash = \$\{sha256\(leaseToken\)\}/);
  assert.match(runtime, /status: "PENDING"[\s\S]*nextAttemptAt/);
  assert.match(runtime, /storeChinaStatsSnapshot\([\s\S]*transaction,/);
  assert.match(runtime, /terminalCode: "SNAPSHOT_REPLACED"/);
  assert.match(runtime, /terminalCode: "DETAIL_REPLACED"/);
  assert.match(migration, /china_stats_refresh_jobs_one_active_profile_idx/);
  assert.match(migration, /china_stats_refresh_jobs_one_active_detail_idx/);
});

test("worker authentication precedes refresh parsing and ordinary users see only bounded status", async () => {
  const [internalRoute, statusRoute] = await Promise.all([
    readFile("app/api/jobs/china-stats-refresh/route.ts", "utf8"),
    readFile("app/api/china-stats/refresh/route.ts", "utf8"),
  ]);
  assert.ok(internalRoute.indexOf("unauthorizedReportWorker(request)") < internalRoute.indexOf("readBody(request)"));
  assert.match(internalRoute, /MAX_BODY_BYTES = 512 \* 1024/);
  assert.match(internalRoute, /normalizeChinaStatsBrokerProfilePreview/);
  assert.match(internalRoute, /normalizeChinaStatsBrokerSnapshotResult/);
  assert.match(internalRoute, /normalizeChinaStatsBrokerDetailResult/);
  assert.doesNotMatch(internalRoute, /console\.(?:log|error)\([^\n]*(?:body|snapshot|profile|detail)/);

  assert.match(statusRoute, /getAccountFromRequest/);
  assert.match(statusRoute, /hasChinaStatsPreviewAccess/);
  assert.match(statusRoute, /inspectChinaStatsRefreshJob/);
  assert.doesNotMatch(statusRoute, /openId|providerGameId|leaseToken/);
});

test("KOOK and ECL refresh work stays ahead of China Stats profile and detail jobs", async () => {
  const [worker, lookup, detail, client] = await Promise.all([
    readFile("report-engine/worker.js", "utf8"),
    readFile("app/api/china-stats/lookup/route.ts", "utf8"),
    readFile("app/api/china-stats/detail/route.ts", "utf8"),
    readFile("app/labs/china-stats/ChinaStatsLiveLookupClient.tsx", "utf8"),
  ]);
  assert.match(worker, /const processedInhouseReport = await processNextJob\(\);/);
  assert.match(worker, /if \(!processedInhouseReport\)[\s\S]*const processedViewerRefresh = await processNextViewerRefreshJob\(\);[\s\S]*if \(!processedViewerRefresh\)[\s\S]*await processNextChinaStatsRefreshJob\(\);/);
  assert.match(worker, /job\.kind === "DETAIL"/);
  assert.match(worker, /action: "PROFILE_READY"/);
  assert.match(worker, /action: "SUCCEEDED"/);
  assert.match(worker, /action: "DETAIL_SUCCEEDED"/);
  assert.match(lookup, /enqueueChinaStatsProfileRefresh/);
  assert.match(lookup, /stale-but-displayable snapshot remains useful/);
  assert.match(detail, /enqueueChinaStatsDetailRefresh/);
  assert.match(detail, /error instanceof ChinaStatsRefreshJobError/);
  assert.match(client, /\/api\/china-stats\/refresh/);
  assert.match(client, /waitForRefresh/);
  assert.match(client, /waitForDetailRefresh/);
});

test("China Stats queue integration does not enter existing ECL or KOOK write boundaries", async () => {
  const boundaries = await Promise.all([
    readFile("app/api/lzyumi-sign/route.ts", "utf8"),
    readFile("app/api/hub/lzyumi-refresh-permits/route.ts", "utf8"),
    readFile("app/api/hub/lzyumi-viewer-refresh-jobs/route.ts", "utf8"),
    readFile("app/api/jobs/inhouse-report/route.ts", "utf8"),
    readFile("app/api/kook/inhouse/report/route.ts", "utf8"),
  ]);
  assert.doesNotMatch(boundaries.join("\n"), /china-stats-refresh|ChinaStatsRefresh/);
});
