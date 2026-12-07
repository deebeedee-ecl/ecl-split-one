import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { DELETE, PATCH } from "../app/api/free-agent/[id]/route";
import { GET } from "../app/api/free-agent/route";
import { hasAdminSession } from "../lib/admin-session";
import { installSyntheticAdminSession } from "./admin-auth-test-helpers";

const context = { params: Promise.resolve({ id: "synthetic-free-agent" }) };

test("free-agent contact reads reject unauthenticated requests before database access", async () => {
  const session = await installSyntheticAdminSession();
  const response = await GET(new Request("http://localhost/api/free-agent"));

  try {
    assert.equal(response.status, 401);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(await response.json(), { error: "Admin access required" });
  } finally {
    session.restore();
  }
});

test("free-agent mutations reject unauthenticated requests before database access", async () => {
  const session = await installSyntheticAdminSession();
  const patch = await PATCH(
    new Request("http://localhost/api/free-agent/synthetic-free-agent", {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        ...session.unauthenticatedMutationHeaders,
      },
      body: JSON.stringify({ status: "approved" }),
    }),
    context,
  );
  const remove = await DELETE(
    new Request("http://localhost/api/free-agent/synthetic-free-agent", {
      method: "DELETE",
      headers: session.unauthenticatedMutationHeaders,
    }),
    context,
  );

  try {
    assert.equal(patch.status, 401);
    assert.equal(remove.status, 401);
    assert.deepEqual(await patch.json(), { error: "Admin access required" });
    assert.deepEqual(await remove.json(), { error: "Admin access required" });
  } finally {
    session.restore();
  }
});

test("admin-session matching rejects raw secrets, passwords, and legacy defaults", async () => {
  const session = await installSyntheticAdminSession();
  try {
    assert.equal(await hasAdminSession(new Request("http://localhost")), false);
    assert.equal(await hasAdminSession(new Request("http://localhost", {
      headers: { cookie: "ecl_admin_session=wrong" },
    })), false);
    assert.equal(await hasAdminSession(new Request("http://localhost", {
      headers: { cookie: `ecl_admin_session=${process.env.ADMIN_SESSION_SECRET}` },
    })), false);
    assert.equal(await hasAdminSession(new Request("http://localhost", {
      headers: { cookie: "ecl_admin_session=synthetic-password-long" },
    })), false);
    assert.equal(await hasAdminSession(new Request("http://localhost", {
      headers: { cookie: "ecl_admin_session=ecl2026" },
    })), false);
  } finally {
    session.restore();
  }
});

test("public free-agent pages exclude contact fields and disclose their admin-only use", async () => {
  const [directory, registration] = await Promise.all([
    readFile("app/(public)/free-agents/page.tsx", "utf8"),
    readFile("app/(public)/register/free-agent/page.tsx", "utf8"),
  ]);

  assert.match(directory, /status:\s*true,[\s\S]+signedToTeamName:\s*true/);
  assert.doesNotMatch(directory, /email:\s*true|notes:\s*true|agent\.notes/);
  assert.match(registration, /email and notes are visible only to ECL administrators/i);
});
