import { NextResponse } from "next/server";
import { getAccountFromRequest } from "@/lib/account-auth";
import {
  enqueueLzyumiViewerRefresh,
  LzyumiViewerRefreshConfigurationError,
  readLzyumiViewerRefreshPolicy,
} from "@/lib/lzyumi-viewer-refresh-runtime";

export const dynamic = "force-dynamic";
export const preferredRegion = "icn1";

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function rejectionStatus(code: string) {
  if (code === "REQUESTER_UNAVAILABLE" || code === "REQUESTER_INELIGIBLE") return 403;
  if (code === "TARGET_UNAVAILABLE") return 404;
  if (
    code === "TARGET_COOLDOWN" ||
    code === "TARGET_BUDGET_EXHAUSTED" ||
    code === "REQUESTER_COOLDOWN" ||
    code === "REQUESTER_BUDGET_EXHAUSTED"
  ) return 429;
  if (code === "QUEUE_FULL") return 503;
  return 409;
}

export async function POST(request: Request) {
  const account = await getAccountFromRequest(request);
  if (!account) {
    return NextResponse.json({ message: "Not authenticated" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ message: "Invalid JSON" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ message: "Invalid request" }, { status: 400 });
  }
  const fields = Object.keys(body);
  if (fields.length !== 1 || fields[0] !== "targetProfileId") {
    return NextResponse.json({ message: "Only targetProfileId is accepted" }, { status: 400 });
  }
  const targetProfileId = typeof (body as { targetProfileId?: unknown }).targetProfileId === "string"
    ? (body as { targetProfileId: string }).targetProfileId.trim()
    : "";
  if (!UUID.test(targetProfileId)) {
    return NextResponse.json({ message: "Invalid target profile" }, { status: 400 });
  }

  try {
    const result = await enqueueLzyumiViewerRefresh({
      requesterUserId: account.id,
      targetProfileId,
      policy: readLzyumiViewerRefreshPolicy(),
    });
    if (result.status === "rejected") {
      return NextResponse.json({
        ok: false,
        code: result.code,
        retryAt: result.retryAt?.toISOString() ?? null,
      }, { status: rejectionStatus(result.code) });
    }
    return NextResponse.json({
      ok: true,
      state: result.status,
      jobId: result.jobId,
      targetProfileId: result.targetProfileId,
      jobStatus: result.jobStatus,
    }, { status: result.status === "queued" ? 202 : 200 });
  } catch (error) {
    if (error instanceof LzyumiViewerRefreshConfigurationError) {
      return NextResponse.json({
        ok: false,
        code: "VIEWER_REFRESH_UNAVAILABLE",
      }, { status: 503 });
    }
    throw error;
  }
}
