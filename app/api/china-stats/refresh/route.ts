import { NextResponse } from "next/server";

import { getAccountFromRequest } from "@/lib/account-auth";
import { hasChinaStatsPreviewAccess } from "@/lib/china-stats-preview-access-runtime";
import { inspectChinaStatsRefreshJob, ChinaStatsRefreshJobError } from "@/lib/china-stats-refresh-jobs";
import { isChinaStatsSnapshotRefreshEnabled } from "@/lib/china-stats-snapshot-config";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const preferredRegion = "icn1";

const responseHeaders = { "Cache-Control": "no-store, max-age=0", Vary: "Authorization" };

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

export async function POST(request: Request) {
  const account = await getAccountFromRequest(request);
  const developmentBypass = process.env.NODE_ENV === "development";
  if (!account && !developmentBypass) {
    return NextResponse.json({ message: "Sign in to check China player data." }, { status: 401, headers: responseHeaders });
  }
  if (account && !developmentBypass && !await hasChinaStatsPreviewAccess(account.id, request.headers.get("authorization"))) {
    return NextResponse.json({ message: "This ECL account is not invited to the China Stats preview." }, { status: 403, headers: responseHeaders });
  }
  if (!isChinaStatsSnapshotRefreshEnabled()) {
    return NextResponse.json({ message: "Player refresh is temporarily unavailable." }, { status: 503, headers: responseHeaders });
  }

  try {
    const body = asRecord(await request.json());
    const jobId = typeof body?.jobId === "string" ? body.jobId.trim() : "";
    const result = await inspectChinaStatsRefreshJob({ jobId });
    return NextResponse.json(result, { headers: responseHeaders });
  } catch (error) {
    const status = error instanceof ChinaStatsRefreshJobError ? error.status : 503;
    return NextResponse.json(
      { message: status === 404 ? "This player refresh is no longer available." : "Player refresh is temporarily unavailable." },
      { status, headers: responseHeaders },
    );
  }
}
