import type { InactivityStatus } from "@/lib/elo";
import type { HubRole } from "@/lib/hub-profile";

export const peakRankDescription = "Best ECL ladder position reached this season";

export type LadderRow = {
  profileId: string | null;
  rank: number;
  peakRank: number | null;
  displayName: string;
  riotId: string | null;
  elo: number;
  inactivity: InactivityStatus;
  wins: number;
  losses: number;
  winRate: string;
  streak: string;
  primaryRole: HubRole | null;
};
