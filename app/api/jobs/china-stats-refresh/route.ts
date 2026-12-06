import { NextResponse } from "next/server";

import {
  ChinaStatsBrokerClientError,
  normalizeChinaStatsBrokerProfilePreview,
  normalizeChinaStatsBrokerDetailResult,
  normalizeChinaStatsBrokerSnapshotResult,
} from "@/lib/china-stats-broker";
import {
  claimNextChinaStatsRefreshJob,
  ChinaStatsRefreshJobError,
  finalizeChinaStatsRefreshJob,
  recordChinaStatsRefreshProfile,
  type ChinaStatsRefreshFailureCode,
} from "@/lib/china-stats-refresh-jobs";
import { isChinaStatsSnapshotRefreshEnabled } from "@/lib/china-stats-snapshot-config";
import { unauthorizedReportWorker } from "@/lib/inhouse-report-jobs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const preferredRegion = ["sin1", "hkg1", "nrt1", "icn1"];

const MAX_BODY_BYTES = 512 * 1024;
const headers = { "Cache-Control": "private, no-store" };

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers });
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

async function readBody(request: Request) {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) throw new Error("BODY_TOO_LARGE");
  const text = await request.text();
  if (Buffer.byteLength(text, "utf8") > MAX_BODY_BYTES) throw new Error("BODY_TOO_LARGE");
  return JSON.parse(text) as unknown;
}

export async function GET(request: Request) {
  if (unauthorizedReportWorker(request)) return json({ message: "Unauthorized" }, 401);
  if (!isChinaStatsSnapshotRefreshEnabled()) return json({ ok: true, job: null });
  try {
    return json({ ok: true, job: await claimNextChinaStatsRefreshJob() });
  } catch {
    console.error("China Stats refresh claim failed.");
    return json({ ok: false, message: "China Stats refresh claim failed." }, 500);
  }
}

export async function POST(request: Request) {
  if (unauthorizedReportWorker(request)) return json({ message: "Unauthorized" }, 401);
  let body: Record<string, unknown> | null;
  try {
    body = asRecord(await readBody(request));
  } catch (error) {
    return json({ ok: false, message: error instanceof Error && error.message === "BODY_TOO_LARGE" ? "Payload too large." : "Invalid JSON body." }, error instanceof Error && error.message === "BODY_TOO_LARGE" ? 413 : 400);
  }
  const action = typeof body?.action === "string" ? body.action : "";
  const jobId = typeof body?.jobId === "string" ? body.jobId : "";
  const leaseToken = typeof body?.leaseToken === "string" ? body.leaseToken : "";
  try {
    if (action === "PROFILE_READY") {
      const profile = await normalizeChinaStatsBrokerProfilePreview(body?.profile);
      return json({ ok: true, result: await recordChinaStatsRefreshProfile({ jobId, leaseToken, profile }) });
    }
    if (action === "SUCCEEDED") {
      const normalized = await normalizeChinaStatsBrokerSnapshotResult(body?.snapshot);
      return json({
        ok: true,
        result: await finalizeChinaStatsRefreshJob({
          jobId,
          leaseToken,
          outcome: {
            status: "SUCCEEDED",
            payload: { profile: normalized.result.profile, queues: normalized.result.queues },
            openId: normalized.persistence.openId,
            references: normalized.persistence.references,
          },
        }),
      });
    }
    if (action === "DETAIL_SUCCEEDED") {
      const detail = await normalizeChinaStatsBrokerDetailResult(body?.detail);
      return json({
        ok: true,
        result: await finalizeChinaStatsRefreshJob({
          jobId,
          leaseToken,
          outcome: { status: "DETAIL_SUCCEEDED", detail },
        }),
      });
    }
    if (action === "FAILED") {
      const terminalCode = typeof body?.terminalCode === "string" ? body.terminalCode : "";
      if (!["PROVIDER_UNAVAILABLE", "PROVIDER_PRESSURE", "IDENTITY_NOT_FOUND", "IDENTITY_MISMATCH", "INTERNAL_ERROR"].includes(terminalCode)) {
        return json({ ok: false, message: "Invalid refresh result." }, 400);
      }
      return json({
        ok: true,
        result: await finalizeChinaStatsRefreshJob({
          jobId,
          leaseToken,
          outcome: { status: "FAILED", terminalCode: terminalCode as ChinaStatsRefreshFailureCode },
        }),
      });
    }
    return json({ ok: false, message: "Invalid refresh action." }, 400);
  } catch (error) {
    const conflict = error instanceof ChinaStatsRefreshJobError;
    const malformed = error instanceof ChinaStatsBrokerClientError;
    console.error("China Stats refresh update failed.");
    return json({ ok: false, message: "China Stats refresh update failed." }, conflict ? error.status : malformed ? 400 : 500);
  }
}
