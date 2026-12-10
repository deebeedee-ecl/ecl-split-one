import type { HubRole } from "@/lib/hub-profile";

export type LadderRow = {
  profileId: string | null;
  rank: number;
  displayName: string;
  riotId: string | null;
  elo: number;
  wins: number;
  losses: number;
  winRate: string;
  streak: string;
  primaryRole: HubRole | null;
};
