export const ADMIN_SESSION_COOKIE = "ecl_admin_session";
export const ADMIN_CSRF_COOKIE = "ecl_admin_csrf";
export const ADMIN_CSRF_HEADER = "x-ecl-admin-csrf";
export const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000;

const TOKEN_VERSION = "v1";
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const opaquePattern = /^[A-Za-z0-9_-]{43}$/;
const encoder = new TextEncoder();

export type AdminSessionTokenClaims = {
  id: string;
  secret: string;
  expiresAt: number;
};

function bytesToBase64Url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
}

function base64UrlToBytes(value: string) {
  if (!/^[A-Za-z0-9_-]+$/u.test(value)) return null;
  const base64 = value.replaceAll("-", "+").replaceAll("_", "/");
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");

  try {
    const binary = atob(padded);
    return Uint8Array.from(binary, (character) => character.charCodeAt(0));
  } catch {
    return null;
  }
}

async function signingKey(secret: string) {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

function unsignedToken(claims: AdminSessionTokenClaims) {
  return [TOKEN_VERSION, claims.id, claims.expiresAt.toString(10), claims.secret].join(".");
}

export function createOpaqueAdminToken() {
  return bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function signAdminSessionToken(
  claims: AdminSessionTokenClaims,
  secret: string,
) {
  const unsigned = unsignedToken(claims);
  const signature = await crypto.subtle.sign(
    "HMAC",
    await signingKey(secret),
    encoder.encode(unsigned),
  );

  return `${unsigned}.${bytesToBase64Url(new Uint8Array(signature))}`;
}

export async function verifyAdminSessionToken(
  token: string,
  secret: string,
  nowMs = Date.now(),
): Promise<AdminSessionTokenClaims | null> {
  const [version, id, rawExpiresAt, opaqueSecret, rawSignature, ...extra] = token.split(".");
  if (
    extra.length > 0 ||
    version !== TOKEN_VERSION ||
    !uuidPattern.test(id ?? "") ||
    !/^\d{13}$/u.test(rawExpiresAt ?? "") ||
    !opaquePattern.test(opaqueSecret ?? "")
  ) {
    return null;
  }

  const expiresAt = Number(rawExpiresAt);
  const signature = base64UrlToBytes(rawSignature ?? "");
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= nowMs || !signature) return null;

  const claims = { id, secret: opaqueSecret, expiresAt };
  const valid = await crypto.subtle.verify(
    "HMAC",
    await signingKey(secret),
    signature,
    encoder.encode(unsignedToken(claims)),
  );

  return valid ? claims : null;
}

export function requestCookie(request: Request, name: string) {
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

export function hasTrustedAdminMutationOrigin(request: Request) {
  const method = request.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return true;

  const origin = request.headers.get("origin");
  if (!origin || origin === "null") return false;

  const expected = new URL(request.url).origin;
  if (origin !== expected) return false;

  const fetchSite = request.headers.get("sec-fetch-site");
  return !fetchSite || fetchSite === "same-origin";
}

export function hasMatchingAdminCsrfPair(request: Request) {
  const cookie = requestCookie(request, ADMIN_CSRF_COOKIE);
  const header = request.headers.get(ADMIN_CSRF_HEADER) ?? "";
  return Boolean(cookie && header && cookie === header && opaquePattern.test(header));
}
