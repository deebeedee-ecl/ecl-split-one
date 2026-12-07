import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";

import {
  type AdminAuthStore,
  type LoginFailurePolicy,
  prismaAdminAuthStore,
  type StoredAdminSession,
} from "@/lib/admin-auth-store";
import { isAdminPasswordHash } from "@/lib/admin-password";
import {
  ADMIN_CSRF_COOKIE,
  ADMIN_CSRF_HEADER,
  ADMIN_SESSION_COOKIE,
  ADMIN_SESSION_TTL_MS,
  createOpaqueAdminToken,
  hasMatchingAdminCsrfPair,
  hasTrustedAdminMutationOrigin,
  requestCookie,
  signAdminSessionToken,
  verifyAdminSessionToken,
} from "@/lib/admin-session-token";

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_BLOCK_MS = 15 * 60 * 1000;
const LOGIN_IP_LIMIT = 5;
const LOGIN_ACCOUNT_LIMIT = 20;
const SESSION_TOUCH_INTERVAL_MS = 15 * 60 * 1000;
const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const MIN_SESSION_SECRET_LENGTH = 32;
const MAX_SESSION_SECRET_LENGTH = 1024;
const privateHeaders = { "Cache-Control": "private, no-store" };

export type AdminLoginConfiguration = {
  username: string;
  passwordHash: string;
  sessionSecret: string;
  credentialVersionHash: string;
};

export type CreatedAdminSession = {
  token: string;
  csrfToken: string;
  expiresAt: Date;
};

export type AdminAuthorizationResult =
  | { ok: true; session: StoredAdminSession }
  | { ok: false; status: 401 | 403 | 503; error: string };

function sha256(value: string) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function keyedHash(secret: string, value: string) {
  return createHmac("sha256", secret).update(value, "utf8").digest("hex");
}

function safeEqual(left: string, right: string) {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

function sessionConfiguration() {
  const passwordHash = process.env.ADMIN_PASSWORD_HASH;
  const sessionSecret = process.env.ADMIN_SESSION_SECRET;
  if (
    !passwordHash ||
    !isAdminPasswordHash(passwordHash) ||
    !sessionSecret ||
    sessionSecret.length < MIN_SESSION_SECRET_LENGTH ||
    sessionSecret.length > MAX_SESSION_SECRET_LENGTH
  ) return null;

  return {
    passwordHash,
    sessionSecret,
    credentialVersionHash: keyedHash(sessionSecret, `credential:${passwordHash}`),
  };
}

export function getAdminLoginConfiguration(): AdminLoginConfiguration | null {
  const username = process.env.ADMIN_USERNAME;
  const session = sessionConfiguration();
  return username && session ? { username, ...session } : null;
}

export function isAdminLoginConfigured() {
  return getAdminLoginConfiguration() !== null;
}

export function isAdminSessionConfigured() {
  return sessionConfiguration() !== null;
}

export function adminUsernameMatches(actual: string, expected: string) {
  return safeEqual(actual, expected);
}

export async function createAdminSession(
  configuration: AdminLoginConfiguration,
  store: AdminAuthStore = prismaAdminAuthStore,
  now = new Date(),
): Promise<CreatedAdminSession> {
  const id = randomUUID();
  const tokenSecret = createOpaqueAdminToken();
  const csrfToken = createOpaqueAdminToken();
  const expiresAt = new Date(now.getTime() + ADMIN_SESSION_TTL_MS);

  await store.cleanupSessions(new Date(now.getTime() - RETENTION_MS));
  await store.createSession({
    id,
    tokenHash: sha256(tokenSecret),
    csrfTokenHash: sha256(csrfToken),
    credentialVersionHash: configuration.credentialVersionHash,
    expiresAt,
  });

  const token = await signAdminSessionToken(
    { id, secret: tokenSecret, expiresAt: expiresAt.getTime() },
    configuration.sessionSecret,
  );

  return { token, csrfToken, expiresAt };
}

export async function getAdminSession(
  request: Request,
  store: AdminAuthStore = prismaAdminAuthStore,
  now = new Date(),
) {
  const configuration = sessionConfiguration();
  if (!configuration) return null;

  const claims = await verifyAdminSessionToken(
    requestCookie(request, ADMIN_SESSION_COOKIE),
    configuration.sessionSecret,
    now.getTime(),
  );
  if (!claims) return null;

  const session = await store.findSession(claims.id);
  if (
    !session ||
    session.revokedAt ||
    session.expiresAt.getTime() <= now.getTime() ||
    session.expiresAt.getTime() !== claims.expiresAt ||
    !safeEqual(session.tokenHash, sha256(claims.secret)) ||
    !safeEqual(session.credentialVersionHash, configuration.credentialVersionHash)
  ) {
    return null;
  }

  if (session.lastSeenAt.getTime() <= now.getTime() - SESSION_TOUCH_INTERVAL_MS) {
    void store
      .touchSession(
        session.id,
        now,
        new Date(now.getTime() - SESSION_TOUCH_INTERVAL_MS),
      )
      .catch(() => undefined);
  }

  return session;
}

export async function hasAdminSession(
  request: Request,
  store: AdminAuthStore = prismaAdminAuthStore,
  now = new Date(),
) {
  return (await getAdminSession(request, store, now)) !== null;
}

export async function authorizeAdminRequest(
  request: Request,
  options: {
    mutation?: boolean;
    store?: AdminAuthStore;
    now?: Date;
  } = {},
): Promise<AdminAuthorizationResult> {
  const { mutation = false, store = prismaAdminAuthStore, now = new Date() } = options;
  if (!sessionConfiguration()) {
    return { ok: false, status: 503, error: "Admin authentication is not configured" };
  }

  if (
    mutation &&
    (!hasTrustedAdminMutationOrigin(request) || !hasMatchingAdminCsrfPair(request))
  ) {
    return { ok: false, status: 403, error: "Admin request verification failed" };
  }

  try {
    const session = await getAdminSession(request, store, now);
    if (!session) return { ok: false, status: 401, error: "Admin access required" };

    if (mutation) {
      const csrfToken = request.headers.get(ADMIN_CSRF_HEADER) ?? "";
      if (!safeEqual(session.csrfTokenHash, sha256(csrfToken))) {
        return { ok: false, status: 403, error: "Admin request verification failed" };
      }
    }

    return { ok: true, session };
  } catch (error) {
    console.error("[admin-auth] session verification unavailable", {
      name: error instanceof Error ? error.name : "UnknownError",
    });
    return { ok: false, status: 503, error: "Admin authentication is unavailable" };
  }
}

export function adminAuthorizationFailure(result: Exclude<AdminAuthorizationResult, { ok: true }>) {
  return Response.json({ error: result.error }, { status: result.status, headers: privateHeaders });
}

export async function revokeAdminSession(
  request: Request,
  reason: string,
  store: AdminAuthStore = prismaAdminAuthStore,
  now = new Date(),
) {
  const configuration = sessionConfiguration();
  if (!configuration) return false;

  const claims = await verifyAdminSessionToken(
    requestCookie(request, ADMIN_SESSION_COOKIE),
    configuration.sessionSecret,
    now.getTime(),
  );
  if (!claims) return false;
  return store.revokeSession(claims.id, sha256(claims.secret), reason, now);
}

function requestAddress(request: Request) {
  const forwarded =
    request.headers.get("x-vercel-forwarded-for") ??
    request.headers.get("x-real-ip") ??
    request.headers.get("x-forwarded-for") ??
    "unknown";
  return forwarded.split(",", 1)[0]?.trim().slice(0, 100) || "unknown";
}

export function adminLoginPolicies(
  request: Request,
  username: string,
  configuration: AdminLoginConfiguration,
): LoginFailurePolicy[] {
  const normalizedUsername = username.trim().toLocaleLowerCase("en-US").slice(0, 128) || "empty";
  return [
    {
      keyHash: keyedHash(configuration.sessionSecret, `login:ip:${requestAddress(request)}`),
      limit: LOGIN_IP_LIMIT,
      windowMs: LOGIN_WINDOW_MS,
      blockMs: LOGIN_BLOCK_MS,
    },
    {
      keyHash: keyedHash(configuration.sessionSecret, `login:account:${normalizedUsername}`),
      limit: LOGIN_ACCOUNT_LIMIT,
      windowMs: LOGIN_WINDOW_MS,
      blockMs: LOGIN_BLOCK_MS,
    },
  ];
}

export async function blockedAdminLoginUntil(
  policies: LoginFailurePolicy[],
  store: AdminAuthStore = prismaAdminAuthStore,
  now = new Date(),
) {
  return store.blockedUntil(policies.map((policy) => policy.keyHash), now);
}

export async function recordAdminLoginFailure(
  policies: LoginFailurePolicy[],
  store: AdminAuthStore = prismaAdminAuthStore,
  now = new Date(),
) {
  return store.recordLoginFailures(policies, now);
}

export async function clearAdminLoginFailures(
  policies: LoginFailurePolicy[],
  store: AdminAuthStore = prismaAdminAuthStore,
) {
  await store.clearLoginThrottles(policies.map((policy) => policy.keyHash));
}

export function adminSessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "strict" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: ADMIN_SESSION_TTL_MS / 1000,
  };
}

export function adminCsrfCookieOptions() {
  return {
    httpOnly: false,
    sameSite: "strict" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: ADMIN_SESSION_TTL_MS / 1000,
  };
}

export { ADMIN_CSRF_COOKIE, ADMIN_SESSION_COOKIE, privateHeaders };
