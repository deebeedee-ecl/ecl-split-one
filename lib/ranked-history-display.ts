import type { FinalBuildItem } from "./final-item-slots";

type SnapshotGame = {
  championId?: string | number;
  title?: string;
  titleTime?: string;
  isWin?: number;
  wasMvp?: string;
  wasSvp?: string;
  kda?: string;
  items?: (FinalBuildItem | null)[] | null;
};

const roleLabels: Record<string, string> = {
  上: "Top", 上单: "Top",
  野: "Jungle", 打野: "Jungle",
  中: "Middle", 中单: "Middle",
  下: "Bottom", 下路: "Bottom",
  辅: "Support", 辅助: "Support",
};

export function rankedHistoryRole(...values: unknown[]): string | null {
  for (const value of values) {
    const match = typeof value === "string" && value.match(/【([^】]+)】/);
    if (match && Object.hasOwn(roleLabels, match[1].trim())) return roleLabels[match[1].trim()];
  }
  return null;
}

const shortDate = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", timeZone: "UTC" });

function matchTime(titleTime = "") {
  const match = titleTime.match(/(?:^|[^\d-])(?:(\d{4})-)?(\d{1,2})-(\d{1,2})(?![\d-])(?:[ T]([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?)?/);
  if (!match) return null;
  // Yearless match dates need a leap year for formatting Feb 29. No year is inferred or shown.
  const date = new Date(Date.UTC(Number(match[1] ?? 2000), Number(match[2]) - 1, Number(match[3])));
  if (date.getUTCMonth() + 1 !== Number(match[2]) || date.getUTCDate() !== Number(match[3])) return null;
  const dateLabel = shortDate.format(date);
  const clock = match[4] ? `${match[4].padStart(2, "0")}:${match[5]}` : null;
  return { dateLabel, detail: clock ? `${dateLabel} at ${clock} (China time)` : null };
}

export function rankedHistoryEntry(game: SnapshotGame, index: number) {
  const time = matchTime(game.titleTime);
  const championId = String(game.championId ?? "").trim();
  // An unlabeled clock in titleTime is the local match time, not the match duration.
  const duration = game.title?.match(/用时\s*(\d+)\s*分(?:\s*([0-5]?\d)\s*秒)?/);
  let durationLabel = null;
  if (duration) durationLabel = duration[2] ? `${duration[1]}m ${duration[2]}s` : `${duration[1]}m`;
  const isMvp = ["mvp", "1"].includes(game.wasMvp?.toLowerCase() ?? "");
  const isSvp = ["svp", "1"].includes(game.wasSvp?.toLowerCase() ?? "");
  const award: "MVP" | "SVP" | null = isMvp ? "MVP" : isSvp ? "SVP" : null;
  return {
    id: `${game.titleTime ?? ""}-${championId}-${index}`,
    championId: /^[1-9]\d*$/.test(championId) ? championId : null,
    isWin: game.isWin === 1 ? true : game.isWin === 2 ? false : null,
    role: rankedHistoryRole(game.titleTime, game.title),
    dateLabel: time?.dateLabel,
    detail: time?.detail,
    award,
    durationLabel,
    ...(game.kda ? { kda: game.kda } : {}),
    ...(Array.isArray(game.items) ? { items: game.items } : {}),
  };
}
