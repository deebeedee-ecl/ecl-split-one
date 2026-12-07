import { NextResponse } from "next/server";
import { getAdminLoginConfiguration } from "@/lib/admin-session";

export const dynamic = "force-dynamic";

const ADMIN_COOKIE = "ecl_admin_session";
const privateHeaders = { "Cache-Control": "private, no-store" };

export async function POST(request: Request) {
  const configuration = getAdminLoginConfiguration();
  if (!configuration) {
    return NextResponse.json(
      { error: "Admin login is not configured" },
      { status: 503, headers: privateHeaders },
    );
  }

  const body = (await request.json().catch(() => null)) as
    | { username?: unknown; password?: unknown }
    | null;

  const username = typeof body?.username === "string" ? body.username : "";
  const password = typeof body?.password === "string" ? body.password : "";

  if (username !== configuration.username || password !== configuration.password) {
    return NextResponse.json(
      { error: "Invalid admin login" },
      { status: 401, headers: privateHeaders },
    );
  }

  const response = NextResponse.json({ ok: true }, { headers: privateHeaders });
  response.cookies.set({
    name: ADMIN_COOKIE,
    value: configuration.sessionSecret,
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 12,
  });

  return response;
}
