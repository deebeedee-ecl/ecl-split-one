import { performance } from "node:perf_hooks";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { recordActiveDatabaseQuery } from "@/lib/performance-timing";

export type ChampionRole = "TOP" | "JNG" | "MID" | "ADC" | "SUPP";

export type ChampionStatsRow = {
  role: ChampionRole;
  champion: string;
  championId: number;
  games: number;
  pickRate: number;
  banRate: number;
  winRate: number;
};

type ChampionStatsAggregate = {
  role: ChampionRole;
  championId: number;
  games: number | bigint;
  wins: number | bigint;
  roleTotal: number | bigint;
  bans: number | bigint;
  gamesWithBans: number | bigint;
  sourceOrder: number | bigint;
};

type ChampionStatsDatabase = Pick<typeof prisma, "$queryRaw">;

function rate(part: number, total: number) {
  return total > 0 ? (part / total) * 100 : 0;
}

async function loadChampionNames() {
  const file = await readFile(
    path.join(process.cwd(), "public", "lol", "champions", "champions.json"),
    "utf8",
  );
  const champions = JSON.parse(file.replace(/^\uFEFF/, "")) as Array<{ id: number; name: string }>;
  return new Map(champions.map((champion) => [String(champion.id), champion.name]));
}

async function loadChampionStatsAggregates(database: ChampionStatsDatabase) {
  const startedAt = performance.now();
  try {
    return await database.$queryRaw<ChampionStatsAggregate[]>(Prisma.sql`
      WITH recent_games AS (
        SELECT
          game."id",
          game."ocrRawJson",
          game."createdAt",
          ROW_NUMBER() OVER (ORDER BY game."createdAt" DESC) AS game_sequence
        FROM "MatchGame" AS game
        INNER JOIN "Match" AS match ON match."id" = game."matchId"
        WHERE
          match."roundLabel" LIKE 'IH%'
          OR match."roundLabel" = 'Ranked Inhouse'
        ORDER BY game."createdAt" DESC
        LIMIT 250
      ),
      player_entries AS (
        SELECT
          CASE
            WHEN normalized.position IN ('TOP', 'TOP_LANE') THEN 'TOP'
            WHEN normalized.position IN ('JUNGLE', 'JGL') THEN 'JNG'
            WHEN normalized.position IN ('MID', 'MIDDLE', 'MID_LANE') THEN 'MID'
            WHEN normalized.position IN ('ADC', 'BOT', 'BOTTOM', 'BOTTOM_LANE') THEN 'ADC'
            WHEN normalized.position IN ('SUP', 'SUPPORT', 'UTILITY') THEN 'SUPP'
            ELSE NULL
          END AS role,
          CASE
            WHEN normalized.champion_id_text ~ '^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)([eE][+-]?[0-9]+)?$'
              THEN normalized.champion_id_text::double precision
            ELSE NULL
          END AS champion_id,
          normalized.result IN ('win', 'victory') AS is_win,
          (game.game_sequence * 1000 + player.player_sequence) AS source_order
        FROM recent_games AS game
        CROSS JOIN LATERAL jsonb_array_elements(
          CASE
            WHEN jsonb_typeof(game."ocrRawJson" #> '{detail,data,wgBattleDetailInfo}') = 'array'
              THEN game."ocrRawJson" #> '{detail,data,wgBattleDetailInfo}'
            ELSE '[]'::jsonb
          END
        ) WITH ORDINALITY AS player(value, player_sequence)
        CROSS JOIN LATERAL (
          SELECT
            regexp_replace(upper(btrim(player.value ->> 'position')), '[[:space:]-]+', '_', 'g') AS position,
            btrim(player.value ->> 'detailChampionId') AS champion_id_text,
            lower(btrim(player.value ->> 'win')) AS result
        ) AS normalized
      ),
      valid_picks AS (
        SELECT role, champion_id, is_win, source_order
        FROM player_entries
        WHERE role IS NOT NULL
          AND champion_id IS NOT NULL
          AND champion_id > 0
      ),
      pick_aggregate AS (
        SELECT
          role,
          champion_id,
          COUNT(*)::int AS games,
          COUNT(*) FILTER (WHERE is_win)::int AS wins,
          SUM(COUNT(*)) OVER (PARTITION BY role)::int AS role_total,
          MIN(source_order)::bigint AS source_order
        FROM valid_picks
        GROUP BY role, champion_id
      ),
      ban_entries AS (
        SELECT
          game."id" AS game_id,
          COALESCE(
            NULLIF(ban.value -> 'championId', 'null'::jsonb),
            NULLIF(ban.value -> 'banChampionId', 'null'::jsonb)
          ) #>> '{}' AS champion_id
        FROM recent_games AS game
        CROSS JOIN LATERAL jsonb_array_elements(
          CASE
            WHEN jsonb_typeof(game."ocrRawJson" #> '{detail,data,teamDetails}') = 'array'
              THEN game."ocrRawJson" #> '{detail,data,teamDetails}'
            ELSE '[]'::jsonb
          END
        ) AS team(value)
        CROSS JOIN LATERAL jsonb_array_elements(
          CASE
            WHEN jsonb_typeof(team.value -> 'banInfoList') = 'array'
              THEN team.value -> 'banInfoList'
            ELSE '[]'::jsonb
          END
        ) AS ban(value)
        WHERE COALESCE(
          NULLIF(ban.value -> 'championId', 'null'::jsonb),
          NULLIF(ban.value -> 'banChampionId', 'null'::jsonb)
        ) IS NOT NULL
      ),
      ban_aggregate AS (
        SELECT champion_id, COUNT(*)::int AS bans
        FROM ban_entries
        GROUP BY champion_id
      ),
      ban_game_aggregate AS (
        SELECT COUNT(DISTINCT game_id)::int AS games_with_bans
        FROM ban_entries
      )
      SELECT
        picks.role,
        picks.champion_id AS "championId",
        picks.games,
        picks.wins,
        picks.role_total AS "roleTotal",
        COALESCE(bans.bans, 0)::int AS bans,
        ban_games.games_with_bans AS "gamesWithBans",
        picks.source_order AS "sourceOrder"
      FROM pick_aggregate AS picks
      LEFT JOIN ban_aggregate AS bans
        ON bans.champion_id = picks.champion_id::text
      CROSS JOIN ban_game_aggregate AS ban_games
    `);
  } finally {
    recordActiveDatabaseQuery(
      "ChampionStats",
      "aggregate",
      performance.now() - startedAt,
    );
  }
}

export async function getChampionStatsRowsUncached(
  database: ChampionStatsDatabase = prisma,
): Promise<ChampionStatsRow[]> {
  const [championNames, aggregates] = await Promise.all([
    loadChampionNames(),
    loadChampionStatsAggregates(database),
  ]);

  return aggregates
    .map((row): ChampionStatsRow & { sourceOrder: number } => {
      const games = Number(row.games);
      const wins = Number(row.wins);
      const roleTotal = Number(row.roleTotal);
      const bans = Number(row.bans);
      const gamesWithBans = Number(row.gamesWithBans);
      return {
        role: row.role,
        champion: championNames.get(String(row.championId)) ?? `Champion ${row.championId}`,
        championId: row.championId,
        games,
        pickRate: rate(games, roleTotal),
        banRate: rate(bans, gamesWithBans),
        winRate: rate(wins, games),
        sourceOrder: Number(row.sourceOrder),
      };
    })
    .sort(
      (a, b) => b.games - a.games
        || b.winRate - a.winRate
        || a.champion.localeCompare(b.champion)
        || a.sourceOrder - b.sourceOrder,
    )
    .map((row) => ({
      role: row.role,
      champion: row.champion,
      championId: row.championId,
      games: row.games,
      pickRate: row.pickRate,
      banRate: row.banRate,
      winRate: row.winRate,
    }));
}
