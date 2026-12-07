import { createHash, createHmac } from "node:crypto";

import { prisma } from "../lib/prisma";
import { hashAdminPassword } from "../lib/admin-password";
import {
  ADMIN_CSRF_COOKIE,
  ADMIN_CSRF_HEADER,
  ADMIN_SESSION_COOKIE,
  ADMIN_SESSION_TTL_MS,
  signAdminSessionToken,
} from "../lib/admin-session-token";

const environmentKeys = [
  "ADMIN_USERNAME",
  "ADMIN_PASSWORD",
  "ADMIN_PASSWORD_HASH",
  "ADMIN_SESSION_SECRET",
] as const;

export async function installSyntheticAdminSession() {
  const previous = new Map(environmentKeys.map((key) => [key, process.env[key]]));
  const passwordHash = await hashAdminPassword(
    "synthetic-password-long",
    Buffer.alloc(16, 5),
  );
  const sessionSecret = "synthetic-session-secret-that-is-independent";
  const id = "00000000-0000-4000-8000-000000000001";
  const tokenSecret = "T".repeat(43);
  const csrfToken = "C".repeat(43);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ADMIN_SESSION_TTL_MS);
  const token = await signAdminSessionToken(
    { id, secret: tokenSecret, expiresAt: expiresAt.getTime() },
    sessionSecret,
  );

  process.env.ADMIN_USERNAME = "synthetic-admin";
  delete process.env.ADMIN_PASSWORD;
  process.env.ADMIN_PASSWORD_HASH = passwordHash;
  process.env.ADMIN_SESSION_SECRET = sessionSecret;

  const originalFindUnique = prisma.adminSession.findUnique;
  prisma.adminSession.findUnique = (async () => ({
    id,
    tokenHash: createHash("sha256").update(tokenSecret).digest("hex"),
    csrfTokenHash: createHash("sha256").update(csrfToken).digest("hex"),
    credentialVersionHash: createHmac("sha256", sessionSecret)
      .update(`credential:${passwordHash}`)
      .digest("hex"),
    createdAt: now,
    expiresAt,
    revokedAt: null,
    revocationReason: null,
    lastSeenAt: now,
  })) as typeof originalFindUnique;

  const cookie = `${ADMIN_SESSION_COOKIE}=${encodeURIComponent(token)}; ${ADMIN_CSRF_COOKIE}=${csrfToken}`;
  const unauthenticatedMutationHeaders = {
    cookie: `${ADMIN_CSRF_COOKIE}=${csrfToken}`,
    origin: "http://localhost",
    "sec-fetch-site": "same-origin",
    [ADMIN_CSRF_HEADER]: csrfToken,
  };
  return {
    token,
    csrfToken,
    readHeaders: { cookie },
    mutationHeaders: {
      cookie,
      origin: "http://localhost",
      "sec-fetch-site": "same-origin",
      [ADMIN_CSRF_HEADER]: csrfToken,
    },
    unauthenticatedMutationHeaders,
    restore() {
      prisma.adminSession.findUnique = originalFindUnique;
      for (const key of environmentKeys) {
        const value = previous.get(key);
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    },
  };
}
