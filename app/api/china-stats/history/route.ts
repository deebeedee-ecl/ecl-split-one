import { NextResponse } from "next/server";
import { getAccountFromRequest } from "@/lib/account-auth";
import {
  ChinaStatsBrokerClientError,
  chinaStatsBrokerServerTiming,
  chinaStatsBrokerSubject,
  loadChinaStatsHistoryThroughBroker,
  loadChinaStatsSnapshotHistoryThroughBroker,
} from "@/lib/china-stats-broker";
import { hasChinaStatsPreviewAccess } from "@/lib/china-stats-preview-access-runtime";
import {
  chinaStatsSnapshotSecret,
  isChinaStatsSnapshotReadEnabled,
  isChinaStatsSnapshotRefreshEnabled,
} from "@/lib/china-stats-snapshot-config";
import {
  readChinaStatsSnapshotSession,
  persistChinaStatsBrokerSnapshot,
} from "@/lib/china-stats-snapshot-runtime";
import { parseChinaStatsSnapshotCapability } from "@/lib/china-stats-snapshot";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const preferredRegion = "icn1";
export const maxDuration = 60;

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
      { message: "Sign in to load China ranked history." },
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
    if (!capability || capability.length > 160) {
      return NextResponse.json(
        { message: "This player lookup expired. Search for the player again." },
        { status: 400, headers: responseHeaders },
      );
    }
    const callerKey = account?.id
      ?? `development:${request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local"}`;
    const snapshotCapability = parseChinaStatsSnapshotCapability(capability);
    if (snapshotCapability) {
      if (!isChinaStatsSnapshotReadEnabled()) {
        throw new ChinaStatsBrokerClientError("This player lookup expired. Search for the player again.", 410, "capability_expired");
      }
      const cached = await readChinaStatsSnapshotSession({
        capability,
        requesterKey: callerKey,
        requesterHashSecret: chinaStatsSnapshotSecret(),
      });
      if (cached.status !== "ready") {
        throw new ChinaStatsBrokerClientError("This player lookup expired. Search for the player again.", 410, "capability_expired");
      }
      const webTiming = `web_total;dur=${Math.max(0, performance.now() - startedAt).toFixed(1)}`;
      return NextResponse.json({
        profile: cached.payload.profile,
        queues: cached.payload.queues,
        snapshot: { capturedAt: cached.capturedAt, freshness: cached.freshness },
      }, {
        headers: { ...responseHeaders, "Server-Timing": `snapshot;desc="${cached.freshness}", ${webTiming}` },
      });
    }
    const brokerSubject = chinaStatsBrokerSubject(callerKey);
    let result;
    if (isChinaStatsSnapshotRefreshEnabled()) {
      const snapshotResult = await loadChinaStatsSnapshotHistoryThroughBroker({
        capability,
        subject: brokerSubject,
      });
      result = snapshotResult.result;
      try {
        await persistChinaStatsBrokerSnapshot(snapshotResult);
      } catch {
        console.warn("[china-stats-snapshot] normalized snapshot write failed");
      }
    } else {
      result = await loadChinaStatsHistoryThroughBroker({ capability, subject: brokerSubject });
    }
    const upstreamTiming = chinaStatsBrokerServerTiming(result);
    const webTiming = `web_total;dur=${Math.max(0, performance.now() - startedAt).toFixed(1)}`;
    return NextResponse.json(result, {
      headers: {
        ...responseHeaders,
        "Server-Timing": [upstreamTiming, webTiming].filter(Boolean).join(", "),
      },
    });
  } catch (error) {
    const known = error instanceof ChinaStatsBrokerClientError;
    const status = known ? error.status : 503;
    return NextResponse.json(
      { message: known ? error.message : "Ranked history is temporarily unavailable. Try again shortly." },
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
