import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  CHINA_STATS_LOOKUP_MAX_UNCACHED_DETAILS,
  CHINA_STATS_LOOKUP_SESSION_TTL_MS,
  CHINA_STATS_RESEARCH_RETENTION_MS,
  CHINA_STATS_SNAPSHOT_DISPLAY_MAX_AGE_MS,
  CHINA_STATS_SNAPSHOT_FRESH_MS,
  canDisplayChinaStatsSnapshot,
  chinaStatsResearchRetentionExpired,
  chinaStatsSnapshotFreshness,
  normalizeChinaStatsSubjectIdentity,
  shouldQueueChinaStatsSnapshotRefresh,
} from "../lib/china-stats-snapshot-policy.ts";

const hour = 60 * 60 * 1000;
const day = 24 * hour;
const now = new Date("2026-12-06T12:00:00.000Z");

test("snapshot freshness serves six-hour data and bounds stale fallback to seven days", () => {
  assert.equal(CHINA_STATS_SNAPSHOT_FRESH_MS, 6 * hour);
  assert.equal(CHINA_STATS_SNAPSHOT_DISPLAY_MAX_AGE_MS, 7 * day);
  assert.equal(chinaStatsSnapshotFreshness(null, now), "missing");
  assert.equal(chinaStatsSnapshotFreshness(new Date(now.getTime() - 6 * hour), now), "fresh");
  assert.equal(chinaStatsSnapshotFreshness(new Date(now.getTime() - 6 * hour - 1), now), "stale");
  assert.equal(chinaStatsSnapshotFreshness(new Date(now.getTime() - 7 * day), now), "stale");
  assert.equal(chinaStatsSnapshotFreshness(new Date(now.getTime() - 7 * day - 1), now), "expired");
  assert.equal(chinaStatsSnapshotFreshness("not-a-date", now), "expired");
  assert.equal(chinaStatsSnapshotFreshness(new Date(now.getTime() + 60_001), now), "expired");

  for (const freshness of ["fresh", "stale"] as const) {
    assert.equal(canDisplayChinaStatsSnapshot(freshness), true);
  }
  for (const freshness of ["missing", "expired"] as const) {
    assert.equal(canDisplayChinaStatsSnapshot(freshness), false);
  }
  assert.equal(shouldQueueChinaStatsSnapshotRefresh("fresh"), false);
  assert.equal(shouldQueueChinaStatsSnapshotRefresh("stale"), true);
  assert.equal(shouldQueueChinaStatsSnapshotRefresh("missing"), true);
  assert.equal(shouldQueueChinaStatsSnapshotRefresh("expired"), true);
});

test("research retention and lookup budgets match the approved bounded policy", () => {
  assert.equal(CHINA_STATS_RESEARCH_RETENTION_MS, 7 * day);
  assert.equal(CHINA_STATS_LOOKUP_SESSION_TTL_MS, 15 * 60 * 1000);
  assert.equal(CHINA_STATS_LOOKUP_MAX_UNCACHED_DETAILS, 5);
  assert.equal(
    chinaStatsResearchRetentionExpired(new Date(now.getTime() - 7 * day), now),
    false,
  );
  assert.equal(
    chinaStatsResearchRetentionExpired(new Date(now.getTime() - 7 * day - 1), now),
    true,
  );
});

test("portable subjects require an exact full Riot ID on Ionia or Super Server", () => {
  assert.deepEqual(normalizeChinaStatsSubjectIdentity(" Synthetic Player # 123 ", 1), {
    areaId: 1,
    riotId: "Synthetic Player#123",
    normalizedRiotId: "syntheticplayer#123",
  });
  assert.deepEqual(normalizeChinaStatsSubjectIdentity("峡谷玩家#987", 31), {
    areaId: 31,
    riotId: "峡谷玩家#987",
    normalizedRiotId: "峡谷玩家#987",
  });
  assert.equal(normalizeChinaStatsSubjectIdentity("MissingTag", 1), null);
  assert.equal(normalizeChinaStatsSubjectIdentity("Player#123", 14), null);
});

test("snapshot schema is additive, private, identity-stable, and cross-instance durable", async () => {
  const [schema, migration] = await Promise.all([
    readFile("prisma/schema.prisma", "utf8"),
    readFile(
      "prisma/migrations/20261206143000_add_china_stats_snapshot_foundation/migration.sql",
      "utf8",
    ),
  ]);

  for (const model of [
    "ChinaStatsSubject",
    "ChinaStatsSubjectAlias",
    "ChinaStatsSnapshot",
    "ChinaStatsMatchReference",
    "ChinaStatsRefreshJob",
    "ChinaStatsLookupSession",
  ]) {
    assert.match(schema, new RegExp(`model ${model} \\{`));
  }
  assert.match(migration, /UNIQUE INDEX china_stats_subjects_area_open_id_key/);
  assert.match(migration, /UNIQUE INDEX china_stats_subject_aliases_area_riot_id_key/);
  assert.match(migration, /UNIQUE INDEX china_stats_refresh_jobs_one_active_profile_idx/);
  assert.match(migration, /UNIQUE INDEX china_stats_refresh_jobs_one_active_detail_idx/);
  assert.match(migration, /requested_detail_handles[\s\S]*jsonb_array_length[\s\S]*<= 5/);
  assert.match(migration, /REVOKE ALL PRIVILEGES ON TABLE[\s\S]*FROM PUBLIC, anon, authenticated/);
  assert.doesNotMatch(migration, /AccountProfile|InhouseSession|InhouseReportJob/);
});

test("snapshot flags fail closed and remain separate from existing broker and ECL flows", async () => {
  const [config, example, sign, ownerPermit, viewerRefresh, inhouseJob, worker] = await Promise.all([
    readFile("lib/china-stats-snapshot-config.ts", "utf8"),
    readFile(".env.example", "utf8"),
    readFile("app/api/lzyumi-sign/route.ts", "utf8"),
    readFile("app/api/hub/lzyumi-refresh-permits/route.ts", "utf8"),
    readFile("app/api/hub/lzyumi-viewer-refresh-jobs/route.ts", "utf8"),
    readFile("app/api/jobs/inhouse-report/route.ts", "utf8"),
    readFile("report-engine/worker.js", "utf8"),
  ]);

  assert.match(config, /CHINA_STATS_SNAPSHOT_READ_ENABLED/);
  assert.match(config, /CHINA_STATS_SNAPSHOT_REFRESH_ENABLED/);
  assert.match(config, /return value\?\.trim\(\)\.toLowerCase\(\) === "true"/);
  assert.match(config, /isChinaStatsSnapshotReadEnabled\(environment\)[\s\S]*CHINA_STATS_SNAPSHOT_REFRESH_ENABLED/);
  assert.match(example, /^CHINA_STATS_SNAPSHOT_READ_ENABLED=false$/m);
  assert.match(example, /^CHINA_STATS_SNAPSHOT_REFRESH_ENABLED=false$/m);
  assert.match(example, /^CHINA_STATS_SNAPSHOT_SECRET=$/m);

  const existingEclBoundaries = `${sign}\n${ownerPermit}\n${viewerRefresh}\n${inhouseJob}`;
  assert.doesNotMatch(existingEclBoundaries, /china-stats-snapshot|china-stats-preview-access/i);
  assert.match(worker, /REPORT_ENGINE_FETCH_MODE/);
  assert.match(worker, /await processNextJob\(\);[\s\S]*await processNextViewerRefreshJob\(\);[\s\S]*await processNextChinaStatsRefreshJob\(\);/);
  assert.match(worker, /CHINA_STATS_SNAPSHOT_REFRESH_ENABLED/);
});

test("snapshot recovery rehearsal stays local, disposable, and plan-neutral", async () => {
  const [script, packageJson, runbook] = await Promise.all([
    readFile("scripts/china-stats-snapshot-recovery-check.ps1", "utf8"),
    readFile("package.json", "utf8"),
    readFile("docs/RUNBOOK.md", "utf8"),
  ]);

  assert.match(script, /docker image inspect \$PostgresImage/);
  assert.match(script, /--tmpfs \/var\/lib\/postgresql\/data/);
  assert.match(script, /--publish '127\.0\.0\.1::5432'/);
  assert.match(script, /pg_dump[\s\S]*pg_restore/);
  assert.match(script, /sourceSchemaHash -ne \$restoredSchemaHash/);
  assert.match(script, /sourceDataHash -ne \$restoredDataHash/);
  assert.match(script, /anon_has_any[\s\S]*authenticated_has_any/);
  assert.match(script, /finally \{[\s\S]*docker stop \$containerName/);
  assert.doesNotMatch(script, /docker pull|railway|supabase/i);
  assert.match(
    packageJson,
    /"china-stats:snapshot:recovery-check": "powershell [^"]+china-stats-snapshot-recovery-check\.ps1"/,
  );
  assert.match(runbook, /must not enable a paid\s+backup feature or upgrade a hosting plan/);
  assert.match(runbook, /npm run china-stats:snapshot:recovery-check/);
});
