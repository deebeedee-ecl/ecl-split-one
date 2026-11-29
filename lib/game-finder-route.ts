import "server-only";

import { NextResponse } from "next/server";
import {
  ChinaStatsBrokerClientError,
  chinaStatsBrokerSubject,
  searchCustomGamesThroughBroker,
} from "./china-stats-broker";
import { splitRiotId } from "./riot-id";

const SUPPORTED_AREA_IDS = new Set([1, 3, 4, 14, 16, 30, 31]);
const SUPPORTED_DAY_WINDOWS = new Set([0, 1, 3]);
const responseHeaders = { "Cache-Control": "private, no-store, max-age=0" };

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function validDate(value: string) {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.getUTCFullYear() === Number(match[1])
    && date.getUTCMonth() === Number(match[2]) - 1
    && date.getUTCDate() === Number(match[3]);
}

export async function handleGameFinderSearch(request: Request) {
  const body = asRecord(await request.json().catch(() => null));
  const riotId = typeof body?.riotId === "string" ? body.riotId.trim() : "";
  const areaId = Number(body?.areaId);
  const targetDate = typeof body?.targetDate === "string" ? body.targetDate.trim() : "";
  const dayWindow = Number(body?.dayWindow);
  const identity = splitRiotId(riotId);
  if (!identity.riotName || !identity.riotTag || riotId.length > 160) {
    return NextResponse.json({ message: "Enter the exact full Riot ID, including #tag." }, { status: 400, headers: responseHeaders });
  }
  if (!Number.isInteger(areaId) || !SUPPORTED_AREA_IDS.has(areaId)) {
    return NextResponse.json({ message: "Select a supported China server." }, { status: 400, headers: responseHeaders });
  }
  if (!validDate(targetDate) || !Number.isInteger(dayWindow) || !SUPPORTED_DAY_WINDOWS.has(dayWindow)) {
    return NextResponse.json({ message: "Choose a valid approximate China date and date window." }, { status: 400, headers: responseHeaders });
  }

  const callerAddress = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "preview-operator";
  try {
    const result = await searchCustomGamesThroughBroker({
      riotId: `${identity.riotName}#${identity.riotTag}`,
      areaId,
      targetDate,
      dayWindow,
      subject: chinaStatsBrokerSubject(`game-finder:${callerAddress}`),
    });
    return NextResponse.json(result, { headers: responseHeaders });
  } catch (error) {
    const known = error instanceof ChinaStatsBrokerClientError;
    return NextResponse.json(
      { message: known ? error.message : "The custom-game lookup is temporarily unavailable." },
      {
        status: known ? error.status : 503,
        headers: {
          ...responseHeaders,
          ...(known && error.retryAfterSeconds > 0 ? { "Retry-After": String(error.retryAfterSeconds) } : {}),
        },
      },
    );
  }
}
