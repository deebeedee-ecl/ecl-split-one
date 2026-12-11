import { normalizeInhouseRole } from "./inhouse-player-display";
import { riotIdKey, splitRiotId } from "./riot-id";
import { PROFILE_MATCHUP_MIN_GAMES } from "./matchup-types";
import type {
  MatchupCounts, MatchupPlayer, MatchupQuery, MatchupResult, MatchupRole,
  ProfileHighlights, ProfileMatchups,
} from "./matchup-types";

type RiotIdentity = { riotName: string | null; riotTag: string | null };
type PlayerIdentity = RiotIdentity & { id: string };
type ProfileIdentity = PlayerIdentity & { displayName: string };

function uniqueRiotIds<T extends PlayerIdentity>(rows: T[]) {
  const index = new Map<string, T | null>();
  for (const row of rows) {
    const key = riotIdKey(row.riotName, row.riotTag);
    if (key) index.set(key, index.has(key) ? null : row);
  }
  return index;
}

/** AccountProfile and ranked Player have independent IDs and no foreign key. */
export function matchupDirectory(profiles: ProfileIdentity[], players: PlayerIdentity[]) {
  const publicPlayers = new Map(profiles.map(profile => [
    profile.id, { id: profile.id, name: profile.displayName },
  ]));
  const byProfileId = new Map<string, string>();
  const byPlayerId = new Map<string, MatchupPlayer>();
  const playersByKey = uniqueRiotIds(players);
  for (const [key, profile] of uniqueRiotIds(profiles)) {
    const player = playersByKey.get(key);
    if (profile && player) {
      byProfileId.set(profile.id, player.id);
      byPlayerId.set(player.id, publicPlayers.get(profile.id)!);
    }
  }
  return { publicPlayers, byProfileId, byPlayerId };
}

type Stat = RiotIdentity & {
  playerId: string;
  teamId: string | null;
  isWin: boolean;
  playerRiotName: string | null;
  playerRiotTag: string | null;
};
type BoardEntry = { identity: string | null; team: string | null; position: string | null };
export type RecordedMatchupGame = {
  home: string;
  away: string;
  winner: string | null;
  standardMap: boolean;
  scoreboard: BoardEntry[];
  stats: Stat[];
};
type Appearance = { player: MatchupPlayer; role: MatchupRole | null; teamId: string; win: boolean };
type MatchupGame = Appearance[];

function scoreboardRoles(game: RecordedMatchupGame) {
  const roles = new Map<string, MatchupRole | null>();
  if (!game.standardMap || game.scoreboard.length !== 10) return roles;
  const sizes = new Map<string, number>();
  const positions = new Map<string, number>();
  const entries = game.scoreboard.map(row => {
    const { riotName, riotTag } = splitRiotId(row.identity);
    const role = normalizeInhouseRole(row.position);
    const slot = JSON.stringify([row.team, role]);
    if (row.team) sizes.set(row.team, (sizes.get(row.team) ?? 0) + 1);
    positions.set(slot, (positions.get(slot) ?? 0) + 1);
    return { key: riotIdKey(riotName, riotTag), role, slot } as const;
  });
  if (sizes.size !== 2 || [...sizes.values()].some(count => count !== 5)) return roles;
  for (const { key, role, slot } of entries) {
    if (key) roles.set(key, roles.has(key) || positions.get(slot) !== 1 ? null : role);
  }
  return roles;
}

export function normalizeMatchupGame(game: RecordedMatchupGame, registered: Map<string, MatchupPlayer>): MatchupGame {
  const outcomes = new Map<string, boolean>();
  const playerIds = new Set<string>();
  const result: MatchupGame = [];
  if (game.home === game.away || (game.winner && game.winner !== game.home && game.winner !== game.away)) return result;
  const roles = scoreboardRoles(game);
  for (const stat of game.stats) {
    const team = stat.teamId;
    if (!team) continue;
    // Ignore contradictory games rather than count a win for both opponents.
    if ((team !== game.home && team !== game.away) || playerIds.has(stat.playerId)
      || (outcomes.has(team) && outcomes.get(team) !== stat.isWin)
      || (game.winner && stat.isWin !== (game.winner === team))) return [];
    playerIds.add(stat.playerId);
    outcomes.set(team, stat.isWin);
    const player = registered.get(stat.playerId);
    if (!player) continue;
    const key = riotIdKey(stat.riotName, stat.riotTag) ?? riotIdKey(stat.playerRiotName, stat.playerRiotTag);
    result.push({ player, role: key ? roles.get(key) ?? null : null, win: stat.isWin, teamId: team });
  }
  if (outcomes.size === 2 && outcomes.get(game.home) === outcomes.get(game.away)) return [];
  return result;
}

type Tally = { games: number; wins: number };
function counts(tally: Tally): MatchupCounts {
  const { games, wins } = tally;
  return { games, wins, losses: games - wins, winRate: games ? Math.round(1000 * wins / games) / 10 : null };
}

function increment<T>(map: Map<string, T & Tally>, key: string, data: T, win: boolean) {
  const row = map.get(key) ?? { ...data, games: 0, wins: 0 };
  row.games++;
  if (win) row.wins++;
  map.set(key, row);
}

/** Every consumer uses the same team/outcome/role observations from A's perspective. */
function* relations(games: MatchupGame[], profileId: string) {
  for (const game of games) {
    const a = game.find(row => row.player.id === profileId);
    if (!a) continue;
    for (const b of game) {
      if (a === b) continue;
      yield { a, b, relationship: a.teamId === b.teamId ? "with" : "against" };
    }
  }
}

export function summarizeMatchup(games: MatchupGame[], query: MatchupQuery): MatchupResult {
  const total = { games: 0, wins: 0 };
  const pairs = new Map<string, Tally & { roleA: MatchupRole | null; roleB: MatchupRole | null }>();
  for (const { a, b, relationship } of relations(games, query.a)) {
    if (b.player.id !== query.b || relationship !== query.relationship) continue;
    if ((query.roleA && a.role !== query.roleA) || (query.roleB && b.role !== query.roleB)) continue;
    total.games++;
    if (a.win) total.wins++;
    increment(pairs, JSON.stringify([a.role, b.role]), { roleA: a.role, roleB: b.role }, a.win);
  }
  const breakdown = [...pairs.values()].map(row => ({ ...row, ...counts(row) }))
    .sort((a, b) => b.games - a.games || (a.roleA ?? "~").localeCompare(b.roleA ?? "~")
      || (a.roleB ?? "~").localeCompare(b.roleB ?? "~"));
  return { ...counts(total), breakdown };
}

function featuredDuo(a: MatchupRole, b: MatchupRole) {
  return (a === "JGL" && (b === "MID" || b === "TOP")) || (b === "JGL" && (a === "MID" || a === "TOP"))
    || (a === "ADC" && b === "SUP") || (a === "SUP" && b === "ADC");
}

function compareProfileScores(a: Tally, b: Tally) {
  // A prior of three wins and three losses pulls small samples toward 50%.
  // Cross-multiply so equal scores stay tied before any display rounding.
  return (a.wins + 3) * (b.games + 6) - (b.wins + 3) * (a.games + 6);
}

function profileHighlights<T extends Tally & { player: MatchupPlayer }>(rows: Map<string, T>): ProfileHighlights<T & MatchupCounts> {
  // Visit preferred tie-breakers first, then replace extrema only for a strictly different score.
  const eligible = [...rows.entries()].filter(([, row]) => row.games >= PROFILE_MATCHUP_MIN_GAMES)
    .sort(([aKey, a], [bKey, b]) => b.games - a.games || a.player.name.localeCompare(b.player.name, "en")
      || aKey.localeCompare(bKey, "en"));
  if (!eligible.length) return { kind: "empty" };
  const record = (row: T) => ({ ...row, ...counts(row) });
  let best = eligible[0][1], worst = best;
  if (eligible.length === 1) return { kind: "single", record: record(best) };
  for (const [, row] of eligible) {
    if (compareProfileScores(row, best) > 0) best = row;
    if (compareProfileScores(row, worst) < 0) worst = row;
  }
  if (best === worst) return { kind: "tied", record: record(best) };
  return { kind: "ranked", best: record(best), worst: record(worst) };
}

export function summarizeProfileMatchups(games: MatchupGame[], profileId: string): ProfileMatchups {
  const withOverall = new Map<string, Tally & { player: MatchupPlayer }>();
  const againstOverall = new Map<string, Tally & { player: MatchupPlayer }>();
  const withRole = new Map<string, Tally & { player: MatchupPlayer; roleA: MatchupRole; roleB: MatchupRole }>();
  const againstRole = new Map<string, Tally & { player: MatchupPlayer; roleA: MatchupRole; roleB: MatchupRole }>();
  for (const { a, b, relationship } of relations(games, profileId)) {
    const together = relationship === "with";
    increment(together ? withOverall : againstOverall, b.player.id, { player: b.player }, a.win);
    if (!a.role || !b.role || !(together ? featuredDuo(a.role, b.role) : a.role === b.role)) continue;
    increment(together ? withRole : againstRole, JSON.stringify([b.player.id, a.role, b.role]),
      { player: b.player, roleA: a.role, roleB: b.role }, a.win);
  }
  return {
    overallTeammates: profileHighlights(withOverall),
    overallOpponents: profileHighlights(againstOverall),
    synergies: profileHighlights(withRole),
    opponents: profileHighlights(againstRole),
  };
}
