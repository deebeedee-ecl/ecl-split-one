import { NextResponse } from "next/server";
import { getAccountFromRequest } from "@/lib/account-auth";
import {
  ChinaStatsBrokerClientError,
  chinaStatsBrokerServerTiming,
  chinaStatsBrokerSubject,
  loadChinaStatsDetailThroughBroker,
} from "@/lib/china-stats-broker";
import { hasChinaStatsPreviewAccess } from "@/lib/china-stats-preview-access-runtime";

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
