import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";

import { POST as login } from "../app/api/admin/login/route";
import {
  DELETE as deleteAdminUser,
  PATCH as patchAdminUser,
} from "../app/api/admin/users/[id]/route";
import { hasAdminSession } from "../lib/admin-session";
import { tournamentAdmin } from "../lib/tournaments/http";
import { middleware } from "../middleware";

const adminVariables = [
  "ADMIN_USERNAME",
  "ADMIN_PASSWORD",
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

test("admin authentication fails closed without independent configuration", async () => {
  const previous = saveAdminEnvironment();

  try {
    delete process.env.ADMIN_USERNAME;
    process.env.ADMIN_PASSWORD = "synthetic-password";
    delete process.env.ADMIN_SESSION_SECRET;

    const response = await login(
      new Request("http://localhost/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{",
      }),
    );

    assert.equal(response.status, 503);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(response.headers.get("set-cookie"), null);
    assert.deepEqual(await response.json(), { error: "Admin login is not configured" });

    assert.equal(hasAdminSession(new Request("http://localhost", {
      headers: { cookie: "ecl_admin_session=synthetic-password" },
    })), false);

    const protectedPage = middleware(new NextRequest("https://eclchina.lol/admin", {
      headers: { cookie: "ecl_admin_session=ecl2026" },
    }));
    assert.equal(protectedPage.status, 307);

    const protectedApi = middleware(new NextRequest("https://eclchina.lol/api/admin/overview", {
      headers: { cookie: "ecl_admin_session=ecl2026" },
    }));
    assert.equal(protectedApi.status, 401);

    const context = { params: Promise.resolve({ id: "synthetic-profile" }) };
    const patchResponse = await patchAdminUser(
      new NextRequest("http://localhost/api/admin/users/synthetic-profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: "{",
      }),
      context,
    );
    const deleteResponse = await deleteAdminUser(
      new NextRequest("http://localhost/api/admin/users/synthetic-profile", {
        method: "DELETE",
      }),
      context,
    );
    assert.equal(patchResponse.status, 401);
    assert.equal(deleteResponse.status, 401);
    assert.equal(patchResponse.headers.get("cache-control"), "private, no-store");
    assert.equal(deleteResponse.headers.get("cache-control"), "private, no-store");

    assert.throws(
      () => tournamentAdmin(new Request("http://localhost", {
        headers: { cookie: "ecl_admin_session=synthetic-password" },
      })),
      /not configured/i,
    );
  } finally {
    restoreAdminEnvironment(previous);
  }
});

test("explicit admin configuration preserves login and protected access", async () => {
  const previous = saveAdminEnvironment();

  try {
    process.env.ADMIN_USERNAME = "synthetic-admin";
    process.env.ADMIN_PASSWORD = "synthetic-password";
    process.env.ADMIN_SESSION_SECRET = "synthetic-session-secret";

    const response = await login(
      new Request("http://localhost/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: "synthetic-admin",
          password: "synthetic-password",
        }),
      }),
    );

    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(
      response.cookies.get("ecl_admin_session")?.value,
      "synthetic-session-secret",
    );

    const authenticatedRequest = new Request("http://localhost", {
      headers: { cookie: "ecl_admin_session=synthetic-session-secret" },
    });
    assert.equal(hasAdminSession(authenticatedRequest), true);
    assert.deepEqual(tournamentAdmin(authenticatedRequest), { admin: true });

    const protectedPage = middleware(new NextRequest("https://eclchina.lol/admin", {
      headers: { cookie: "ecl_admin_session=synthetic-session-secret" },
    }));
    assert.equal(protectedPage.status, 200);
    assert.equal(protectedPage.headers.get("x-middleware-next"), "1");

    const rejected = await login(
      new Request("http://localhost/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: "synthetic-admin",
          password: "wrong",
        }),
      }),
    );
    assert.equal(rejected.status, 401);
    assert.equal(rejected.headers.get("set-cookie"), null);
  } finally {
    restoreAdminEnvironment(previous);
  }
});
