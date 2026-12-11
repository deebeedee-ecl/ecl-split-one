import type { MatchupQuery } from "./matchup-types";

export function matchupExplorerHref(filters: Partial<MatchupQuery> = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value) params.set(key, value);
  }
  const query = params.toString();
  return query ? `/hub/players/explorer?${query}` : "/hub/players/explorer";
}
