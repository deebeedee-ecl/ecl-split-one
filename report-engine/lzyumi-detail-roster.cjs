"use strict";

const COMPLETE_TEAM_SIZES = new Set([3, 4, 5]);

function clean(value) {
  return value === undefined || value === null ? "" : String(value).trim();
}

function finiteNumber(value) {
  if (value === undefined || value === null || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizedResult(value) {
  const result = clean(value).normalize("NFKC").toLowerCase();
  if (["win", "victory", "1", "true", "胜"].includes(result)) return "win";
  if (["fail", "loss", "defeat", "0", "false", "负"].includes(result)) return "loss";
  return null;
}

function score(value) {
  const match = clean(value).match(/^(\d+)\s*\/\s*(\d+)\s*\/\s*(\d+)$/);
  return match
    ? { kills: Number(match[1]), deaths: Number(match[2]), assists: Number(match[3]) }
    : null;
}

function incomplete(reason, participantCount = 0) {
  return {
    kind: "incomplete",
    reason,
    participantCount,
    teamSize: null,
    rosterShape: null,
  };
}

function participantIdentity(player) {
  const openId = clean(player?.openIdNow || player?.openId);
  const riotId = clean(player?.nickNameStr || player?.nickName).normalize("NFKC").toLowerCase();
  if (!openId || !riotId || !riotId.includes("#")) return null;
  return { openId, riotId };
}

function totalsMatch(team, players) {
  const rows = players.map((player) => ({
    score: score(player?.scoreInfo),
    gold: finiteNumber(player?.echartsMap?.goldEarned ?? player?.goldEarned),
  }));
  if (rows.some((row) => !row.score || row.gold === null)) return false;

  const expected = {
    totalKills: rows.reduce((sum, row) => sum + row.score.kills, 0),
    totalDeaths: rows.reduce((sum, row) => sum + row.score.deaths, 0),
    totalAssists: rows.reduce((sum, row) => sum + row.score.assists, 0),
    totalGoldEarned: rows.reduce((sum, row) => sum + row.gold, 0),
  };

  return Object.entries(expected).every(([field, value]) => finiteNumber(team?.[field]) === value);
}

function classifyLzyumiDetailRoster(value) {
  const data = value?.data;
  const players = data?.wgBattleDetailInfo;
  if (!Array.isArray(players)) return incomplete("missing-player-list");

  const participantCount = players.length;
  if (![6, 8, 10].includes(participantCount)) {
    return incomplete("unsupported-participant-count", participantCount);
  }

  const teams = data?.teamDetails;
  if (!Array.isArray(teams) || teams.length !== 2) {
    return incomplete("missing-two-team-summary", participantCount);
  }
  const teamIds = teams.map((team) => clean(team?.teamId));
  if (teamIds.some((teamId) => !teamId) || new Set(teamIds).size !== 2) {
    return incomplete("invalid-team-identities", participantCount);
  }

  const teamPlayers = teamIds.map((teamId) =>
    players.filter((player) => clean(player?.teamId) === teamId));
  const teamSize = participantCount / 2;
  if (!COMPLETE_TEAM_SIZES.has(teamSize)
      || teamPlayers.some((rows) => rows.length !== teamSize)
      || teamPlayers.reduce((sum, rows) => sum + rows.length, 0) !== participantCount) {
    return incomplete("asymmetric-team-roster", participantCount);
  }

  const identities = players.map(participantIdentity);
  if (identities.some((identity) => !identity)) {
    return incomplete("incomplete-participant-identity", participantCount);
  }
  if (new Set(identities.map((identity) => identity.openId)).size !== participantCount
      || new Set(identities.map((identity) => identity.riotId)).size !== participantCount) {
    return incomplete("contradictory-participant-identity", participantCount);
  }

  const teamResults = teams.map((team) => normalizedResult(team?.win));
  if (!teamResults[0] || !teamResults[1] || teamResults[0] === teamResults[1]) {
    return incomplete("inconsistent-team-results", participantCount);
  }
  for (let index = 0; index < teams.length; index += 1) {
    if (teamPlayers[index].some((player) => normalizedResult(player?.win) !== teamResults[index])) {
      return incomplete("inconsistent-participant-results", participantCount);
    }
  }

  if (teamSize < 5 && clean(data?.gameType).toUpperCase() !== "CUSTOM_GAME") {
    return incomplete("non-5v5-not-custom", participantCount);
  }
  if (!teams.every((team, index) => totalsMatch(team, teamPlayers[index]))) {
    return incomplete("inconsistent-team-totals", participantCount);
  }

  return {
    kind: teamSize === 5 ? "standard-5v5" : "complete-non-5v5",
    reason: null,
    participantCount,
    teamSize,
    rosterShape: `${teamSize}v${teamSize}`,
  };
}

module.exports = {
  classifyLzyumiDetailRoster,
};
