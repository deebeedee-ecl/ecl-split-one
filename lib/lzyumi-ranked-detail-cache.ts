import { createHash } from "node:crypto";
import { readRankedMatchDetail } from "./ranked-match-detail";
import { isValidatedLzyumiSnapshot } from "./lzyumi-snapshot-freshness";

export type RankedQueue = "solo" | "flex";
export type RankedMatchScope = { areaId: number; openId: string };
type Detail = NonNullable<ReturnType<typeof readRankedMatchDetail>>;
type Row = Record<string, unknown>;

function asRow(value: unknown): Row | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Row : null;
}

function digest(parts: (number | string)[]) {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

export function rankedDetailScopeKey(scope: RankedMatchScope): string {
  return digest([scope.areaId, scope.openId.trim()]);
}

/** A private join key shared with the authenticated collector. Raw handles stay out of saved rows. */
export function rankedMatchKey(scope: RankedMatchScope, queue: RankedQueue, row: Row): string | null {
  const id = typeof row.gameId === "string" ? row.gameId.trim() : "";
  const champion = typeof row.championId === "string" || typeof row.championId === "number"
    ? String(row.championId).trim() : "";
  if (!id || !champion || !scope.openId.trim() || !Number.isSafeInteger(scope.areaId) || scope.areaId < 1) return null;
  return digest([scope.areaId, scope.openId.trim(), queue, champion, id]);
}

/** Only call with the previous persisted snapshot from the DB. */
export function savedRankedDetails(snapshot: unknown, scope?: RankedMatchScope): Map<string, Detail> {
  const root = asRow(snapshot);
  const details = new Map<string, Detail>();
  if (!root || !isValidatedLzyumiSnapshot(root)) return details;
  if (scope && root._eclRankedDetailScope !== rankedDetailScopeKey(scope)) return details;
  // Put visible rows first so they have priority in the claim and archive.
  for (const [rows, limit] of [
    [root.soloGames, 20], [root.flexGames, 20], [root._eclRankedDetailCache, 40],
  ] as const) {
    if (!Array.isArray(rows)) continue;
    for (const entry of rows.slice(0, limit)) {
      const row = asRow(entry);
      const key = row?._eclMatchKey;
      const detail = readRankedMatchDetail(row?.rankedDetail);
      if (typeof key === "string" && /^[a-f0-9]{64}$/.test(key) && detail && !details.has(key)) {
        details.set(key, detail);
      }
    }
  }
  return details;
}

/** Only fully verified matches are skipped; missing fields remain eligible for the next refresh. */
export function knownRankedDetailKeys(snapshot: unknown): string[] {
  return [...savedRankedDetails(snapshot)]
    .filter(([, detail]) => detail.kda && detail.itemIds)
    .map(([key]) => key);
}
