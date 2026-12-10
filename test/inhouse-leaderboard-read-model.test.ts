import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  getInhouseLeaderboardRows,
  getInhouseLeaderboardRowsWithPeaks,
  getStoredPlayerLeaderboardRows,
} from "../lib/inhouse-leaderboard";

const season = {
  id: "ranked-test-season",
  name: "Test Season",
  startedAt: new Date("2026-10-18T00:00:00.000Z"),
};

const aggregateRows = [
  {
    playerId: "alpha",
    name: "Alpha",
    riotName: "Alpha CN",
    riotTag: "100",
    teamName: "Blue Team",
    gamesPlayed: 3,
    wins: 2,
    totalKills: 10,
    totalDeaths: 5,
    totalAssists: 20,
    mvpCount: 1,
    totalLpChange: 45,
    latestEloAfter: 910,
    lastPlayedAt: new Date("2026-10-24T12:00:00.000Z"),
    firstResult: true,
    streakLength: 2,
  },
  {
    playerId: "beta",
    name: "Beta",
    riotName: "Beta CN",
    riotTag: "200",
    teamName: null,
    gamesPlayed: null,
    wins: null,
    totalKills: null,
    totalDeaths: null,
    totalAssists: null,
    mvpCount: null,
    totalLpChange: null,
    latestEloAfter: null,
    lastPlayedAt: null,
    firstResult: null,
    streakLength: null,
  },
  {
    playerId: "gamma",
    name: "Gamma",
    riotName: null,
    riotTag: null,
    teamName: "Red Team",
    gamesPlayed: 2,
    wins: 0,
    totalKills: 0,
    totalDeaths: 8,
    totalAssists: 4,
    mvpCount: 0,
    totalLpChange: -20,
    latestEloAfter: 780,
    lastPlayedAt: new Date("2026-10-23T12:00:00.000Z"),
    firstResult: false,
    streakLength: 2,
  },
];

function databaseReturning(rows: unknown[]) {
  return {
    $queryRaw: async () => rows,
  } as never;
}

test("aggregate read model preserves season LP, records, streaks, KDA, and deterministic order", async () => {
  const rows = await getInhouseLeaderboardRows(
    season,
    databaseReturning(aggregateRows),
    new Date("2026-10-25T12:00:00.000Z"),
  );

  assert.deepEqual(rows, [
    {
      rank: 1,
      playerId: "alpha",
      name: "Alpha",
      riotName: "Alpha CN",
      riotTag: "100",
      elo: 845,
      wins: 2,
      losses: 1,
      gamesPlayed: 3,
      winRate: "67%",
      streak: "W2",
      teamName: "Blue Team",
      kda: "6.00",
      mvpCount: 1,
    },
    {
      rank: 2,
      playerId: "beta",
      name: "Beta",
      riotName: "Beta CN",
      riotTag: "200",
      elo: 800,
      wins: 0,
      losses: 0,
      gamesPlayed: 0,
      winRate: "-",
      streak: "-",
      teamName: null,
      kda: "-",
      mvpCount: 0,
    },
    {
      rank: 3,
      playerId: "gamma",
      name: "Gamma",
      riotName: null,
      riotTag: null,
      elo: 780,
      wins: 0,
      losses: 2,
      gamesPlayed: 2,
      winRate: "0%",
      streak: "L2",
      teamName: "Red Team",
      kda: "0.50",
      mvpCount: 0,
    },
  ]);
});

test("all-time fallback preserves the latest stored ELO contract", async () => {
  const rows = await getInhouseLeaderboardRows(
    null,
    databaseReturning([aggregateRows[0]]),
    new Date("2026-10-25T12:00:00.000Z"),
  );

  assert.equal(rows[0].elo, 910);
  assert.equal(rows[0].gamesPlayed, 3);
  assert.equal(rows[0].streak, "W2");
});

test("database query aggregates ranked rows and applies the season boundary inside PostgreSQL", async () => {
  let captured: unknown;
  const database = {
    $queryRaw: async (query: { sql?: string; values?: unknown[] }) => {
      captured = query;
      return [];
    },
  } as never;

  await getInhouseLeaderboardRows(season, database);

  const query = captured as { sql?: string; values?: unknown[] };
  assert.ok(query);
  assert.match(query.sql ?? "", /WITH ranked_stats AS/);
  assert.match(query.sql ?? "", /COUNT\(\*\)::int AS "gamesPlayed"/);
  assert.match(query.sql ?? "", /ROW_NUMBER\(\) OVER/);
  assert.match(query.sql ?? "", /"createdAt" >= .*::timestamptz/);
  assert.equal(query.values?.filter((value: unknown) => value instanceof Date).length, 2);
  assert.doesNotMatch(query.sql ?? "", /seasonResults/);
});

test("Hub peak ranks come from the same query as the current standings and are scoped to an active season", async () => {
  const at = aggregateRows[0].lastPlayedAt!.getTime();
  const data = [
    { ...aggregateRows[0], gamesPlayed: 1, wins: 1, firstRankedAt: new Date(at), seasonResults: [["g1", at, 45]] },
    { ...aggregateRows[1], firstRankedAt: new Date("2026-01-01"), seasonResults: null },
  ];
  const queries: string[] = [];
  const database = { $queryRaw: async (query: { sql: string }) => {
    queries.push(query.sql);
    return data;
  }} as never;
  const now = new Date(at);
  const rows = await getInhouseLeaderboardRowsWithPeaks(season, database, now);
  assert.deepEqual(rows.map(row => row.peakRank), [1, null]);
  assert.deepEqual(rows.map(row => row.inactivity), [{ kind: "pending", daysUntil: 8 }, { kind: "unplayed" }]);
  assert.equal(queries.length, 1);
  assert.match(queries[0], /"matchGameId"/);
  assert.match(queries[0], /"seasonResults"/);
  const legacy = await getInhouseLeaderboardRowsWithPeaks(null, database, now);
  assert.ok(legacy.every(row => row.peakRank === null));
  assert.doesNotMatch(queries[1], /"seasonResults"/);
});

test("Hub inactivity status follows the effective rating even when decay changes the order", async () => {
  const playedAt = new Date("2026-10-18T15:59:00Z");
  const now = new Date("2026-10-25T16:00:00Z");
  const data = [
    { ...aggregateRows[0], totalLpChange: -195, lastPlayedAt: playedAt },
    { ...aggregateRows[2], totalLpChange: 10, lastPlayedAt: playedAt },
  ];
  const rows = await getInhouseLeaderboardRowsWithPeaks(season, databaseReturning(data), now);
  assert.deepEqual(rows.map(row => [row.playerId, row.elo, row.inactivity.kind]), [
    ["gamma", 800, "active"],
    ["alpha", 600, "floor"],
  ]);
});

test("public stats aggregate preserves stored ELO and all-stat totals without loading stat rows", async () => {
  const rows = await getStoredPlayerLeaderboardRows(databaseReturning([
    {
      playerId: "stored-a",
      name: "Stored A",
      riotName: "Stored A",
      riotTag: "CN1",
      teamName: "Team A",
      elo: 900,
      winStreak: 2,
      lossStreak: 0,
      gamesPlayed: 4,
      wins: 3,
      totalKills: 20,
      totalDeaths: 10,
      totalAssists: 30,
      mvpCount: 2,
    },
    {
      playerId: "stored-b",
      name: "Stored B",
      riotName: null,
      riotTag: null,
      teamName: null,
      elo: 800,
      winStreak: 0,
      lossStreak: 0,
      gamesPlayed: 0,
      wins: 0,
      totalKills: 0,
      totalDeaths: 0,
      totalAssists: 0,
      mvpCount: 0,
    },
  ]));

  assert.deepEqual(rows, [
    {
      playerId: "stored-a",
      name: "Stored A",
      riotName: "Stored A",
      riotTag: "CN1",
      teamName: "Team A",
      elo: 900,
      gamesPlayed: 4,
      wins: 3,
      winRate: "75%",
      kda: "5.00",
      mvpCount: 2,
      streak: "W2",
    },
    {
      playerId: "stored-b",
      name: "Stored B",
      riotName: null,
      riotTag: null,
      teamName: null,
      elo: 800,
      gamesPlayed: 0,
      wins: 0,
      winRate: "-",
      kda: "-",
      mvpCount: 0,
      streak: "-",
    },
  ]);
});

test("all live leaderboard surfaces use the canonical aggregate instead of loading gameStats", async () => {
  const paths = [
    "app/(hub)/hub/leaderboard/page.tsx",
    "app/api/leaderboard/route.ts",
    "app/api/hub/ladder/route.ts",
    "lib/kook-commands.ts",
  ];

  for (const path of paths) {
    const source = await readFile(path, "utf8");
    assert.match(source, /get(?:Frozen)?InhouseLeaderboardRows/);
  }

  const publicPage = await readFile("app/(public)/stats/leaderboard/page.tsx", "utf8");
  const readModel = await readFile("lib/inhouse-leaderboard.ts", "utf8");
  assert.match(publicPage, /getStoredPlayerLeaderboardRows/);
  assert.doesNotMatch(publicPage, /gameStats:\s*true/);
  assert.doesNotMatch(readModel, /gameStats:\s*\{/);
  assert.match(readModel, /current_aggregate/);
});
