import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { InhouseMatchSummary, LiveMatchData } from "@/lib/inhouse-match-dto";
import { findInhouseMatchByRoute } from "@/lib/inhouse-match-route";
import { riotIdKey, splitRiotId } from "@/lib/riot-id";

type WgPlayer = {
  nickName?: string;
  nickNameStr?: string;
  detailChampionId?: string;
  position?: string;
  teamId?: string;
  scoreInfo?: string;
  totalDamageDealt?: number;  // already-in-K value (e.g. 55.6)
  goldEarned?: number;        // already-in-K value (e.g. 18.5)
  win?: string;               // "Win" | "Fail"
  wasMvp?: string | number;   // "1" or 1 = MVP
  wasSvp?: string | number;   // "1" or 1 = SVP
  echartsMap?: {
    totalDamageDealt?: number; // raw int (e.g. 55557)
    goldEarned?: number;       // raw int (e.g. 18465)
    [key: string]: unknown;
  };
};

type OcrRawJson = {
  detail?: {
    data?: {
      wgBattleDetailInfo?: WgPlayer[];
      teamDetails?: Array<{
        teamId?: string;
        win?: string;              // "Win" | "Fail"
        totalTurretsKilled?: number;
        totalDampenKilled?: number;
        totalDragonKills?: number;
        totalBaronKills?: number;
        banInfoList?: Array<{ championId?: string; banChampionId?: string; [k: string]: unknown }>;
      }>;
    };
  };
  recentMatch?: {
    title?: string;
  };
};

type InhouseRatingStat = {
  riotName: string | null;
  riotTag: string | null;
  lpChange: number;
  eloBefore: number | null;
  eloAfter: number | null;
};

export function inhouseRatingForObservedRiotId(
  observedRiotId: string,
  stats: InhouseRatingStat[],
) {
  const observed = splitRiotId(observedRiotId);
  const observedKey = riotIdKey(observed.riotName, observed.riotTag);
  const stat = observedKey
    ? stats.find((candidate) => riotIdKey(candidate.riotName, candidate.riotTag) === observedKey)
    : undefined;
  return stat
    ? { lpChange: stat.lpChange, eloBefore: stat.eloBefore, eloAfter: stat.eloAfter }
    : { lpChange: null, eloBefore: null, eloAfter: null };
}

function parseScoreInfo(value: string | undefined) {
  if (!value) return { kills: 0, deaths: 0, assists: 0 };
  const m = value.match(/(\d+)\/(\d+)\/(\d+)/);
  if (!m) return { kills: 0, deaths: 0, assists: 0 };
  return { kills: Number(m[1]), deaths: Number(m[2]), assists: Number(m[3]) };
}

function normalizeRole(position?: string) {
  const role = position?.trim().toUpperCase().replace(/[\s-]+/g, "_");
  if (role === "TOP" || role === "TOP_LANE") return "TOP";
  if (role === "JUNGLE" || role === "JGL") return "JNG";
  if (role === "MID" || role === "MIDDLE" || role === "MID_LANE") return "MID";
  if (role === "ADC" || role === "BOT" || role === "BOTTOM" || role === "BOTTOM_LANE") return "ADC";
  if (role === "SUP" || role === "SUPPORT" || role === "UTILITY") return "SUPP";
  return "";
}

const roleOrder: Record<string, number> = {
  TOP: 0,
  JNG: 1,
  MID: 2,
  ADC: 3,
  SUPP: 4,
};

type DamageRow = [
  name: string,
  champion: string,
  damage: number,
  kda?: string,
  role?: string,
  championName?: string,
  lpChange?: number | null,
  eloBefore?: number | null,
  eloAfter?: number | null,
];

function sortDamageRowsByRole(rows: DamageRow[]) {
  return [...rows].sort((a, b) => {
    const aRole = normalizeRole(a[4]);
    const bRole = normalizeRole(b[4]);
    return (roleOrder[aRole] ?? 99) - (roleOrder[bRole] ?? 99);
  });
}

let championNamesPromise: Promise<ReadonlyMap<string, string>> | null = null;

/**
 * Champion metadata is a versioned build asset. Reuse one parsed map per
 * server process; a failed read is not retained so a transient failure can be
 * retried. A deploy or process restart naturally picks up a changed asset.
 */
export function loadChampionNames() {
  if (!championNamesPromise) {
    championNamesPromise = readFile(
      path.join(process.cwd(), "public", "lol", "champions", "champions.json"),
      "utf8",
    ).then((file) => {
      const champions = JSON.parse(file.replace(/^\uFEFF/, "")) as Array<{ id: number; name: string }>;
      return new Map(champions.map((champion) => [String(champion.id), champion.name]));
    }).catch((error) => {
      championNamesPromise = null;
      throw error;
    });
  }
  return championNamesPromise;
}

/** Damage in K — prefer raw echartsMap int, else top-level (already K) */
function playerDamageK(p: WgPlayer): number {
  if (p.echartsMap?.totalDamageDealt != null) return p.echartsMap.totalDamageDealt / 1000;
  return p.totalDamageDealt ?? 0; // top-level is already in K
}

/** Gold in raw units — prefer echartsMap int, else top-level × 1000 */
function playerGoldRaw(p: WgPlayer): number {
  if (p.echartsMap?.goldEarned != null) return p.echartsMap.goldEarned;
  return (p.goldEarned ?? 0) * 1000;
}

function isMvpFlag(p: WgPlayer) {
  return p.wasMvp === "1" || p.wasMvp === 1;
}
function isSvpFlag(p: WgPlayer) {
  return p.wasSvp === "1" || p.wasSvp === 1;
}

function formatGold(g: number) {
  return `${(g / 1000).toFixed(1)}K`;
}

function formatKDA(k: number, d: number, a: number) {
  return `${k}/${d}/${a}`;
}

function formatDuration(seconds: number) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function parseDurationFromTitle(title: string): string | null {
  const m = title.match(/用时(\d+)分(\d+)秒/);
  if (m) return `${m[1]}:${m[2].padStart(2, "0")}`;
  return null;
}

const inhouseMatchWhere = {
  roundLabel: { startsWith: "IH" },
  status: "COMPLETED",
} as const satisfies Prisma.MatchWhereInput;

const inhousePlayerStatSelect = {
  riotName: true,
  riotTag: true,
  teamId: true,
  kills: true,
  deaths: true,
  assists: true,
  gold: true,
  damage: true,
  lpChange: true,
  eloBefore: true,
  eloAfter: true,
} as const satisfies Prisma.MatchGamePlayerStatSelect;

const inhouseDetailSelect = {
  id: true,
  roundLabel: true,
  homeTeamId: true,
  awayTeamId: true,
  winnerTeamId: true,
  homeScore: true,
  awayScore: true,
  createdAt: true,
  games: {
    orderBy: { gameNumber: "asc" as const },
    take: 1,
    select: {
      durationSeconds: true,
      homeTowers: true,
      awayTowers: true,
      homeInhibitors: true,
      awayInhibitors: true,
      homeBarons: true,
      awayBarons: true,
      homeDrakes: true,
      awayDrakes: true,
      ocrRawJson: true,
      playerStats: {
        orderBy: { damage: "desc" as const },
        select: inhousePlayerStatSelect,
      },
    },
  },
} as const satisfies Prisma.MatchSelect;

const inhouseArchiveSelect = {
  id: true,
  roundLabel: true,
  homeScore: true,
  awayScore: true,
  createdAt: true,
  games: {
    orderBy: { gameNumber: "asc" as const },
    take: 1,
    select: { durationSeconds: true },
  },
} as const satisfies Prisma.MatchSelect;

type InhouseReadDatabase = Pick<PrismaClient, "match">;
type RawInhouseDetail = Prisma.MatchGetPayload<{ select: typeof inhouseDetailSelect }>;
type RawInhouseSummary = Prisma.MatchGetPayload<{ select: typeof inhouseArchiveSelect }>;

export const RECENT_INHOUSE_MATCH_LIMIT = 5;
export const INHOUSE_ARCHIVE_PAGE_SIZE = 25;
const LEGACY_INHOUSE_ROUTE_SCAN_LIMIT = 100;

type InhouseArchiveCursorPayload = {
  v: 1;
  createdAt: string;
  id: string;
};

type InhouseArchiveCursor = {
  createdAt: Date;
  id: string;
};

export type InhouseArchivePage = {
  matches: InhouseMatchSummary[];
  nextCursor: string | null;
};

export class InvalidInhouseArchiveCursorError extends Error {
  constructor() {
    super("Invalid inhouse archive cursor.");
    this.name = "InvalidInhouseArchiveCursorError";
  }
}

function encodeInhouseArchiveCursor(cursor: InhouseArchiveCursor) {
  const payload: InhouseArchiveCursorPayload = {
    v: 1,
    createdAt: cursor.createdAt.toISOString(),
    id: cursor.id,
  };
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function decodeInhouseArchiveCursor(value: string): InhouseArchiveCursor | null {
  if (!value || value.length > 256) return null;
  try {
    const payload = JSON.parse(
      Buffer.from(value, "base64url").toString("utf8"),
    ) as Partial<InhouseArchiveCursorPayload>;
    if (payload.v !== 1 || typeof payload.createdAt !== "string" || typeof payload.id !== "string") {
      return null;
    }
    const createdAt = new Date(payload.createdAt);
    if (!Number.isFinite(createdAt.getTime()) || !isDatabaseMatchId(payload.id)) return null;
    return { createdAt, id: payload.id };
  } catch {
    return null;
  }
}

function formatMatchDate(createdAt: Date) {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${createdAt.getDate()} ${months[createdAt.getMonth()]}`;
}

function mapInhouseSummary(match: RawInhouseSummary): InhouseMatchSummary {
  const game = match.games[0];
  return {
    routeId: match.id,
    id: match.roundLabel ?? "IH Game",
    date: formatMatchDate(match.createdAt),
    blue: "Blue Side",
    red: "Red Side",
    score: `${match.homeScore} - ${match.awayScore}`,
    duration: game?.durationSeconds ? formatDuration(game.durationSeconds) : "–",
    stage: "ECL Ranked Inhouses",
    game: match.roundLabel ?? "IH Game",
  };
}

async function mapInhouseDetails(rawMatches: RawInhouseDetail[]): Promise<LiveMatchData[]> {
  if (rawMatches.length === 0) return [];
  const championNames = await loadChampionNames();

  return rawMatches
    .map((match): LiveMatchData | null => {
      const game = match.games[0];
      if (!game) return null;

      const blueWon = match.winnerTeamId === match.homeTeamId;

      // ── All 10 players from the stored lzyumi OCR JSON ───────────────────
      const ocr = game.ocrRawJson as OcrRawJson | null;
      const wgPlayers: WgPlayer[] = ocr?.detail?.data?.wgBattleDetailInfo ?? [];
      const teamDetails = ocr?.detail?.data?.teamDetails ?? [];

      // Group players by lzyumi teamId
      const groupedByTeam = new Map<string, WgPlayer[]>();
      for (const p of wgPlayers) {
        const tid = p.teamId ?? "?";
        if (!groupedByTeam.has(tid)) groupedByTeam.set(tid, []);
        groupedByTeam.get(tid)!.push(p);
      }

      // Assign blue/red: win === "Win" means winning team
      let blueGroup: WgPlayer[] = [];
      let redGroup: WgPlayer[] = [];
      let blueTeamId = "";
      let redTeamId = "";

      if (groupedByTeam.size === 2) {
        const [groupA, groupB] = Array.from(groupedByTeam.entries());
        const groupAWon = groupA[1].some((p) => p.win === "Win");
        if (blueWon) {
          [blueTeamId, blueGroup] = groupAWon ? groupA : groupB;
          [redTeamId,  redGroup]  = groupAWon ? groupB : groupA;
        } else {
          [blueTeamId, blueGroup] = groupAWon ? groupB : groupA;
          [redTeamId,  redGroup]  = groupAWon ? groupA : groupB;
        }
      } else {
        blueGroup = wgPlayers.slice(0, 5);
        redGroup  = wgPlayers.slice(5, 10);
      }

      // Objectives from teamDetails (not stored in DB for inhouse games)
      const blueTD = teamDetails.find((t) => t.teamId === blueTeamId);
      const redTD  = teamDetails.find((t) => t.teamId === redTeamId);

      // Bans from banInfoList
      const getBans = (td: typeof blueTD): string[] =>
        (td?.banInfoList ?? [])
          .map((b) => b.championId ?? b.banChampionId ?? "")
          .filter(Boolean);

      const blueBans = getBans(blueTD);
      const redBans  = getBans(redTD);

      // Damage rows — use echartsMap (raw int) / 1000 for accuracy
      function wgToDamageRow(p: WgPlayer): DamageRow {
        const name  = p.nickNameStr ?? p.nickName ?? "?";
        const champ = p.detailChampionId ?? "";
        const championName = championNames.get(String(champ)) ?? `Champion ${champ}`;
        const dmgK  = playerDamageK(p);
        const kda   = parseScoreInfo(p.scoreInfo);
        const rating = inhouseRatingForObservedRiotId(name, game.playerStats);
        return [
          name,
          champ,
          dmgK,
          `${kda.kills}/${kda.deaths}/${kda.assists}`,
          p.position ?? "",
          championName,
          rating.lpChange,
          rating.eloBefore,
          rating.eloAfter,
        ];
      }

      // Fall back to DB stats only if no OCR data
      const useDbStats = wgPlayers.length === 0;
      const dbBlueStats = game.playerStats.filter((p) => p.teamId === match.homeTeamId);
      const dbRedStats  = game.playerStats.filter((p) => p.teamId === match.awayTeamId);

      function dbToDamageRow(p: typeof dbBlueStats[number]): DamageRow {
        return [
          p.riotName ?? "?",
          "",
          (p.damage ?? 0) / 1000,
          formatKDA(p.kills, p.deaths, p.assists),
          "",
          undefined,
          p.lpChange,
          p.eloBefore,
          p.eloAfter,
        ];
      }

      const blueDamage: DamageRow[] = sortDamageRowsByRole(
        useDbStats ? dbBlueStats.map(dbToDamageRow) : blueGroup.map(wgToDamageRow),
      );
      const redDamage:  DamageRow[] = sortDamageRowsByRole(
        useDbStats ? dbRedStats.map(dbToDamageRow)  : redGroup.map(wgToDamageRow),
      );

      // KDA totals
      const sumKDA = (players: WgPlayer[]) =>
        players.reduce((a, p) => {
          const s = parseScoreInfo(p.scoreInfo);
          return { k: a.k + s.kills, d: a.d + s.deaths, a: a.a + s.assists };
        }, { k: 0, d: 0, a: 0 });

      const blueKDA = useDbStats
        ? dbBlueStats.reduce((a, p) => ({ k: a.k + p.kills, d: a.d + p.deaths, a: a.a + p.assists }), { k: 0, d: 0, a: 0 })
        : sumKDA(blueGroup);
      const redKDA = useDbStats
        ? dbRedStats.reduce((a, p) => ({ k: a.k + p.kills, d: a.d + p.deaths, a: a.a + p.assists }), { k: 0, d: 0, a: 0 })
        : sumKDA(redGroup);

      // Gold totals (raw → K)
      const blueGoldRaw = useDbStats
        ? dbBlueStats.reduce((s, p) => s + (p.gold ?? 0), 0)
        : blueGroup.reduce((s, p) => s + playerGoldRaw(p), 0);
      const redGoldRaw = useDbStats
        ? dbRedStats.reduce((s, p) => s + (p.gold ?? 0), 0)
        : redGroup.reduce((s, p) => s + playerGoldRaw(p), 0);

      // MVP / SVP from lzyumi flags
      const mvpPlayer = wgPlayers.find(isMvpFlag);
      const svpPlayer = wgPlayers.find(isSvpFlag);
      const toStandout = (p: WgPlayer): [string, string, string, string?] => {
        const kda = parseScoreInfo(p.scoreInfo);
        const championId = p.detailChampionId ?? "";
        return [
          p.nickNameStr ?? p.nickName ?? "?",
          championId,
          `${kda.kills}/${kda.deaths}/${kda.assists}`,
          championNames.get(String(championId)) ?? `Champion ${championId}`,
        ];
      };
      const standouts = mvpPlayer && svpPlayer
        ? { mvp: toStandout(mvpPlayer), svp: toStandout(svpPlayer) }
        : undefined;

      // Duration
      let duration = "–";
      if (game.durationSeconds) {
        duration = formatDuration(game.durationSeconds);
      } else if (ocr?.recentMatch?.title) {
        duration = parseDurationFromTitle(ocr.recentMatch.title) ?? "–";
      }

      // Date
      const d = new Date(match.createdAt);
      const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      const dateStr = `${d.getDate()} ${months[d.getMonth()]}`;

      const str = (v: number | null | undefined, fallback = "–") =>
        v != null ? String(v) : fallback;

      return {
        routeId: match.id,
        id: match.roundLabel ?? "IH Game",
        date: dateStr,
        blue: "Blue Side",
        red: "Red Side",
        score: `${match.homeScore} - ${match.awayScore}`,
        blueResult: blueWon ? "WIN" : "LOSS",
        redResult: blueWon ? "LOSS" : "WIN",
        duration,
        stage: "ECL Ranked Inhouses",
        game: match.roundLabel ?? "IH Game",
        stats: {
          kda:    [formatKDA(blueKDA.k, blueKDA.d, blueKDA.a), formatKDA(redKDA.k, redKDA.d, redKDA.a)] as [string, string],
          gold:   [formatGold(blueGoldRaw), formatGold(redGoldRaw)] as [string, string],
          towers: [str(blueTD?.totalTurretsKilled ?? game.homeTowers), str(redTD?.totalTurretsKilled ?? game.awayTowers)] as [string, string],
          grubs:  [str(blueTD?.totalDampenKilled ?? game.homeInhibitors), str(redTD?.totalDampenKilled ?? game.awayInhibitors)] as [string, string],
          heralds:["–", "–"] as [string, string],
          drakes: [str(blueTD?.totalDragonKills ?? game.homeDrakes), str(redTD?.totalDragonKills ?? game.awayDrakes)] as [string, string],
          elders: ["–", "–"] as [string, string],
          barons: [str(blueTD?.totalBaronKills ?? game.homeBarons), str(redTD?.totalBaronKills ?? game.awayBarons)] as [string, string],
        },
        blueDraft: blueBans,
        redDraft:  redBans,
        blueDamage,
        redDamage,
        goldDiff: [],
        ...(standouts ? { standouts } : {}),
      };
    })
    .filter((m): m is NonNullable<typeof m> => m !== null) as LiveMatchData[];
}

export async function fetchRecentInhouseMatches(
  db: InhouseReadDatabase = prisma,
): Promise<LiveMatchData[]> {
  const matches = await db.match.findMany({
    where: inhouseMatchWhere,
    select: inhouseDetailSelect,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: RECENT_INHOUSE_MATCH_LIMIT,
  });
  return mapInhouseDetails(matches);
}

export async function fetchInhouseArchivePage(
  after: string | null = null,
  db: InhouseReadDatabase = prisma,
): Promise<InhouseArchivePage> {
  const cursor = after ? decodeInhouseArchiveCursor(after) : null;
  if (after && !cursor) throw new InvalidInhouseArchiveCursorError();

  const where: Prisma.MatchWhereInput = cursor
    ? {
        AND: [
          inhouseMatchWhere,
          {
            OR: [
              { createdAt: { lt: cursor.createdAt } },
              { createdAt: cursor.createdAt, id: { lt: cursor.id } },
            ],
          },
        ],
      }
    : inhouseMatchWhere;
  const matches = await db.match.findMany({
    where,
    select: inhouseArchiveSelect,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: INHOUSE_ARCHIVE_PAGE_SIZE + 1,
  });
  const hasNextPage = matches.length > INHOUSE_ARCHIVE_PAGE_SIZE;
  const pageRows = hasNextPage ? matches.slice(0, INHOUSE_ARCHIVE_PAGE_SIZE) : matches;
  const lastRow = pageRows.at(-1);
  return {
    matches: pageRows.map(mapInhouseSummary),
    nextCursor: hasNextPage && lastRow
      ? encodeInhouseArchiveCursor({ createdAt: lastRow.createdAt, id: lastRow.id })
      : null,
  };
}

function decodeRouteSegment(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function isDatabaseMatchId(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export async function fetchInhouseMatchDetail(
  routeSegment: string,
  db: InhouseReadDatabase = prisma,
): Promise<LiveMatchData | null> {
  const decodedSegment = decodeRouteSegment(routeSegment);
  let match: RawInhouseDetail | null = null;
  if (isDatabaseMatchId(decodedSegment)) {
    match = await db.match.findFirst({
      where: { ...inhouseMatchWhere, id: decodedSegment },
      select: inhouseDetailSelect,
    });
  }

  if (!match) {
    const routeCandidates = await db.match.findMany({
      where: inhouseMatchWhere,
      select: { id: true, roundLabel: true },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: LEGACY_INHOUSE_ROUTE_SCAN_LIMIT,
    });
    const candidate = findInhouseMatchByRoute(
      routeSegment,
      routeCandidates.map(({ id, roundLabel }) => ({
        routeId: id,
        id: roundLabel ?? "IH Game",
      })),
    );

    if (!candidate) return null;
    match = await db.match.findFirst({
      where: { ...inhouseMatchWhere, id: candidate.routeId },
      select: inhouseDetailSelect,
    });
  }

  if (!match) return null;
  return (await mapInhouseDetails([match]))[0] ?? null;
}
