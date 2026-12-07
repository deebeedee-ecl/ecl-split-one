import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/prisma";

export type StoredAdminSession = {
  id: string;
  tokenHash: string;
  csrfTokenHash: string;
  credentialVersionHash: string;
  createdAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  revocationReason: string | null;
  lastSeenAt: Date;
};

export type NewAdminSession = Omit<
  StoredAdminSession,
  "createdAt" | "revokedAt" | "revocationReason" | "lastSeenAt"
>;

export type LoginFailurePolicy = {
  keyHash: string;
  limit: number;
  windowMs: number;
  blockMs: number;
};

export interface AdminAuthStore {
  createSession(session: NewAdminSession): Promise<StoredAdminSession>;
  findSession(id: string): Promise<StoredAdminSession | null>;
  revokeSession(
    id: string,
    tokenHash: string,
    reason: string,
    now: Date,
  ): Promise<boolean>;
  touchSession(id: string, now: Date, staleBefore: Date): Promise<void>;
  cleanupSessions(before: Date): Promise<void>;
  blockedUntil(keys: string[], now: Date): Promise<Date | null>;
  recordLoginFailures(policies: LoginFailurePolicy[], now: Date): Promise<Date | null>;
  clearLoginThrottles(keys: string[]): Promise<void>;
}

type FailureRow = {
  failureCount: number;
  blockedUntil: Date | null;
};

export const prismaAdminAuthStore: AdminAuthStore = {
  createSession(session) {
    return prisma.adminSession.create({ data: session });
  },

  findSession(id) {
    return prisma.adminSession.findUnique({ where: { id } });
  },

  async revokeSession(id, tokenHash, reason, now) {
    const result = await prisma.adminSession.updateMany({
      where: { id, tokenHash, revokedAt: null },
      data: { revokedAt: now, revocationReason: reason },
    });
    return result.count === 1;
  },

  async touchSession(id, now, staleBefore) {
    await prisma.adminSession.updateMany({
      where: { id, revokedAt: null, expiresAt: { gt: now }, lastSeenAt: { lt: staleBefore } },
      data: { lastSeenAt: now },
    });
  },

  async cleanupSessions(before) {
    await prisma.adminSession.deleteMany({
      where: {
        OR: [
          { expiresAt: { lt: before } },
          { revokedAt: { not: null, lt: before } },
        ],
      },
    });
    await prisma.adminLoginThrottle.deleteMany({ where: { updatedAt: { lt: before } } });
  },

  async blockedUntil(keys, now) {
    const row = await prisma.adminLoginThrottle.findFirst({
      where: { keyHash: { in: keys }, blockedUntil: { gt: now } },
      orderBy: { blockedUntil: "desc" },
      select: { blockedUntil: true },
    });
    return row?.blockedUntil ?? null;
  },

  async recordLoginFailures(policies, now) {
    return prisma.$transaction(async (transaction) => {
      let latestBlock: Date | null = null;

      for (const policy of policies) {
        const resetBefore = new Date(now.getTime() - policy.windowMs);
        const blockUntil = new Date(now.getTime() + policy.blockMs);
        const rows = await transaction.$queryRaw<FailureRow[]>(Prisma.sql`
          INSERT INTO public.admin_login_throttles (
            key_hash,
            failure_count,
            window_started_at,
            blocked_until,
            last_attempt_at,
            created_at,
            updated_at
          ) VALUES (
            ${policy.keyHash},
            1,
            ${now},
            NULL,
            ${now},
            ${now},
            ${now}
          )
          ON CONFLICT (key_hash) DO UPDATE SET
            failure_count = CASE
              WHEN admin_login_throttles.window_started_at <= ${resetBefore} THEN 1
              ELSE admin_login_throttles.failure_count + 1
            END,
            window_started_at = CASE
              WHEN admin_login_throttles.window_started_at <= ${resetBefore} THEN ${now}
              ELSE admin_login_throttles.window_started_at
            END,
            blocked_until = CASE
              WHEN admin_login_throttles.window_started_at <= ${resetBefore} THEN NULL
              WHEN admin_login_throttles.failure_count + 1 >= ${policy.limit}
                THEN GREATEST(
                  COALESCE(admin_login_throttles.blocked_until, ${blockUntil}),
                  ${blockUntil}
                )
              ELSE admin_login_throttles.blocked_until
            END,
            last_attempt_at = ${now},
            updated_at = ${now}
          RETURNING
            failure_count AS "failureCount",
            blocked_until AS "blockedUntil"
        `);

        const blockedUntil = rows[0]?.blockedUntil ?? null;
        if (blockedUntil && (!latestBlock || blockedUntil > latestBlock)) {
          latestBlock = blockedUntil;
        }
      }

      return latestBlock;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  },

  async clearLoginThrottles(keys) {
    await prisma.adminLoginThrottle.deleteMany({ where: { keyHash: { in: keys } } });
  },
};
