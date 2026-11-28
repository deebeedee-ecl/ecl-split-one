import assert from "node:assert/strict";
import test from "node:test";
import type { PrismaClient } from "@prisma/client";
import {
  enqueueInhouseReportJob,
  retryInhouseReportJob,
} from "../lib/inhouse-report-jobs.ts";

function createFakeDatabase(initialAttempts = 0) {
  const session = { id: "session-1", status: "ASSIGNED" };
  const jobs: Array<Record<string, unknown>> = [];
  if (initialAttempts > 0) {
    jobs.push({
      id: "job-1",
      sessionId: session.id,
      requestedByKookId: "reporter-1",
      responseChannelId: "channel-1",
      status: "PROCESSING",
      attempts: initialAttempts,
      lastError: null,
      lockedAt: new Date(),
      lockedBy: "worker-1",
      completedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  }

  const inhouseReportJob = {
    async findFirst({ where }: { where: { sessionId: string; requestedByKookId: string } }) {
      return jobs.find((job) =>
        job.sessionId === where.sessionId &&
        job.requestedByKookId === where.requestedByKookId &&
        ["PENDING", "PROCESSING"].includes(String(job.status)),
      ) ?? null;
    },
    async create({ data }: { data: Record<string, unknown> }) {
      const job = {
        id: `job-${jobs.length + 1}`,
        status: "PENDING",
        attempts: 0,
        lastError: null,
        lockedAt: null,
        lockedBy: null,
        completedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...data,
      };
      jobs.push(job);
      return job;
    },
    async update({ where, data }: { where: { id: string }; data: Record<string, unknown> }) {
      const job = jobs.find((candidate) => candidate.id === where.id);
      if (!job) throw new Error("missing job");
      Object.assign(job, data, { updatedAt: new Date() });
      return job;
    },
    async findUnique({ where }: { where: { id: string } }) {
      return jobs.find((job) => job.id === where.id) ?? null;
    },
    async findUniqueOrThrow({ where }: { where: { id: string } }) {
      const job = jobs.find((candidate) => candidate.id === where.id);
      if (!job) throw new Error("missing job");
      return job;
    },
    async updateMany({ where, data }: {
      where: { id: string; status: string; attempts: number };
      data: Record<string, unknown>;
    }) {
      const job = jobs.find((candidate) =>
        candidate.id === where.id &&
        candidate.status === where.status &&
        candidate.attempts === where.attempts,
      );
      if (!job) return { count: 0 };
      Object.assign(job, data, { updatedAt: new Date() });
      return { count: 1 };
    },
  };

  const tx = {
    async $executeRaw() {
      return 1;
    },
    inhouseSession: {
      async findFirst() {
        return ["ASSIGNED", "REPORTING"].includes(session.status) ? { ...session } : null;
      },
      async update({ data }: { data: { status: string } }) {
        session.status = data.status;
        return { ...session };
      },
    },
    inhouseReportJob,
  };

  const database = {
    ...tx,
    async $transaction<T>(run: (client: typeof tx) => Promise<T>) {
      return run(tx);
    },
  } as unknown as PrismaClient;

  return { database, jobs, session };
}

test("queueing discovery atomically frees the active inhouse slot and deduplicates retries", async () => {
  const { database, jobs, session } = createFakeDatabase();

  const first = await enqueueInhouseReportJob({
    sessionId: session.id,
    requestedByKookId: "reporter-1",
    responseChannelId: "channel-1",
  }, database);
  const second = await enqueueInhouseReportJob({
    sessionId: session.id,
    requestedByKookId: "reporter-1",
    responseChannelId: "channel-1",
  }, database);

  assert.equal(session.status, "REPORTING");
  assert.equal(jobs.length, 1);
  assert.equal(first.id, second.id);
});

test("retryable discovery returns to pending until the hard attempt ceiling", async () => {
  const retryable = createFakeDatabase(1);
  const retry = await retryInhouseReportJob({
    jobId: "job-1",
    error: "provider history is still syncing",
  }, retryable.database);
  assert.equal(retry.retrying, true);
  assert.equal(retry.job.status, "PENDING");
  assert.equal(retry.job.completedAt, null);

  const exhausted = createFakeDatabase(5);
  const failure = await retryInhouseReportJob({
    jobId: "job-1",
    error: "provider history is still syncing",
  }, exhausted.database);
  assert.equal(failure.retrying, false);
  assert.equal(failure.job.status, "FAILED");
  assert.ok(failure.job.completedAt instanceof Date);
});
