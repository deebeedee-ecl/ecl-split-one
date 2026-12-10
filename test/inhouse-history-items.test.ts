import assert from "node:assert/strict";
import test from "node:test";
import { readFinalItemSlots } from "../lib/final-item-slots";
import { describeFinalBuild, readOlderInhouseBuilds } from "../lib/inhouse-history-items";
import { inhouseRawPlayer } from "../lib/inhouse-player-display";

test("the profile build keeps the matched player's slot order, duplicates, empty slots and trinket", () => {
  const participants = [
    { nickNameStr: "Example#OTHER", zhuangbei1: 2003 },
    { nickNameStr: "Example#ECL", zhuangbei1: "1001", zhuangbei2: 0, zhuangbei3: 1001, zhuangbei4: -1, zhuangbei7: "3364" },
  ];
  const report = { detail: { data: { wgBattleDetailInfo: participants } } };
  const build = describeFinalBuild(readFinalItemSlots(inhouseRawPlayer(report, "example", "ecl")));
  assert.deepEqual(build?.map(item => item?.id ?? null), ["1001", null, "1001", null, null, null, "3364"]);
  assert.equal(build?.[0]?.name, "Boots");
  assert.equal(describeFinalBuild(readFinalItemSlots(inhouseRawPlayer(report, "Example", null))), null);
});

test("missing equipment and an explicitly empty inventory remain distinguishable", () => {
  assert.equal(readFinalItemSlots({}), null);
  assert.equal(readFinalItemSlots({ zhuangbei1: "../1001", zhuangbei2: true }), null);
  const fields = Object.fromEntries(Array.from({ length: 7 }, (_, i) => [`zhuangbei${i + 1}`, 0]));
  assert.deepEqual(readFinalItemSlots(fields), Array(7).fill(null));
  assert.equal(describeFinalBuild(["999999"])?.[0]?.name, "Item 999999");
});

test("older ledger items require the recorded full identity and use one batched read for missing games", async () => {
  let calls = 0;
  const player = { riotName: "Current", riotTag: "ECL" };
  const database = {
    async $queryRaw<T>() {
      calls++;
      const stat = { statId: "older", riotName: "Prior Name", riotTag: "1" };
      return [
        { ...stat, reportedRiotId: "Prior Name#2", slots: [3031] },
        { ...stat, reportedRiotId: "priorname#1", slots: [1001, 0, 0, 0, 0, 0, 3364] },
        { ...stat, reportedRiotId: "Current#ECL", slots: [2003] },
        { ...stat, statId: "untagged", reportedRiotId: "Prior Name", slots: [3031] },
      ] as T;
    },
  };
  assert.equal((await readOlderInhouseBuilds(database, [], player)).size, 0);
  assert.equal(calls, 0);
  const result = await readOlderInhouseBuilds(database, ["older", "untagged"], player);
  assert.deepEqual(result.get("older"), ["1001", null, null, null, null, null, "3364"]);
  assert.equal(result.has("untagged"), false);
  assert.equal(calls, 1);
});
