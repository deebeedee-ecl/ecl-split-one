import { SPLIT_II_FINAL, SPLIT_II_SEMIFINALS, type SplitTwoTeam } from "./split-ii-fixtures";

export const SPLIT_II_FINAL_SEED_ORDER: readonly SplitTwoTeam[] = [
  "ballbreakers",
  "zero",
  "exodus",
  "phoenix",
  "nextgen",
];

type Team = { id: string; key: string; name: string };
type Standing = { id: string; played: number; tied: boolean };
type Fixture = { id: string; code: string; stage: string; bestOf: number; homeTeamId: string; awayTeamId: string };
type Report = { fixtureId: string; payload: unknown };
type ResultPayload = { winnerTeamId?: unknown };

export function buildSplitTwoSemifinalPlan(eventId: string, teams: Team[], standings: Standing[]) {
  const byId = new Map(teams.map(team => [team.id, team]));
  const byKey = new Map(teams.map(team => [team.key, team]));
  if (teams.length !== 5 || byKey.size !== 5 || SPLIT_II_FINAL_SEED_ORDER.some(key => !byKey.has(key))) {
    throw new Error("Split II semifinal release requires the five final tournament teams.");
  }
  if (standings.length !== 5 || standings.some(row => row.played !== 4 || row.tied)) {
    throw new Error("Split II round robin must be complete with no provisional seed ties.");
  }
  const seedOrder = standings.map(row => byId.get(row.id)?.key);
  if (seedOrder.some((key, index) => key !== SPLIT_II_FINAL_SEED_ORDER[index])) {
    throw new Error("Live Split II standings do not match the approved semifinal seeding.");
  }

  return SPLIT_II_SEMIFINALS.map(definition => {
    const home = byKey.get(definition.home)!;
    const away = byKey.get(definition.away)!;
    return {
      id: `${eventId}:${definition.code}`,
      tournamentId: eventId,
      code: definition.code,
      stage: "SEMIFINAL",
      week: 3,
      bestOf: 3,
      pairKey: [definition.home, definition.away].sort().join(":"),
      homeTeamId: home.id,
      awayTeamId: away.id,
      schedule: null,
      revision: 0,
      homeTeam: home.name,
      awayTeam: away.name,
      gameOneSideSelection: byKey.get(definition.gameOneSideSelection)!.name,
    };
  });
}

function semifinalWinner(fixture: Fixture, reports: Report[]) {
  if (fixture.stage !== "SEMIFINAL" || fixture.bestOf !== 3) {
    throw new Error(`Split II ${fixture.code} fixture format needs review before releasing the final.`);
  }
  const allowed = new Set([fixture.homeTeamId, fixture.awayTeamId]);
  const wins = new Map<string, number>();
  for (const report of reports.filter(row => row.fixtureId === fixture.id)) {
    const winner = (report.payload as ResultPayload).winnerTeamId;
    if (typeof winner !== "string" || !allowed.has(winner)) {
      throw new Error(`Split II ${fixture.code} has an invalid approved result.`);
    }
    wins.set(winner, (wins.get(winner) ?? 0) + 1);
  }
  const winners = [...wins].filter(([, count]) => count >= 2).map(([teamId]) => teamId);
  if (winners.length !== 1) throw new Error(`Split II ${fixture.code} does not have one confirmed semifinal winner.`);
  if (reports.filter(row => row.fixtureId === fixture.id).length > 3) {
    throw new Error(`Split II ${fixture.code} has too many approved games.`);
  }
  return winners[0];
}

export function buildSplitTwoFinalPlan(eventId: string, teams: Team[], fixtures: Fixture[], reports: Report[]) {
  const byId = new Map(teams.map(team => [team.id, team]));
  const semifinals = SPLIT_II_SEMIFINALS.map(definition => {
    const matches = fixtures.filter(fixture => fixture.code === definition.code);
    if (matches.length !== 1) throw new Error(`Split II ${definition.code} fixture is missing or duplicated.`);
    return matches[0];
  });
  const homeTeamId = semifinalWinner(semifinals[0], reports);
  const awayTeamId = semifinalWinner(semifinals[1], reports);
  const home = byId.get(homeTeamId);
  const away = byId.get(awayTeamId);
  if (!home || !away || home.id === away.id) throw new Error("Split II final participants could not be resolved.");
  return [{
    id: `${eventId}:${SPLIT_II_FINAL.code}`,
    tournamentId: eventId,
    code: SPLIT_II_FINAL.code,
    stage: SPLIT_II_FINAL.stage,
    week: SPLIT_II_FINAL.week,
    bestOf: SPLIT_II_FINAL.bestOf,
    pairKey: [home.key, away.key].sort().join(":"),
    homeTeamId: home.id,
    awayTeamId: away.id,
    schedule: null,
    revision: 0,
    homeTeam: home.name,
    awayTeam: away.name,
  }];
}
