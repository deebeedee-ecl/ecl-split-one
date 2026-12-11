export const MATCHUP_ROLES = ["TOP", "JGL", "MID", "ADC", "SUP"] as const;
export type MatchupRole = (typeof MATCHUP_ROLES)[number];
export const MATCHUP_ROLE_LABELS: Record<MatchupRole, string> = {
  TOP: "Top", JGL: "Jungle", MID: "Mid", ADC: "ADC", SUP: "Support",
};

export type MatchupPlayer = { id: string; name: string };
export type MatchupQuery = {
  a: string;
  b: string;
  relationship: "with" | "against";
  roleA?: MatchupRole;
  roleB?: MatchupRole;
  period?: "season" | "all";
};
export type MatchupCounts = {
  games: number;
  wins: number;
  losses: number;
  winRate: number | null;
};
export type MatchupResult = MatchupCounts & {
  breakdown: Array<MatchupCounts & { roleA: MatchupRole | null; roleB: MatchupRole | null }>;
};
export type ProfileOverallRow = MatchupCounts & { player: MatchupPlayer };
export type ProfileMatchupRow = ProfileOverallRow & { roleA: MatchupRole; roleB: MatchupRole };
export const PROFILE_MATCHUP_MIN_GAMES = 5;
export type ProfileHighlights<T> =
  | { kind: "empty" }
  | { kind: "single"; record: T }
  | { kind: "tied"; record: T }
  | { kind: "ranked"; best: T; worst: T };
export type ProfileMatchups = {
  overallTeammates: ProfileHighlights<ProfileOverallRow>;
  overallOpponents: ProfileHighlights<ProfileOverallRow>;
  synergies: ProfileHighlights<ProfileMatchupRow>;
  opponents: ProfileHighlights<ProfileMatchupRow>;
};
