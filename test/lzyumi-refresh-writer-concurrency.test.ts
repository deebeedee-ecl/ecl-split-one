import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { installSyntheticAdminSession } from "./admin-auth-test-helpers";

import {
  isSameLzyumiSnapshotWriteTarget,
  parseLzyumiSnapshotVersion,
  replaceLzyumiSnapshotIfCurrent,
  type LzyumiSnapshotWriteTarget,
} from "../lib/lzyumi-snapshot-write";

function sameDate(left: Date | null, right: Date | null) {
  return left?.getTime() === right?.getTime();
}

function fakeSnapshotDatabase(initial: LzyumiSnapshotWriteTarget) {
  const state = { ...initial };
  const database = {
    accountProfile: {
      updateMany: async ({ where, data }: {
        where: LzyumiSnapshotWriteTarget;
        data: Record<string, unknown>;
      }) => {
        const matches =
          where.id === state.id &&
          where.riotName === state.riotName &&
          where.riotTag === state.riotTag &&
          where.chinaServerId === state.chinaServerId &&
          where.openId === state.openId &&
          sameDate(where.lzyumiLastLookupAt, state.lzyumiLastLookupAt);
        if (!matches) return { count: 0 };
        Object.assign(state, data);
        return { count: 1 };
      },
    },
  };

  return { database: database as never, state };
}

const target: LzyumiSnapshotWriteTarget = {
  id: "00000000-0000-4000-8000-000000000001",
  riotName: "ConcurrencyTester",
  riotTag: "T100",
  chinaServerId: 1,
  openId: "synthetic-open-id",
  lzyumiLastLookupAt: new Date("2026-12-01T00:00:00.000Z"),
};

test("only one writer can replace the same identity and snapshot version", async () => {
  const { database, state } = fakeSnapshotDatabase(target);
  const firstAt = new Date("2026-12-02T00:00:00.000Z");
  const secondAt = new Date("2026-12-02T00:00:01.000Z");

  const results = await Promise.all([
    replaceLzyumiSnapshotIfCurrent({
      database,
      target,
      data: { lzyumiLastLookupAt: firstAt },
    }),
    replaceLzyumiSnapshotIfCurrent({
      database,
      target,
      data: { lzyumiLastLookupAt: secondAt },
    }),
  ]);

  assert.equal(results.filter(Boolean).length, 1);
  assert.equal(state.lzyumiLastLookupAt, firstAt);
});

test("identity changes reject an older writer even when freshness is still null", async () => {
  const emptyTarget = { ...target, openId: null, lzyumiLastLookupAt: null };
  const { database, state } = fakeSnapshotDatabase(emptyTarget);
  state.riotName = "NewIdentity";

  const replaced = await replaceLzyumiSnapshotIfCurrent({
    database,
    target: emptyTarget,
    data: {
      openId: "stale-open-id",
      lzyumiLastLookupAt: new Date("2026-12-02T00:00:00.000Z"),
    },
  });

  assert.equal(replaced, false);
  assert.equal(state.openId, null);
  assert.equal(state.lzyumiLastLookupAt, null);
  assert.equal(isSameLzyumiSnapshotWriteTarget(state, emptyTarget), false);
});

test("snapshot versions accept exact timestamps or null and reject ambiguous input", () => {
  const timestamp = parseLzyumiSnapshotVersion("2026-12-02T00:00:00.000Z");
  assert.equal(timestamp.ok, true);
  assert.equal(timestamp.ok && timestamp.value?.toISOString(), "2026-12-02T00:00:00.000Z");
  assert.deepEqual(parseLzyumiSnapshotVersion(null), { ok: true, value: null });
  assert.deepEqual(parseLzyumiSnapshotVersion(undefined), { ok: false });
  assert.deepEqual(parseLzyumiSnapshotVersion("not-a-date"), { ok: false });
});

test("admin refresh routes reject unauthenticated requests before private work", async () => {
  const session = await installSyntheticAdminSession();
  const [{ GET: list }, { POST: direct }, { POST: save }] = await Promise.all([
    import("../app/api/admin/players-for-refresh/route"),
    import("../app/api/admin/refresh-lzyumi/route"),
    import("../app/api/admin/save-lzyumi/route"),
  ]);
  const responses = await Promise.all([
    list(new Request("http://localhost/api/admin/players-for-refresh")),
    direct(new Request("http://localhost/api/admin/refresh-lzyumi", {
      method: "POST",
      headers: session.unauthenticatedMutationHeaders,
    })),
    save(new Request("http://localhost/api/admin/save-lzyumi", {
      method: "POST",
      headers: session.unauthenticatedMutationHeaders,
    })),
  ]);

  try {
    for (const response of responses) {
      assert.equal(response.status, 401);
      assert.equal(response.headers.get("cache-control"), "private, no-store");
    }
  } finally {
    session.restore();
  }
});

test("every profile snapshot writer uses the shared identity and freshness guard", async () => {
  const guardedWriters = [
    "lib/account-stats-refresh.ts",
    "lib/lzyumi-refresh-permit-runtime.ts",
    "lib/lzyumi-viewer-refresh-worker-runtime.ts",
    "app/api/admin/save-lzyumi/route.ts",
    "app/api/hub/refresh-my-profile/route.ts",
    "app/api/kook/save-player-stats/route.ts",
  ];

  for (const path of guardedWriters) {
    const source = await readFile(path, "utf8");
    assert.match(source, /replaceLzyumiSnapshotIfCurrent/);
  }

  const profileRoute = await readFile("app/api/account/profile/route.ts", "utf8");
  assert.match(profileRoute, /isSameLzyumiSnapshotWriteTarget/);
  assert.match(profileRoute, /FOR UPDATE/);
  assert.doesNotMatch(profileRoute, /accountProfile\.upsert/);

  const queue = await readFile("lib/lzyumi-refresh-queue.ts", "utf8");
  assert.match(queue, /status:\s*row\.status/);
  assert.match(queue, /updatedAt:\s*row\.updatedAt/);
  assert.match(queue, /lastAttemptAt:\s*claimStartedAt/);
  assert.doesNotMatch(queue, /lzyumiRefreshQueue\.upsert/);

  const adminClient = await readFile("app/(public)/admin/page.tsx", "utf8");
  assert.match(adminClient, /expectedLastLookupAt:\s*p\.lzyumiLastLookupAt/);
  const kookList = await readFile("app/api/kook/refresh-players/route.ts", "utf8");
  assert.match(kookList, /lzyumiLastLookupAt:\s*true/);
});
