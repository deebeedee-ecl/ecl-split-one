import { NextResponse } from "next/server";
import { getAccountFromRequest } from "@/lib/account-auth";
import {
  isLzyumiOwnerRefreshFailureCode,
  recordLzyumiOwnerRefreshEvent,
} from "@/lib/lzyumi-refresh-observability";
import {
  recordLzyumiRefreshPermitFailure,
  LzyumiRefreshPermitConfigurationError,
  readLzyumiRefreshPermitPolicy,
} from "@/lib/lzyumi-refresh-permit-runtime";

export const dynamic = "force-dynamic";
export const preferredRegion = "icn1";

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const MAX_BODY_BYTES = 10_000;

function boundedInteger(value: unknown, maximum: number) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.min(maximum, Math.round(parsed));
}

export async function POST(request: Request) {
  const account = await getAccountFromRequest(request);
  if (!account) {
    return NextResponse.json({ message: "Not authenticated" }, { status: 401 });
  }

  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return NextResponse.json({ message: "Outcome is too large" }, { status: 413 });
  }

  let parsedBody: unknown;
  try {
    parsedBody = await request.json();
  } catch {
    return NextResponse.json({ message: "Invalid JSON" }, { status: 400 });
  }
  if (!parsedBody || typeof parsedBody !== "object" || Array.isArray(parsedBody)) {
    return NextResponse.json({ ok: false, code: "OUTCOME_INVALID" }, { status: 400 });
  }
  const body = parsedBody as {
    permitToken?: unknown;
    targetProfileId?: unknown;
    code?: unknown;
    durationMs?: unknown;
    identityAttempts?: unknown;
  };

  if (JSON.stringify(body).length > MAX_BODY_BYTES) {
    return NextResponse.json({ message: "Outcome is too large" }, { status: 413 });
  }

  const permitToken = typeof body.permitToken === "string"
    ? body.permitToken.trim()
    : "";
  const targetProfileId = typeof body.targetProfileId === "string"
    ? body.targetProfileId.trim()
    : "";
  const durationMs = boundedInteger(body.durationMs, 300_000);
  const identityAttempts = boundedInteger(body.identityAttempts, 5);
  if (
    permitToken.length < 32 ||
    permitToken.length > 256 ||
    !UUID.test(targetProfileId) ||
    !isLzyumiOwnerRefreshFailureCode(body.code) ||
    durationMs === null ||
    identityAttempts === null
  ) {
    return NextResponse.json({ ok: false, code: "OUTCOME_INVALID" }, { status: 400 });
  }

  try {
    readLzyumiRefreshPermitPolicy();
    const result = await recordLzyumiRefreshPermitFailure({
      requesterUserId: account.id,
      targetProfileId,
      permitToken,
      code: body.code,
    });
    recordLzyumiOwnerRefreshEvent({
      operation: "browser",
      terminalCode: result.status === "recorded" ? body.code : result.code,
      durationMs,
      identityAttempts,
      changed: result.status === "recorded" && result.changed,
    });
    if (result.status === "rejected") {
      return NextResponse.json(
        { ok: false, code: result.code },
        { status: result.code === "OWNER_ONLY" ? 403 : 409 },
      );
    }
    return NextResponse.json({ ok: true, changed: result.changed });
  } catch (error) {
    if (error instanceof LzyumiRefreshPermitConfigurationError) {
      return NextResponse.json({ ok: false, code: "PERMITS_UNAVAILABLE" }, { status: 503 });
    }
    throw error;
  }
}
