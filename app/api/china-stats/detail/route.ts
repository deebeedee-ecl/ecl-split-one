import { NextResponse } from "next/server";
import { getAccountFromRequest } from "@/lib/account-auth";
import {
  ChinaStatsBrokerClientError,
  chinaStatsBrokerServerTiming,
  chinaStatsBrokerSubject,
  loadChinaStatsDetailThroughBroker,
} from "@/lib/china-stats-broker";
import { hasChinaStatsPreviewAccess } from "@/lib/china-stats-preview-access-runtime";
import {
  ChinaStatsRefreshJobError,
  enqueueChinaStatsDetailRefresh,
} from "@/lib/china-stats-refresh-jobs";
import {
  chinaStatsSnapshotSecret,
  isChinaStatsSnapshotReadEnabled,
  isChinaStatsSnapshotRefreshEnabled,
} from "@/lib/china-stats-snapshot-config";
import {
  ChinaStatsSnapshotSessionError,
  loadAndStoreChinaStatsSnapshotDetail,
  reserveChinaStatsSnapshotDetail,
} from "@/lib/china-stats-snapshot-runtime";
import {
  parseChinaStatsSnapshotCapability,
  parseChinaStatsSnapshotDetail,
} from "@/lib/china-stats-snapshot";
import { canDisplayChinaStatsSnapshot, chinaStatsSnapshotFreshness } from "@/lib/china-stats-snapshot-policy";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const preferredRegion = "icn1";
export const maxDuration = 30;

const responseHeaders = {
  "Cache-Control": "no-store, max-age=0",
  Vary: "Authorization",
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

export async function POST(request: Request) {
  const startedAt = performance.now();
  const account = await getAccountFromRequest(request);
  const developmentBypass = process.env.NODE_ENV === "development";
  if (!account && !developmentBypass) {
    return NextResponse.json(
      { message: "Sign in to load China match details." },
      { status: 401, headers: responseHeaders },
    );
  }
  if (account && !developmentBypass && !await hasChinaStatsPreviewAccess(account.id, request.headers.get("authorization"))) {
    return NextResponse.json(
      { message: "This ECL account is not invited to the China Stats preview." },
      { status: 403, headers: responseHeaders },
    );
  }

  try {
    const body = asRecord(await request.json());
    const capability = typeof body?.capability === "string" ? body.capability.trim() : "";
    const matchHandle = typeof body?.matchHandle === "string" ? body.matchHandle.trim() : "";
    if (!capability || !matchHandle || capability.length > 160 || matchHandle.length > 160) {
      return NextResponse.json(
        { message: "This match request is invalid. Search for the player again." },
        { status: 400, headers: responseHeaders },
      );
    }
    const callerKey = account?.id
      ?? `development:${request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local"}`;
    if (parseChinaStatsSnapshotCapability(capability)) {
      if (!isChinaStatsSnapshotReadEnabled()) {
        throw new ChinaStatsBrokerClientError("This player lookup expired. Search for the player again.", 410, "capability_expired");
      }
      let reservation;
      try {
        reservation = await reserveChinaStatsSnapshotDetail({
          capability,
          matchHandle,
          requesterKey: callerKey,
          requesterHashSecret: chinaStatsSnapshotSecret(),
        });
      } catch (error) {
        if (!(error instanceof ChinaStatsSnapshotSessionError)) throw error;
        const messages = {
          capability_expired: "This player lookup expired. Search for the player again.",
          capability_subject_mismatch: "This player lookup belongs to another caller.",
          match_not_found: "That match is not part of this player lookup.",
          detail_budget_exhausted: "The five-match detail limit is used.",
        };
        throw new ChinaStatsBrokerClientError(messages[error.code], error.status, error.code);
      }
      const cachedDetail = parseChinaStatsSnapshotDetail(reservation.cachedDetail);
      if (cachedDetail && canDisplayChinaStatsSnapshot(
        chinaStatsSnapshotFreshness(reservation.cachedDetailCapturedAt),
      )) {
        return NextResponse.json(
          { detail: cachedDetail, detailBudget: reservation.detailBudget },
          { headers: { ...responseHeaders, "Server-Timing": "snapshot_detail;desc=hit" } },
        );
      }
      if (isChinaStatsSnapshotRefreshEnabled()) {
        const queued = await enqueueChinaStatsDetailRefresh({
          subjectId: reservation.subjectId,
          matchReferenceId: reservation.matchReferenceId,
          requesterKey: callerKey,
          requesterHashSecret: chinaStatsSnapshotSecret(),
        });
        return NextResponse.json({
          status: "pending",
          jobId: queued.jobId,
          detailBudget: reservation.detailBudget,
        }, { status: 202, headers: { ...responseHeaders, "Retry-After": "1" } });
      }
      const detail = await loadAndStoreChinaStatsSnapshotDetail({
        reservation,
        subject: chinaStatsBrokerSubject(callerKey),
      });
      return NextResponse.json({ detail, detailBudget: reservation.detailBudget }, { headers: responseHeaders });
    }
    const result = await loadChinaStatsDetailThroughBroker({
      capability,
      matchHandle,
      subject: chinaStatsBrokerSubject(callerKey),
    });
    const upstreamTiming = chinaStatsBrokerServerTiming(result);
    const webTiming = `web_total;dur=${Math.max(0, performance.now() - startedAt).toFixed(1)}`;
    return NextResponse.json(result, {
      headers: {
        ...responseHeaders,
        "Server-Timing": [upstreamTiming, webTiming].filter(Boolean).join(", "),
      },
    });
  } catch (error) {
    if (error instanceof ChinaStatsRefreshJobError) {
      const message = error.code === "REQUEST_LIMIT"
        ? "Too many match detail refreshes right now. Try again in a minute."
        : "Match details are temporarily unavailable.";
      return NextResponse.json({ message }, { status: error.status, headers: responseHeaders });
    }
    const known = error instanceof ChinaStatsBrokerClientError;
    const status = known ? error.status : 503;
    return NextResponse.json(
      { message: known ? error.message : "Match details are temporarily unavailable." },
      {
        status,
        headers: {
          ...responseHeaders,
          ...(known && error.retryAfterSeconds > 0 ? { "Retry-After": String(error.retryAfterSeconds) } : {}),
        },
      },
    );
  }
}
