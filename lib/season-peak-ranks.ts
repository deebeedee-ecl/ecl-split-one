import {
  applyInactivityDecay,
  chinaDayBounds,
  INACTIVITY_GRACE_DAYS,
  INACTIVITY_LP_FLOOR,
  INACTIVITY_LP_LOSS_PER_DAY,
  STARTING_ELO,
} from "@/lib/elo";

export type SeasonRankHistory = {
  playerId: string;
  name: string;
  playedBeforeSeason: boolean;
  seasonResults: [gameId: string, playedAtMs: number, lpChange: number][] | null;
};

type LadderPosition = { elo: number; gamesPlayed: number; name: string; playerId: string };

export function compareLadderPositions(a: LadderPosition, b: LadderPosition) {
  return b.elo - a.elo || b.gamesPlayed - a.gamesPlayed
    || a.name.localeCompare(b.name) || a.playerId.localeCompare(b.playerId);
}

type SeasonPlayer = {
  id: string;
  name: string;
  playedBeforeSeason: boolean;
  storedElo: number;
  gamesPlayed: number;
  lastPlayedAt: Date | null;
};

type Report = {
  at: number;
  results: { player: SeasonPlayer; playedAt: Date; lpChange: number }[];
};

const DAY_MS = 86_400_000;

export function seasonPeakRanks(history: SeasonRankHistory[], now: Date): Map<string, number> {
  const peaks = new Map<string, number>();
  const players: SeasonPlayer[] = [];
  const reports = new Map<string, Report>();
  for (const row of history) {
    const player: SeasonPlayer = {
      id: row.playerId,
      name: row.name,
      playedBeforeSeason: row.playedBeforeSeason,
      storedElo: STARTING_ELO,
      gamesPlayed: 0,
      lastPlayedAt: null,
    };
    players.push(player);
    for (const [gameId, at, lpChange] of row.seasonResults ?? []) {
      const playedAt = new Date(at);
      // A game's participants enter the ladder together. A later day's correction
      // takes effect on its recorded day without delaying the original report.
      const key = gameId + ":" + chinaDayBounds(playedAt).start.getTime();
      const report: Report = reports.get(key) ?? { at, results: [] };
      report.at = Math.max(report.at, at);
      report.results.push({ player, playedAt, lpChange });
      reports.set(key, report);
    }
  }

  function recordStandings(at: number) {
    const instant = new Date(at);
    const ranked = players
      .filter(player => player.playedBeforeSeason || player.gamesPlayed > 0)
      .map(player => ({
        playerId: player.id,
        name: player.name,
        gamesPlayed: player.gamesPlayed,
        elo: applyInactivityDecay(player.storedElo, player.lastPlayedAt, instant),
      }))
      .sort(compareLadderPositions);
    ranked.forEach((row, index) => {
      const rank = index + 1;
      if (row.gamesPlayed && rank < (peaks.get(row.playerId) ?? Infinity)) peaks.set(row.playerId, rank);
    });
  }

  // Between reports the order can change only at China midnight, and only
  // while at least one player's rating is still eligible to decay.
  function recordDecayBetween(after: number, through: number) {
    const nextMidnight = chinaDayBounds(new Date(after)).end.getTime();
    if (nextMidnight > through) return;
    let firstPossible = Infinity;
    let lastPossible = -Infinity;
    for (const player of players) {
      if (!player.lastPlayedAt || player.storedElo <= INACTIVITY_LP_FLOOR) continue;
      const lastDay = chinaDayBounds(player.lastPlayedAt).start.getTime();
      const graceEnd = lastDay + INACTIVITY_GRACE_DAYS * DAY_MS;
      const decayDays = Math.ceil((player.storedElo - INACTIVITY_LP_FLOOR) / INACTIVITY_LP_LOSS_PER_DAY);
      firstPossible = Math.min(firstPossible, graceEnd + DAY_MS);
      lastPossible = Math.max(lastPossible, graceEnd + decayDays * DAY_MS);
    }
    const end = Math.min(lastPossible, through);
    for (let at = Math.max(nextMidnight, firstPossible); at <= end; at += DAY_MS) {
      recordStandings(at);
    }
  }

  const timeline = [...reports.values()].sort((a, b) => a.at - b.at);
  let previous: number | undefined;
  let index = 0;
  while (index < timeline.length && timeline[index].at <= now.getTime()) {
    const at = timeline[index].at;
    // Reports at midnight and simultaneous games produce one observed standing.
    if (previous !== undefined) recordDecayBetween(previous, at - 1);
    do {
      for (const { player, playedAt, lpChange } of timeline[index].results) {
        player.storedElo += lpChange;
        player.gamesPlayed++;
        if (!player.lastPlayedAt || playedAt > player.lastPlayedAt) player.lastPlayedAt = playedAt;
      }
      index++;
    } while (index < timeline.length && timeline[index].at === at);
    recordStandings(at);
    previous = at;
  }
  if (previous !== undefined) recordDecayBetween(previous, now.getTime());
  return peaks;
}
