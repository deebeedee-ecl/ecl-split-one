import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { POST as ingestMatch } from "../app/api/ingest-match-game/route";
import { hasPrivateEvidenceIngressAccess } from "../lib/private-evidence-access";
import { installSyntheticAdminSession } from "./admin-auth-test-helpers";

const environmentKeys = [
  "ADMIN_SESSION_SECRET",
  "ADMIN_USERNAME",
  "ADMIN_PASSWORD",
  "ADMIN_PASSWORD_HASH",
  "ECL_REPORT_ENGINE_SECRET",
  "ECL_JOB_SECRET",
  "ECL_KOOK_BOT_SECRET",
  "NODE_ENV",
] as const;

function withEnvironment(callback: () => void | Promise<void>) {
  const previous = new Map(environmentKeys.map((key) => [key, process.env[key]]));
  for (const key of environmentKeys) delete process.env[key];
  Reflect.set(process.env, "NODE_ENV", "production");

  return Promise.resolve(callback()).finally(() => {
    for (const key of environmentKeys) {
      const value = previous.get(key);
      if (value === undefined) delete process.env[key];
      else Reflect.set(process.env, key, value);
    }
  });
}

test("private evidence ingress fails closed and accepts only exact admin or worker credentials", async () => {
  await withEnvironment(async () => {
    const anonymous = new Request("http://localhost/api/ingest-match-game", {
      method: "POST",
      body: "not-json",
    });
    assert.equal(await hasPrivateEvidenceIngressAccess(anonymous), false);

    const response = await ingestMatch(anonymous);
    assert.equal(response.status, 401, "authorization must run before body parsing or database access");
    assert.equal(response.headers.get("cache-control"), "private, no-store");

    process.env.ECL_JOB_SECRET = "synthetic-worker-secret";

    const session = await installSyntheticAdminSession();
    assert.equal(await hasPrivateEvidenceIngressAccess(new Request("http://localhost", {
      method: "POST",
      headers: session.mutationHeaders,
    })), true);
    session.restore();

    assert.equal(await hasPrivateEvidenceIngressAccess(new Request("http://localhost", {
      headers: { "x-ecl-job-secret": "synthetic-worker-secret" },
    })), true);
    assert.equal(await hasPrivateEvidenceIngressAccess(new Request("http://localhost", {
      headers: { "x-ecl-job-secret": "synthetic-worker-secret-suffix" },
    })), false);
  });
});

test("private evidence policy inventories every current durable raw/error field and keeps cleanup disabled", async () => {
  const [decision, tournamentRoute, tournamentView, historyRoute] = await Promise.all([
    readFile("docs/decisions/0005-private-match-evidence-retention.md", "utf8"),
    readFile("app/api/admin/tournaments/split-ii/route.ts", "utf8"),
    readFile("lib/tournaments/matches.ts", "utf8"),
    readFile("app/api/hub/my-inhouse-history/route.ts", "utf8"),
  ]);

  for (const field of [
    "TournamentReport.raw",
    "TournamentReport.evidence",
    "TournamentReport.reviewNote",
    "InhouseReportJob.rawMatchData",
    "InhouseReportJob.lastError",
    "InhouseSession.reportRawJson",
    "MatchGame.ocrRawJson",
    "LzyumiRefreshQueue.lastError",
  ]) assert.match(decision, new RegExp(field.replace(".", "\\.")));

  assert.match(decision, /180 days/);
  assert.match(decision, /30 days/);
  assert.match(decision, /Cleanup state:\s*\*{0,2}disabled/i);
  assert.ok(
    tournamentRoute.indexOf("tournamentAdmin(request)") < tournamentRoute.indexOf("prisma.tournamentReport.findFirst"),
    "admin authorization must precede private tournament evidence reads",
  );
  assert.match(tournamentView, /actor\.admin\?\{reviewNote\}:\{\}/);
  assert.doesNotMatch(tournamentView, /select:\{[^\n]+raw:true|select:\{[^\n]+evidence:true/);
  assert.match(historyRoute, /ocrRawJson:\s*true/);
  assert.doesNotMatch(historyRoute, /return NextResponse\.json\(\{[^\n]+ocrRawJson\s*:/);
});
