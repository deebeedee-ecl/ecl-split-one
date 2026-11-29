import { NextResponse } from "next/server";
import { getAccountFromRequest } from "@/lib/account-auth";
import {
  ChinaStatsBrokerClientError,
  chinaStatsBrokerSubject,
  lookupChinaStatsThroughBroker,
} from "@/lib/china-stats-broker";
import { hasChinaStatsPreviewAccess } from "@/lib/china-stats-preview-access-runtime";
import { CHINA_STATS_SERVERS, type ChinaStatsServerKey } from "@/lib/china-stats-servers";
import { splitRiotId } from "@/lib/riot-id";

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
  const account = await getAccountFromRequest(request);
  const developmentBypass = process.env.NODE_ENV === "development";
  if (!account && !developmentBypass) {
    return NextResponse.json(
      { message: "Sign in to search China ranked profiles." },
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
    const riotId = typeof body?.riotId === "string" ? body.riotId.trim() : "";
    const server = typeof body?.server === "string" && Object.hasOwn(CHINA_STATS_SERVERS, body.server)
      ? body.server as ChinaStatsServerKey
      : null;
    const parsed = splitRiotId(riotId);
    if (!server || !parsed.riotName || !parsed.riotTag || riotId.length > 160) {
      return NextResponse.json(
        { message: "Enter the exact full Riot ID and select Ionia or Super Server." },
        { status: 400, headers: responseHeaders },
      );
    }
    const callerKey = account?.id
      ?? `development:${request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local"}`;
    const result = await lookupChinaStatsThroughBroker({
      riotId: `${parsed.riotName}#${parsed.riotTag}`,
      server,
      subject: chinaStatsBrokerSubject(callerKey),
    });
    return NextResponse.json(result, { headers: responseHeaders });
  } catch (error) {
    const known = error instanceof ChinaStatsBrokerClientError;
    const status = known ? error.status : 503;
    return NextResponse.json(
      { message: known ? error.message : "Player data is temporarily unavailable. Try again shortly." },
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
