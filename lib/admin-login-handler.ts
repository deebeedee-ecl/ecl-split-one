import { NextResponse } from "next/server";

import type { AdminAuthStore } from "@/lib/admin-auth-store";
import { prismaAdminAuthStore } from "@/lib/admin-auth-store";
import { verifyAdminPassword } from "@/lib/admin-password";
import {
  ADMIN_CSRF_COOKIE,
  ADMIN_SESSION_COOKIE,
  adminCsrfCookieOptions,
  adminLoginPolicies,
  adminSessionCookieOptions,
  adminUsernameMatches,
  blockedAdminLoginUntil,
  clearAdminLoginFailures,
  createAdminSession,
  getAdminLoginConfiguration,
  privateHeaders,
  recordAdminLoginFailure,
} from "@/lib/admin-session";
import { hasTrustedAdminMutationOrigin } from "@/lib/admin-session-token";

const MAX_LOGIN_BODY_BYTES = 4096;

async function readBoundedLoginBody(request: Request) {
  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_LOGIN_BODY_BYTES) return null;
  if (!request.body) return "";

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_LOGIN_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }

  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(body);
}

function rateLimited(blockedUntil: Date, now: Date) {
  const retryAfter = Math.max(1, Math.ceil((blockedUntil.getTime() - now.getTime()) / 1000));
  return NextResponse.json(
    { error: "Too many admin login attempts" },
    {
      status: 429,
      headers: { ...privateHeaders, "Retry-After": retryAfter.toString(10) },
    },
  );
}

export async function handleAdminLogin(
  request: Request,
  options: { store?: AdminAuthStore; now?: Date } = {},
) {
  const { store = prismaAdminAuthStore, now = new Date() } = options;
  const configuration = getAdminLoginConfiguration();
  if (!configuration) {
    return NextResponse.json(
      { error: "Admin login is not configured" },
      { status: 503, headers: privateHeaders },
    );
  }

  if (!hasTrustedAdminMutationOrigin(request)) {
    return NextResponse.json(
      { error: "Admin request verification failed" },
      { status: 403, headers: privateHeaders },
    );
  }

  const rawBody = await readBoundedLoginBody(request);
  if (rawBody === null) {
    return NextResponse.json(
      { error: "Admin login request is too large" },
      { status: 413, headers: privateHeaders },
    );
  }

  let body: { username?: unknown; password?: unknown } | null = null;
  try {
    const parsed = JSON.parse(rawBody) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      body = parsed as { username?: unknown; password?: unknown };
    }
  } catch {
    body = null;
  }

  const username =
    typeof body?.username === "string" && body.username.length <= 256 ? body.username : "";
  const password =
    typeof body?.password === "string" && body.password.length <= 1024 ? body.password : "";
  const policies = adminLoginPolicies(request, username, configuration);

  try {
    const existingBlock = await blockedAdminLoginUntil(policies, store, now);
    if (existingBlock) {
      console.warn("[admin-auth] login rejected", { event: "rate_limited" });
      return rateLimited(existingBlock, now);
    }

    const [usernameMatches, passwordMatches] = await Promise.all([
      Promise.resolve(adminUsernameMatches(username, configuration.username)),
      verifyAdminPassword(password, configuration.passwordHash),
    ]);
    if (!usernameMatches || !passwordMatches) {
      const blockedUntil = await recordAdminLoginFailure(policies, store, now);
      console.warn("[admin-auth] login rejected", {
        event: blockedUntil ? "rate_limited" : "invalid_credentials",
      });
      if (blockedUntil) return rateLimited(blockedUntil, now);
      return NextResponse.json(
        { error: "Invalid admin login" },
        { status: 401, headers: privateHeaders },
      );
    }

    await clearAdminLoginFailures(policies, store);
    const session = await createAdminSession(configuration, store, now);
    const response = NextResponse.json({ ok: true }, { headers: privateHeaders });
    response.cookies.set({
      name: ADMIN_SESSION_COOKIE,
      value: session.token,
      ...adminSessionCookieOptions(),
      expires: session.expiresAt,
    });
    response.cookies.set({
      name: ADMIN_CSRF_COOKIE,
      value: session.csrfToken,
      ...adminCsrfCookieOptions(),
      expires: session.expiresAt,
    });
    console.info("[admin-auth] login succeeded", { event: "session_created" });
    return response;
  } catch (error) {
    console.error("[admin-auth] login unavailable", {
      name: error instanceof Error ? error.name : "UnknownError",
    });
    return NextResponse.json(
      { error: "Admin login is unavailable" },
      { status: 503, headers: privateHeaders },
    );
  }
}
