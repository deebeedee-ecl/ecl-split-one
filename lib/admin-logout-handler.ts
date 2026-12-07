import { NextResponse } from "next/server";

import type { AdminAuthStore } from "@/lib/admin-auth-store";
import { prismaAdminAuthStore } from "@/lib/admin-auth-store";
import {
  ADMIN_CSRF_COOKIE,
  ADMIN_SESSION_COOKIE,
  adminAuthorizationFailure,
  authorizeAdminRequest,
  privateHeaders,
  revokeAdminSession,
} from "@/lib/admin-session";

export async function handleAdminLogout(
  request: Request,
  options: { store?: AdminAuthStore; now?: Date } = {},
) {
  const { store = prismaAdminAuthStore, now = new Date() } = options;
  const authorization = await authorizeAdminRequest(request, { mutation: true, store, now });
  if (!authorization.ok) return adminAuthorizationFailure(authorization);

  try {
    await revokeAdminSession(request, "LOGOUT", store, now);
  } catch (error) {
    console.error("[admin-auth] logout revocation unavailable", {
      name: error instanceof Error ? error.name : "UnknownError",
    });
    return NextResponse.json(
      { error: "Admin logout is unavailable" },
      { status: 503, headers: privateHeaders },
    );
  }

  const response = NextResponse.json({ ok: true }, { headers: privateHeaders });
  for (const [name, httpOnly] of [
    [ADMIN_SESSION_COOKIE, true],
    [ADMIN_CSRF_COOKIE, false],
  ] as const) {
    response.cookies.set({
      name,
      value: "",
      httpOnly,
      sameSite: "strict",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 0,
    });
  }
  return response;
}
