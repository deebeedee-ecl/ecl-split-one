import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  evaluateLzyumiViewerRefreshRequest,
  type LzyumiViewerRefreshPolicy,
  type LzyumiViewerRefreshRequestInput,
} from "../lib/lzyumi-viewer-refresh";
import {
  enqueueLzyumiViewerRefresh,
  LzyumiViewerRefreshConfigurationError,
  orderedLzyumiViewerRefreshLockKeys,
  readLzyumiViewerRefreshPolicy,
} from "../lib/lzyumi-viewer-refresh-runtime";

const minute = 60_000;
const day = 24 * 60 * minute;
const now = new Date("2026-12-03T00:00:00.000Z");
const viewerOneId = "00000000-0000-4000-8000-000000000001";
const targetId = "00000000-0000-4000-8000-000000000002";
const viewerTwoId = "00000000-0000-4000-8000-000000000003";

const policy: LzyumiViewerRefreshPolicy = {
  targetCooldownMs: 30 * minute,
  targetWindowMs: day,
  targetMaxAttemptsPerWindow: 4,
  requesterCooldownMs: 2 * minute,
  requesterWindowMs: day,
  requesterMaxAttemptsPerWindow: 10,
  maxPendingJobs: 100,
};

function requestInput(
  overrides: Partial<LzyumiViewerRefreshRequestInput> = {},
): LzyumiViewerRefreshRequestInput {
  return {
    now,
    requester: {
      profileId: viewerOneId,
      active: true,
      verified: true,
      hasKookId: true,
    },
    target: {
      profileId: targetId,
      active: true,
      verified: true,
      riotName: "SyntheticTarget",
      riotTag: "T100",
      chinaServerId: 1,
      openId: "synthetic-open-id",
      snapshotIsStale: true,
    },
    activeJob: null,
    targetWindow: { count: 0, oldestAt: null, latestAt: null },
    requesterWindow: { count: 0, oldestAt: null, latestAt: null },
    pendingJobCount: 0,
    ...overrides,
  };
}

test("allows an active KOOK-verified ECL viewer but keeps owner refresh separate", () => {
  assert.deepEqual(evaluateLzyumiViewerRefreshRequest(requestInput(), policy), {
    status: "allowed",
  });
  assert.deepEqual(evaluateLzyumiViewerRefreshRequest(requestInput({
    requester: { ...requestInput().requester, profileId: targetId },
  }), policy), {
    status: "rejected",
    code: "OWNER_PATH_REQUIRED",
    retryAt: null,
  });
});

test("rejects requesters without active verified KOOK linkage", () => {
  for (const requester of [
    { ...requestInput().requester, profileId: null },
    { ...requestInput().requester, active: false },
    { ...requestInput().requester, verified: false },
    { ...requestInput().requester, hasKookId: false },
  ]) {
    const decision = evaluateLzyumiViewerRefreshRequest(requestInput({ requester }), policy);
    assert.equal(decision.status, "rejected");
    if (decision.status === "rejected") {
      assert.match(decision.code, /^REQUESTER_(?:UNAVAILABLE|INELIGIBLE)$/);
    }
  }
});

test("rejects unavailable, incomplete-identity, and fresh targets", () => {
  const cases: Array<[Partial<LzyumiViewerRefreshRequestInput["target"]>, string]> = [
    [{ active: false }, "TARGET_UNAVAILABLE"],
    [{ verified: false }, "TARGET_UNAVAILABLE"],
    [{ riotTag: "" }, "IDENTITY_INCOMPLETE"],
    [{ chinaServerId: null }, "IDENTITY_INCOMPLETE"],
    [{ openId: null }, "IDENTITY_INCOMPLETE"],
    [{ snapshotIsStale: false }, "SNAPSHOT_FRESH"],
  ];
  for (const [target, code] of cases) {
    const decision = evaluateLzyumiViewerRefreshRequest(requestInput({
      target: { ...requestInput().target, ...target },
    }), policy);
    assert.equal(decision.status, "rejected");
    if (decision.status === "rejected") assert.equal(decision.code, code);
  }
});

test("deduplicates active target work before spending another cooldown or budget", () => {
  const activeJob = {
    id: "00000000-0000-4000-8000-000000000010",
    status: "PROCESSING" as const,
  };
  const latest = new Date(now.getTime() - minute);
  assert.deepEqual(evaluateLzyumiViewerRefreshRequest(requestInput({
    activeJob,
    targetWindow: { count: 4, oldestAt: latest, latestAt: latest },
    requesterWindow: { count: 10, oldestAt: latest, latestAt: latest },
    pendingJobCount: policy.maxPendingJobs,
  }), policy), {
    status: "deduplicated",
    jobId: activeJob.id,
    jobStatus: activeJob.status,
  });
});

test("enforces target and requester cooldowns, rolling budgets, and queue capacity", () => {
  const targetLatest = new Date(now.getTime() - 29 * minute);
  assert.deepEqual(evaluateLzyumiViewerRefreshRequest(requestInput({
    targetWindow: { count: 1, oldestAt: targetLatest, latestAt: targetLatest },
  }), policy), {
    status: "rejected",
    code: "TARGET_COOLDOWN",
    retryAt: new Date(now.getTime() + minute),
  });

  const targetOldest = new Date(now.getTime() - 23 * 60 * minute);
  assert.deepEqual(evaluateLzyumiViewerRefreshRequest(requestInput({
    targetWindow: {
      count: policy.targetMaxAttemptsPerWindow,
      oldestAt: targetOldest,
      latestAt: new Date(now.getTime() - policy.targetCooldownMs),
    },
  }), policy), {
    status: "rejected",
    code: "TARGET_BUDGET_EXHAUSTED",
    retryAt: new Date(now.getTime() + 60 * minute),
  });

  const requesterLatest = new Date(now.getTime() - minute);
  assert.deepEqual(evaluateLzyumiViewerRefreshRequest(requestInput({
    requesterWindow: { count: 1, oldestAt: requesterLatest, latestAt: requesterLatest },
  }), policy), {
    status: "rejected",
    code: "REQUESTER_COOLDOWN",
    retryAt: new Date(now.getTime() + minute),
  });

  const requesterOldest = new Date(now.getTime() - 23 * 60 * minute);
  assert.deepEqual(evaluateLzyumiViewerRefreshRequest(requestInput({
    requesterWindow: {
      count: policy.requesterMaxAttemptsPerWindow,
      oldestAt: requesterOldest,
      latestAt: new Date(now.getTime() - policy.requesterCooldownMs),
    },
  }), policy), {
    status: "rejected",
    code: "REQUESTER_BUDGET_EXHAUSTED",
    retryAt: new Date(now.getTime() + 60 * minute),
  });

  assert.deepEqual(evaluateLzyumiViewerRefreshRequest(requestInput({
    pendingJobCount: policy.maxPendingJobs,
  }), policy), {
    status: "rejected",
    code: "QUEUE_FULL",
    retryAt: null,
  });
});

test("configuration and inconsistent persistence facts fail closed", () => {
  assert.throws(
    () => readLzyumiViewerRefreshPolicy({}),
    LzyumiViewerRefreshConfigurationError,
  );
  const environment = {
    LZYUMI_VIEWER_REFRESH_ENABLED: "true",
    LZYUMI_VIEWER_REFRESH_TARGET_COOLDOWN_MS: String(policy.targetCooldownMs),
    LZYUMI_VIEWER_REFRESH_TARGET_WINDOW_MS: String(policy.targetWindowMs),
    LZYUMI_VIEWER_REFRESH_TARGET_MAX_ATTEMPTS: String(policy.targetMaxAttemptsPerWindow),
    LZYUMI_VIEWER_REFRESH_REQUESTER_COOLDOWN_MS: String(policy.requesterCooldownMs),
    LZYUMI_VIEWER_REFRESH_REQUESTER_WINDOW_MS: String(policy.requesterWindowMs),
    LZYUMI_VIEWER_REFRESH_REQUESTER_MAX_ATTEMPTS: String(
      policy.requesterMaxAttemptsPerWindow,
    ),
    LZYUMI_VIEWER_REFRESH_MAX_PENDING_JOBS: String(policy.maxPendingJobs),
  };
  assert.deepEqual(readLzyumiViewerRefreshPolicy(environment), policy);
  assert.throws(
    () => readLzyumiViewerRefreshPolicy({
      ...environment,
      LZYUMI_VIEWER_REFRESH_TARGET_COOLDOWN_MS: String(day + 1),
    }),
    LzyumiViewerRefreshConfigurationError,
  );
  assert.throws(() => evaluateLzyumiViewerRefreshRequest(requestInput({
    targetWindow: { count: 1, oldestAt: null, latestAt: null },
  }), policy), /targetWindow/);
});

test("viewer refresh locks queue, requester, and target in deterministic order", () => {
  assert.deepEqual(orderedLzyumiViewerRefreshLockKeys(viewerOneId, targetId), [
    "lzyumi-viewer-refresh:queue",
    `lzyumi-viewer-refresh:requester:${viewerOneId}`,
    `lzyumi-viewer-refresh:target:${targetId}`,
  ]);
});

type FakeJob = {
  id: string;
  requesterProfileId: string;
  targetProfileId: string;
  status: "PENDING" | "PROCESSING" | "COMPLETED";
  requestedAt: Date;
  attemptedAt: Date | null;
};

type SqlLike = { strings?: readonly string[]; values?: unknown[] } | readonly string[];

function sqlText(query: SqlLike) {
  if (Array.isArray(query)) return (query as readonly string[]).join("?");
  return (query as { strings?: readonly string[] }).strings?.join("?") ?? "";
}

class ViewerRefreshFakeDatabase {
  jobs: FakeJob[] = [];
  private transactionTail: Promise<void> = Promise.resolve();

  private profiles = new Map([
    [viewerOneId, {
      id: viewerOneId,
      userId: "viewer-one-user",
      accountStatus: "ACTIVE",
      verificationStatus: "VERIFIED",
      kookId: "kook-viewer-one",
    }],
    [viewerTwoId, {
      id: viewerTwoId,
      userId: "viewer-two-user",
      accountStatus: "ACTIVE",
      verificationStatus: "VERIFIED",
      kookId: "kook-viewer-two",
    }],
    [targetId, {
      id: targetId,
      userId: "target-user",
      accountStatus: "ACTIVE",
      verificationStatus: "VERIFIED",
      kookId: "kook-target",
      riotName: "SyntheticTarget",
      riotTag: "T100",
      chinaServerId: 1,
      openId: "synthetic-open-id",
      lzyumiRawProfile: null,
      lzyumiRankedGames: null,
      lzyumiLastLookupAt: null,
    }],
  ]);

  accountProfile = {
    findUnique: async ({ where }: { where: { userId?: string; id?: string } }) => {
      return [...this.profiles.values()].find((profile) =>
        where.userId ? profile.userId === where.userId : profile.id === where.id
      ) ?? null;
    },
  };

  $transaction = async <T>(operation: (transaction: unknown) => Promise<T>) => {
    const previous = this.transactionTail;
    let release!: () => void;
    this.transactionTail = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await operation(this.transaction());
    } finally {
      release();
    }
  };

  private transaction() {
    return {
      accountProfile: { findUnique: this.accountProfile.findUnique },
      $queryRaw: async (query: { strings?: readonly string[]; values?: unknown[] }) => {
        const text = sqlText(query);
        const values = query.values ?? [];
        if (text.includes("ORDER BY requested_at ASC")) {
          return this.jobs
            .filter((job) =>
              job.targetProfileId === values[0] &&
              (job.status === "PENDING" || job.status === "PROCESSING")
            )
            .map((job) => ({ id: job.id, status: job.status }));
        }
        if (text.includes("COUNT(*)::bigint") && text.includes("target_profile_id")) {
          return [this.windowRow(this.jobs.filter((job) =>
            job.targetProfileId === values[0] && this.effectiveAt(job) >= (values[1] as Date)
          ))];
        }
        if (text.includes("COUNT(*)::bigint") && text.includes("requester_profile_id")) {
          return [this.windowRow(this.jobs.filter((job) =>
            job.requesterProfileId === values[0] && this.effectiveAt(job) >= (values[1] as Date)
          ))];
        }
        if (text.includes("COUNT(*)::bigint") && text.includes("status IN")) {
          const count = this.jobs.filter((job) =>
            job.status === "PENDING" || job.status === "PROCESSING"
          ).length;
          return [{ count: BigInt(count) }];
        }
        throw new Error(`Unhandled fake query: ${text}`);
      },
      $executeRaw: async (query: SqlLike, ...tagValues: unknown[]) => {
        const text = sqlText(query);
        const values = Array.isArray(query)
          ? tagValues
          : (query as { values?: unknown[] }).values ?? [];
        if (text.includes("pg_advisory_xact_lock")) return 1;
        if (text.includes("INSERT INTO public.lzyumi_viewer_refresh_jobs")) {
          this.jobs.push({
            id: String(values[0]),
            requesterProfileId: String(values[1]),
            targetProfileId: String(values[2]),
            status: "PENDING",
            requestedAt: values[3] as Date,
            attemptedAt: null,
          });
          return 1;
        }
        throw new Error(`Unhandled fake execute: ${text}`);
      },
    };
  }

  private effectiveAt(job: FakeJob) {
    return job.attemptedAt ?? job.requestedAt;
  }

  private windowRow(jobs: FakeJob[]) {
    const times = jobs.map((job) => this.effectiveAt(job).getTime());
    return {
      count: BigInt(jobs.length),
      oldest: times.length ? new Date(Math.min(...times)) : null,
      latest: times.length ? new Date(Math.max(...times)) : null,
    };
  }
}

test("simultaneous viewers converge on one active target job", async () => {
  const database = new ViewerRefreshFakeDatabase();
  const [first, second] = await Promise.all([
    enqueueLzyumiViewerRefresh({
      requesterUserId: "viewer-one-user",
      targetProfileId: targetId,
      policy,
      now,
      database: database as never,
    }),
    enqueueLzyumiViewerRefresh({
      requesterUserId: "viewer-two-user",
      targetProfileId: targetId,
      policy,
      now,
      database: database as never,
    }),
  ]);

  assert.equal(database.jobs.length, 1);
  assert.deepEqual([first.status, second.status].sort(), ["deduplicated", "queued"]);
  assert.notEqual(first.status, "rejected");
  assert.notEqual(second.status, "rejected");
  if (first.status === "rejected" || second.status === "rejected") return;
  assert.equal(first.jobId, second.jobId);
});

test("the additive migration is private, bounded, and contains no provider identity", async () => {
  const migration = await readFile(
    "prisma/migrations/20261203023000_add_lzyumi_viewer_refresh_jobs/migration.sql",
    "utf8",
  );
  assert.match(migration, /^BEGIN;/);
  assert.match(migration, /COMMIT;\s*$/);
  assert.equal((migration.match(/ON DELETE RESTRICT/g) ?? []).length, 2);
  assert.match(migration, /WHERE status IN \('PENDING', 'PROCESSING'\)/);
  assert.match(migration, /attempt_count BETWEEN 0 AND 1/);
  assert.match(migration, /lease_token_hash ~ '\^\[0-9a-f\]\{64\}\$'/);
  assert.equal((migration.match(/COALESCE\(attempted_at, requested_at\)/g) ?? []).length, 2);
  assert.match(migration, /REVOKE ALL PRIVILEGES[\s\S]*FROM PUBLIC, anon, authenticated;/);
  assert.doesNotMatch(migration, /open_id|riot_name|provider_payload|raw_payload|signed_url/i);
  assert.doesNotMatch(migration, /^\s*(?:DROP|TRUNCATE|DELETE)\b/im);
});

test("viewer refresh route rejects unauthenticated requests and accepts only targetProfileId", async () => {
  const [{ POST }, source] = await Promise.all([
    import("../app/api/hub/lzyumi-viewer-refresh-jobs/route"),
    readFile("app/api/hub/lzyumi-viewer-refresh-jobs/route.ts", "utf8"),
  ]);
  const response = await POST(new Request(
    "http://localhost/api/hub/lzyumi-viewer-refresh-jobs",
    { method: "POST" },
  ));
  assert.equal(response.status, 401);
  assert.match(source, /fields\.length !== 1/);
  assert.match(source, /Only targetProfileId is accepted/);
  assert.doesNotMatch(source, /profileResponse|soloResponse|flexResponse|recentStat/);
});
