import { MATCHUP_ROLES, type MatchupQuery } from "./matchup-types";

type QueryParams = Pick<URLSearchParams, "get" | "getAll" | "has">;

/** Partial selections are valid while picking players. Lookups require both IDs. */
export function parseMatchupQuery(params: QueryParams): { query: MatchupQuery; error: string | null } {
  const a = params.get("a") ?? "";
  const b = params.get("b") ?? "";
  const relationship = params.get("relationship") ?? "with";
  const period = params.get("period") ?? "season";
  const roleA = MATCHUP_ROLES.find(role => role === params.get("roleA"));
  const roleB = MATCHUP_ROLES.find(role => role === params.get("roleB"));
  const query: MatchupQuery = {
    a, b, roleA, roleB,
    relationship: relationship === "against" ? "against" : "with",
    period: period === "all" ? "all" : "season",
  };
  if (["a", "b", "relationship", "period", "roleA", "roleB"].some(key => params.getAll(key).length > 1)) {
    return { query, error: "Choose one value for each filter." };
  }
  if (a.length > 128 || b.length > 128) return { query, error: "Invalid player selection." };
  if (a && a === b) return { query, error: "Choose two different players." };
  if ((params.has("roleA") || params.has("roleB")) && !(roleA && roleB)) {
    return { query, error: "Choose a role for both players, or select Overall." };
  }
  if (relationship !== query.relationship || period !== query.period) {
    return { query, error: "Choose a valid relationship and period." };
  }
  return { query, error: null };
}
