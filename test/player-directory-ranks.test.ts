import assert from "node:assert/strict";
import test from "node:test";
import type { Prisma } from "@prisma/client";
import { getDirectoryQueueRanks } from "../lib/player-directory-ranks";
import { LZYUMI_SNAPSHOT_VERSION } from "../lib/lzyumi-snapshot";

test("directory ranks select saved queue fields in bulk and never use row position as a queue", async () => {
  let queries = 0;
  const database = {
    $queryRaw: async (sql: Prisma.Sql) => {
      queries++;
      assert.deepEqual(sql.values, [LZYUMI_SNAPSHOT_VERSION]);
      assert.match(sql.text, /"lzyumiRawProfile" -> '_eclSnapshotVersion' = to_jsonb/);
      assert.match(sql.text, /"accountStatus" = 'ACTIVE' AND "verificationStatus" = 'VERIFIED'/);
      assert.doesNotMatch(sql.text, /"currentRank"|"lzyumiRankedGames"|SELECT \*/i);
      return [
        { id: "a", type: "灵活排位", tier: "白银 I", lp: 40 },
        { id: "a", type: "单双排", tier: "黄金 III", lp: 0 },
        { id: "b", type: "Ranked Flex", tier: "Silver II", lp: null },
        { id: "b", type: "Solo/Duo", tier: "-", lp: 23 },
        { id: "c", type: "RANKED_SOLO_5x5", tier: "Unranked", lp: 0 },
        { id: "d", type: "Unknown queue", tier: "Gold I", lp: 52 },
        { id: "e", type: "Solo/Flex", tier: "Gold I", lp: 52 },
        { id: "f", type: "Flex", tier: "", lp: 13 },
      ];
    },
  };
  const ranks = await getDirectoryQueueRanks(database as Parameters<typeof getDirectoryQueueRanks>[0]);
  assert.equal(queries, 1);
  assert.deepEqual([...ranks.entries()], [
    ["a", { solo: { tier: "Gold III", lp: 0 }, flex: { tier: "Silver I", lp: 40 } }],
    ["b", { solo: null, flex: { tier: "Silver II", lp: null } }],
    ["c", { solo: { tier: "Unranked", lp: null }, flex: null }],
  ]);
});
