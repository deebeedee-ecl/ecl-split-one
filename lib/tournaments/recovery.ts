import { createHash } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import { tournamentIdentity } from "./identity";
import {
  object,
  parseReport,
  screenshotOnlyAwardCorrectionBlockers,
  text,
  TournamentError,
  type MatchPayload,
} from "./match-policy";
import {
  normalizedReport,
  reviewTournamentReport,
  submitTournamentReport,
  type TournamentActor,
  type TournamentRecoveryApproval,
} from "./matches";
import { SPLIT_II_SLUG } from "./split-ii-config";

const cancelledJobStatuses = [
  "CANCELLED",
  "FAILED",
  "DESKTOP_CANCELLED",
  "DESKTOP_EXPIRED",
  "DESKTOP_REJECTED",
] as const;

type RecoveryEnvelope = {
  report: unknown;
  approval: TournamentRecoveryApproval;
};

function stringList(value: unknown, label: string) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 10) {
    throw new TournamentError(`${label} must contain at most ten profile IDs.`);
  }
  const ids = value.map((entry) => text(entry, 100));
  if (new Set(ids).size !== ids.length) throw new TournamentError(`${label} contains a duplicate profile ID.`);
  return ids.sort();
}

export function parseTournamentRecovery(value: unknown): RecoveryEnvelope {
  const input = object(value);
  const approvalInput = object(input.approval);
  const approval: TournamentRecoveryApproval = {
    fixtureCode: text(approvalInput.fixtureCode, 20).toUpperCase(),
    reason: text(approvalInput.reason, 1000),
    allowCrossTeamProfileIds: stringList(approvalInput.allowCrossTeamProfileIds, "allowCrossTeamProfileIds"),
    allowRepeatAppearanceProfileIds: stringList(approvalInput.allowRepeatAppearanceProfileIds, "allowRepeatAppearanceProfileIds"),
    allowIdentityDriftProfileIds: stringList(approvalInput.allowIdentityDriftProfileIds, "allowIdentityDriftProfileIds"),
    allowMissingProviderKeyProfileIds: stringList(approvalInput.allowMissingProviderKeyProfileIds, "allowMissingProviderKeyProfileIds"),
    allowExistingRankedCollision: approvalInput.allowExistingRankedCollision === true,
    allowScreenshotOnlyAwardCorrection: approvalInput.allowScreenshotOnlyAwardCorrection === true,
  };
  const report = input.report;
  if (!report) throw new TournamentError("Recovery report is required.");
  return { report, approval };
}

function fingerprint(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function normalizedRiotId(value: string) {
  return value.normalize("NFKC").replace(/\s+/g, "").toLowerCase();
}

function allows(ids: string[], profileId: string) {
  return ids.includes(profileId);
}

export async function preflightTournamentRecovery(
  db: PrismaClient,
  actor: TournamentActor,
  value: unknown,
) {
  if (!actor.admin) throw new TournamentError("Admin access required.", 403);
  const recovery = parseTournamentRecovery(value);
  const input = parseReport(recovery.report, {
    allowMissingExternalGameIdentity: recovery.approval.allowScreenshotOnlyAwardCorrection,
  });
  if (input.source === "HUB") throw new TournamentError("Recovery reports must use an administrator source.");

  const event = await db.tournament.findUnique({ where: { slug: SPLIT_II_SLUG }, select: { id: true } });
  if (!event) throw new TournamentError("Tournament is not configured.", 503);
  const fixture = await db.tournamentFixture.findFirst({
    where: { id: input.fixtureId, tournamentId: event.id },
    include: { homeTeam: true, awayTeam: true },
  });
  if (!fixture) throw new TournamentError("Fixture not found.", 404);
  if (fixture.code !== recovery.approval.fixtureCode) {
    throw new TournamentError("Recovery approval does not match the fixture.", 409);
  }

  await normalizedReport(db, event.id, input, recovery.approval);
  const blockers: string[] = [];
  const warnings: string[] = [];
  const usedCrossTeam = new Set<string>();
  const usedRepeat = new Set<string>();
  const usedIdentityDrift = new Set<string>();
  const usedMissingProviderKey = new Set<string>();

  const registrations = await db.tournamentRegistration.findMany({
    where: { tournamentId: event.id, profileId: { in: input.payload.players.filter((player) => !player.guestSubstitute).map((player) => player.profileId) } },
    include: {
      profile: { select: { riotName: true, riotTag: true, chinaServerId: true, openId: true } },
      memberships: { where: { tournamentId: event.id }, select: { teamId: true } },
    },
    orderBy: { id: "asc" },
  });
  const registrationByProfile = new Map(registrations.map((registration) => [registration.profileId, registration]));

  for (const player of input.payload.players.filter((candidate) => !candidate.guestSubstitute)) {
    const registration = registrationByProfile.get(player.profileId);
    if (!registration) {
      blockers.push("A registered lineup identity could not be resolved.");
      continue;
    }
    if (registration.profile.chinaServerId !== 1 || registration.chinaServerIdSnapshot !== 1) {
      blockers.push("A registered lineup identity is not coherently bound to Ionia.");
    }
    const openId = registration.profile.openId?.trim() ?? "";
    if (!openId || registration.gameIdentityKey !== `1:${openId}`) {
      if (allows(recovery.approval.allowMissingProviderKeyProfileIds, player.profileId)) {
        usedMissingProviderKey.add(player.profileId);
        warnings.push("An explicitly approved tournament snapshot will be used without changing the profile's missing provider key.");
      } else {
        blockers.push("A registered lineup identity is missing its verified provider key.");
      }
    }
    const snapshot = tournamentIdentity(registration);
    const current = `${registration.profile.riotName}#${registration.profile.riotTag.replace(/^#+/, "")}`;
    const expected = `${snapshot.name}#${snapshot.tag}`;
    if (normalizedRiotId(current) !== normalizedRiotId(expected)) {
      if (allows(recovery.approval.allowIdentityDriftProfileIds, player.profileId)) {
        usedIdentityDrift.add(player.profileId);
        warnings.push("An explicitly approved profile alias drift will retain the tournament identity snapshot.");
      } else {
        blockers.push("A current Riot ID differs from its tournament snapshot without an explicit identity-drift approval.");
      }
    }
    const rosterMember = registration.memberships.some((membership) => membership.teamId === player.teamId);
    if (!rosterMember && registration.pool !== "FLOATER") {
      if (allows(recovery.approval.allowCrossTeamProfileIds, player.profileId)) {
        usedCrossTeam.add(player.profileId);
        warnings.push("An explicitly approved registered player will appear as a substitute for the opposing roster.");
      } else {
        blockers.push("A registered player belongs to another roster without an explicit cross-team approval.");
      }
    }
  }

  const approvedFixtureReports = await db.tournamentReport.findMany({
    where: { fixtureId: fixture.id, status: "APPROVED" },
    select: {
      id: true,
      gameNumber: true,
      platform: true,
      source: true,
      leagueGameId: true,
      payload: true,
      raw: true,
      evidence: true,
      reviewedAt: true,
    },
    orderBy: [{ gameNumber: "asc" }, { id: "asc" }],
  });
  const replacedReport = input.replacesId
    ? approvedFixtureReports.find((report) => report.id === input.replacesId)
    : undefined;
  if (input.replacesId) {
    if (!replacedReport || replacedReport.gameNumber !== input.gameNumber) {
      blockers.push("The result being corrected is no longer the current approved fixture game.");
    }
  } else if (approvedFixtureReports.some((report) => report.gameNumber === input.gameNumber)) {
    blockers.push("The fixture game already has an approved result. Submit a correction instead.");
  }
  if (recovery.approval.allowScreenshotOnlyAwardCorrection) {
    blockers.push(...screenshotOnlyAwardCorrectionBlockers(input, replacedReport));
    if (replacedReport) warnings.push("The owner approved an SVP-only correction from retained screenshot evidence without inventing an external game identity.");
  }
  const priorSeries = approvedFixtureReports.filter((report) => report.id !== input.replacesId);
  const projectedSeries = [
    ...priorSeries.map((report) => ({ gameNumber: report.gameNumber, payload: report.payload as unknown as MatchPayload })),
    { gameNumber: input.gameNumber, payload: input.payload },
  ].sort((left, right) => left.gameNumber - right.gameNumber);
  const needed = Math.ceil(fixture.bestOf / 2);
  const score = new Map<string, number>();
  for (const [index, report] of projectedSeries.entries()) {
    if (report.gameNumber !== index + 1) {
      blockers.push("Earlier games in the series must be approved first.");
      break;
    }
    if ([...score.values()].some((wins) => wins >= needed)) {
      blockers.push("The series already had a winner before the proposed game.");
      break;
    }
    const winner = report.payload.winnerTeamId;
    score.set(winner, (score.get(winner) ?? 0) + 1);
  }
  if (projectedSeries.length > fixture.bestOf || [...score.values()].some((wins) => wins > needed)) {
    blockers.push("The proposed result exceeds the fixture series format.");
  }

  const floaterPlayers = input.payload.players.filter((player) => registrationByProfile.get(player.profileId)?.pool === "FLOATER");
  const priorFloaterAppearances = floaterPlayers.length ? await db.tournamentFloaterAppearance.findMany({
    where: {
      tournamentId: event.id,
      ...(input.replacesId ? { reportId: { not: input.replacesId } } : {}),
      OR: floaterPlayers.map((player) => ({ teamId: player.teamId, profileId: player.profileId })),
    },
    select: { teamId: true, profileId: true, reportId: true },
    orderBy: { reportId: "asc" },
  }) : [];
  for (const appearance of priorFloaterAppearances) {
    if (allows(recovery.approval.allowRepeatAppearanceProfileIds, appearance.profileId)) {
      usedRepeat.add(appearance.profileId);
      warnings.push("An explicitly approved floater will exceed the normal one-match-per-team limit.");
    } else {
      blockers.push("A floater has already appeared for that tournament team.");
    }
  }

  const guestPlayers = input.payload.players.filter((player) => player.guestSubstitute);
  const approvedTournamentReports = guestPlayers.length ? await db.tournamentReport.findMany({
    where: { tournamentId: event.id, status: "APPROVED", ...(input.replacesId ? { id: { not: input.replacesId } } : {}) },
    select: { id: true, payload: true },
    orderBy: { id: "asc" },
  }) : [];
  const repeatedGuestAppearances: Array<{ profileId: string; teamId: string; reportId: string }> = [];
  for (const player of guestPlayers) {
    for (const report of approvedTournamentReports) {
      const repeated = (report.payload as unknown as MatchPayload).players.some((existing) =>
        existing.guestSubstitute && existing.profileId === player.profileId && existing.teamId === player.teamId,
      );
      if (repeated) repeatedGuestAppearances.push({ profileId: player.profileId, teamId: player.teamId, reportId: report.id });
    }
  }
  for (const appearance of repeatedGuestAppearances) {
    if (allows(recovery.approval.allowRepeatAppearanceProfileIds, appearance.profileId)) {
      usedRepeat.add(appearance.profileId);
      warnings.push("An explicitly approved guest substitute will make a repeated appearance for that team.");
    } else {
      blockers.push("A guest substitute has already appeared for that tournament team.");
    }
  }

  for (const profileId of recovery.approval.allowCrossTeamProfileIds) {
    if (!usedCrossTeam.has(profileId)) blockers.push("A cross-team approval is broader than the proposed lineup requires.");
  }
  for (const profileId of recovery.approval.allowRepeatAppearanceProfileIds) {
    if (!usedRepeat.has(profileId)) blockers.push("A repeat-appearance approval is broader than the current tournament state requires.");
  }
  for (const profileId of recovery.approval.allowIdentityDriftProfileIds) {
    if (!usedIdentityDrift.has(profileId)) blockers.push("An identity-drift approval is broader than the current profile state requires.");
  }
  for (const profileId of recovery.approval.allowMissingProviderKeyProfileIds) {
    if (!usedMissingProviderKey.has(profileId)) blockers.push("A missing-provider-key approval is broader than the current profile state requires.");
  }

  const externalGameId = input.leagueGameId ?? input.providerId;
  const numericGameId = input.leagueGameId ? Number(input.leagueGameId) : Number.NaN;
  const variants: Prisma.InputJsonValue[] = externalGameId ? [externalGameId] : [];
  if (input.leagueGameId && Number.isSafeInteger(numericGameId)) variants.push(numericGameId);
  const jsonPaths = [["gameId"], ["raw", "gameId"], ["recentMatch", "gameId"], ["raw", "recentMatch", "gameId"]];
  const [tournamentReports, allReports] = await Promise.all([
    db.tournamentReport.findMany({
      where: {
        tournamentId: event.id,
        OR: [
          { fixtureId: fixture.id, gameNumber: input.gameNumber },
          ...(input.leagueGameId ? [{ leagueGameId: input.leagueGameId }] : []),
          ...(input.providerId ? [{ raw: { path: ["providerGameId"], equals: input.providerId } }] : []),
        ],
      },
      select: { id: true, status: true, fixtureId: true, gameNumber: true, leagueGameId: true },
      orderBy: { id: "asc" },
    }),
    db.tournamentReport.findMany({
      where: { tournamentId: event.id },
      select: { id: true, fixtureId: true, gameNumber: true, status: true, leagueGameId: true, reviewedAt: true },
      orderBy: { id: "asc" },
    }),
  ]);
  const [reportJob, legacyGame, inhouseSession] = externalGameId ? await Promise.all([
    db.inhouseReportJob.findFirst({
      where: {
        status: { notIn: [...cancelledJobStatuses] },
        OR: variants.flatMap((gameId) => jsonPaths.map((path) => ({ rawMatchData: { path, equals: gameId } }))),
      },
      select: { id: true },
    }),
    db.matchGame.findFirst({
      where: { OR: variants.flatMap((gameId) => jsonPaths.map((path) => ({ ocrRawJson: { path, equals: gameId } }))) },
      select: { id: true },
    }),
    db.inhouseSession.findFirst({ where: { lzyumiGameId: externalGameId }, select: { id: true } }),
  ]) : [null, null, null];
  const conflictingTournamentReports = tournamentReports.filter((report) =>
    report.id !== input.replacesId && ["PENDING", "APPROVED"].includes(report.status),
  );
  if (conflictingTournamentReports.length) blockers.push("The fixture slot or external game identity already exists in another tournament report.");
  const rankedCollision = Boolean(reportJob || legacyGame || inhouseSession);
  if (rankedCollision && recovery.approval.allowExistingRankedCollision) {
    warnings.push("The owner approved tournament publication while preserving the existing ranked/inhouse rows unchanged.");
  } else {
    if (reportJob) blockers.push("The external game identity already exists in a non-cancelled ranked report job.");
    if (legacyGame) blockers.push("The external game identity already exists in legacy/ranked MatchGame data.");
    if (inhouseSession) blockers.push("The external game identity already exists on an inhouse session.");
  }
  if (!rankedCollision && recovery.approval.allowExistingRankedCollision) {
    blockers.push("An existing-ranked-collision approval is broader than the current database state requires.");
  }

  if (!input.payload.players.some((player) => player.mvp)) warnings.push("No MVP was supplied; the optional field will remain empty.");
  if (!input.payload.players.some((player) => player.svp)) warnings.push("No SVP was supplied; the optional field will remain empty.");
  if (input.payload.players.some((player) => player.items === undefined)) {
    warnings.push("Optional item builds are not present and will remain empty.");
  }

  const stateFingerprint = fingerprint({
    eventId: event.id,
    fixture: {
      id: fixture.id,
      revision: fixture.revision,
      bestOf: fixture.bestOf,
      homeTeamId: fixture.homeTeamId,
      awayTeamId: fixture.awayTeamId,
    },
    allReports,
    registrations: registrations.map((registration) => ({
      id: registration.id,
      profileId: registration.profileId,
      pool: registration.pool,
      identity: tournamentIdentity(registration),
      currentRiotId: `${registration.profile.riotName}#${registration.profile.riotTag.replace(/^#+/, "")}`,
      chinaServerIdSnapshot: registration.chinaServerIdSnapshot,
      currentChinaServerId: registration.profile.chinaServerId,
      openIdPresent: Boolean(registration.profile.openId?.trim()),
      gameIdentityKeyHash: fingerprint(registration.gameIdentityKey),
      teamIds: registration.memberships.map((membership) => membership.teamId).sort(),
    })),
    priorFloaterAppearances,
    repeatedGuestAppearances,
    duplicateChecks: {
      tournamentReports: conflictingTournamentReports.map((report) => report.id),
      reportJob: reportJob?.id ?? null,
      legacyGame: legacyGame?.id ?? null,
      inhouseSession: inhouseSession?.id ?? null,
    },
    proposal: input,
    approval: recovery.approval,
  });

  return {
    mode: "recovery-dry-run" as const,
    readOnly: true,
    fingerprint: stateFingerprint,
    clean: blockers.length === 0,
    blockers: [...new Set(blockers)],
    warnings: [...new Set(warnings)],
    fixture: {
      code: fixture.code,
      gameNumber: input.gameNumber,
      bestOf: fixture.bestOf,
      homeTeam: fixture.homeTeam.name,
      awayTeam: fixture.awayTeam.name,
      winnerTeamId: input.payload.winnerTeamId,
    },
    lineup: {
      playerCount: input.payload.players.length,
      substitutes: input.payload.players.filter((player) => player.substitute).length,
      guestSubstitutes: input.payload.players.filter((player) => player.guestSubstitute).length,
    },
    duplicateChecks: {
      tournament: conflictingTournamentReports.length === 0,
      rankedReportJob: !reportJob,
      legacyMatchGame: !legacyGame,
      inhouseSession: !inhouseSession,
    },
    invariants: {
      notify: false,
      rankedLp: false,
      inhouseWrite: false,
      durableRiotIdentityWrite: false,
      existingRankedRowsPreserved: recovery.approval.allowExistingRankedCollision,
      screenshotOnlyAwardCorrection: recovery.approval.allowScreenshotOnlyAwardCorrection,
    },
  };
}

export async function applyTournamentRecovery(
  db: PrismaClient,
  actor: TournamentActor,
  value: unknown,
  suppliedFingerprint: string,
) {
  if (!/^[a-f0-9]{64}$/.test(suppliedFingerprint)) {
    throw new TournamentError("Apply requires the current recovery fingerprint.");
  }
  const preflight = await preflightTournamentRecovery(db, actor, value);
  if (!preflight.clean) throw new TournamentError(preflight.blockers[0] ?? "Recovery preflight is blocked.", 409);
  if (preflight.fingerprint !== suppliedFingerprint) {
    throw new TournamentError("Tournament state changed after the recovery dry run. Run it again.", 409);
  }
  const recovery = parseTournamentRecovery(value);
  const submitted = await submitTournamentReport(db, actor, recovery.report, { recoveryApproval: recovery.approval });
  const reviewed = await reviewTournamentReport(
    db,
    submitted.id,
    "approve",
    recovery.approval.reason,
    undefined,
    { notify: false },
    recovery.approval,
  );
  const result = {
    mode: "recovery-apply" as const,
    fingerprint: suppliedFingerprint,
    reportId: reviewed.id,
    status: reviewed.status,
    notificationQueued: "notificationQueued" in reviewed ? reviewed.notificationQueued : false,
    lpApplied: "lpApplied" in reviewed ? reviewed.lpApplied : false,
  };
  console.info("[tournament-recovery] completed", {
    fixture: preflight.fixture.code,
    gameNumber: preflight.fixture.gameNumber,
    fingerprint: suppliedFingerprint.slice(0, 12),
    reportId: result.reportId,
    notificationQueued: result.notificationQueued,
    lpApplied: result.lpApplied,
  });
  return result;
}
