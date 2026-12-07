import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";

import { DELETE, PATCH } from "../app/api/team/[id]/route";
import { GET } from "../app/api/team/route";
import { prisma } from "../lib/prisma";
import { installSyntheticAdminSession } from "./admin-auth-test-helpers";

const context = { params: Promise.resolve({ id: "synthetic-team-registration" }) };

test("private team-registration reads reject unauthenticated requests before database access", async () => {
  const session = await installSyntheticAdminSession();
  try {
    for (const registrations of ["1", "true"]) {
      const response = await GET(
        new NextRequest(`http://localhost/api/team?registrations=${registrations}`),
      );

      assert.equal(response.status, 401);
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      assert.deepEqual(await response.json(), { error: "Admin access required" });
    }
  } finally {
    session.restore();
  }
});

test("private team-registration reads remain available to an authenticated admin", async () => {
  const session = await installSyntheticAdminSession();
  const findMany = prisma.teamRegistration.findMany;
  const submittedAt = new Date("2026-12-07T00:00:00.000Z");
  const registration = {
    id: "synthetic-registration",
    teamName: "Synthetic Team",
    captainName: "Synthetic Captain",
    captainEmail: "captain@example.invalid",
    players: [],
    status: "pending",
    submittedAt,
  };

  try {
    prisma.teamRegistration.findMany = (async () => [registration]) as typeof findMany;

    const response = await GET(
      new NextRequest("http://localhost/api/team?registrations=1", {
        headers: session.readHeaders,
      }),
    );

    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(await response.json(), [
      { ...registration, submittedAt: submittedAt.toISOString() },
    ]);
  } finally {
    prisma.teamRegistration.findMany = findMany;
    session.restore();
  }
});

test("team-registration mutations reject unauthenticated requests before parsing or database access", async () => {
  const session = await installSyntheticAdminSession();
  const patch = await PATCH(
    new Request("http://localhost/api/team/synthetic-team-registration", {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        ...session.unauthenticatedMutationHeaders,
      },
      body: "{",
    }),
    context,
  );
  const remove = await DELETE(
    new Request("http://localhost/api/team/synthetic-team-registration", {
      method: "DELETE",
      headers: session.unauthenticatedMutationHeaders,
    }),
    context,
  );

  try {
    assert.equal(patch.status, 401);
    assert.equal(remove.status, 401);
    assert.equal(patch.headers.get("cache-control"), "private, no-store");
    assert.equal(remove.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(await patch.json(), { error: "Admin access required" });
    assert.deepEqual(await remove.json(), { error: "Admin access required" });
  } finally {
    session.restore();
  }
});
