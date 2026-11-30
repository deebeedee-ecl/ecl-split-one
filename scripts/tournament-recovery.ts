import { loadEnvConfig } from "@next/env";
import { PrismaClient } from "@prisma/client";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  applyTournamentRecovery,
  parseTournamentRecovery,
  preflightTournamentRecovery,
} from "../lib/tournaments/recovery";
import { parseReport } from "../lib/tournaments/match-policy";
import { tournamentView } from "../lib/tournaments/matches";

export const PRODUCTION_CONFIRMATION = "APPLY_SPLIT_II_TOURNAMENT_RECOVERY";

export type TournamentRecoveryCliOptions = {
  input: string;
  target: string;
  apply: boolean;
  fingerprint?: string;
  confirmation?: string;
  auditOutput?: string;
};

function option(arguments_: string[], name: string) {
  const prefix = `${name}=`;
  return arguments_.find((argument) => argument.startsWith(prefix))?.slice(prefix.length) ?? "";
}

export function parseTournamentRecoveryCliArgs(arguments_: string[]): TournamentRecoveryCliOptions {
  const allowed = new Set(["--apply"]);
  const valued = ["--input=", "--target=", "--fingerprint=", "--confirm=", "--audit-output="];
  for (const argument of arguments_) {
    if (!allowed.has(argument) && !valued.some((prefix) => argument.startsWith(prefix))) {
      throw new Error(`Unknown option: ${argument}`);
    }
  }
  const input = option(arguments_, "--input");
  const target = option(arguments_, "--target");
  const apply = arguments_.includes("--apply");
  const fingerprint = option(arguments_, "--fingerprint") || undefined;
  const confirmation = option(arguments_, "--confirm") || undefined;
  const auditOutput = option(arguments_, "--audit-output") || undefined;
  if (!input) throw new Error("Provide --input=<ignored recovery JSON path>.");
  if (!target || !/^[a-z0-9][a-z0-9-]{2,63}$/.test(target)) {
    throw new Error("Provide a bounded non-secret --target=<environment-label>.");
  }
  if (!apply && (fingerprint || confirmation || auditOutput)) {
    throw new Error("Fingerprint, confirmation, and audit output are apply-only options.");
  }
  if (apply) {
    if (target !== "production") throw new Error("Apply requires --target=production.");
    if (!fingerprint || !/^[a-f0-9]{64}$/.test(fingerprint)) {
      throw new Error("Apply requires --fingerprint=<64 lowercase hex characters> from the immediately preceding dry run.");
    }
    if (confirmation !== PRODUCTION_CONFIRMATION) {
      throw new Error(`Apply requires --confirm=${PRODUCTION_CONFIRMATION}.`);
    }
    if (!auditOutput) throw new Error("Apply requires --audit-output=.tmp/<unique-audit>.json.");
  }
  return { input, target, apply, fingerprint, confirmation, auditOutput };
}

function assertProductionDatabase(url: string) {
  let hostname = "";
  try {
    hostname = new URL(url).hostname.toLowerCase();
  } catch {
    throw new Error("DATABASE_URL is not a valid database URL.");
  }
  if (!hostname || ["localhost", "127.0.0.1", "::1"].includes(hostname)) {
    throw new Error("Production apply refuses a local database target.");
  }
}

function resolveAuditPath(value: string) {
  const resolved = path.resolve(value);
  const relative = path.relative(process.cwd(), resolved).replaceAll("\\", "/");
  if (!relative.startsWith(".tmp/") || relative.includes("../") || !relative.endsWith(".json")) {
    throw new Error("Audit output must be a JSON file inside the ignored .tmp directory.");
  }
  return resolved;
}

function fixtureSnapshot(view: Awaited<ReturnType<typeof tournamentView>>, fixtureId: string) {
  const fixture = view.fixtures.find((candidate) => candidate.id === fixtureId);
  if (!fixture) throw new Error("Fixture disappeared during recovery verification.");
  return {
    code: fixture.code,
    homeScore: fixture.homeScore,
    awayScore: fixture.awayScore,
    approvedReportIds: view.reports
      .filter((report) => report.fixtureId === fixtureId && report.status === "APPROVED")
      .map((report) => report.id)
      .sort(),
  };
}

function standingsSnapshot(view: Awaited<ReturnType<typeof tournamentView>>) {
  return view.standings.map((team) => ({
    id: team.id,
    played: team.played,
    wins: team.wins,
    losses: team.losses,
    winTimeSeconds: team.winTimeSeconds,
  }));
}

export async function runTournamentRecoveryCli(
  options: TournamentRecoveryCliOptions,
  dependencies?: { db?: PrismaClient },
) {
  const value = JSON.parse(await readFile(path.resolve(options.input), "utf8"));
  const parsedRecovery = parseTournamentRecovery(value);
  const parsedReport = parseReport(parsedRecovery.report, {
    allowMissingExternalGameIdentity: parsedRecovery.approval.allowScreenshotOnlyAwardCorrection,
  });
  const db = dependencies?.db ?? new PrismaClient({ log: [] });
  const ownsDatabase = !dependencies?.db;
  try {
    const preflight = await preflightTournamentRecovery(db, { admin: true }, value);
    if (!options.apply) {
      console.log(JSON.stringify({ ...preflight, target: options.target }, null, 2));
      if (!preflight.clean) process.exitCode = 2;
      return preflight;
    }
    if (!preflight.clean) throw new Error(preflight.blockers[0] ?? "Recovery dry run is blocked.");
    if (preflight.fingerprint !== options.fingerprint) {
      throw new Error("Tournament state changed after the dry run. Run the production preflight again.");
    }
    const auditPath = resolveAuditPath(options.auditOutput!);
    await mkdir(path.dirname(auditPath), { recursive: true });
    await writeFile(auditPath, `${JSON.stringify({
      operation: "split-ii-tournament-recovery-v1",
      startedAt: new Date().toISOString(),
      target: options.target,
      input: path.basename(options.input),
      fingerprint: options.fingerprint,
      status: "STARTED",
    }, null, 2)}\n`, { flag: "wx" });
    const before = await tournamentView(db, { admin: true });
    const beforeFixture = fixtureSnapshot(before, parsedReport.fixtureId);
    const applied = await applyTournamentRecovery(db, { admin: true }, value, options.fingerprint!);
    const after = await tournamentView(db, { admin: true });
    const afterFixture = fixtureSnapshot(after, parsedReport.fixtureId);
    const current = after.reports.filter((report) =>
      report.fixtureId === parsedReport.fixtureId
      && report.gameNumber === parsedReport.gameNumber
      && report.status === "APPROVED",
    );
    if (current.length !== 1 || current[0].id !== applied.reportId) {
      throw new Error("Post-apply verification did not find exactly one current approved fixture game.");
    }
    const replaced = parsedReport.replacesId
      ? after.reports.find((report) => report.id === parsedReport.replacesId)
      : undefined;
    if (parsedReport.replacesId && replaced?.status !== "REPLACED") {
      throw new Error("Post-apply verification did not preserve the corrected report as REPLACED.");
    }
    const notificationCount = await db.tournamentNotification.count({
      where: { dedupeKey: `result:${applied.reportId}` },
    });
    if (applied.notificationQueued || notificationCount !== 0 || applied.lpApplied) {
      throw new Error("Post-apply tournament-only invariants failed.");
    }
    const payload = current[0].payload as unknown as {
      players?: Array<{ items?: number[]; mvp?: boolean; svp?: boolean }>;
    };
    const players = Array.isArray(payload.players) ? payload.players : [];
    const audit = {
      operation: "split-ii-tournament-recovery-v1",
      completedAt: new Date().toISOString(),
      target: options.target,
      input: path.basename(options.input),
      fingerprint: options.fingerprint,
      fixture: preflight.fixture,
      before: {
        fixture: beforeFixture,
        standings: standingsSnapshot(before),
        replacedReportId: parsedReport.replacesId ?? null,
      },
      after: {
        fixture: afterFixture,
        standings: standingsSnapshot(after),
        approvedReportId: applied.reportId,
        replacedReportStatus: replaced?.status ?? null,
        playerCount: players.length,
        completeItemLines: players.filter((player) => player.items?.length === 7).length,
        mvpCount: players.filter((player) => player.mvp).length,
        svpCount: players.filter((player) => player.svp).length,
      },
      duplicateChecks: preflight.duplicateChecks,
      invariants: {
        ...preflight.invariants,
        notificationQueued: false,
        notificationRowCreated: false,
        lpApplied: false,
      },
      recovery: "The old report remains REPLACED for audit. Correct this result only through another fingerprinted tournament recovery.",
    };
    await writeFile(auditPath, `${JSON.stringify(audit, null, 2)}\n`);
    const output = {
      mode: "recovery-apply-cli",
      target: options.target,
      fingerprint: options.fingerprint,
      fixture: preflight.fixture,
      reportId: applied.reportId,
      replacedReportId: parsedReport.replacesId ?? null,
      status: applied.status,
      notificationQueued: false,
      lpApplied: false,
      itemLines: audit.after.completeItemLines,
      mvpCount: audit.after.mvpCount,
      svpCount: audit.after.svpCount,
      auditPath: path.relative(process.cwd(), auditPath),
    };
    console.log(JSON.stringify(output, null, 2));
    return output;
  } finally {
    if (ownsDatabase) await db.$disconnect();
  }
}

async function main() {
  const options = parseTournamentRecoveryCliArgs(process.argv.slice(2));
  loadEnvConfig(process.cwd(), false);
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not configured.");
  if (options.target.startsWith("production")) assertProductionDatabase(process.env.DATABASE_URL);
  await runTournamentRecoveryCli(options);
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (invokedPath === path.resolve(fileURLToPath(import.meta.url))) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
