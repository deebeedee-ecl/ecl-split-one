import assert from "node:assert/strict";
import { test } from "node:test";
import {
  matchupDirectory, normalizeMatchupGame, summarizeMatchup, summarizeProfileMatchups,
  type RecordedMatchupGame,
} from "../lib/matchup-model";
import { getProfileMatchups, listMatchupPlayers, lookupMatchup } from "../lib/matchup-data";
import type { MatchupPlayer, MatchupQuery, MatchupRole } from "../lib/matchup-types";
import type { Prisma } from "@prisma/client";

const profiles = ["A", "B", "C"].map(letter => ({
  id: "profile" + letter, displayName: "Public " + letter, riotName: "Private " + letter, riotTag: "42",
}));
const players = profiles.map((profile, i) => ({ ...profile, id: ["rankA", "rankB", "rankC"][i] }));
const registered = matchupDirectory(profiles, players);
const query: MatchupQuery = { a: "profileA", b: "profileB", relationship: "with" };

function game(reverse = false): RecordedMatchupGame {
  const teams = [
    ["Other 1", "B", "A", "Other 2", "Other 3"],
    ["Other 4", "Other 5", "C", "Other 6", "Other 7"],
  ];
  const roles = ["TOP_LANE", "JUNGLE", "MIDDLE", "BOTTOM_LANE", "UTILITY"];
  return {
    home: "blue", away: "red", winner: reverse ? "red" : "blue", standardMap: true,
    scoreboard: teams.flatMap((team, i) => team.map((letter, j) =>
      ({ identity: "Private " + letter + "#42", team: String(i), position: roles[j] }))),
    stats: players.map(p => ({
      playerId: p.id, riotName: p.riotName, riotTag: p.riotTag, playerRiotName: null, playerRiotTag: null,
      teamId: p.id === "rankC" ? "red" : "blue", isWin: (p.id !== "rankC") !== reverse,
    })),
  };
}

test("directory resolves only unique full Riot IDs on both sides, independently of display name", () => {
  const directory = matchupDirectory([...profiles, { ...profiles[0], id: "duplicateProfile" }], [
    ...players, { ...players[2], id: "duplicatePlayer" },
    { ...players[1], id: "bareName", riotTag: null },
  ]);
  assert.deepEqual([...directory.byProfileId], [["profileB", "rankB"]]);
  assert.equal(directory.publicPlayers.size, 4);
});

test("Overall includes special games; a role combination requires two confirmed positions from a full 5v5", () => {
  const classic = game(), kiwi = game(true), partial = game(true);
  kiwi.standardMap = false;
  partial.scoreboard.pop();
  const sample = [classic, kiwi, partial].map(g => normalizeMatchupGame(g, registered.byPlayerId));
  const result = summarizeMatchup(sample, query);
  assert.equal(result.games, 3);
  assert.equal(result.winRate, 33.3);
  assert.equal(result.breakdown.find(row => !row.roleA)?.games, 2);
  assert.equal(summarizeMatchup(sample, { ...query, roleA: "MID", roleB: "JGL" }).wins, 1);
  assert.equal(summarizeMatchup(sample, { ...query, relationship: "against" }).winRate, null);
  assert.equal(summarizeMatchup(sample, { ...query, a: "profileC", relationship: "against" }).wins, 2);
});

test("ambiguous positions and Riot identities suppress only the affected role; unregistered fillers still count", () => {
  const duplicateSlot = game();
  duplicateSlot.scoreboard[0].position = "JGL";
  const ambiguous = normalizeMatchupGame(duplicateSlot, registered.byPlayerId);
  assert.equal(ambiguous.find(p => p.player.id === "profileB")?.role, null);
  assert.equal(ambiguous.find(p => p.player.id === "profileA")?.role, "MID");
  const duplicateIdentity = game();
  duplicateIdentity.scoreboard[3].identity = duplicateIdentity.scoreboard[2].identity;
  assert.equal(normalizeMatchupGame(duplicateIdentity, registered.byPlayerId).find(p => p.player.id === "profileA")?.role, null);
  const badTag = game();
  badTag.scoreboard[2].identity = "Private A#other";
  assert.equal(normalizeMatchupGame(badTag, registered.byPlayerId).find(p => p.player.id === "profileA")?.role, null);
});

test("an inconsistent winner, ambiguous team or duplicate participant never produces a record", () => {
  const wrong = game(), duplicate = game(), neither = game(), conflicted = game(), invalidWinner = game();
  wrong.stats[0].isWin = !wrong.stats[0].isWin;
  duplicate.stats.push(duplicate.stats[0]);
  neither.stats[0].teamId = "third";
  conflicted.winner = null;
  conflicted.stats.forEach(stat => { stat.isWin = true; });
  invalidWinner.winner = "third";
  invalidWinner.stats = [{ ...invalidWinner.stats[0], isWin: false }];
  for (const record of [wrong, duplicate, neither, conflicted, invalidWinner]) {
    assert.deepEqual(normalizeMatchupGame(record, registered.byPlayerId), []);
  }
});

test("a future current season cannot implicitly select all-time games", async () => {
  const envNames = ["ECL_RANKED_SEASON_ID", "ECL_RANKED_SEASON_START", "ECL_RANKED_SEASON_NAME"] as const;
  const saved = envNames.map(key => process.env[key]);
  const db = {
    accountProfile: { findMany: () => Promise.resolve(profiles) },
    player: { findMany: () => Promise.resolve(players) },
    $queryRaw: () => Promise.resolve([game()]),
  } as unknown as NonNullable<Parameters<typeof lookupMatchup>[1]>;
  try {
    process.env.ECL_RANKED_SEASON_ID = "next-season";
    process.env.ECL_RANKED_SEASON_START = "2999-01-01T00:00:00Z";
    process.env.ECL_RANKED_SEASON_NAME = "Future season";
    assert.equal((await lookupMatchup(query, db))?.games, 0);
    assert.equal((await lookupMatchup({ ...query, period: "all" }, db))?.wins, 1);
  } finally {
    envNames.forEach((key, i) => {
      if (saved[i] === undefined) delete process.env[key];
      else process.env[key] = saved[i];
    });
  }
});

test("profile rows reproduce exact directional Explorer queries and only surface same-role rivals", () => {
  const sample = [game(), game(true), game(), game(), game(true)].map(g => normalizeMatchupGame(g, registered.byPlayerId));
  const profile = summarizeProfileMatchups(sample, query.a);
  for (const [highlights, relationship] of [[profile.synergies, "with"], [profile.opponents, "against"]] as const) {
    assert.equal(highlights.kind, "single");
    const row = highlights.record;
    const result = summarizeMatchup(sample, { a: query.a, b: row.player.id, relationship, roleA: row.roleA, roleB: row.roleB });
    assert.equal(result.games, row.games);
    assert.equal(result.wins, row.wins);
    assert.equal(result.winRate, row.winRate);
  }
  const jungleProfile = summarizeProfileMatchups(sample, "profileB");
  assert.equal(jungleProfile.opponents.kind, "empty");
  assert.equal(jungleProfile.overallOpponents.kind, "single");
  assert.equal(summarizeMatchup(sample, { a: "profileB", b: "profileC", relationship: "against", roleA: "JGL", roleB: "MID" }).games, 5);
});

function pairGames(id: string, wins: number, games: number, options: {
  against?: boolean; roleA?: MatchupRole; roleB?: MatchupRole; name?: string;
} = {}): ReturnType<typeof normalizeMatchupGame>[] {
  const { against = false, roleA = "MID", roleB = against ? "MID" : "JGL", name = id } = options;
  return Array.from({ length: games }, (_, index) => {
    const win = index < wins;
    return [
      { player: { id: query.a, name: "Public A" }, teamId: "blue", role: roleA, win },
      { player: { id, name }, teamId: against ? "red" : "blue", role: roleB, win: against ? !win : win },
    ];
  });
}

test("five games are required per relationship and role combination only on the profile", () => {
  const sample = [
    ...pairGames("B", 1, 1),
    ...pairGames("B", 2, 4, { roleA: "TOP" }),
    ...pairGames("B", 4, 4, { against: true }),
  ];
  const profile = summarizeProfileMatchups(sample, query.a);
  assert.equal(profile.overallTeammates.kind, "single");
  assert.equal(profile.overallTeammates.record.games, 5);
  assert.equal(profile.synergies.kind, "empty");
  assert.equal(profile.overallOpponents.kind, "empty");
  assert.equal(profile.opponents.kind, "empty");
  const explorer = summarizeMatchup(sample, { ...query, b: "B", roleA: "MID", roleB: "JGL" });
  assert.deepEqual([explorer.games, explorer.wins, explorer.winRate], [1, 1, 100]);
});

test("best and worst consider every eligible player and use the profile player's outcome against opponents", () => {
  const frequent = ["C", "D", "E", "F", "G"].flatMap(id => pairGames(id, 8, 16));
  const profile = summarizeProfileMatchups([
    ...frequent, ...pairGames("best", 4, 5), ...pairGames("worst", 1, 5),
    ...pairGames("short-best", 4, 4), ...pairGames("short-worst", 0, 4),
    ...pairGames("easy", 5, 5, { against: true }), ...pairGames("nemesis", 0, 5, { against: true }),
  ], query.a);
  for (const allies of [profile.overallTeammates, profile.synergies]) {
    assert.equal(allies.kind, "ranked");
    assert.deepEqual([allies.best.player.id, allies.worst.player.id], ["best", "worst"]);
  }
  for (const foes of [profile.overallOpponents, profile.opponents]) {
    assert.equal(foes.kind, "ranked");
    assert.deepEqual([foes.best.player.id, foes.worst.player.id], ["easy", "nemesis"]);
  }
});

test("profile highlights rank by adjusted score and return the observed record in every scope", () => {
  const sample = [false, true].flatMap(against => [
    ...pairGames("short-best", 4, 5, { against }), ...pairGames("long-best", 10, 14, { against }),
    ...pairGames("short-worst", 1, 5, { against }), ...pairGames("long-worst", 4, 14, { against }),
  ]);
  const profile = summarizeProfileMatchups(sample, query.a);
  for (const highlights of [profile.overallTeammates, profile.synergies, profile.overallOpponents, profile.opponents]) {
    assert.equal(highlights.kind, "ranked");
    const { best, worst } = highlights;
    assert.deepEqual([best.player.id, best.wins, best.losses, best.winRate], ["long-best", 10, 4, 71.4]);
    assert.deepEqual([worst.player.id, worst.wins, worst.losses, worst.winRate], ["long-worst", 4, 10, 28.6]);
  }
});

test("equal adjusted scores favor larger samples, then public name and key, at either extreme", () => {
  // Adjusted scores 7/11 and 14/22 are equal despite different observed rates.
  const equalScore = [
    ...pairGames("short", 4, 5), ...pairGames("z", 11, 16),
    ...pairGames("a2", 11, 16, { name: "A" }), ...pairGames("a1", 11, 16, { name: "A" }),
  ];
  const tied = summarizeProfileMatchups(equalScore, query.a).overallTeammates;
  assert.equal(tied.kind, "tied");
  assert.equal(tied.record.player.id, "a1");
  const ranked = summarizeProfileMatchups([...equalScore, ...pairGames("h", 1, 5), ...pairGames("i", 5, 16)], query.a).overallTeammates;
  assert.equal(ranked.kind, "ranked");
  assert.deepEqual([ranked.best.player.id, ranked.worst.player.id], ["a1", "i"]);
});

test("exact fractions distinguish role records for the same player even if the percentages round to a tie", () => {
  const sample = [...pairGames("B", 1000, 2000), ...pairGames("B", 1000, 1999, { roleA: "TOP" })];
  const profile = summarizeProfileMatchups(sample, query.a);
  assert.equal(profile.overallTeammates.kind, "single");
  assert.equal(profile.synergies.kind, "ranked");
  assert.deepEqual([profile.synergies.best.roleA, profile.synergies.worst.roleA], ["TOP", "MID"]);
  assert.equal(profile.synergies.best.winRate, profile.synergies.worst.winRate);
});

test("loaders project only public fields, constrain games to the selected profiles and safely distinguish absent data", async () => {
  const calls: Prisma.Sql[] = [];
  const db = {
    accountProfile: { findMany: ({ where }: {where: object}) => {
      assert.deepEqual(where, { verificationStatus: "VERIFIED", accountStatus: "ACTIVE" });
      return Promise.resolve(profiles);
    } },
    player: { findMany: () => Promise.resolve(players) },
    $queryRaw: (sql: Prisma.Sql) => { calls.push(sql); return Promise.resolve([game()]); },
  } as unknown as NonNullable<Parameters<typeof lookupMatchup>[1]>;
  const catalog: MatchupPlayer[] = await listMatchupPlayers(db);
  assert.deepEqual(catalog[0], { id: "profileA", name: "Public A" });
  assert.equal(await getProfileMatchups("not-public", db), null);
  assert.equal(await lookupMatchup({ ...query, b: "profileA" }, db), null);
  assert.equal(await lookupMatchup({ ...query, roleB: "JGL" }, db), null);
  assert.equal(calls.length, 0);
  assert.equal((await lookupMatchup({ ...query, period: "all" }, db))?.wins, 1);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].values, ["rankA", "rankB"]);
  assert.match(calls[0].sql, /m\.status = 'COMPLETED'/);
  assert.match(calls[0].sql, /Manual IH/);
  assert.match(calls[0].sql, /EXISTS \(SELECT 1 FROM "MatchGamePlayerStat"/);
  assert.equal(JSON.stringify(await getProfileMatchups(query.a, db)).includes("Private"), false);
});
