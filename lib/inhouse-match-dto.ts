export type InhouseMatchSummary = {
  routeId: string;
  id: string;
  date: string;
  blue: string;
  red: string;
  score: string;
  duration: string;
  stage: string;
  game: string;
};

export type InhouseDamageRow = [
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

export type LiveMatchData = InhouseMatchSummary & {
  blueResult: string;
  redResult: string;
  stats: {
    kda: [string, string];
    gold: [string, string];
    towers: [string, string];
    grubs: [string, string];
    heralds: [string, string];
    drakes: [string, string];
    elders: [string, string];
    barons: [string, string];
  };
  blueDraft: string[];
  redDraft: string[];
  blueDamage: InhouseDamageRow[];
  redDamage: InhouseDamageRow[];
  goldDiff: number[];
  standouts?: {
    mvp: [string, string, string, string?];
    svp: [string, string, string, string?];
  };
};
