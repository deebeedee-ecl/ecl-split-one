import assert from "node:assert/strict";
import test from "node:test";
import type { DirectoryPlayer } from "../app/(hub)/hub/players/PlayerDirectory";
import { sortDirectoryPlayers, type DirectorySortKey, type SortDirection } from "../app/(hub)/hub/players/directory-sort";

function player(name: string, properties: Partial<DirectoryPlayer> = {}): DirectoryPlayer {
  return { id: name, name, primaryRole: null, secondaryRole: null, riotId: null, inhouse: null, solo: null, flex: null, ...properties };
}

function orderedIds(players: readonly DirectoryPlayer[], key: DirectorySortKey, direction: SortDirection) {
  return sortDirectoryPlayers(players, key, direction).map(row => row.id);
}

test("directory name sorting is natural, deterministic on ties and leaves the input order intact", () => {
  const rows = Object.freeze([player("echo10"), player("Echo2", { id: "a" }), player("echo2", { id: "b" })]);
  assert.deepEqual(orderedIds(rows, "player", "asc"), ["a", "b", "echo10"]);
  assert.deepEqual(orderedIds(rows, "player", "desc"), ["echo10", "a", "b"]);
  assert.deepEqual(rows.map(row => row.id), ["echo10", "a", "b"]);
});

test("directory ECL and game sorts use numerical values, preserve zero and put unavailable rows last", () => {
  const players = [player("Zed", { inhouse: { rank: 10, elo: 1210, gamesPlayed: 51 } }),
    player("Alpha", { inhouse: { rank: 2, elo: 1400, gamesPlayed: 51 } }),
    player("None"), player("Early", { inhouse: { rank: 20, elo: 800, gamesPlayed: 0 } })];
  assert.deepEqual(orderedIds(players, "inhouse", "asc"), ["Alpha", "Zed", "Early", "None"]);
  assert.deepEqual(orderedIds(players, "inhouse", "desc"), ["Early", "Zed", "Alpha", "None"]);
  assert.deepEqual(orderedIds(players, "games", "asc"), ["Early", "Alpha", "Zed", "None"]);
  assert.deepEqual(orderedIds(players, "games", "desc"), ["Alpha", "Zed", "Early", "None"]);
});

test("directory roles use the displayed primary and secondary labels, with missing roles last", () => {
  const rows = [player("JG", { primaryRole:"JNG" }), player("Mid Top", { primaryRole:"MID", secondaryRole:"TOP" }),
    player("Mid", { primaryRole:"MID" }), player("Mid ADC", { primaryRole:"MID", secondaryRole:"ADC" }),
    player("Bottom", { primaryRole:"ADC" }), player("No primary", { secondaryRole:"TOP" })];
  assert.deepEqual(orderedIds(rows, "roles", "asc"), ["Bottom", "JG", "Mid ADC", "Mid Top", "Mid", "No primary"]);
  assert.deepEqual(orderedIds(rows, "roles", "desc"), ["Mid Top", "Mid ADC", "Mid", "JG", "Bottom", "No primary"]);
});

test("directory queues sort unranked, tier, division and LP with unknown ranks and missing LP last", () => {
  const ranks = [
    ["unranked", "Unranked", null], ["iron", "Iron I", 99], ["bronze", "Bronze IV", 0],
    ["silver", "Silver I", 99], ["gold4", "Gold Ⅳ", 99], ["gold3", "Gold 3", 5],
    ["gold2zero", "Gold Ⅱ", 0], ["gold2full", "Gold II", 87], ["gold2missing", "Gold II", null],
    ["gold1", "Gold １", 0], ["platinum", "Platinum IV", 0], ["emerald", "Emerald III", 1],
    ["diamond", "Diamond I", 95], ["master0", "Master I", 0], ["master1", "Master", 1],
    ["gm", "Grandmaster", 30], ["challenger", "Challenger", 100], ["unknown", "Unknown tier", 10],
  ] as const;
  for (const key of ["solo", "flex"] as const) {
    const rows = ranks.map(([id, tier, lp]) => player(id, { [key]: { tier, lp } })).reverse();
    rows.push(player("no snapshot"));
    assert.deepEqual(orderedIds(rows, key, "asc"), [
      "unranked", "iron", "bronze", "silver", "gold4", "gold3", "gold2zero", "gold2full", "gold2missing", "gold1",
      "platinum", "emerald", "diamond", "master0", "master1", "gm", "challenger", "no snapshot", "unknown",
    ]);
    assert.deepEqual(orderedIds(rows, key, "desc"), [
      "challenger", "gm", "master1", "master0", "diamond", "emerald", "platinum", "gold1", "gold2full", "gold2zero",
      "gold2missing", "gold3", "gold4", "silver", "bronze", "iron", "unranked", "no snapshot", "unknown",
    ]);
  }
});
