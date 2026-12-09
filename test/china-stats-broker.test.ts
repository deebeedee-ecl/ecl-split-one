import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("China Stats lookup, history, and detail routes are authenticated read-only broker boundaries", async () => {
  const [lookup, history, detail] = await Promise.all([
    readFile("app/api/china-stats/lookup/route.ts", "utf8"),
    readFile("app/api/china-stats/history/route.ts", "utf8"),
    readFile("app/api/china-stats/detail/route.ts", "utf8"),
  ]);
  for (const source of [lookup, history, detail]) {
    assert.match(source, /export async function POST/);
    assert.match(source, /getAccountFromRequest/);
    assert.match(source, /hasChinaStatsPreviewAccess/);
    assert.match(source, /chinaStatsBrokerSubject/);
    assert.match(source, /Cache-Control[\s\S]*no-store/);
    assert.match(source, /runtime = "nodejs"/);
    assert.doesNotMatch(source, /export async function GET/);
    assert.doesNotMatch(source, /prisma|create\(|update\(|delete\(|upsert\(/);
    assert.doesNotMatch(source, /REPORT_ENGINE_LZYUMI_TOKENSTR|lzyumitokenstr|openId|a\.2025lol\.top|l\.lzyumi\.top/i);
  }
  assert.match(lookup, /maxDuration = 60/);
  assert.match(history, /maxDuration = 60/);
  assert.match(detail, /maxDuration = 30/);
  assert.match(lookup, /lookupChinaStatsProfileThroughBroker/);
  assert.match(history, /loadChinaStatsHistoryThroughBroker/);
  assert.match(detail, /loadChinaStatsDetailThroughBroker/);
  assert.match(lookup, /Server-Timing/);
  assert.match(history, /Server-Timing/);
});

test("web broker client keeps its shared secret server-only and returns normalized DTOs", async () => {
  const [source, registry] = await Promise.all([
    readFile("lib/china-stats-broker.ts", "utf8"),
    readFile("report-engine/feature-flags/registry.json", "utf8"),
  ]);
  assert.match(source, /import "server-only"/);
  assert.match(source, /china-stats\.broker/);
  assert.match(registry, /CHINA_STATS_BROKER_ENABLED/);
  assert.match(source, /CHINA_STATS_BROKER_URL/);
  assert.match(source, /CHINA_STATS_BROKER_SECRET/);
  assert.match(source, /createHmac\("sha256"/);
  assert.match(source, /Authorization: `Bearer \$\{configuration\.secret\}`/);
  assert.match(source, /normalizeChinaStatsLiveProfile/);
  assert.match(source, /normalizeChinaStatsLiveHistory/);
  assert.match(source, /normalizeChinaStatsLiveDetail/);
  assert.match(source, /BROKER_LOOKUP_TIMEOUT_MS = 50_000/);
  assert.match(source, /BROKER_HISTORY_TIMEOUT_MS = 45_000/);
  assert.match(source, /BROKER_DETAIL_TIMEOUT_MS = 25_000/);
  assert.match(source, /BROKER_GAME_FINDER_TIMEOUT_MS = 120_000/);
  assert.match(source, /pathName: "game-finder\/search"/);
  assert.match(source, /searchCustomGamesThroughBroker/);
  assert.match(source, /AbortSignal\.timeout\(timeoutMs\)/);
  assert.match(source, /url\.protocol !== "https:"/);
  assert.doesNotMatch(source, /NEXT_PUBLIC_/);
  assert.doesNotMatch(source, /a\.2025lol\.top|l\.lzyumi\.top|REPORT_ENGINE_LZYUMI_TOKENSTR|lzyumitokenstr/i);
});

test("China Stats no longer exposes the withdrawn signed provider route", async () => {
  const client = await readFile("app/labs/china-stats/ChinaStatsLiveLookupClient.tsx", "utf8");
  assert.doesNotMatch(client, /\/api\/china-stats\/sign|fetchLzyumiBrowserResponse|ChinaStatsSigningInput/);
  assert.match(client, /\/api\/china-stats\/lookup/);
  assert.match(client, /\/api\/china-stats\/history/);
  assert.match(client, /\/api\/china-stats\/detail/);
  await assert.rejects(readFile("app/api/china-stats/sign/route.ts", "utf8"), /ENOENT/);
  await assert.rejects(readFile("lib/china-stats-signing.ts", "utf8"), /ENOENT/);
});

test("broker runtime remains opt-in and documents only variable names", async () => {
  const [worker, example] = await Promise.all([
    readFile("report-engine/worker.js", "utf8"),
    readFile(".env.example", "utf8"),
  ]);
  assert.match(worker, /resolveBooleanFeatureFlag\("china-stats\.broker"\)/);
  assert.match(worker, /CHINA_STATS_BROKER_SECRET/);
  assert.match(worker, /maxUniqueDetails: 5/);
  assert.match(worker, /startChinaStatsBrokerIfEnabled/);
  assert.match(worker, /findCustomGames: chinaStatsBrokerFindCustomGames/);
  assert.match(worker, /filters: LZYUMI_FILTERS/);
  assert.match(worker, /selectGameFinderCandidates/);
  assert.match(example, /^CHINA_STATS_BROKER_ENABLED=/m);
  assert.match(example, /^CHINA_STATS_BROKER_URL=/m);
  assert.match(example, /^CHINA_STATS_BROKER_SECRET=/m);
  assert.match(example, /^CHINA_STATS_SNAPSHOT_READ_ENABLED=false$/m);
  assert.match(example, /^CHINA_STATS_SNAPSHOT_REFRESH_ENABLED=false$/m);
  assert.match(example, /^CHINA_STATS_SNAPSHOT_SECRET=$/m);
});
