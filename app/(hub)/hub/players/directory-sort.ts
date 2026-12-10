import { hubRoleLabel } from "@/lib/hub-profile";
import type { DirectoryPlayer } from "./PlayerDirectory";
import { compareDirectoryNames } from "./standings";

export type DirectorySortKey = "player" | "roles" | "inhouse" | "games" | "solo" | "flex";
export type SortDirection = "asc" | "desc";

type SortValue = number | string | null;
const textOrder = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
const tiers = ["unranked", "iron", "bronze", "silver", "gold", "platinum", "emerald", "diamond", "master", "grandmaster", "challenger"];
const divisions: Record<string, number> = { iv: 1, "4": 1, iii: 2, "3": 2, ii: 3, "2": 3, i: 4, "1": 4 };

function rankFields(rank: DirectoryPlayer["solo"]): SortValue[] {
  // NFKC turns the provider's full-width digits and Unicode Ⅰ–Ⅳ into ASCII.
  const label = rank?.tier.normalize("NFKC").trim().toLowerCase();
  const parts = label?.match(/^([a-z]+?)(?:[\s-]*(iv|iii|ii|i|[1-4]))?$/);
  const tier = parts ? tiers.indexOf(parts[1]) : -1;
  if (!rank || !parts || tier < 0) return [null, null, null];

  const hasDivisions = tier > 0 && tier < tiers.indexOf("master");
  return [tier, hasDivisions ? divisions[parts[2]] ?? null : null, tier === 0 ? null : rank.lp];
}

function sortFields(player: DirectoryPlayer, key: DirectorySortKey): SortValue[] {
  switch (key) {
    case "player": return [player.name];
    case "roles": return [player.primaryRole && hubRoleLabel(player.primaryRole), player.secondaryRole && hubRoleLabel(player.secondaryRole)];
    case "inhouse": return [player.inhouse?.rank ?? null];
    case "games": return [player.inhouse?.gamesPlayed ?? null];
    case "solo":
    case "flex": return rankFields(player[key]);
  }
}

function compareField(a: SortValue, b: SortValue, direction: SortDirection) {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  const difference = typeof a === "number" && typeof b === "number"
    ? a - b
    : textOrder.compare(String(a), String(b));
  return direction === "asc" ? difference : -difference;
}

export function sortDirectoryPlayers(players: readonly DirectoryPlayer[], key: DirectorySortKey, direction: SortDirection) {
  const rows = players.map(player => ({ player, fields: sortFields(player, key) }));
  rows.sort((a, b) => {
    for (let i = 0; i < a.fields.length; i++) {
      const order = compareField(a.fields[i], b.fields[i], direction);
      if (order) return order;
    }
    return compareDirectoryNames(a.player, b.player);
  });
  return rows.map(row => row.player);
}
