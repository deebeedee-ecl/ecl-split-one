import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { NextRequest } from "next/server";

import { handleAdminLogin } from "../lib/admin-login-handler";
import { handleAdminLogout } from "../lib/admin-logout-handler";
import {
  DELETE as deleteAdminUser,
  PATCH as patchAdminUser,
} from "../app/api/admin/users/[id]/route";
import type {
  AdminAuthStore,
  LoginFailurePolicy,
  NewAdminSession,
  StoredAdminSession,
} from "../lib/admin-auth-store";
import { hashAdminPassword } from "../lib/admin-password";
import {
  authorizeAdminRequest,
  hasAdminSession,
} from "../lib/admin-session";
import {
  ADMIN_CSRF_COOKIE,
  ADMIN_CSRF_HEADER,
  ADMIN_SESSION_COOKIE,
} from "../lib/admin-session-token";
import { middleware } from "../middleware";

type Throttle = {
  failureCount: number;
  windowStartedAt: Date;
  blockedUntil: Date | null;
};

class MemoryAdminAuthStore implements AdminAuthStore {
  sessions = new Map<string, StoredAdminSession>();
  throttles = new Map<string, Throttle>();
  calls = 0;

  async createSession(input: NewAdminSession) {
    this.calls++;
    const createdAt = new Date();
    const session: StoredAdminSession = {
      ...input,
      createdAt,
      revokedAt: null,
      revocationReason: null,
      lastSeenAt: createdAt,
    };
    this.sessions.set(session.id, session);
    return session;
  }

  async findSession(id: string) {
    this.calls++;
    return this.sessions.get(id) ?? null;
  }

  async revokeSession(id: string, tokenHash: string, reason: string, now: Date) {
    this.calls++;
    const session = this.sessions.get(id);
    if (!session || session.tokenHash !== tokenHash || session.revokedAt) return false;
    session.revokedAt = now;
    session.revocationReason = reason;
    return true;
  }

  async touchSession(id: string, now: Date) {
    this.calls++;
    const session = this.sessions.get(id);
    if (session) session.lastSeenAt = now;
  }

  async cleanupSessions() {
    this.calls++;
  }

  async blockedUntil(keys: string[], now: Date) {
    this.calls++;
    return keys
      .map((key) => this.throttles.get(key)?.blockedUntil ?? null)
      .filter((value): value is Date => Boolean(value && value > now))
      .sort((left, right) => right.getTime() - left.getTime())[0] ?? null;
  }

  async recordLoginFailures(policies: LoginFailurePolicy[], now: Date) {
    this.calls++;
    let latest: Date | null = null;
    for (const policy of policies) {
      const current = this.throttles.get(policy.keyHash);
      const expired = !current || current.windowStartedAt.getTime() <= now.getTime() - policy.windowMs;
      const next: Throttle = expired
        ? { failureCount: 1, windowStartedAt: now, blockedUntil: null }
        : { ...current, failureCount: current.failureCount + 1 };
      if (!expired && next.failureCount >= policy.limit) {
        next.blockedUntil = new Date(now.getTime() + policy.blockMs);
      }
      this.throttles.set(policy.keyHash, next);
      if (next.blockedUntil && (!latest || next.blockedUntil > latest)) latest = next.blockedUntil;
    }
    return latest;
  }

  async clearLoginThrottles(keys: string[]) {
    this.calls++;
    for (const key of keys) this.throttles.delete(key);
  }
}

const adminVariables = [
  "ADMIN_USERNAME",
  "ADMIN_PASSWORD",
  "ADMIN_PASSWORD_HASH",
  "ADMIN_SESSION_SECRET",
] as const;

function saveAdminEnvironment() {
  return Object.fromEntries(
    adminVariables.map((name) => [name, process.env[name]]),
  ) as Record<(typeof adminVariables)[number], string | undefined>;
}

function restoreAdminEnvironment(
  previous: Record<(typeof adminVariables)[number], string | undefined>,
) {
  for (const name of adminVariables) {
    if (previous[name] === undefined) delete process.env[name];
    else process.env[name] = previous[name];
  }
}

async function configureAdmin() {
  process.env.ADMIN_USERNAME = "synthetic-admin";
  delete process.env.ADMIN_PASSWORD;
  process.env.ADMIN_PASSWORD_HASH = await hashAdminPassword(
    "synthetic-password-long",
    Buffer.alloc(16, 7),
  );
  process.env.ADMIN_SESSION_SECRET = "synthetic-session-secret-that-is-independent";
}

function loginRequest(password = "synthetic-password-long") {
  return new Request("http://localhost/api/admin/login", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      origin: "http://localhost",
      "sec-fetch-site": "same-origin",
      "x-forwarded-for": "203.0.113.10",
    },
    body: JSON.stringify({ username: "synthetic-admin", password }),
  });
}

function authenticatedRequest(
  path: string,
  method: string,
  sessionToken: string,
  csrfToken: string,
) {
  return new Request(`http://localhost${path}`, {
    method,
    headers: {
      cookie: `${ADMIN_SESSION_COOKIE}=${encodeURIComponent(sessionToken)}; ${ADMIN_CSRF_COOKIE}=${encodeURIComponent(csrfToken)}`,
      origin: "http://localhost",
      "sec-fetch-site": "same-origin",
      [ADMIN_CSRF_HEADER]: csrfToken,
    },
  });
}

function tamperSessionSignature(token: string) {
  const parts = token.split(".");
  const signatureIndex = parts.length - 1;
  const signature = parts[signatureIndex] ?? "";
  assert.ok(signature.length > 1);
  parts[signatureIndex] = `${signature[0] === "A" ? "B" : "A"}${signature.slice(1)}`;
  return parts.join(".");
}

test("admin authentication fails closed before parsing or persistence", async () => {
  const previous = saveAdminEnvironment();
  const store = new MemoryAdminAuthStore();

  try {
    delete process.env.ADMIN_USERNAME;
    process.env.ADMIN_PASSWORD = "legacy-plaintext-password";
    delete process.env.ADMIN_PASSWORD_HASH;
    process.env.ADMIN_SESSION_SECRET = "synthetic-session-secret-that-is-independent";

    const response = await handleAdminLogin(
      new Request("http://localhost/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{",
      }),
      { store },
    );

    assert.equal(response.status, 503);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(response.headers.get("set-cookie"), null);
    assert.equal(store.calls, 0);
  } finally {
    restoreAdminEnvironment(previous);
  }
});

test("admin login rejects untrusted origins and oversized bodies before persistence", async () => {
  const previous = saveAdminEnvironment();
  const store = new MemoryAdminAuthStore();
  try {
    await configureAdmin();
    const crossOrigin = await handleAdminLogin(
      new Request("http://localhost/api/admin/login", {
        method: "POST",
        headers: { origin: "https://attacker.invalid" },
        body: "{}",
      }),
      { store },
    );
    assert.equal(crossOrigin.status, 403);

    const oversized = await handleAdminLogin(
      new Request("http://localhost/api/admin/login", {
        method: "POST",
        headers: { origin: "http://localhost" },
        body: JSON.stringify({ username: "synthetic-admin", padding: "x".repeat(4096) }),
      }),
      { store },
    );
    assert.equal(oversized.status, 413);
    assert.equal(store.calls, 0);
  } finally {
    restoreAdminEnvironment(previous);
  }
});

test("signed database sessions expire, revoke, rotate, and bind CSRF to the session", async () => {
  const previous = saveAdminEnvironment();
  const store = new MemoryAdminAuthStore();
  const now = new Date("2026-12-07T08:00:00.000Z");

  try {
    await configureAdmin();
    const response = await handleAdminLogin(loginRequest(), { store, now });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "private, no-store");

    const sessionToken = response.cookies.get(ADMIN_SESSION_COOKIE)?.value;
    const csrfToken = response.cookies.get(ADMIN_CSRF_COOKIE)?.value;
    assert.ok(sessionToken);
    assert.ok(csrfToken);
    assert.notEqual(sessionToken, process.env.ADMIN_SESSION_SECRET);
    assert.equal(response.cookies.get(ADMIN_SESSION_COOKIE)?.httpOnly, true);
    assert.equal(response.cookies.get(ADMIN_CSRF_COOKIE)?.httpOnly, false);
    assert.equal(response.cookies.get(ADMIN_SESSION_COOKIE)?.sameSite, "strict");

    const read = authenticatedRequest("/api/admin/overview", "GET", sessionToken, csrfToken);
    assert.equal(await hasAdminSession(read, store, now), true);
    const tampered = authenticatedRequest(
      "/api/admin/overview",
      "GET",
      tamperSessionSignature(sessionToken),
      csrfToken,
    );
    assert.equal(await hasAdminSession(tampered, store, now), false);

    const missingCsrf = new Request("http://localhost/api/admin/users/one", {
      method: "PATCH",
      headers: { cookie: `${ADMIN_SESSION_COOKIE}=${encodeURIComponent(sessionToken)}` },
    });
    assert.deepEqual(await authorizeAdminRequest(missingCsrf, { mutation: true, store, now }), {
      ok: false,
      status: 403,
      error: "Admin request verification failed",
    });

    const mutation = authenticatedRequest(
      "/api/admin/users/one",
      "PATCH",
      sessionToken,
      csrfToken,
    );
    assert.equal((await authorizeAdminRequest(mutation, { mutation: true, store, now })).ok, true);

    assert.equal(
      await hasAdminSession(
        read,
        store,
        new Date(now.getTime() + 12 * 60 * 60 * 1000 + 1),
      ),
      false,
    );

    const logout = await handleAdminLogout(mutation, { store, now: new Date(now.getTime() + 1000) });
    assert.equal(logout.status, 200);
    assert.equal(await hasAdminSession(read, store, new Date(now.getTime() + 2000)), false);

    const second = await handleAdminLogin(loginRequest(), {
      store,
      now: new Date(now.getTime() + 3000),
    });
    const secondToken = second.cookies.get(ADMIN_SESSION_COOKIE)?.value;
    const secondCsrf = second.cookies.get(ADMIN_CSRF_COOKIE)?.value;
    assert.ok(secondToken && secondCsrf);
    process.env.ADMIN_PASSWORD_HASH = await hashAdminPassword(
      "rotated-synthetic-password",
      Buffer.alloc(16, 9),
    );
    assert.equal(
      await hasAdminSession(
        authenticatedRequest("/api/admin/overview", "GET", secondToken, secondCsrf),
        store,
        new Date(now.getTime() + 4000),
      ),
      false,
    );
  } finally {
    restoreAdminEnvironment(previous);
  }
});

test("admin login throttles repeated failures without storing a plaintext address", async () => {
  const previous = saveAdminEnvironment();
  const store = new MemoryAdminAuthStore();
  const now = new Date("2026-12-07T08:00:00.000Z");

  try {
    await configureAdmin();
    for (let attempt = 1; attempt <= 4; attempt++) {
      const response = await handleAdminLogin(loginRequest("wrong-password-long"), { store, now });
      assert.equal(response.status, 401);
    }

    const blocked = await handleAdminLogin(loginRequest("wrong-password-long"), { store, now });
    assert.equal(blocked.status, 429);
    assert.equal(blocked.headers.get("retry-after"), "900");

    const stillBlocked = await handleAdminLogin(loginRequest(), { store, now });
    assert.equal(stillBlocked.status, 429);
    assert.ok([...store.throttles.keys()].every((key) => /^[0-9a-f]{64}$/u.test(key)));
  } finally {
    restoreAdminEnvironment(previous);
  }
});

test("middleware rejects legacy cookies and enforces signed-token CSRF before handlers", async () => {
  const previous = saveAdminEnvironment();
  const store = new MemoryAdminAuthStore();
  try {
    await configureAdmin();
    const login = await handleAdminLogin(loginRequest(), { store });
    const sessionToken = login.cookies.get(ADMIN_SESSION_COOKIE)?.value;
    const csrfToken = login.cookies.get(ADMIN_CSRF_COOKIE)?.value;
    assert.ok(sessionToken && csrfToken);

    const legacy = await middleware(new NextRequest("https://eclchina.lol/api/admin/overview", {
      headers: { cookie: "ecl_admin_session=ecl2026" },
    }));
    assert.equal(legacy.status, 401);

    const page = await middleware(new NextRequest("https://eclchina.lol/admin", {
      headers: { cookie: `${ADMIN_SESSION_COOKIE}=${encodeURIComponent(sessionToken)}` },
    }));
    assert.equal(page.status, 200);

    const rejectedMutation = await middleware(new NextRequest(
      "https://eclchina.lol/api/admin/users/one",
      {
        method: "PATCH",
        headers: { cookie: `${ADMIN_SESSION_COOKIE}=${encodeURIComponent(sessionToken)}` },
      },
    ));
    assert.equal(rejectedMutation.status, 403);

    const allowedMutation = await middleware(new NextRequest(
      "https://eclchina.lol/api/admin/users/one",
      {
        method: "PATCH",
        headers: {
          cookie: `${ADMIN_SESSION_COOKIE}=${encodeURIComponent(sessionToken)}; ${ADMIN_CSRF_COOKIE}=${encodeURIComponent(csrfToken)}`,
          origin: "https://eclchina.lol",
          "sec-fetch-site": "same-origin",
          [ADMIN_CSRF_HEADER]: csrfToken,
        },
      },
    ));
    assert.equal(allowedMutation.status, 200);
  } finally {
    restoreAdminEnvironment(previous);
  }
});

test("admin mutations reject unauthenticated requests before parsing or database work", async () => {
  const previous = saveAdminEnvironment();
  try {
    await configureAdmin();
    const context = { params: Promise.resolve({ id: "synthetic-profile" }) };
    const headers = {
      origin: "http://localhost",
      cookie: `${ADMIN_CSRF_COOKIE}=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`,
      [ADMIN_CSRF_HEADER]: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    };
    const patchResponse = await patchAdminUser(
      new NextRequest("http://localhost/api/admin/users/synthetic-profile", {
        method: "PATCH",
        headers,
        body: "{",
      }),
      context,
    );
    const deleteResponse = await deleteAdminUser(
      new NextRequest("http://localhost/api/admin/users/synthetic-profile", {
        method: "DELETE",
        headers,
      }),
      context,
    );
    assert.equal(patchResponse.status, 401);
    assert.equal(deleteResponse.status, 401);
  } finally {
    restoreAdminEnvironment(previous);
  }
});

test("every admin API route keeps handler-level authorization", async () => {
  async function routeFiles(directory: string): Promise<string[]> {
    const entries = await readdir(directory, { withFileTypes: true });
    const nested = await Promise.all(entries.map((entry) => {
      const item = path.join(directory, entry.name);
      return entry.isDirectory()
        ? routeFiles(item)
        : Promise.resolve(entry.name === "route.ts" ? [item] : []);
    }));
    return nested.flat();
  }

  const routes = await routeFiles("app/api/admin");
  assert.ok(routes.length >= 19, "admin route inventory unexpectedly shrank");
  for (const route of routes) {
    if (route === path.join("app", "api", "admin", "login", "route.ts")) continue;
    const source = await readFile(route, "utf8");
    assert.match(
      source,
      /authorizeAdminRequest|tournamentAdmin|handleAdminLogout/,
      `${route} must authorize inside its route handler`,
    );
  }

  const deleteTeam = await readFile("components/DeleteTeamButton.tsx", "utf8");
  assert.match(deleteTeam, /adminFetch\(`\/api\/team\/\$\{teamId\}`/);
});
