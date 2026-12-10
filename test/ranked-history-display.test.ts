import assert from "node:assert/strict";
import test from "node:test";
import { rankedHistoryEntry } from "../lib/ranked-history-display.ts";

test("ranked history shows reported queue metadata and separates elapsed and local time", () => {
  const entry = rankedHistoryEntry({
    championId: 57,
    isWin: 2,
    wasSvp: "svp",
    titleTime: "11-30 08:45:02【辅助】  败",
    title: "灵活 - 用时30分15秒",
  }, 0);
  assert.equal(entry.role, "Support");
  assert.equal(entry.championId, "57");
  assert.equal(entry.isWin, false);
  assert.equal(entry.award, "SVP");
  assert.equal(entry.dateLabel, "Nov 30");
  assert.equal(entry.durationLabel, "30m 15s");
  assert.equal(entry.detail, "Nov 30 at 08:45 (China time)");
  for (const missing of ["items", "lpChange", "eloAfter", "kda", "href", "gameLabel"]) {
    assert.equal(missing in entry, false);
  }
});

test("incomplete snapshots keep unknown results and the local clock never supplies a fake duration", () => {
  const entry = rankedHistoryEntry({
    titleTime: "02-29 12:35:00",
    title: "Ranked 【野】",
    championId: "0",
  }, 0);
  assert.equal(entry.isWin, null);
  assert.equal(entry.championId, null);
  assert.equal(entry.award, null);
  assert.equal(entry.role, "Jungle");
  assert.equal(entry.dateLabel, "Feb 29");
  assert.equal(entry.durationLabel, null);
  assert.equal(rankedHistoryEntry({ titleTime: "2025-02-29 08:00" }, 1).dateLabel, undefined);
});

test("ranked rows forward KDA and recorded item slots independently for the shared detail view", () => {
  const items = [null, { id: "1001", name: "Boots" }, null, null, null, null, { id: "3364", name: "Oracle Lens" }];
  const complete = rankedHistoryEntry({ kda: "4/0/7", items }, 0);
  assert.equal(complete.kda, "4/0/7");
  assert.deepEqual(complete.items, items);
  assert.equal(rankedHistoryEntry({ kda: "0/0/0" }, 1).items, undefined);
  const emptyBuild = Array(7).fill(null);
  assert.deepEqual(rankedHistoryEntry({ items: emptyBuild }, 2).items, emptyBuild);
  assert.equal(rankedHistoryEntry({ items }, 3).kda, undefined);
});
