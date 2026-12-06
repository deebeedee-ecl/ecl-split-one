import assert from "node:assert/strict";
import test from "node:test";

import {
  chinaStatsSnapshotCapability,
  chinaStatsSnapshotContentHash,
  parseChinaStatsSnapshotCapability,
  parseChinaStatsSnapshotDetail,
  parseChinaStatsSnapshotPayload,
  type ChinaStatsSnapshotPayload,
} from "../lib/china-stats-snapshot.ts";
import type { ChinaStatsLiveMatch } from "../lib/china-stats-live.ts";

const soloMatch: ChinaStatsLiveMatch = {
  matchHandle: "abcdefghijklmnop",
  queue: "SOLO_DUO",
  championId: "103",
  champion: "Ahri",
  result: "W",
  title: "Ranked Solo",
  titleTime: "2026-12-06 19:00",
  role: "Middle",
  wasMvp: true,
  wasSvp: false,
};

const payload: ChinaStatsSnapshotPayload = {
  profile: {
    riotId: "Synthetic Player#123",
    serverName: "Ionia",
    areaId: 1,
    level: 500,
    ranks: {
      solo: { label: "Master", lp: 450, wins: 80, losses: 62, winRate: 56.3 },
      flex: { label: "Unranked", lp: null, wins: null, losses: null, winRate: null },
    },
    recent: {
      kda: 3.2,
      games: 20,
      wins: 12,
      kills: 140,
      deaths: 90,
      assists: 148,
      champions: [{ championId: "103", champion: "Ahri", games: 7 }],
    },
    recentStatus: "available",
    fetchedAt: "2026-12-06T12:00:00.000Z",
  },
  queues: {
    SOLO_DUO: {
      status: "available",
      matches: [soloMatch],
    },
    FLEX: { status: "unavailable", message: "Flex history is temporarily unavailable." },
  },
};

test("snapshot parser returns a bounded public projection and drops unknown private fields", () => {
  const parsed = parseChinaStatsSnapshotPayload({
    ...payload,
    openId: "must-not-escape",
    providerResponse: { secret: true },
    profile: { ...payload.profile, rawProviderPayload: { secret: true } },
    queues: {
      ...payload.queues,
      SOLO_DUO: {
        ...payload.queues.SOLO_DUO,
        matches: [soloMatch].map((match) => ({
          ...match,
          providerGameId: "must-not-escape",
        })),
      },
    },
  });

  assert.deepEqual(parsed, payload);
  assert.doesNotMatch(JSON.stringify(parsed), /openId|providerGameId|rawProviderPayload|secret/);
  assert.match(chinaStatsSnapshotContentHash(parsed!), /^[0-9a-f]{64}$/);
  assert.equal(chinaStatsSnapshotContentHash(parsed!), chinaStatsSnapshotContentHash(payload));
});

test("snapshot parser fails closed for identity, queue, handle, and recent mismatches", () => {
  assert.equal(parseChinaStatsSnapshotPayload({ ...payload, profile: { ...payload.profile, areaId: 14 } }), null);
  assert.equal(parseChinaStatsSnapshotPayload({
    ...payload,
    queues: {
      ...payload.queues,
      SOLO_DUO: {
        ...payload.queues.SOLO_DUO,
        matches: [{ ...soloMatch, queue: "FLEX" }],
      },
    },
  }), null);
  assert.equal(parseChinaStatsSnapshotPayload({
    ...payload,
    queues: {
      ...payload.queues,
      SOLO_DUO: {
        ...payload.queues.SOLO_DUO,
        matches: [{ ...soloMatch, matchHandle: "short" }],
      },
    },
  }), null);
  assert.equal(parseChinaStatsSnapshotPayload({
    ...payload,
    profile: { ...payload.profile, recent: null, recentStatus: "available" },
  }), null);
});

test("snapshot capabilities are opaque UUID session handles", () => {
  const sessionId = "11111111-1111-4111-8111-111111111111";
  const capability = chinaStatsSnapshotCapability(sessionId);
  assert.equal(capability, `css_${sessionId}`);
  assert.equal(parseChinaStatsSnapshotCapability(capability), sessionId);
  assert.equal(parseChinaStatsSnapshotCapability("live-provider-token"), null);
  assert.throws(() => chinaStatsSnapshotCapability("not-a-uuid"), /UUID snapshot session/);
});

test("cached match details are re-projected and require one verified searched player", () => {
  const players = Array.from({ length: 10 }, (_, index) => ({
    riotId: `Player ${index}#LAB`,
    profileRiotId: null,
    championId: String(100 + index),
    champion: `Champion ${index}`,
    role: ["Top", "Jungle", "Middle", "Bottom", "Support"][index % 5],
    kda: "1/2/3",
    kills: 1,
    deaths: 2,
    assists: 3,
    gold: 10_000,
    damage: 20_000,
    score: 8.5,
    wasMvp: false,
    wasSvp: false,
    items: ["1001", null, null, null, null, null, null],
    searchedPlayer: index === 0,
    openId: "must-not-escape",
  }));
  const detail = {
    gameType: "MATCHED_GAME",
    gameMode: "CLASSIC",
    durationSeconds: 1800,
    teams: [0, 1].map((teamIndex) => ({
      id: String(teamIndex + 1),
      result: teamIndex === 0 ? "Win" : "Loss",
      context: { kills: 20, gold: 50_000, turrets: 8, dragons: 3, barons: 1 },
      players: players.slice(teamIndex * 5, teamIndex * 5 + 5),
      providerTeamId: "must-not-escape",
    })),
    providerGameId: "must-not-escape",
  };
  const parsed = parseChinaStatsSnapshotDetail(detail);
  assert.equal(parsed?.teams.length, 2);
  assert.equal(parsed?.teams[0].players[0].searchedPlayer, true);
  assert.doesNotMatch(JSON.stringify(parsed), /openId|providerGameId|providerTeamId|must-not-escape/);
  assert.equal(parseChinaStatsSnapshotDetail({
    ...detail,
    teams: detail.teams.map((team) => ({
      ...team,
      players: team.players.map((player) => ({ ...player, searchedPlayer: false })),
    })),
  }), null);
});
