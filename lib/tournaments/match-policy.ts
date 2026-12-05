import { createHash } from "node:crypto";
import { topDenseRanks } from "./ranking";

export class TournamentError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
export type Schedule = { state: "PROPOSED" | "CONFIRMED"; at: string; byTeam: string; revision: number; channelId?: string; actor: string };
export type MatchPlayer = { profileId: string; teamId: string; name: string; riotId: string; substitute: boolean; guestSubstitute?: boolean; champion?: string; items?: number[]; damage?: number; gold?: number; position?: string; kills?: number; deaths?: number; assists?: number; mvp: boolean; svp: boolean };
export type MatchPayload = { winnerTeamId: string; durationSeconds: number; playedAt: string; players: MatchPlayer[]; note: string; statsComplete: boolean };
export type ReportInput = { fixtureId: string; gameNumber: number; platform: string; leagueGameId: string | null; providerId: string | null; source: "MANUAL" | "JSON" | "HUB"; payload: MatchPayload; raw?: unknown; evidence?: { name: string; dataUrl: string }; replacesId?: string };
export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new TournamentError("Expected an object.");
  return value as Record<string, unknown>;
}
export function text(value: unknown, max = 200): string {
  if (typeof value !== "string" || value.length > max) throw new TournamentError(`Expected text of at most ${max} characters.`);
  return value.trim();
}
export function integer(value: unknown, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) throw new TournamentError(`Expected an integer between ${min} and ${max}.`);
  return value;
}
export function instant(value: unknown): string {
  const s = text(value, 40);
  const parts=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2}(?:\.\d{1,3})?)?(Z|[+-]\d\d:\d\d)$/.exec(s);
  if (!parts || !Number.isFinite(Date.parse(s)) || Number(parts[2])<1 || Number(parts[2])>12 || Number(parts[3])<1 || Number(parts[3])>new Date(Date.UTC(Number(parts[1]),Number(parts[2]),0)).getUTCDate() || Number(parts[4])>23 || Number(parts[5])>59) throw new TournamentError("Choose a valid date/time with an explicit time zone (China time is UTC+8).");
  return new Date(s).toISOString();
}

function fullRiotId(value: unknown) {
  const riotId = text(value, 80).normalize("NFKC");
  const separator = riotId.lastIndexOf("#");
  const name = riotId.slice(0, separator).trim();
  const tag = riotId.slice(separator + 1).trim().replace(/^#+/, "");
  if (separator < 1 || !name || !tag || name.length > 32 || tag.length > 16 || /[\u0000-\u001f\u007f]/.test(riotId)) {
    throw new TournamentError("Guest substitutes require a valid full Riot ID.");
  }
  return { riotId: `${name}#${tag}`, name };
}

export function guestParticipantId(platform: string, riotId: string) {
  const normalized = riotId.normalize("NFKC").replace(/\s+/g, "").toLowerCase();
  return `guest:${createHash("sha256").update(`${platform}:${normalized}`).digest("hex").slice(0, 32)}`;
}

export function storedProviderId(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (raw.provider !== "LZYUMI" || typeof raw.providerGameId !== "string") return null;
  const providerId = raw.providerGameId.trim();
  return /^[A-Za-z0-9+/_=-]{8,200}$/.test(providerId) ? providerId : null;
}

export function parseReport(value: unknown, options: { allowMissingExternalGameIdentity?: boolean } = {}): ReportInput {
  const b = object(value), p = object(b.payload);
  if (!["MANUAL", "JSON", "HUB"].includes(String(b.source))) throw new TournamentError("Choose a report source.");
  const source = b.source as ReportInput["source"];
  const platform = text(b.platform ?? "HN1", 12).toUpperCase();
  if (!/^[A-Z0-9]{2,12}$/.test(platform)) throw new TournamentError("Invalid League platform.");
  if (!Array.isArray(p.players) || p.players.length !== 10) throw new TournamentError("Select all ten actual players, including any floaters.");
  const players = p.players.map(v => {
    const row = object(v);
    const stats = [row.kills, row.deaths, row.assists];
    if(row.items!==undefined&&(!Array.isArray(row.items)||row.items.length>7))throw new TournamentError('Items must contain at most seven item IDs.');
    if (stats.some(v => v !== undefined && v !== null) && !stats.every(v => typeof v === "number")) throw new TournamentError("Enter all three K/D/A values for a player, or leave all three blank.");
    if (row.mvp !== undefined && typeof row.mvp !== "boolean") throw new TournamentError("MVP must be a boolean.");
    if (row.svp !== undefined && typeof row.svp !== "boolean") throw new TournamentError("SVP must be a boolean.");
    const guest = row.guestSubstitute === undefined
      ? null
      : row.guestSubstitute === true
        ? { riotId: row.riotId, displayName: row.name }
        : object(row.guestSubstitute);
    if (guest && source === "HUB") throw new TournamentError("Hub reports cannot introduce guest substitutes.");
    const guestIdentity = guest ? fullRiotId(guest.riotId) : null;
    const guestName = guestIdentity && guest ? (guest.displayName === undefined ? guestIdentity.name : text(guest.displayName, 80)) : "";
    return { profileId: guestIdentity ? guestParticipantId(platform, guestIdentity.riotId) : text(row.profileId, 100), teamId: text(row.teamId, 150),
      name: guestName, riotId: guestIdentity?.riotId ?? "",
      substitute: Boolean(guestIdentity), ...(guestIdentity ? { guestSubstitute: true as const } : {}), mvp: row.mvp === true, svp: row.svp === true,
      ...(stats.every(v => typeof v === "number") ? { kills: integer(row.kills, 0, 200), deaths: integer(row.deaths, 0, 200), assists: integer(row.assists, 0, 300) } : {}),
      ...(row.champion ? { champion: text(row.champion, 80) } : {}),
      ...(Array.isArray(row.items)?{items:row.items.map(id=>integer(id,0,100000))}:{}),
      ...(row.damage!==undefined?{damage:integer(row.damage,0,10000000)}:{}),
      ...(row.gold!==undefined?{gold:integer(row.gold,0,10000000)}:{}),
      ...(row.position?{position:text(row.position,30)}:{}) };
  });
  if (new Set(players.map(p => p.profileId)).size !== 10) throw new TournamentError("A player cannot appear twice in one game.");
  const winnerTeamId = text(p.winnerTeamId, 150);
  if (players.filter(p => p.mvp).length > 1) throw new TournamentError("Choose at most one MVP.");
  if (players.filter(p => p.svp).length > 1) throw new TournamentError("Choose at most one SVP.");
  if (players.some(p => p.mvp && p.teamId !== winnerTeamId)) throw new TournamentError("The MVP must be on the winning team.");
  if (players.some(p => p.svp && p.teamId === winnerTeamId)) throw new TournamentError("The SVP must be on the losing team.");
  const leagueGameId = b.leagueGameId ? text(b.leagueGameId, 20) : null;
  const providerId = b.providerId ? text(b.providerId, 200) : null;
  if (providerId && !/^[A-Za-z0-9+/_=-]{8,200}$/.test(providerId)) throw new TournamentError("Private game ID has an invalid format.");
  if (!leagueGameId && !providerId && !options.allowMissingExternalGameIdentity) throw new TournamentError("Provide an exact League Game ID or verified private game ID.");
  if (leagueGameId && !/^\d{5,20}$/.test(leagueGameId)) throw new TournamentError("Game ID must contain 5–20 digits.");
  let evidence: ReportInput["evidence"];
  if (b.evidence) {
    const e = object(b.evidence), dataUrl = text(e.dataUrl, 2_100_000);
    if (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(dataUrl)) throw new TournamentError("Evidence must be a PNG, JPEG or WebP screenshot under 1.5 MB.");
    evidence = { name: text(e.name, 100), dataUrl };
  }
  return { fixtureId: text(b.fixtureId, 150), gameNumber: integer(b.gameNumber ?? 1, 1, 5), platform, leagueGameId, providerId, source,
    payload: { winnerTeamId, durationSeconds: integer(p.durationSeconds, 60, 14400), playedAt: instant(p.playedAt), players, note: text(p.note ?? "", 2000), statsComplete: players.every(p => p.kills !== undefined) },
    ...(b.raw !== undefined ? { raw: b.raw } : {}), ...(evidence ? { evidence } : {}), ...(b.replacesId ? { replacesId: text(b.replacesId, 100) } : {}) };
}

type ScreenshotAwardPredecessor = {
  id: string;
  platform: string;
  source: string;
  leagueGameId: string | null;
  payload: unknown;
  raw: unknown;
  evidence?: unknown;
};

function containsEvidenceKey(value: unknown, key: string, depth = 0): boolean {
  if (depth > 6 || !value || typeof value !== "object") return false;
  if (Array.isArray(value)) return value.some((entry) => containsEvidenceKey(entry, key, depth + 1));
  const record = value as Record<string, unknown>;
  return Object.prototype.hasOwnProperty.call(record, key)
    || Object.values(record).some((entry) => containsEvidenceKey(entry, key, depth + 1));
}

function awardInvariantPayload(value: MatchPayload) {
  return {
    winnerTeamId: value.winnerTeamId,
    durationSeconds: value.durationSeconds,
    playedAt: instant(value.playedAt),
    note: value.note ?? "",
    statsComplete: value.statsComplete === true,
    players: [...value.players].map((player) => ({
      profileId: player.profileId,
      teamId: player.teamId,
      name: player.name ?? "",
      riotId: player.riotId ?? "",
      substitute: player.substitute === true,
      guestSubstitute: player.guestSubstitute === true,
      mvp: player.mvp === true,
      champion: player.champion ?? null,
      items: player.items ?? null,
      damage: player.damage ?? null,
      gold: player.gold ?? null,
      position: player.position ?? null,
      kills: player.kills ?? null,
      deaths: player.deaths ?? null,
      assists: player.assists ?? null,
    })).sort((left, right) => left.profileId.localeCompare(right.profileId)),
  };
}

export function screenshotOnlyAwardCorrectionBlockers(
  input: ReturnType<typeof parseReport>,
  predecessor: ScreenshotAwardPredecessor | undefined,
) {
  const blockers: string[] = [];
  if (!input.replacesId || !predecessor || predecessor.id !== input.replacesId) {
    blockers.push("A screenshot-only award correction must replace the current approved fixture game.");
    return blockers;
  }
  if (input.leagueGameId || input.providerId || predecessor.leagueGameId || storedProviderId(predecessor.raw)) {
    blockers.push("The screenshot-only award exception is broader than this result requires.");
  }
  if (input.platform !== predecessor.platform || input.source !== predecessor.source) {
    blockers.push("A screenshot-only award correction must preserve the report platform and source.");
  }
  if (!predecessor.evidence && !containsEvidenceKey(predecessor.raw, "previousScreenshotDraft")) {
    blockers.push("The current result has no retained screenshot evidence for an award-only correction.");
  }
  const current = predecessor.payload as MatchPayload;
  if (!current || !Array.isArray(current.players) || current.players.length !== 10) {
    blockers.push("The current result payload cannot support an award-only correction.");
    return blockers;
  }
  if (JSON.stringify(awardInvariantPayload(current)) !== JSON.stringify(awardInvariantPayload(input.payload))) {
    blockers.push("A screenshot-only award correction may change only the SVP flag.");
  }
  if (current.players.filter((player) => player.svp === true).length !== 0) {
    blockers.push("The current result already has an SVP and requires a normal evidence-backed correction.");
  }
  const selected = input.payload.players.filter((player) => player.svp === true);
  if (selected.length !== 1 || selected[0].teamId === input.payload.winnerTeamId) {
    blockers.push("A screenshot-only award correction must select exactly one losing-team SVP.");
  }
  return [...new Set(blockers)];
}

export function calculateTables(teams: { id: string; name: string }[], fixtures: { id: string; stage: string; bestOf: number; homeTeamId: string; awayTeamId: string }[], reports: { fixtureId: string; payload: unknown }[]) {
  const standings = teams.map(t => ({ ...t, played: 0, wins: 0, losses: 0, winTimeSeconds: 0, tied: false }));
  const stats = new Map<string, { profileId: string; name: string; teamId: string; games: number; statGames: number; kills: number; deaths: number; assists: number; mvps: number; svps: number; damage: number; damageGames: number; damageSeconds: number; teamKills: number; championIds: Set<string> }>();
  const uniqueChampions = new Set<string>();
  let completeGames = 0, totalKills = 0, totalDurationSeconds = 0;
  for (const report of reports) {
    const p = report.payload as MatchPayload;
    const complete = p.players.every(row => row.kills !== undefined && row.deaths !== undefined && row.assists !== undefined);
    const teamKills = new Map<string, number>();
    for (const row of p.players) if (row.kills !== undefined) teamKills.set(row.teamId, (teamKills.get(row.teamId) ?? 0) + row.kills);
    if (complete) { completeGames++; totalKills += [...teamKills.values()].reduce((sum, kills) => sum + kills, 0); }
    totalDurationSeconds += p.durationSeconds;
    for (const row of p.players) {
      const v = stats.get(row.profileId) ?? { profileId: row.profileId, name: row.name, teamId: row.teamId, games: 0, statGames: 0, kills: 0, deaths: 0, assists: 0, mvps: 0, svps: 0, damage: 0, damageGames: 0, damageSeconds: 0, teamKills: 0, championIds: new Set<string>() };
      if(v.teamId!==row.teamId)v.teamId='FLOATER';
      v.games++; if (row.mvp) v.mvps++; if (row.svp) v.svps++;
      if (row.kills !== undefined && row.deaths !== undefined && row.assists !== undefined) { v.statGames++; v.kills += row.kills; v.deaths += row.deaths; v.assists += row.assists; v.teamKills += teamKills.get(row.teamId) ?? 0; }
      if (row.damage !== undefined) { v.damage += row.damage; v.damageGames++; v.damageSeconds += p.durationSeconds; }
      if (row.champion) { v.championIds.add(row.champion); uniqueChampions.add(row.champion); }
      stats.set(row.profileId, v);
    }
  }
  for (const fixture of fixtures.filter(f => f.stage === "ROUND_ROBIN")) {
    const games = reports.filter(r => r.fixtureId === fixture.id).map(r => r.payload as MatchPayload);
    const needed = Math.ceil(fixture.bestOf / 2);
    const winner = [fixture.homeTeamId, fixture.awayTeamId].find(id => games.filter(g => g.winnerTeamId === id).length >= needed);
    if (!winner) continue;
    for (const team of standings.filter(t => [fixture.homeTeamId, fixture.awayTeamId].includes(t.id))) {
      team.played++; if (team.id === winner) { team.wins++; team.winTimeSeconds += games.filter(g => g.winnerTeamId === winner).reduce((n, g) => n + g.durationSeconds, 0); } else team.losses++;
    }
  }
  standings.sort((a, b) => b.wins - a.wins || a.winTimeSeconds - b.winTimeSeconds || a.name.localeCompare(b.name));
  for (const row of standings) row.tied = standings.some(t => t.id !== row.id && t.wins === row.wins && t.winTimeSeconds === row.winTimeSeconds && row.played > 0 && t.played > 0);
  const players = [...stats.values()].map(({ championIds, ...v }) => ({ ...v,
    championCount: championIds.size,
    kda: v.statGames ? Math.round((v.kills + v.assists) / Math.max(1, v.deaths) * 100) / 100 : null,
    damagePerMinute: v.damageSeconds ? Math.round(v.damage / (v.damageSeconds / 60)) : null,
    killParticipation: v.teamKills ? Math.min(100, Math.round((v.kills + v.assists) / v.teamKills * 1000) / 10) : null,
  }));
  const ratioEligible = players.filter(p => p.statGames >= 5);
  return { standings, players, summary: {
    games: reports.length,
    completeGames,
    totalKills,
    killsPerGame: completeGames ? Math.round(totalKills / completeGames * 10) / 10 : null,
    averageDurationSeconds: reports.length ? Math.round(totalDurationSeconds / reports.length) : null,
    uniqueChampions: uniqueChampions.size,
  }, leaders: {
    kda: ratioEligible.sort((a, b) => (b.kda ?? 0) - (a.kda ?? 0) || b.statGames - a.statGames || a.name.localeCompare(b.name)).slice(0, 3),
    assists: players.filter(p => p.statGames).sort((a, b) => b.assists - a.assists || a.name.localeCompare(b.name)).slice(0, 3),
    kills: players.filter(p => p.statGames).sort((a, b) => b.kills - a.kills || a.name.localeCompare(b.name)).slice(0, 3),
    damagePerMinute: players.filter(p => p.damageGames >= 5 && p.damagePerMinute !== null).sort((a, b) => (b.damagePerMinute ?? 0) - (a.damagePerMinute ?? 0) || a.name.localeCompare(b.name)).slice(0, 3),
    killParticipation: ratioEligible.filter(p => p.killParticipation !== null).sort((a, b) => (b.killParticipation ?? 0) - (a.killParticipation ?? 0) || a.name.localeCompare(b.name)).slice(0, 3),
    championPool: topDenseRanks(players.filter(p => p.games).sort((a, b) => b.championCount - a.championCount || a.name.localeCompare(b.name)), p => p.championCount),
    mvps: topDenseRanks(players.filter(p => p.mvps).sort((a, b) => b.mvps - a.mvps || a.name.localeCompare(b.name)), p => p.mvps),
    svps: topDenseRanks(players.filter(p => p.svps).sort((a, b) => b.svps - a.svps || a.name.localeCompare(b.name)), p => p.svps),
  } };
}
