import { Prisma } from "@prisma/client";
import { translateLzyumiTier } from "@/lib/hub-profile";
import { LZYUMI_SNAPSHOT_VERSION } from "@/lib/lzyumi-snapshot";
import { prisma } from "@/lib/prisma";

export type DirectoryQueueRank = { tier: string; lp: number | null };
type QueueRanks = { solo: DirectoryQueueRank | null; flex: DirectoryQueueRank | null };
type StoredRank = { id: string; type: string; tier: string; lp: number | null };

function queueKey(type: string): keyof QueueRanks | null {
  const solo = /单\/?双排|(?:^|[^a-z])solo(?:q|queue)?(?:$|[^a-z])/i.test(type);
  const flex = /灵活排|(?:^|[^a-z])flex(?:$|[^a-z])/i.test(type);
  if (solo === flex) return null;
  return solo ? "solo" : "flex";
}

export async function getDirectoryQueueRanks(
  database: Pick<typeof prisma, "$queryRaw"> = prisma,
): Promise<Map<string, QueueRanks>> {
  // Read only rank fields from the same versioned snapshot used on the profile.
  const rows = await database.$queryRaw<StoredRank[]>(Prisma.sql`
    WITH profiles AS (
      SELECT id, COALESCE(
        "lzyumiRawProfile" #> '{battleInfo,mapOneInfoList}',
        "lzyumiRawProfile" #> '{data,battleInfo,mapOneInfoList}'
      ) AS ranks
      FROM "AccountProfile"
      WHERE "accountStatus" = 'ACTIVE' AND "verificationStatus" = 'VERIFIED'
        AND "lzyumiRawProfile" -> '_eclSnapshotVersion' = to_jsonb(${LZYUMI_SNAPSHOT_VERSION}::integer)
    )
    SELECT profiles.id, item ->> 'type' AS type, item ->> 'tier' AS tier,
      CASE WHEN jsonb_typeof(item -> 'winPoint') = 'number' THEN item -> 'winPoint' END AS lp
    FROM profiles
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(ranks) = 'array' THEN ranks ELSE '[]'::jsonb END
    ) WITH ORDINALITY AS rank_row(item, position)
    WHERE jsonb_typeof(item -> 'type') = 'string' AND jsonb_typeof(item -> 'tier') = 'string'
    ORDER BY profiles.id, rank_row.position
  `);

  const ranks = new Map<string, QueueRanks>();
  for (const row of rows) {
    const queue = queueKey(row.type);
    const tier = row.tier.trim();
    if (!queue || !tier || tier === "-") continue;

    const profile = ranks.get(row.id) ?? { solo: null, flex: null };
    if (profile[queue]) continue;
    const unranked = /^(unranked|无段位|未定级)$/i.test(tier);
    profile[queue] = {
      tier: unranked ? "Unranked" : translateLzyumiTier(tier),
      lp: !unranked && row.lp !== null && Number.isSafeInteger(row.lp) && row.lp >= 0 ? row.lp : null,
    };
    ranks.set(row.id, profile);
  }
  return ranks;
}
