import Image from "next/image";
import Link from "next/link";
import { headers } from "next/headers";
import { Minus } from "lucide-react";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  getFrozenInhouseLeaderboardRows,
} from "@/lib/inhouse-leaderboard";
import {
  HUB_ROLE_ICONS,
  hubRoleLabel,
  normalizeHubRole,
  type HubRole,
} from "@/lib/hub-profile";
import { HubShell } from "../_components/HubShell";
import { riotIdKey } from "@/lib/riot-id";
import LadderUnavailable from "./LadderUnavailable";
import { getRankedSeason } from "@/lib/ranked-season";
import {
  PERFORMANCE_REQUEST_HEADER,
  withPerformanceTrace,
} from "@/lib/performance-timing";
import { createPublicRiotIdResolver } from "@/lib/account-profile-dto";

export const dynamic = "force-dynamic";

type LadderRow = {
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

async function loadLadderData() {
  // Privacy matching also includes non-public profiles so a stored opt-out cannot be bypassed.
  const season = getRankedSeason();
  const [profiles, standings] = await Promise.all([
    prisma.accountProfile.findMany({
      select: {
        id: true,
        displayName: true,
        riotName: true,
        riotTag: true,
        primaryRole: true,
        privacySettings: true,
        verificationStatus: true,
        accountStatus: true,
      },
    }),
    getFrozenInhouseLeaderboardRows(season),
  ]);

  return { profiles, standings, season };
}

export default async function RankedLadderPage() {
  const requestHeaders = await headers();
  return withPerformanceTrace({
    route: "hub.leaderboard.page",
    requestId: requestHeaders.get(PERFORMANCE_REQUEST_HEADER),
  }, async (trace) => {
    let data: Awaited<ReturnType<typeof loadLadderData>>;
    try {
      data = await trace.phase("server.read-model", loadLadderData);
    } catch (error) {
      const unavailable = error instanceof Prisma.PrismaClientInitializationError
        || (error instanceof Prisma.PrismaClientKnownRequestError
          && ["P1001", "P1002", "P1008", "P1017", "P2024"].includes(error.code));
      if (!unavailable) throw error;

      // Keep infrastructure details in server logs; do not substitute mock/empty standings.
      console.warn("Ranked ladder database unavailable", error instanceof Prisma.PrismaClientInitializationError ? error.errorCode : error.code);
      return (
        <HubShell active="ladder" eyebrow="Ranked Inhouse" title="Ranked Ladder" description="ECL ranked inhouse standings.">
          <LadderUnavailable />
        </HubShell>
      );
    }
    const { profiles, standings, season } = data;
    const publicRiotId = createPublicRiotIdResolver(profiles);
    const activeProfileByRiotId = new Map<string, (typeof profiles)[number]>();
    for (const profile of profiles) {
      const key = riotIdKey(profile.riotName, profile.riotTag);
      if (
        key
        && profile.verificationStatus === "VERIFIED"
        && profile.accountStatus === "ACTIVE"
        && !activeProfileByRiotId.has(key)
      ) {
        activeProfileByRiotId.set(key, profile);
      }
    }

    // Build ladder rows from the canonical ranked-inhouse aggregate.
    const ladderRows = trace.phaseSync("transform.rows", (): LadderRow[] =>
      standings.map((p, index) => {
        const playerRiotKey = riotIdKey(p.riotName, p.riotTag);
        const profile = playerRiotKey
          ? activeProfileByRiotId.get(playerRiotKey)
          : undefined;
        const gamesPlayed = p.wins + p.losses;
        return {
          profileId: profile?.id ?? null,
          rank: index + 1,
          displayName: profile?.displayName ?? p.name,
          riotId: publicRiotId(p),
          elo: p.elo,
          wins: p.wins,
          losses: p.losses,
          winRate: gamesPlayed === 0 ? "-" : `${Math.round((p.wins / gamesPlayed) * 100)}%`,
          streak: p.streak,
          primaryRole: normalizeHubRole(profile?.primaryRole),
        };
      }),
    );

    return (
      <HubShell
      active="ladder"
      eyebrow="Ranked Inhouse"
      title="Ranked Ladder"
      description={season ? `${season.name}. Everyone starts at 800 LP. Normal scoring applies from game one. Previous matches remain in history.` : "ECL ranked inhouse standings. Updates after every reported game."}
    >
      <section className="overflow-hidden border border-white/[0.08] bg-[#24252d] shadow-[0_18px_54px_rgba(0,0,0,0.34)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] bg-[#191a21] px-5 py-4">
          <div>
            <p className="text-xs font-black uppercase tracking-[0.16em] text-[#36D7FF]">
              Ranked Inhouse
            </p>
            <h2 className="mt-1 text-2xl font-black uppercase text-white">
              {season?.name ?? "Ranked Standings"}
            </h2>
          </div>
          <div className="rounded-lg border border-[#36D7FF]/18 bg-[#061C4A] px-3 py-2 text-xs font-black uppercase tracking-[0.12em] text-[#77CFFF]">
            Live after reports
          </div>
        </div>

        {ladderRows.length === 0 ? (
          <div className="p-8 text-sm font-bold text-[#aeb5da]">
            The ranked ladder will populate once inhouse games are reported.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-[800px] w-full border-collapse">
              <thead>
                <tr className="border-b border-black/35 bg-[#25262f] text-left text-lg text-[#98a1c7]">
                  <TableHead className="w-20">Rank</TableHead>
                  <TableHead>Player</TableHead>
                  <TableHead className="w-28 text-center">ELO</TableHead>
                  <TableHead className="w-28 text-center">Record</TableHead>
                  <TableHead className="w-24 text-center">Win %</TableHead>
                  <TableHead className="w-24 text-center">Streak</TableHead>
                  <TableHead className="w-36 text-center">Role</TableHead>
                </tr>
              </thead>
              <tbody>
                {ladderRows.map((row) => (
                  <tr
                    key={row.rank}
                    className="border-b border-black/35 bg-[#30313c] text-[#d7dcff] last:border-b-0 odd:bg-[#333440]"
                  >
                    <td className="px-4 py-4">
                      <div className="flex items-center gap-3">
                        <span className="text-2xl font-black text-white">#{row.rank}</span>
                        <Minus color="#8f98c0" size={24} strokeWidth={3} />
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      {row.profileId ? (
                        <Link href={`/hub/players/${row.profileId}`} className="group">
                          <p className="text-xl font-black text-white group-hover:text-[#77CFFF]">
                            {row.displayName}
                          </p>
                          {row.riotId && (
                            <p className="mt-1 text-xs font-bold text-[#8f98c0]">{row.riotId}</p>
                          )}
                        </Link>
                      ) : (
                        <div>
                          <p className="text-xl font-black text-white">{row.displayName}</p>
                          {row.riotId && (
                            <p className="mt-1 text-xs font-bold text-[#8f98c0]">{row.riotId}</p>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-4 text-center text-2xl font-black text-[#77CFFF]">
                      {row.elo}
                    </td>
                    <td className="px-4 py-4 text-center text-xl font-black text-white">
                      <span className="text-[#20b86f]">{row.wins}</span>
                      <span className="text-[#8f98c0]">-</span>
                      <span className="text-[#ff4058]">{row.losses}</span>
                    </td>
                    <td className="px-4 py-4 text-center text-sm font-black text-[#aeb5da]">
                      {row.winRate}
                    </td>
                    <td className="px-4 py-4 text-center text-sm font-black">
                      <span className={
                        row.streak.startsWith("W") ? "text-[#19d27f]" :
                        row.streak.startsWith("L") ? "text-[#ff4058]" :
                        "text-[#8f98c0]"
                      }>
                        {row.streak}
                      </span>
                    </td>
                    <td className="px-4 py-4 text-center">
                      {row.primaryRole ? (
                        <div className="inline-flex items-center gap-2 rounded-xl bg-[#20212a] px-3 py-2">
                          <Image
                            src={HUB_ROLE_ICONS[row.primaryRole]}
                            alt={hubRoleLabel(row.primaryRole)}
                            width={22}
                            height={22}
                            className="opacity-70"
                          />
                          <span className="text-xs font-black text-white">
                            {hubRoleLabel(row.primaryRole)}
                          </span>
                        </div>
                      ) : (
                        <span className="text-sm font-black text-[#8f98c0]">-</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      </HubShell>
    );
  });
}

function TableHead({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <th className={`px-4 py-4 font-medium ${className}`}>{children}</th>;
}
