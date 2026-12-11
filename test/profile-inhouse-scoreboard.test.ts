import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import { GET } from "../app/api/hub/my-inhouse-history/route";
import { buildProfileScoreboard } from "../lib/profile-inhouse-scoreboard";

const request = (query: string) =>
  new NextRequest(`https://example.test/api/hub/my-inhouse-history?${query}`);

function stat(index: number) {
  const isWin = index < 5;
  const riotName = "Shared name";
  const riotTag = `TAG${index}`;
  return {
    id: `stat-${index}`,
    riotName,
    riotTag,
    player: { name: `Player ${index}`, riotName, riotTag },
    isWin,
    kills: index,
    deaths: 2,
    assists: 9,
    lpChange: isWin ? 27 : -16,
    damage: 11,
  };
}

function recordedPlayer(index: number) {
  return {
    nickNameStr: `Shared name#TAG${index}`,
    teamId: index < 5 ? "100" : "200",
    win: index < 5 ? "Win" : "Fail",
    detailChampionId: String(index + 1),
    scoreInfo: `${index}/2/9`,
    zhuangbei1: 1001,
    zhuangbei7: 3364,
    puuid: "must-stay-private",
    totalDamageDealt: 12.3,
  };
}

test("a losing profile sees both five-player rosters with each participant's own stats and build", () => {
  const stats = Array.from({ length: 9 }, (_, index) => stat(index));
  const raw = Array.from({ length: 10 }, (_, index) => recordedPlayer(index));
  // The opponent with the same bare name has an entirely different build and exact damage.
  Object.assign(raw[0], { zhuangbei1: 3031, echartsMap: { totalDamageDealt: 20017 } });
  Object.assign(raw[6], { zhuangbei3: 1001, echartsMap: { totalDamageDealt: 0 } });
  const report = { detail: { data: { wgBattleDetailInfo: raw.reverse() } } };

  const scoreboard = buildProfileScoreboard("stat-6", stats, report);
  assert.equal(scoreboard.allies.length, 5);
  assert.equal(scoreboard.enemies.length, 5);
  const subject = scoreboard.allies.find(row => row.isSubject);
  assert.ok(subject);
  assert.equal(subject.name, "Player 6");
  assert.deepEqual([subject.kills, subject.deaths, subject.assists], [6, 2, 9]);
  assert.equal(subject.damage, 0);
  assert.equal(subject.damageApproximate, false);
  assert.equal(subject.lpChange, -16);
  assert.deepEqual(subject.items?.map(item => item?.id ?? null), ["1001", null, "1001", null, null, null, "3364"]);

  const opponent = scoreboard.enemies.find(row => row.name === "Player 0");
  assert.ok(opponent);
  assert.equal(opponent.lpChange, 27);
  assert.equal(opponent.damage, 20017);
  assert.equal(opponent.items?.[0]?.id, "3031");
  assert.equal(scoreboard.enemies.some(row => row.isSubject), false);

  const guest = scoreboard.allies.find(row => row.lpChange === null);
  assert.ok(guest);
  assert.deepEqual([guest.kills, guest.deaths, guest.assists], [9, 2, 9]);
  assert.equal(guest.damage, 12300);
  assert.equal(guest.damageApproximate, true);
  assert.equal(guest.items?.[6]?.id, "3364");
  assert.doesNotMatch(JSON.stringify(scoreboard), /must-stay-private|Shared name|TAG\d|stat-\d/);
});

test("matches without an item report keep recorded damage and LP, including zero", () => {
  const subject = { ...stat(6), damage: 0, lpChange: 0 };
  const opponent = { ...stat(2), damage: null };
  const scoreboard = buildProfileScoreboard(subject.id, [opponent, subject], null);
  assert.equal(scoreboard.allies.length, 1);
  assert.equal(scoreboard.enemies.length, 1);
  assert.equal(scoreboard.allies[0].damage, 0);
  assert.equal(scoreboard.allies[0].lpChange, 0);
  assert.equal(scoreboard.allies[0].items, null);
  assert.equal(scoreboard.enemies[0].damage, null);
  assert.equal(scoreboard.enemies[0].lpChange, 27);
  assert.equal(scoreboard.enemies[0].items, null);
});

test("owner scoreboard reads require a session and reject malformed stat IDs", async () => {
  assert.equal((await GET(request("scoreboardId=stat-6"))).status, 401);
  assert.equal((await GET(request("profileId=public&scoreboardId=bad%2Fpath"))).status, 400);
});

test("a public scoreboard reads only the selected inhouse game for a verified active profile", async () => {
  const { prisma } = await import("../lib/prisma");
  const { INHOUSE_MATCH_FILTER } = await import("../lib/inhouse-filter");
  const saved = {
    profile: prisma.accountProfile.findFirst,
    player: prisma.player.findFirst,
    stat: prisma.matchGamePlayerStat.findFirst,
    history: prisma.matchGamePlayerStat.findMany,
  };
  const target = stat(6);
  let playerReads = 0;
  let statReads = 0;

  try {
    Object.assign(prisma.accountProfile, {
      async findFirst({ where }: { where: { id: string; verificationStatus: string; accountStatus: string } }) {
        assert.equal(where.verificationStatus, "VERIFIED");
        assert.equal(where.accountStatus, "ACTIVE");
        return where.id === "active" ? { id: where.id, riotName: target.riotName, riotTag: target.riotTag } : null;
      },
    });
    Object.assign(prisma.player, {
      async findFirst() {
        playerReads++;
        return { id: "active-player", ...target.player };
      },
    });
    Object.assign(prisma.matchGamePlayerStat, {
      async findFirst({ where }: { where: { id: string } }) {
        statReads++;
        assert.deepEqual(where, { id: where.id, playerId: "active-player", ...INHOUSE_MATCH_FILTER });
        return where.id === target.id ? {
          matchGame: { ocrRawJson: null, playerStats: [stat(0), target] },
        } : null;
      },
      async findMany() {
        assert.fail("opening a match must not load the player's full history");
      },
    });

    assert.equal((await GET(request("profileId=unverified&scoreboardId=stat-6"))).status, 404);
    assert.equal(playerReads, 0);
    assert.equal(statReads, 0);

    assert.equal((await GET(request("profileId=active&scoreboardId=other-players-stat"))).status, 404);
    const response = await GET(request("profileId=active&scoreboardId=stat-6"));
    assert.equal(response.status, 200);
    const { scoreboard } = await response.json();
    assert.equal(scoreboard.allies[0].name, target.player.name);
    assert.equal(scoreboard.enemies[0].lpChange, 27);
    assert.equal(statReads, 2);
  } finally {
    Object.assign(prisma.accountProfile, { findFirst: saved.profile });
    Object.assign(prisma.player, { findFirst: saved.player });
    Object.assign(prisma.matchGamePlayerStat, { findFirst: saved.stat, findMany: saved.history });
  }
});
