import { createHash } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { buildSplitTwoFinalPlan } from "./split-ii-playoffs";
import { SPLIT_II_FINAL } from "./split-ii-fixtures";
import { SPLIT_II_SLUG } from "./split-ii-config";

type Database = PrismaClient | Prisma.TransactionClient;

export const SPLIT_II_FINAL_OPERATION = "split-ii-final-v1";

const fixtureSelect = {
  id: true,
  code: true,
  stage: true,
  week: true,
  bestOf: true,
  pairKey: true,
  homeTeamId: true,
  awayTeamId: true,
  schedule: true,
  revision: true,
} as const;

type Fixture = Prisma.TournamentFixtureGetPayload<{ select: typeof fixtureSelect }>;
type Team = { id: string; key: string; name: string };
type ApprovedReport = { id: string; fixtureId: string; payload: unknown; reviewedAt: Date | null };

export type SplitTwoFinalInspection = Awaited<ReturnType<typeof inspectSplitTwoFinal>>;

function knownBlocker(error: unknown) {
  return error instanceof Error && error.message.startsWith("Split II")
    ? error.message
    : "Final state needs review before publication.";
}

export function buildSplitTwoFinalInspection(
  eventId: string,
  teams: Team[],
  fixtures: Fixture[],
  reports: ApprovedReport[],
) {
  const blockers: string[] = [];
  let plan: ReturnType<typeof buildSplitTwoFinalPlan> = [];
  try {
    plan = buildSplitTwoFinalPlan(eventId, teams, fixtures, reports);
  } catch (error) {
    blockers.push(knownBlocker(error));
  }
  const candidates = fixtures
    .filter(fixture => fixture.code === SPLIT_II_FINAL.code || fixture.stage === SPLIT_II_FINAL.stage)
    .sort((a, b) => a.code.localeCompare(b.code));
  for (const fixture of candidates) {
    const expected = plan.find(row => row.code === fixture.code);
    if (!expected || fixture.id !== expected.id || fixture.stage !== expected.stage || fixture.week !== expected.week || fixture.bestOf !== expected.bestOf || fixture.pairKey !== expected.pairKey || fixture.homeTeamId !== expected.homeTeamId || fixture.awayTeamId !== expected.awayTeamId || fixture.schedule !== null || fixture.revision !== 0) {
      blockers.push(`Existing final fixture ${fixture.code} needs review.`);
    }
  }
  const teamKey = new Map(teams.map(team => [team.id, team.key]));
  const fingerprintInput = {
    operation: SPLIT_II_FINAL_OPERATION,
    eventId,
    semifinalFixtures: fixtures
      .filter(fixture => fixture.stage === "SEMIFINAL")
      .sort((a, b) => a.code.localeCompare(b.code))
      .map(fixture => ({
        id: fixture.id,
        code: fixture.code,
        stage: fixture.stage,
        week: fixture.week,
        bestOf: fixture.bestOf,
        pairKey: fixture.pairKey,
        home: teamKey.get(fixture.homeTeamId) ?? null,
        away: teamKey.get(fixture.awayTeamId) ?? null,
        revision: fixture.revision,
        scheduled: fixture.schedule !== null,
      })),
    approvedSemifinalReports: reports
      .filter(report => fixtures.some(fixture => fixture.id === report.fixtureId && fixture.stage === "SEMIFINAL"))
      .sort((a, b) => a.id.localeCompare(b.id))
      .map(report => ({
        id: report.id,
        fixtureId: report.fixtureId,
        reviewedAt: report.reviewedAt?.toISOString() ?? null,
        winnerTeamId: (report.payload as { winnerTeamId?: unknown }).winnerTeamId ?? null,
      })),
    plannedFinals: plan.map(row => ({
      id: row.id,
      code: row.code,
      stage: row.stage,
      week: row.week,
      bestOf: row.bestOf,
      pairKey: row.pairKey,
      home: teamKey.get(row.homeTeamId) ?? null,
      away: teamKey.get(row.awayTeamId) ?? null,
    })),
    existingFinals: candidates.map(fixture => ({
      id: fixture.id,
      code: fixture.code,
      stage: fixture.stage,
      week: fixture.week,
      bestOf: fixture.bestOf,
      pairKey: fixture.pairKey,
      home: teamKey.get(fixture.homeTeamId) ?? null,
      away: teamKey.get(fixture.awayTeamId) ?? null,
      revision: fixture.revision,
      scheduled: fixture.schedule !== null,
    })),
  };
  const fingerprint = createHash("sha256").update(JSON.stringify(fingerprintInput)).digest("hex");
  const status = blockers.length
    ? "blocked"
    : candidates.some(fixture => fixture.code === SPLIT_II_FINAL.code)
      ? "applied"
      : "ready";
  return { eventId, teams, fixtures, reports, plan, candidates, blockers: [...new Set(blockers)], fingerprint, status };
}

export async function inspectSplitTwoFinal(db: Database, lockedEventId?: string) {
  const eventId = lockedEventId ?? (await db.tournament.findUniqueOrThrow({
    where: { slug: SPLIT_II_SLUG },
    select: { id: true },
  })).id;
  const [teams, fixtures, reports] = await Promise.all([
    db.tournamentTeam.findMany({ where: { tournamentId: eventId }, select: { id: true, key: true, name: true }, orderBy: { key: "asc" } }),
    db.tournamentFixture.findMany({ where: { tournamentId: eventId }, select: fixtureSelect, orderBy: { code: "asc" } }),
    db.tournamentReport.findMany({ where: { tournamentId: eventId, status: "APPROVED" }, select: { id: true, fixtureId: true, payload: true, reviewedAt: true }, orderBy: { id: "asc" } }),
  ]);
  return buildSplitTwoFinalInspection(eventId, teams, fixtures, reports);
}

export function splitTwoFinalPreview(inspection: SplitTwoFinalInspection) {
  return {
    operation: SPLIT_II_FINAL_OPERATION,
    status: inspection.status,
    fingerprint: inspection.fingerprint,
    blockers: inspection.blockers,
    existingFixtures: inspection.candidates.map(fixture => fixture.code),
    plannedFixtures: inspection.plan.map(row => ({
      code: row.code,
      homeTeam: row.homeTeam,
      awayTeam: row.awayTeam,
      bestOf: row.bestOf,
    })),
  };
}
