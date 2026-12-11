import { describeFinalBuild } from "./final-build-display";
import { readFinalItemSlots, type FinalBuildItem } from "./final-item-slots";
import {
  inhouseChampionId, inhouseRawPlayers, inhouseScoreboardMetrics,
  normalizeInhouseRole, type InhouseRawPlayer,
} from "./inhouse-player-display";
import { riotIdKey, splitRiotId } from "./riot-id";

export type ProfileScoreboardPlayer = {
  name: string;
  isSubject: boolean;
  championId: string | null;
  role: string | null;
  kills: number | null;
  deaths: number | null;
  assists: number | null;
  items: (FinalBuildItem | null)[] | null;
  lpChange: number | null;
  damage: number | null;
  damageApproximate: boolean;
};

export type ProfileScoreboard = {
  allies: ProfileScoreboardPlayer[];
  enemies: ProfileScoreboardPlayer[];
};

export type ScoreboardStat = {
  id: string;
  riotName: string | null;
  riotTag: string | null;
  player: { name: string; riotName: string | null; riotTag: string | null };
  isWin: boolean;
  kills: number;
  deaths: number;
  assists: number;
  damage: number | null;
  lpChange: number;
};

function observedKey(row: InhouseRawPlayer) {
  const name = row.nickNameStr ?? row.nickName;
  if (typeof name !== "string") return null;
  const parsed = splitRiotId(name);
  return riotIdKey(parsed.riotName, parsed.riotTag);
}

function scoreboardRow(report: unknown, stat: ScoreboardStat | null, raw: InhouseRawPlayer | null, subjectId: string): ProfileScoreboardPlayer {
  const { damage, damageApproximate } = inhouseScoreboardMetrics(report, raw, {
    damage: stat?.damage ?? null, gold: null, visionScore: null,
  });
  const kda = typeof raw?.scoreInfo === "string" ? /^(\d+)\s*\/\s*(\d+)\s*\/\s*(\d+)$/.exec(raw.scoreInfo.trim()) : null;
  return {
    name: stat?.player.name || "Guest",
    isSubject: stat?.id === subjectId,
    championId: inhouseChampionId(raw),
    role: normalizeInhouseRole(typeof raw?.position === "string" ? raw.position : null),
    kills: stat?.kills ?? (kda ? Number(kda[1]) : null),
    deaths: stat?.deaths ?? (kda ? Number(kda[2]) : null),
    assists: stat?.assists ?? (kda ? Number(kda[3]) : null),
    items: describeFinalBuild(readFinalItemSlots(raw)),
    lpChange: stat?.lpChange ?? null,
    damage, damageApproximate,
  };
}

function reportedWin(value: unknown) {
  const result = String(value).trim().toLowerCase();
  if (["win", "victory", "1", "true"].includes(result)) return true;
  if (["fail", "defeat", "lose", "loss", "0", "2", "false"].includes(result)) return false;
  return null;
}

export function buildProfileScoreboard(subjectId: string, stats: ScoreboardStat[], report: unknown): ProfileScoreboard {
  const result: ProfileScoreboard = { allies: [], enemies: [] };
  const subject = stats.find(stat => stat.id === subjectId);
  if (!subject) return result;

  const rows = inhouseRawPlayers(report);
  const byIdentity = new Map<string, InhouseRawPlayer | null>();
  for (const row of rows) {
    const key = observedKey(row);
    if (key) byIdentity.set(key, byIdentity.has(key) ? null : row);
  }

  // Never attach the same observed build to two stored players with ambiguous identities.
  const statKeys = stats.map(stat => riotIdKey(
    stat.riotName ?? stat.player.riotName,
    stat.riotTag ?? stat.player.riotTag,
  ));
  for (const [index, key] of statKeys.entries()) {
    if (key && statKeys.indexOf(key) !== index) byIdentity.delete(key);
  }

  const matched = new Set<InhouseRawPlayer>();
  const teamWins = new Map<string, boolean | null>();
  const team = (win: boolean) => win === subject.isWin ? result.allies : result.enemies;
  for (const [index, stat] of stats.entries()) {
    const key = statKeys[index];
    const raw = key ? byIdentity.get(key) ?? null : null;
    team(stat.isWin).push(scoreboardRow(report, stat, raw, subjectId));
    if (raw) {
      matched.add(raw);
      if (raw.teamId != null) {
        const id = String(raw.teamId);
        const agreed = !teamWins.has(id) || teamWins.get(id) === stat.isWin;
        teamWins.set(id, agreed ? stat.isWin : null);
      }
    }
  }

  // Some approved manual imports include unrated fillers only in the report.
  // A missing identity link could also explain an extra row. Avoid duplicating that player as a guest.
  if (matched.size === stats.length && rows.length <= 10) {
    for (const raw of rows) {
      if (matched.has(raw)) continue;
      const key = observedKey(raw);
      if (key && byIdentity.get(key) !== raw) continue;
      const id = String(raw.teamId);
      const win = teamWins.has(id) ? teamWins.get(id) : reportedWin(raw.win);
      if (win != null) team(win).push(scoreboardRow(report, null, raw, subjectId));
    }
  }

  const order: Record<string, number> = { TOP: 0, JGL: 1, MID: 2, ADC: 3, SUP: 4 };
  for (const side of [result.allies, result.enemies]) {
    side.sort((a, b) => (order[a.role ?? ""] ?? 5) - (order[b.role ?? ""] ?? 5) || a.name.localeCompare(b.name));
  }
  return result;
}
