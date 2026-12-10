import { headers } from "next/headers";

import { Prisma } from "@prisma/client";
import { CalendarDays } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { chinaDayBounds, INACTIVITY_GRACE_DAYS, INACTIVITY_LP_FLOOR, INACTIVITY_LP_LOSS_PER_DAY } from "@/lib/elo";
import { getInhouseLeaderboardRowsWithPeaks } from "@/lib/inhouse-leaderboard";
import { normalizeHubRole } from "@/lib/hub-profile";
import { HubShell } from "../_components/HubShell";
import { riotIdKey } from "@/lib/riot-id";
import LadderUnavailable from "./LadderUnavailable";
import { getRankedSeason } from "@/lib/ranked-season";
import {
  PERFORMANCE_REQUEST_HEADER,
  withPerformanceTrace,
} from "@/lib/performance-timing";
import { createPublicRiotIdResolver } from "@/lib/account-profile-dto";

import { RankedPodium } from "./RankedPodium";
import { StandingsTable } from "./StandingsTable";
import { LadderDayRefresh } from "./LadderDayRefresh";
import { SeasonRewards } from "./SeasonRewards";
import type { LadderRow } from "./ladder-types";
import styles from "./RankedLadder.module.css";

export const dynamic = "force-dynamic";

async function loadLadderData() {
  // Privacy matching also includes non-public profiles so a stored opt-out cannot be bypassed.
  const now = new Date();
  const season = getRankedSeason(undefined, now);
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
    getInhouseLeaderboardRowsWithPeaks(season, undefined, now),
  ]);

  return { profiles, standings, season, dayEndsAt: chinaDayBounds(now).end.getTime() };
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
          peakRank: p.peakRank,
          displayName: profile?.displayName ?? p.name,
          riotId: publicRiotId(p),
          elo: p.elo,
          inactivity: p.inactivity,
          wins: p.wins,
          losses: p.losses,
          winRate: gamesPlayed === 0 ? "-" : `${Math.round((p.wins / gamesPlayed) * 100)}%`,
          streak: p.streak,
          primaryRole: normalizeHubRole(profile?.primaryRole),
        };
      }),
    );

    const hasSeasonAnnouncement = season?.id === "ranked-2026-10-18";
    const description = hasSeasonAnnouncement
      ? "Everyone started at 800 LP. Win/loss records and streaks reset, and match history was preserved. Normal LP scoring applies from game one, with no placement bonus."
      : season
        ? "Everyone starts at 800 LP. Scoring begins with the first game, and previous matches stay in history."
        : "ECL ranked inhouse standings, updated after each reported game.";

    return (
      <HubShell active="ladder" eyebrow="Ranked Inhouse" title="Ranked Ladder" description={description} hideHeader>
        <div className={styles.ladder}>
          <header className={styles.heading}>
            <div className={styles.seasonMeta}>
              <p className={styles.eyebrow}>{season?.name ?? "Ranked Inhouse"}</p>
              {hasSeasonAnnouncement && (
                <p className={styles.seasonDates}>
                  <span><CalendarDays size={14} aria-hidden="true" /> Season dates</span>
                  <span>
                    <time dateTime="2026-10-18">18 October 2026</time>
                    <span aria-hidden="true">–</span>
                    <span className="sr-only"> to </span>
                    <time dateTime="2027-01-14">14 January 2027</time>
                  </span>
                </p>
              )}
            </div>
            <h1>Ranked Ladder</h1>
            <p className={styles.description}>{description}</p>
            {ladderRows.length > 0 && (
              <details className={styles.decayRules}>
                <summary>How inactivity decay works</summary>
                <p>The first {INACTIVITY_GRACE_DAYS} midnights in China (UTC+8) after a ranked inhouse game are
                  penalty-free. Starting the following midnight, you lose up to {INACTIVITY_LP_LOSS_PER_DAY} LP
                  each day until you reach {INACTIVITY_LP_FLOOR} ELO. Your next ranked inhouse game resets the timer.</p>
              </details>
            )}
          </header>
          <div className={hasSeasonAnnouncement ? styles.withRewards : undefined}>
            {ladderRows.length > 0 ? (
              <>
                <LadderDayRefresh dayEndsAt={data.dayEndsAt} />
                <RankedPodium rows={ladderRows.slice(0, 3)} />
              </>
            ) : (
              <p className={styles.empty}>The ranked ladder will populate once inhouse games are reported.</p>
            )}
            {hasSeasonAnnouncement && <SeasonRewards />}
          </div>
          {ladderRows.length > 3 && (
            <section className={styles.standings} aria-labelledby="ladder-standings">
              <header className={styles.standingsHeading}>
                <h2 id="ladder-standings">Standings</h2>
                <span>Updated after reports</span>
              </header>
              <StandingsTable rows={ladderRows.slice(3)} />
            </section>
          )}
        </div>
      </HubShell>
    );
  });
}
