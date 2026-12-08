import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { getChampionStatsRowsUncached } from "../lib/champion-stats";

function databaseReturning(rows: unknown[]) {
  return { $queryRaw: async () => rows } as never;
}

test("aggregate rows preserve displayed games and pick, ban, and win rates", async () => {
  const rows = await getChampionStatsRowsUncached(databaseReturning([
    {
      role: "MID",
      championId: 1,
      games: 4,
      wins: 3,
      roleTotal: 8,
      bans: 2,
      gamesWithBans: 5,
      sourceOrder: 1,
    },
    {
      role: "TOP",
      championId: 999999,
      games: BigInt(2),
      wins: BigInt(1),
      roleTotal: BigInt(4),
      bans: BigInt(0),
      gamesWithBans: BigInt(0),
      sourceOrder: BigInt(2),
    },
  ]));

  assert.deepEqual(rows, [
    {
      role: "MID",
      champion: "Annie",
      championId: 1,
      games: 4,
      pickRate: 50,
      banRate: 40,
      winRate: 75,
    },
    {
      role: "TOP",
      champion: "Champion 999999",
      championId: 999999,
      games: 2,
      pickRate: 50,
      banRate: 0,
      winRate: 50,
    },
  ]);
});

test("database query bounds source games and aggregates JSON inside PostgreSQL", async () => {
  let captured: unknown;
  const database = {
    $queryRaw: async (query: unknown) => {
      captured = query;
      return [];
    },
  } as never;

  await getChampionStatsRowsUncached(database);

  const query = captured as { sql?: string };
  assert.match(query.sql ?? "", /WITH recent_games AS/);
  assert.match(query.sql ?? "", /LIMIT 250/);
  assert.match(query.sql ?? "", /jsonb_array_elements/);
  assert.match(query.sql ?? "", /pick_aggregate AS/);
  assert.match(query.sql ?? "", /ban_aggregate AS/);
  assert.doesNotMatch(query.sql ?? "", /SELECT game\.\"ocrRawJson\"\s+FROM/);
});

test("Champions page uses one bounded tagged cache with deterministic write-path expiry", async () => {
  const page = await readFile("app/(hub)/hub/champions/page.tsx", "utf8");
  const cache = await readFile("lib/champion-stats-cache.ts", "utf8");
  const readModel = await readFile("lib/champion-stats.ts", "utf8");
  assert.match(page, /champion-stats-cache/);
  assert.match(cache, /unstable_cache\(/);
  assert.match(cache, /revalidate:\s*CHAMPION_STATS_CACHE_SECONDS/);
  assert.match(cache, /revalidateTag\(CHAMPION_STATS_CACHE_TAG, \{ expire: 0 \}\)/);
  assert.doesNotMatch(readModel, /matchGame\.findMany/);

  const writePaths = [
    "app/api/kook/inhouse/report/route.ts",
    "app/api/jobs/manual-inhouse-import/route.ts",
    "app/api/ingest-match-game/route.ts",
    "app/(public)/admin/matches/[id]/page.tsx",
  ];
  for (const path of writePaths) {
    const source = await readFile(path, "utf8");
    assert.match(source, /invalidateChampionStatsCache\(\)/, `${path} must expire champion stats`);
  }
});
