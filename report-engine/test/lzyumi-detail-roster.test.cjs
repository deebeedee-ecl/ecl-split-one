"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");

const { classifyLzyumiDetailRoster } = require("../lzyumi-detail-roster.cjs");

function completeDetail(teamSize) {
  const players = Array.from({ length: teamSize * 2 }, (_, index) => {
    const won = index < teamSize;
    return {
      nickNameStr: `Synthetic${index}#ECL`,
      openIdNow: `open-${index}`,
      teamId: won ? "100" : "200",
      win: won ? "1" : "0",
      scoreInfo: won ? "5/1/8" : "1/5/2",
      goldEarned: won ? 10_000 : 8_000,
    };
  });
  return {
    code: 1,
    data: {
      gameType: "CUSTOM_GAME",
      gameMode: "KIWI",
      wgBattleDetailInfo: players,
      teamDetails: [
        {
          teamId: "100",
          win: "1",
          totalKills: 5 * teamSize,
          totalDeaths: teamSize,
          totalAssists: 8 * teamSize,
          totalGoldEarned: 10_000 * teamSize,
        },
        {
          teamId: "200",
          win: "0",
          totalKills: teamSize,
          totalDeaths: 5 * teamSize,
          totalAssists: 2 * teamSize,
          totalGoldEarned: 8_000 * teamSize,
        },
      ],
    },
  };
}

test("complete symmetric 3v3 custom details are explicitly excluded from ranked 5v5", () => {
  assert.deepEqual(classifyLzyumiDetailRoster(completeDetail(3)), {
    kind: "complete-non-5v5",
    reason: null,
    participantCount: 6,
    teamSize: 3,
    rosterShape: "3v3",
  });
});

test("complete symmetric 4v4 custom details are explicitly excluded from ranked 5v5", () => {
  assert.deepEqual(classifyLzyumiDetailRoster(completeDetail(4)), {
    kind: "complete-non-5v5",
    reason: null,
    participantCount: 8,
    teamSize: 4,
    rosterShape: "4v4",
  });
});

test("complete 5v5 details remain eligible for normal roster review", () => {
  assert.equal(classifyLzyumiDetailRoster(completeDetail(5)).kind, "standard-5v5");
});

test("partial or asymmetric details fail closed as incomplete provider evidence", () => {
  const asymmetric = completeDetail(4);
  asymmetric.data.wgBattleDetailInfo[4].teamId = "100";
  assert.deepEqual(classifyLzyumiDetailRoster(asymmetric), {
    kind: "incomplete",
    reason: "asymmetric-team-roster",
    participantCount: 8,
    teamSize: null,
    rosterShape: null,
  });

  const contradictory = completeDetail(3);
  contradictory.data.teamDetails[0].totalKills += 1;
  assert.equal(classifyLzyumiDetailRoster(contradictory).reason, "inconsistent-team-totals");
});
