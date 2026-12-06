import "server-only";

import { createHash, createHmac, randomBytes } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";

import { prisma } from "./prisma.ts";
import { normalizeChinaStatsSubjectIdentity } from "./china-stats-snapshot-policy.ts";
import { parseChinaStatsSnapshotPayload, type ChinaStatsSnapshotPayload } from "./china-stats-snapshot.ts";
import { storeChinaStatsSnapshot, type ChinaStatsSnapshotReferenceInput } from "./china-stats-snapshot-runtime.ts";
import type { ChinaStatsLiveProfile } from "./china-stats-live.ts";
import type { ChinaStatsLiveDetail } from "./china-stats-live.ts";

const PROFILE_JOB_WINDOW_MS = 60_000;
const PROFILE_JOB_REQUESTER_LIMIT = 6;
const PROFILE_JOB_QUEUE_LIMIT = 50;
const PROFILE_JOB_MAX_ATTEMPTS = 3;
export const CHINA_STATS_REFRESH_LEASE_MS = 5 * 60_000;

type RefreshDatabase = PrismaClient;

export class ChinaStatsRefreshJobError extends Error {
  constructor(
    readonly code: "INVALID_IDENTITY" | "REQUEST_LIMIT" | "QUEUE_FULL" | "JOB_UNAVAILABLE" | "LEASE_INVALID",
    readonly status: number,
  ) {
    super(code);
    this.name = "ChinaStatsRefreshJobError";
  }
}

function clean(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function validUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function requesterHash(requesterKey: string, secret: string) {
  if (!clean(requesterKey) || clean(secret).length < 32) {
    throw new ChinaStatsRefreshJobError("JOB_UNAVAILABLE", 503);
  }
  return createHmac("sha256", secret)
    .update(`china-stats-refresh:v1:${clean(requesterKey)}`)
    .digest("hex");
}

export type EnqueueChinaStatsRefreshResult = {
  status: "queued" | "deduplicated";
  jobId: string;
  jobStatus: "PENDING" | "PROCESSING";
};

export async function enqueueChinaStatsDetailRefresh({
  subjectId,
  matchReferenceId,
  requesterKey,
  requesterHashSecret,
  now = new Date(),
  database = prisma,
}: {
  subjectId: string;
  matchReferenceId: string;
  requesterKey: string;
  requesterHashSecret: string;
  now?: Date;
  database?: RefreshDatabase;
}): Promise<EnqueueChinaStatsRefreshResult> {
  if (!validUuid(subjectId) || !validUuid(matchReferenceId)) {
    throw new ChinaStatsRefreshJobError("JOB_UNAVAILABLE", 404);
  }
  const hashedRequester = requesterHash(requesterKey, requesterHashSecret);
  const windowStart = new Date(now.getTime() - PROFILE_JOB_WINDOW_MS);
  return database.$transaction(async (transaction) => {
    await transaction.$executeRaw(Prisma.sql`
      SELECT pg_advisory_xact_lock(hashtext('china-stats-detail-refresh'), hashtext(${matchReferenceId}))
    `);
    const reference = await transaction.chinaStatsMatchReference.findFirst({
      where: { id: matchReferenceId, subjectId },
      select: { id: true },
    });
    if (!reference) throw new ChinaStatsRefreshJobError("JOB_UNAVAILABLE", 404);
    const active = await transaction.chinaStatsRefreshJob.findFirst({
      where: { matchReferenceId, kind: "DETAIL", status: { in: ["PENDING", "PROCESSING"] } },
      select: { id: true, status: true },
      orderBy: { requestedAt: "asc" },
    });
    if (active) {
      return { status: "deduplicated", jobId: active.id, jobStatus: active.status as "PENDING" | "PROCESSING" };
    }
    await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('china-stats-refresh:capacity'))`;
    const [requesterCount, activeCount] = await Promise.all([
      transaction.chinaStatsRefreshJob.count({
        where: { requesterKeyHash: hashedRequester, requestedAt: { gte: windowStart } },
      }),
      transaction.chinaStatsRefreshJob.count({
        where: { status: { in: ["PENDING", "PROCESSING"] } },
      }),
    ]);
    if (requesterCount >= PROFILE_JOB_REQUESTER_LIMIT) {
      throw new ChinaStatsRefreshJobError("REQUEST_LIMIT", 429);
    }
    if (activeCount >= PROFILE_JOB_QUEUE_LIMIT) throw new ChinaStatsRefreshJobError("QUEUE_FULL", 503);
    const job = await transaction.chinaStatsRefreshJob.create({
      data: {
        subjectId,
        matchReferenceId,
        requesterKeyHash: hashedRequester,
        kind: "DETAIL",
        status: "PENDING",
        phase: "QUEUED",
        nextAttemptAt: now,
        requestedAt: now,
      },
      select: { id: true },
    });
    return { status: "queued", jobId: job.id, jobStatus: "PENDING" };
  });
}

export async function enqueueChinaStatsProfileRefresh({
  riotId,
  areaId,
  requesterKey,
  requesterHashSecret,
  now = new Date(),
  database = prisma,
}: {
  riotId: string;
  areaId: number;
  requesterKey: string;
  requesterHashSecret: string;
  now?: Date;
  database?: RefreshDatabase;
}): Promise<EnqueueChinaStatsRefreshResult> {
  const identity = normalizeChinaStatsSubjectIdentity(riotId, areaId);
  if (!identity) throw new ChinaStatsRefreshJobError("INVALID_IDENTITY", 400);
  const hashedRequester = requesterHash(requesterKey, requesterHashSecret);
  const windowStart = new Date(now.getTime() - PROFILE_JOB_WINDOW_MS);

  return database.$transaction(async (transaction) => {
    await transaction.$executeRaw(Prisma.sql`
      SELECT pg_advisory_xact_lock(
        hashtext('china-stats-profile-refresh'),
        hashtext(${`${identity.areaId}:${identity.normalizedRiotId}`})
      )
    `);
    let alias = await transaction.chinaStatsSubjectAlias.findUnique({
      where: {
        areaId_normalizedRiotId: {
          areaId: identity.areaId,
          normalizedRiotId: identity.normalizedRiotId,
        },
      },
      select: { subjectId: true },
    });
    if (!alias) {
      const subject = await transaction.chinaStatsSubject.create({
        data: {
          areaId: identity.areaId,
          canonicalRiotId: identity.riotId,
          lastAccessedAt: now,
          aliases: {
            create: {
              areaId: identity.areaId,
              riotId: identity.riotId,
              normalizedRiotId: identity.normalizedRiotId,
              observedAt: now,
            },
          },
        },
        select: { id: true },
      });
      alias = { subjectId: subject.id };
    }

    const active = await transaction.chinaStatsRefreshJob.findFirst({
      where: {
        subjectId: alias.subjectId,
        kind: "PROFILE",
        status: { in: ["PENDING", "PROCESSING"] },
      },
      select: { id: true, status: true },
      orderBy: { requestedAt: "asc" },
    });
    if (active) {
      return {
        status: "deduplicated",
        jobId: active.id,
        jobStatus: active.status as "PENDING" | "PROCESSING",
      };
    }

    await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('china-stats-refresh:capacity'))`;

    const [requesterCount, activeCount] = await Promise.all([
      transaction.chinaStatsRefreshJob.count({
        where: { requesterKeyHash: hashedRequester, requestedAt: { gte: windowStart } },
      }),
      transaction.chinaStatsRefreshJob.count({
        where: { status: { in: ["PENDING", "PROCESSING"] } },
      }),
    ]);
    if (requesterCount >= PROFILE_JOB_REQUESTER_LIMIT) {
      throw new ChinaStatsRefreshJobError("REQUEST_LIMIT", 429);
    }
    if (activeCount >= PROFILE_JOB_QUEUE_LIMIT) {
      throw new ChinaStatsRefreshJobError("QUEUE_FULL", 503);
    }

    const job = await transaction.chinaStatsRefreshJob.create({
      data: {
        subjectId: alias.subjectId,
        requesterKeyHash: hashedRequester,
        kind: "PROFILE",
        status: "PENDING",
        phase: "QUEUED",
        nextAttemptAt: now,
        requestedAt: now,
      },
      select: { id: true },
    });
    return { status: "queued", jobId: job.id, jobStatus: "PENDING" };
  }, {
    isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
    maxWait: 10_000,
    timeout: 15_000,
  });
}

export type ChinaStatsRefreshStatusResult =
  | { status: "PENDING" | "PROCESSING"; phase: "QUEUED" | "PROFILE" | "HISTORY" | "DETAIL" | "FINALIZING"; profile: ChinaStatsLiveProfile | null }
  | { status: "COMPLETED"; terminalCode: "SNAPSHOT_REPLACED" | "DETAIL_REPLACED" }
  | { status: "FAILED" | "CANCELLED"; terminalCode: string };

function parseProfilePreview(value: unknown) {
  if (!value) return null;
  const payload = parseChinaStatsSnapshotPayload({
    profile: value,
    queues: {
      SOLO_DUO: { status: "unavailable", message: "History is loading." },
      FLEX: { status: "unavailable", message: "History is loading." },
    },
  });
  return payload?.profile ?? null;
}

export async function inspectChinaStatsRefreshJob({
  jobId,
  database = prisma,
}: {
  jobId: string;
  database?: RefreshDatabase;
}): Promise<ChinaStatsRefreshStatusResult> {
  if (!validUuid(jobId)) throw new ChinaStatsRefreshJobError("JOB_UNAVAILABLE", 404);
  const job = await database.chinaStatsRefreshJob.findUnique({
    where: { id: jobId },
    select: { status: true, phase: true, profilePreview: true, terminalCode: true },
  });
  if (!job) throw new ChinaStatsRefreshJobError("JOB_UNAVAILABLE", 404);
  if (job.status === "PENDING" || job.status === "PROCESSING") {
    return {
      status: job.status,
      phase: job.phase as "QUEUED" | "PROFILE" | "HISTORY" | "DETAIL" | "FINALIZING",
      profile: parseProfilePreview(job.profilePreview),
    };
  }
  if (job.status === "COMPLETED" && (job.terminalCode === "SNAPSHOT_REPLACED" || job.terminalCode === "DETAIL_REPLACED")) {
    return { status: "COMPLETED", terminalCode: job.terminalCode };
  }
  return {
    status: job.status === "CANCELLED" ? "CANCELLED" : "FAILED",
    terminalCode: job.terminalCode ?? "INTERNAL_ERROR",
  };
}

type PendingJobRow = {
  id: string;
  subject_id: string;
  kind: "PROFILE" | "DETAIL";
  canonical_riot_id: string;
  area_id: number;
  open_id: string | null;
  match_reference_id: string | null;
  provider_game_id: string | null;
};

export type ChinaStatsRefreshClaim = {
  id: string;
  kind: "PROFILE" | "DETAIL";
  leaseToken: string;
  leaseExpiresAt: string;
  target: { riotId: string; areaId: number; openId?: string; providerGameId?: string };
};

export async function claimNextChinaStatsRefreshJob({
  now = new Date(),
  leaseMs = CHINA_STATS_REFRESH_LEASE_MS,
  database = prisma,
}: {
  now?: Date;
  leaseMs?: number;
  database?: RefreshDatabase;
} = {}): Promise<ChinaStatsRefreshClaim | null> {
  if (!Number.isSafeInteger(leaseMs) || leaseMs < 30_000 || leaseMs > 10 * 60_000) {
    throw new Error("China Stats refresh lease is outside the supported range.");
  }
  return database.$transaction(async (transaction) => {
    await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('china-stats-refresh:queue'))`;
    await transaction.$executeRaw(Prisma.sql`
      UPDATE public.china_stats_refresh_jobs
      SET status = 'PENDING'::public."ChinaStatsRefreshJobStatus",
          phase = 'QUEUED'::public."ChinaStatsRefreshJobPhase",
          next_attempt_at = ${now},
          lease_token_hash = NULL,
          lease_expires_at = NULL,
          updated_at = ${now}
      WHERE status = 'PROCESSING'::public."ChinaStatsRefreshJobStatus"
        AND lease_expires_at <= ${now}
        AND attempt_count < ${PROFILE_JOB_MAX_ATTEMPTS}
    `);
    await transaction.$executeRaw(Prisma.sql`
      UPDATE public.china_stats_refresh_jobs
      SET status = 'FAILED'::public."ChinaStatsRefreshJobStatus",
          phase = 'TERMINAL'::public."ChinaStatsRefreshJobPhase",
          terminal_code = 'LEASE_EXPIRED'::public."ChinaStatsRefreshTerminalCode",
          completed_at = ${now},
          updated_at = ${now}
      WHERE status = 'PROCESSING'::public."ChinaStatsRefreshJobStatus"
        AND lease_expires_at <= ${now}
        AND attempt_count >= ${PROFILE_JOB_MAX_ATTEMPTS}
    `);
    const rows = await transaction.$queryRaw<PendingJobRow[]>(Prisma.sql`
      SELECT job.id, job.subject_id, job.kind, subject.canonical_riot_id, subject.area_id,
             subject.open_id, job.match_reference_id, reference.provider_game_id
      FROM public.china_stats_refresh_jobs AS job
      JOIN public.china_stats_subjects AS subject ON subject.id = job.subject_id
      LEFT JOIN public.china_stats_match_references AS reference ON reference.id = job.match_reference_id
      WHERE job.status = 'PENDING'::public."ChinaStatsRefreshJobStatus"
        AND job.next_attempt_at <= ${now}
        AND job.attempt_count < ${PROFILE_JOB_MAX_ATTEMPTS}
      ORDER BY job.requested_at ASC
      FOR UPDATE OF job SKIP LOCKED
      LIMIT 1
    `);
    const job = rows[0];
    if (!job) return null;
    if (job.kind === "DETAIL" && (!job.open_id || !job.provider_game_id || !job.match_reference_id)) {
      await transaction.chinaStatsRefreshJob.update({
        where: { id: job.id },
        data: { status: "FAILED", phase: "TERMINAL", terminalCode: "SUBJECT_SUPERSEDED", completedAt: now, updatedAt: now },
      });
      return null;
    }
    const leaseToken = randomBytes(32).toString("hex");
    const leaseExpiresAt = new Date(now.getTime() + leaseMs);
    const claimed = await transaction.$executeRaw(Prisma.sql`
      UPDATE public.china_stats_refresh_jobs
      SET status = 'PROCESSING'::public."ChinaStatsRefreshJobStatus",
          phase = ${job.kind === "PROFILE" ? "PROFILE" : "DETAIL"}::public."ChinaStatsRefreshJobPhase",
          attempt_count = attempt_count + 1,
          lease_token_hash = ${sha256(leaseToken)},
          lease_expires_at = ${leaseExpiresAt},
          attempted_at = ${now},
          updated_at = ${now}
      WHERE id = ${job.id}::uuid
        AND status = 'PENDING'::public."ChinaStatsRefreshJobStatus"
    `);
    if (claimed !== 1) return null;
    return {
      id: job.id,
      kind: job.kind,
      leaseToken,
      leaseExpiresAt: leaseExpiresAt.toISOString(),
      target: {
        riotId: job.canonical_riot_id,
        areaId: job.area_id,
        ...(job.kind === "DETAIL" ? { openId: job.open_id!, providerGameId: job.provider_game_id! } : {}),
      },
    };
  }, {
    isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
    maxWait: 10_000,
    timeout: 15_000,
  });
}

type LeaseJobRow = {
  id: string;
  subject_id: string;
  kind: "PROFILE" | "DETAIL";
  match_reference_id: string | null;
  status: "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED" | "CANCELLED";
  phase: string;
  attempt_count: number;
  lease_token_hash: string | null;
  lease_expires_at: Date | null;
  terminal_code: string | null;
  canonical_riot_id: string;
  area_id: number;
};

async function lockLeaseJob(transaction: Prisma.TransactionClient, jobId: string) {
  const rows = await transaction.$queryRaw<LeaseJobRow[]>(Prisma.sql`
    SELECT job.id, job.subject_id, job.kind, job.match_reference_id, job.status, job.phase, job.attempt_count,
           job.lease_token_hash, job.lease_expires_at, job.terminal_code,
           subject.canonical_riot_id, subject.area_id
    FROM public.china_stats_refresh_jobs AS job
    JOIN public.china_stats_subjects AS subject ON subject.id = job.subject_id
    WHERE job.id = ${jobId}::uuid
    FOR UPDATE OF job
  `);
  return rows[0] ?? null;
}

function validLease(job: LeaseJobRow | null, leaseToken: string, now: Date) {
  return Boolean(job && /^[0-9a-f]{64}$/i.test(leaseToken) &&
    job.lease_token_hash === sha256(leaseToken) && job.lease_expires_at &&
    job.lease_expires_at > now);
}

export async function recordChinaStatsRefreshProfile({
  jobId,
  leaseToken,
  profile,
  now = new Date(),
  database = prisma,
}: {
  jobId: string;
  leaseToken: string;
  profile: ChinaStatsLiveProfile;
  now?: Date;
  database?: RefreshDatabase;
}) {
  if (!validUuid(jobId) || !parseProfilePreview(profile)) {
    throw new ChinaStatsRefreshJobError("LEASE_INVALID", 409);
  }
  return database.$transaction(async (transaction) => {
    const job = await lockLeaseJob(transaction, jobId);
    if (!validLease(job, leaseToken, now) || job?.status !== "PROCESSING" || job.kind !== "PROFILE") {
      throw new ChinaStatsRefreshJobError("LEASE_INVALID", 409);
    }
    const expected = normalizeChinaStatsSubjectIdentity(job.canonical_riot_id, job.area_id);
    const actual = normalizeChinaStatsSubjectIdentity(profile.riotId, profile.areaId);
    if (!expected || !actual || expected.normalizedRiotId !== actual.normalizedRiotId || expected.areaId !== actual.areaId) {
      throw new ChinaStatsRefreshJobError("LEASE_INVALID", 409);
    }
    await transaction.chinaStatsRefreshJob.update({
      where: { id: job.id },
      data: { phase: "HISTORY", profilePreview: profile as unknown as Prisma.InputJsonValue, updatedAt: now },
    });
    return { status: "PROCESSING" as const, phase: "HISTORY" as const };
  });
}

export type ChinaStatsRefreshFailureCode =
  | "PROVIDER_UNAVAILABLE"
  | "PROVIDER_PRESSURE"
  | "IDENTITY_NOT_FOUND"
  | "IDENTITY_MISMATCH"
  | "INTERNAL_ERROR";

export async function finalizeChinaStatsRefreshJob({
  jobId,
  leaseToken,
  outcome,
  now = new Date(),
  database = prisma,
}: {
  jobId: string;
  leaseToken: string;
  outcome:
    | { status: "SUCCEEDED"; payload: ChinaStatsSnapshotPayload; openId: string; references: readonly ChinaStatsSnapshotReferenceInput[] }
    | { status: "DETAIL_SUCCEEDED"; detail: ChinaStatsLiveDetail }
    | { status: "FAILED"; terminalCode: ChinaStatsRefreshFailureCode };
  now?: Date;
  database?: RefreshDatabase;
}) {
  if (!validUuid(jobId)) throw new ChinaStatsRefreshJobError("LEASE_INVALID", 409);
  return database.$transaction(async (transaction) => {
    const job = await lockLeaseJob(transaction, jobId);
    if (!job || job.lease_token_hash !== sha256(leaseToken)) {
      throw new ChinaStatsRefreshJobError("LEASE_INVALID", 409);
    }
    if (job.status !== "PROCESSING") {
      return { status: job.status, terminalCode: job.terminal_code, replayed: true };
    }
    if (!validLease(job, leaseToken, now)) {
      await transaction.chinaStatsRefreshJob.update({
        where: { id: job.id },
        data: { status: "FAILED", phase: "TERMINAL", terminalCode: "LEASE_EXPIRED", completedAt: now, updatedAt: now },
      });
      return { status: "FAILED", terminalCode: "LEASE_EXPIRED", replayed: false };
    }
    if (outcome.status === "FAILED") {
      const retryable = ["PROVIDER_UNAVAILABLE", "PROVIDER_PRESSURE", "INTERNAL_ERROR"].includes(outcome.terminalCode) &&
        job.attempt_count < PROFILE_JOB_MAX_ATTEMPTS;
      if (retryable) {
        const retryDelayMs = outcome.terminalCode === "PROVIDER_PRESSURE" ? 5_000 : 30_000 * job.attempt_count;
        await transaction.chinaStatsRefreshJob.update({
          where: { id: job.id },
          data: {
            status: "PENDING",
            phase: "QUEUED",
            nextAttemptAt: new Date(now.getTime() + retryDelayMs),
            leaseTokenHash: null,
            leaseExpiresAt: null,
            updatedAt: now,
          },
        });
        return { status: "PENDING", terminalCode: outcome.terminalCode, replayed: false };
      }
      await transaction.chinaStatsRefreshJob.update({
        where: { id: job.id },
        data: { status: "FAILED", phase: "TERMINAL", terminalCode: outcome.terminalCode, completedAt: now, updatedAt: now },
      });
      return { status: "FAILED", terminalCode: outcome.terminalCode, replayed: false };
    }

    if (outcome.status === "DETAIL_SUCCEEDED") {
      if (job.kind !== "DETAIL" || !job.match_reference_id) {
        throw new ChinaStatsRefreshJobError("LEASE_INVALID", 409);
      }
      await transaction.chinaStatsMatchReference.update({
        where: { id: job.match_reference_id },
        data: {
          detail: outcome.detail as unknown as Prisma.InputJsonValue,
          detailCapturedAt: now,
          lastAccessedAt: now,
        },
      });
      await transaction.chinaStatsRefreshJob.update({
        where: { id: job.id },
        data: {
          status: "COMPLETED",
          phase: "TERMINAL",
          terminalCode: "DETAIL_REPLACED",
          completedAt: now,
          updatedAt: now,
        },
      });
      return { status: "COMPLETED", terminalCode: "DETAIL_REPLACED", replayed: false };
    }

    if (job.kind !== "PROFILE") throw new ChinaStatsRefreshJobError("LEASE_INVALID", 409);

    const expected = normalizeChinaStatsSubjectIdentity(job.canonical_riot_id, job.area_id);
    const actual = normalizeChinaStatsSubjectIdentity(outcome.payload.profile.riotId, outcome.payload.profile.areaId);
    if (!expected || !actual || expected.areaId !== actual.areaId || expected.normalizedRiotId !== actual.normalizedRiotId) {
      await transaction.chinaStatsRefreshJob.update({
        where: { id: job.id },
        data: { status: "FAILED", phase: "TERMINAL", terminalCode: "IDENTITY_MISMATCH", completedAt: now, updatedAt: now },
      });
      return { status: "FAILED", terminalCode: "IDENTITY_MISMATCH", replayed: false };
    }
    await transaction.chinaStatsRefreshJob.update({ where: { id: job.id }, data: { phase: "FINALIZING", updatedAt: now } });
    const stored = await storeChinaStatsSnapshot({
      payload: outcome.payload,
      openId: outcome.openId,
      references: outcome.references,
      capturedAt: now,
      transaction,
    });
    await transaction.chinaStatsRefreshJob.update({
      where: { id: job.id },
      data: {
        subjectId: stored.subjectId,
        status: "COMPLETED",
        phase: "TERMINAL",
        terminalCode: "SNAPSHOT_REPLACED",
        completedAt: now,
        updatedAt: now,
      },
    });
    return { status: "COMPLETED", terminalCode: "SNAPSHOT_REPLACED", replayed: false };
  }, {
    isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    maxWait: 10_000,
    timeout: 25_000,
  });
}
