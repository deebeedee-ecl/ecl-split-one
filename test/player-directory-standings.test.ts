import assert from "node:assert/strict";
import test from "node:test";
import { compareDirectoryNames, directoryStandingsByProfileId } from "../app/(hub)/hub/players/standings";

const first = { riotName: "Player One", riotTag: "#１２３", rank: 5, elo: 1200, gamesPlayed: 14 };
const second = { riotName: "Other", riotTag: "#222", rank: 36, elo: 800, gamesPlayed: 0 };

test("directory uses the complete ladder's rank and preserves a recorded zero season total", () => {
  const ranks = directoryStandingsByProfileId([
    { id: "known", riotName: "playerone", riotTag: "123" },
    { id: "recorded", riotName: "Other", riotTag: "222" },
    { id: "unmatched", riotName: "Other", riotTag: "333" },
    { id: "unlinked", riotName: "Other", riotTag: null },
  ], [first, second]);
  assert.deepEqual([...ranks], [
    ["known", { rank: 5, elo: 1200, gamesPlayed: 14 }],
    ["recorded", { rank: 36, elo: 800, gamesPlayed: 0 }],
  ]);
});

test("directory declines ambiguous Riot IDs on either side of the ladder association", () => {
  const ranks = directoryStandingsByProfileId([
    { id: "a", riotName: "PLAYER ONE", riotTag: "123" },
    { id: "b", riotName: "PlayerOne", riotTag: "123" },
    { id: "c", riotName: "Other", riotTag: "222" },
  ], [first, second, { ...second, rank: 39, elo: 700 }]);
  assert.equal(ranks.size, 0);
});

test("directory ordering ignores casing and breaks equal display names deterministically", () => {
  const profiles = [
    { id: "3", name: "alpha" }, { id: "1", name: "Alpha" },
    { id: "2", name: "zebra" }, { id: "4", name: "Echo10" }, { id: "5", name: "Echo2" },
  ];
  assert.deepEqual(profiles.sort(compareDirectoryNames).map(profile => profile.id), ["1", "3", "5", "4", "2"]);
});
