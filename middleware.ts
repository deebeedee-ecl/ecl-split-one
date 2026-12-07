import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import {
  ADMIN_SESSION_COOKIE,
  hasMatchingAdminCsrfPair,
  hasTrustedAdminMutationOrigin,
  verifyAdminSessionToken,
} from "@/lib/admin-session-token";

function getAdminSessionSecret() {
  const secret = process.env.ADMIN_SESSION_SECRET;
  return process.env.ADMIN_PASSWORD_HASH && secret && secret.length >= 32 && secret.length <= 1024
    ? secret
    : null;
}

function isAdminPath(pathname: string) {
  return pathname.startsWith("/admin");
}

function isAdminApiPath(pathname: string) {
  return pathname.startsWith("/api/admin");
}

function isPublicAdminPath(pathname: string) {
  return pathname === "/admin/login" || pathname === "/api/admin/login";
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if ((!isAdminPath(pathname) && !isAdminApiPath(pathname)) || isPublicAdminPath(pathname)) {
    return NextResponse.next();
  }

  const expectedSession = getAdminSessionSecret();
  const session = req.cookies.get(ADMIN_SESSION_COOKIE)?.value ?? "";
  const validSession = expectedSession
    ? await verifyAdminSessionToken(session, expectedSession)
    : null;

  if (validSession) {
    if (
      isAdminApiPath(pathname) &&
      (!hasTrustedAdminMutationOrigin(req) || !hasMatchingAdminCsrfPair(req))
    ) {
      return NextResponse.json(
        { error: "Admin request verification failed" },
        { status: 403, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    return NextResponse.next();
  }

  if (isAdminApiPath(pathname)) {
    return NextResponse.json(
      { error: "Admin access required" },
      { status: 401, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  const loginUrl = req.nextUrl.clone();
  loginUrl.pathname = "/admin/login";
  loginUrl.searchParams.set("next", `${pathname}${req.nextUrl.search}`);

  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ["/admin/:path*", "/api/admin/:path*"],
};
