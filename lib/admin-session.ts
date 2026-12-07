import { timingSafeEqual } from "node:crypto";

const ADMIN_COOKIE = "ecl_admin_session";

function safeEqual(left: string, right: string) {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);

  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

function adminSessionSecret() {
  const configured = process.env.ADMIN_SESSION_SECRET;
  return configured ? configured : null;
}

export function getAdminLoginConfiguration() {
  const username = process.env.ADMIN_USERNAME;
  const password = process.env.ADMIN_PASSWORD;
  const sessionSecret = adminSessionSecret();

  return username && password && sessionSecret
    ? { username, password, sessionSecret }
    : null;
}

export function isAdminLoginConfigured() {
  return getAdminLoginConfiguration() !== null;
}

export function isAdminSessionConfigured() {
  return adminSessionSecret() !== null;
}

function cookieValue(request: Request, name: string) {
  const item = request.headers
    .get("cookie")
    ?.split(";")
    .map((value) => value.trim())
    .find((value) => value.startsWith(`${name}=`));

  if (!item) return "";

  try {
    return decodeURIComponent(item.slice(name.length + 1));
  } catch {
    return "";
  }
}

export function hasAdminSession(request: Request) {
  const expected = adminSessionSecret();
  return Boolean(expected && safeEqual(cookieValue(request, ADMIN_COOKIE), expected));
}
