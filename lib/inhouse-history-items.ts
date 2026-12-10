import { Prisma } from "@prisma/client";
import catalog from "@/public/lol/items/items.json";
import { normalizeFinalItemSlots, type FinalBuildItem } from "./final-item-slots";
import { riotIdKey, splitRiotId } from "./riot-id";

const catalogItems: Record<string, { name: string }> = catalog.data;

export function describeFinalBuild(slots: (string | null)[] | null): (FinalBuildItem | null)[] | null {
  return slots?.map(id => id ? { id, name: catalogItems[id]?.name ?? `Item ${id}` } : null) ?? null;
}

type ItemRow = {
  statId: string;
  riotName: string | null;
  riotTag: string | null;
  reportedRiotId: string | null;
  slots: (string | null)[];
};

/** Season ledgers can extend past the 100 games already loaded for profile analytics. */
export async function readOlderInhouseBuilds(
  database: { $queryRaw<T>(query: Prisma.Sql): Promise<T> },
  statIds: string[],
  player: { riotName: string | null; riotTag: string | null },
) {
  const builds = new Map<string, (string | null)[] | null>();
  if (!statIds.length) return builds;
  const rows = await database.$queryRaw<ItemRow[]>(Prisma.sql`
    SELECT stat.id AS "statId", stat."riotName", stat."riotTag",
      COALESCE(participant ->> 'nickNameStr', participant ->> 'nickName') AS "reportedRiotId",
      to_jsonb(ARRAY(
        SELECT participant ->> ('zhuangbei' || slot)
        FROM generate_series(1, 7) AS slot ORDER BY slot
      )) AS slots
    FROM "MatchGamePlayerStat" AS stat
    JOIN "MatchGame" AS game ON game.id = stat."matchGameId"
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(game."ocrRawJson" #> '{detail,data,wgBattleDetailInfo}') = 'array'
        THEN game."ocrRawJson" #> '{detail,data,wgBattleDetailInfo}' ELSE '[]'::jsonb END
    ) AS participants(participant)
    WHERE stat.id IN (${Prisma.join(statIds)})
  `);
  for (const row of rows) {
    const target = riotIdKey(row.riotName ?? player.riotName, row.riotTag ?? player.riotTag);
    const reported = splitRiotId(row.reportedRiotId);
    if (target && target === riotIdKey(reported.riotName, reported.riotTag)) {
      builds.set(row.statId, normalizeFinalItemSlots(row.slots));
    }
  }
  return builds;
}
