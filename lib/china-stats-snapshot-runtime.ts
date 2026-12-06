import "server-only";

import { createHmac, randomUUID } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";

import { prisma } from "./prisma.ts";
import {
  loadChinaStatsDetailReferenceThroughBroker,
  type ChinaStatsBrokerHistory,
  type ChinaStatsBrokerSnapshotPersistence,
} from "./china-stats-broker.ts";
import {
  CHINA_STATS_LOOKUP_MAX_UNCACHED_DETAILS,
  CHINA_STATS_LOOKUP_SESSION_TTL_MS,
  CHINA_STATS_SNAPSHOT_PROJECTION_VERSION,
  canDisplayChinaStatsSnapshot,
  chinaStatsSnapshotFreshness,
  normalizeChinaStatsSubjectIdentity,
  type ChinaStatsSnapshotFreshness,
} from "./china-stats-snapshot-policy.ts";
import type { ChinaStatsLiveDetail } from "./china-stats-live.ts";
import {
  chinaStatsSnapshotCapability,
  chinaStatsSnapshotContentHash,
  parseChinaStatsSnapshotCapability,
  parseChinaStatsSnapshotPayload,
  type ChinaStatsSnapshotPayload,
} from "./china-stats-snapshot.ts";

type SnapshotDatabase = Pick<
  PrismaClient,
  "chinaStatsSubjectAlias" | "chinaStatsLookupSession" | "$transaction"
>;

export type ChinaStatsSnapshotReadResult =
  | { status: "miss" | "expired" | "invalid" }
  | {
      status: "ready";
      capability: string;
      expiresAt: string;
      capturedAt: string;
      freshness: Extract<ChinaStatsSnapshotFreshness, "fresh" | "stale">;
      payload: ChinaStatsSnapshotPayload;
    };

function requesterKeyHash(requesterKey: string, secret: string) {
  const normalizedKey = requesterKey.trim();
  if (!normalizedKey || secret.trim().length < 32) {
    throw new TypeError("Snapshot requester hashing requires a caller key and a 32-character secret.");
  }
  return createHmac("sha256", secret).update(`china-stats-snapshot:v1:${normalizedKey}`).digest("hex");
}

export class ChinaStatsSnapshotSessionError extends Error {
  constructor(
    readonly code: "capability_expired" | "capability_subject_mismatch" | "match_not_found" | "detail_budget_exhausted",
    readonly status: number,
  ) {
    super(code);
    this.name = "ChinaStatsSnapshotSessionError";
  }
}

function safeSnapshot(
  snapshot: { payload: unknown; capturedAt: Date; projectionVersion: number } | null,
  now: Date,
) {
  if (!snapshot) return { status: "miss" as const };
  if (snapshot.projectionVersion !== CHINA_STATS_SNAPSHOT_PROJECTION_VERSION) {
    return { status: "invalid" as const };
  }
  const freshness = chinaStatsSnapshotFreshness(snapshot.capturedAt, now);
  if (!canDisplayChinaStatsSnapshot(freshness)) return { status: "expired" as const };
  const payload = parseChinaStatsSnapshotPayload(snapshot.payload);
  if (!payload) return { status: "invalid" as const };
  return {
    status: "ready" as const,
    capturedAt: snapshot.capturedAt,
    freshness: freshness as Extract<ChinaStatsSnapshotFreshness, "fresh" | "stale">,
    payload,
  };
}

export async function readChinaStatsSnapshot({
  riotId,
  areaId,
  requesterKey,
  requesterHashSecret,
  now = new Date(),
  sessionId = randomUUID(),
  database = prisma,
}: {
  riotId: string;
  areaId: number;
  requesterKey: string;
  requesterHashSecret: string;
  now?: Date;
  sessionId?: string;
  database?: SnapshotDatabase;
}): Promise<ChinaStatsSnapshotReadResult> {
  const identity = normalizeChinaStatsSubjectIdentity(riotId, areaId);
  if (!identity) return { status: "miss" };

  const alias = await database.chinaStatsSubjectAlias.findUnique({
    where: {
      areaId_normalizedRiotId: {
        areaId: identity.areaId,
        normalizedRiotId: identity.normalizedRiotId,
      },
    },
    select: {
      subject: {
        select: {
          id: true,
          areaId: true,
          snapshot: {
            select: { payload: true, capturedAt: true, projectionVersion: true },
          },
        },
      },
    },
  });
  if (!alias || alias.subject.areaId !== identity.areaId) return { status: "miss" };

  const selected = safeSnapshot(alias.subject.snapshot, now);
  if (selected.status !== "ready") return selected;
  if (selected.payload.profile.areaId !== identity.areaId) return { status: "invalid" };

  const expiresAt = new Date(now.getTime() + CHINA_STATS_LOOKUP_SESSION_TTL_MS);
  await database.$transaction(async (transaction) => {
    await transaction.chinaStatsSubject.update({
      where: { id: alias.subject.id },
      data: { lastAccessedAt: now },
    });
    await transaction.chinaStatsLookupSession.create({
      data: {
        id: sessionId,
        subjectId: alias.subject.id,
        requesterKeyHash: requesterKeyHash(requesterKey, requesterHashSecret),
        snapshotCapturedAt: selected.capturedAt,
        requestedDetailHandles: [],
        expiresAt,
        lastAccessedAt: now,
      },
    });
  }, {
    isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
    maxWait: 5_000,
    timeout: 10_000,
  });

  return {
    status: "ready",
    capability: chinaStatsSnapshotCapability(sessionId),
    expiresAt: expiresAt.toISOString(),
    capturedAt: selected.capturedAt.toISOString(),
    freshness: selected.freshness,
    payload: selected.payload,
  };
}

export async function readChinaStatsSnapshotSession({
  capability,
  requesterKey,
  requesterHashSecret,
  now = new Date(),
  database = prisma,
}: {
  capability: string;
  requesterKey: string;
  requesterHashSecret: string;
  now?: Date;
  database?: SnapshotDatabase;
}): Promise<ChinaStatsSnapshotReadResult> {
  const sessionId = parseChinaStatsSnapshotCapability(capability);
  if (!sessionId) return { status: "miss" };
  const session = await database.chinaStatsLookupSession.findUnique({
    where: { id: sessionId },
    select: {
      id: true,
      requesterKeyHash: true,
      snapshotCapturedAt: true,
      expiresAt: true,
      subject: {
        select: {
          snapshot: { select: { payload: true, capturedAt: true, projectionVersion: true } },
        },
      },
    },
  });
  if (!session || session.requesterKeyHash !== requesterKeyHash(requesterKey, requesterHashSecret)) {
    return { status: "miss" };
  }
  if (session.expiresAt <= now || !session.snapshotCapturedAt) return { status: "expired" };
  const selected = safeSnapshot(session.subject.snapshot, now);
  if (selected.status !== "ready") return selected;
  if (selected.capturedAt.getTime() !== session.snapshotCapturedAt.getTime()) {
    return { status: "expired" };
  }

  await database.chinaStatsLookupSession.update({
    where: { id: session.id },
    data: { lastAccessedAt: now },
  });
  return {
    status: "ready",
    capability,
    expiresAt: session.expiresAt.toISOString(),
    capturedAt: selected.capturedAt.toISOString(),
    freshness: selected.freshness,
    payload: selected.payload,
  };
}

export type ChinaStatsSnapshotReferenceInput = {
  matchHandle: string;
  providerGameId: string;
  queue: "SOLO_DUO" | "FLEX";
};

type SnapshotDetailRow = {
  subject_id: string;
  requester_key_hash: string;
  expires_at: Date;
  snapshot_captured_at: Date | null;
  current_snapshot_captured_at: Date | null;
  requested_detail_handles: unknown;
  canonical_riot_id: string;
  area_id: number;
  open_id: string | null;
  match_reference_id: string | null;
  provider_game_id: string | null;
  detail: unknown;
  detail_captured_at: Date | null;
};

export type ChinaStatsSnapshotDetailReservation = {
  sessionId: string;
  subjectId: string;
  matchReferenceId: string;
  riotId: string;
  areaId: number;
  openId: string;
  providerGameId: string;
  cachedDetail: unknown;
  cachedDetailCapturedAt: Date | null;
  detailBudget: { used: number; remaining: number; maximum: number };
};

export async function reserveChinaStatsSnapshotDetail({
  capability,
  matchHandle,
  requesterKey,
  requesterHashSecret,
  now = new Date(),
  database = prisma,
}: {
  capability: string;
  matchHandle: string;
  requesterKey: string;
  requesterHashSecret: string;
  now?: Date;
  database?: PrismaClient;
}): Promise<ChinaStatsSnapshotDetailReservation> {
  const sessionId = parseChinaStatsSnapshotCapability(capability);
  if (!sessionId) throw new ChinaStatsSnapshotSessionError("capability_expired", 410);
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(matchHandle)) {
    throw new ChinaStatsSnapshotSessionError("match_not_found", 404);
  }
  const expectedRequesterHash = requesterKeyHash(requesterKey, requesterHashSecret);

  return database.$transaction(async (transaction) => {
    const rows = await transaction.$queryRaw<SnapshotDetailRow[]>(Prisma.sql`
      SELECT
        subject.id AS subject_id,
        session.requester_key_hash,
        session.expires_at,
        session.snapshot_captured_at,
        snapshot.captured_at AS current_snapshot_captured_at,
        session.requested_detail_handles,
        subject.canonical_riot_id,
        subject.area_id,
        subject.open_id,
        reference.id AS match_reference_id,
        reference.provider_game_id,
        reference.detail,
        reference.detail_captured_at
      FROM public.china_stats_lookup_sessions AS session
      JOIN public.china_stats_subjects AS subject ON subject.id = session.subject_id
      LEFT JOIN public.china_stats_snapshots AS snapshot ON snapshot.subject_id = subject.id
      LEFT JOIN public.china_stats_match_references AS reference
        ON reference.subject_id = subject.id
        AND reference.match_handle = ${matchHandle}
      WHERE session.id = ${sessionId}::uuid
      FOR UPDATE OF session
    `);
    const row = rows[0];
    if (!row || row.expires_at <= now || !row.snapshot_captured_at ||
        !row.current_snapshot_captured_at ||
        row.snapshot_captured_at.getTime() !== row.current_snapshot_captured_at.getTime()) {
      throw new ChinaStatsSnapshotSessionError("capability_expired", 410);
    }
    if (row.requester_key_hash !== expectedRequesterHash) {
      throw new ChinaStatsSnapshotSessionError("capability_subject_mismatch", 403);
    }
    if (!row.match_reference_id || !row.provider_game_id || !row.open_id) {
      throw new ChinaStatsSnapshotSessionError("match_not_found", 404);
    }
    const handles = Array.isArray(row.requested_detail_handles)
      ? row.requested_detail_handles.filter((value): value is string => typeof value === "string")
      : [];
    const uniqueHandles = [...new Set(handles)];
    if (!uniqueHandles.includes(matchHandle)) {
      if (uniqueHandles.length >= CHINA_STATS_LOOKUP_MAX_UNCACHED_DETAILS) {
        throw new ChinaStatsSnapshotSessionError("detail_budget_exhausted", 429);
      }
      uniqueHandles.push(matchHandle);
    }
    await transaction.chinaStatsLookupSession.update({
      where: { id: sessionId },
      data: {
        requestedDetailHandles: uniqueHandles,
        lastAccessedAt: now,
      },
    });
    await transaction.chinaStatsMatchReference.update({
      where: { id: row.match_reference_id },
      data: { lastAccessedAt: now },
    });
    return {
      sessionId,
      subjectId: row.subject_id,
      matchReferenceId: row.match_reference_id,
      riotId: row.canonical_riot_id,
      areaId: row.area_id,
      openId: row.open_id,
      providerGameId: row.provider_game_id,
      cachedDetail: row.detail,
      cachedDetailCapturedAt: row.detail_captured_at,
      detailBudget: {
        used: uniqueHandles.length,
        remaining: Math.max(0, CHINA_STATS_LOOKUP_MAX_UNCACHED_DETAILS - uniqueHandles.length),
        maximum: CHINA_STATS_LOOKUP_MAX_UNCACHED_DETAILS,
      },
    };
  }, {
    isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
    maxWait: 5_000,
    timeout: 10_000,
  });
}

export async function storeChinaStatsSnapshotDetail({
  matchReferenceId,
  detail,
  capturedAt = new Date(),
  database = prisma,
}: {
  matchReferenceId: string;
  detail: ChinaStatsLiveDetail;
  capturedAt?: Date;
  database?: PrismaClient;
}) {
  return database.chinaStatsMatchReference.update({
    where: { id: matchReferenceId },
    data: {
      detail: detail as unknown as Prisma.InputJsonValue,
      detailCapturedAt: capturedAt,
      lastAccessedAt: capturedAt,
    },
  });
}

export async function persistChinaStatsBrokerSnapshot({
  result,
  persistence,
  database = prisma,
}: {
  result: ChinaStatsBrokerHistory;
  persistence: ChinaStatsBrokerSnapshotPersistence;
  database?: PrismaClient;
}) {
  return storeChinaStatsSnapshot({
    payload: { profile: result.profile, queues: result.queues },
    openId: persistence.openId,
    references: persistence.references,
    capturedAt: new Date(result.profile.fetchedAt),
    database,
  });
}

export async function loadAndStoreChinaStatsSnapshotDetail({
  reservation,
  subject,
  database = prisma,
}: {
  reservation: ChinaStatsSnapshotDetailReservation;
  subject: string;
  database?: PrismaClient;
}) {
  const detail = await loadChinaStatsDetailReferenceThroughBroker({
    riotId: reservation.riotId,
    areaId: reservation.areaId,
    openId: reservation.openId,
    providerGameId: reservation.providerGameId,
    subject,
  });
  try {
    await storeChinaStatsSnapshotDetail({
      matchReferenceId: reservation.matchReferenceId,
      detail,
      database,
    });
  } catch {
    console.warn("[china-stats-snapshot] normalized detail write failed");
  }
  return detail;
}

export async function storeChinaStatsSnapshot({
  payload: inputPayload,
  openId,
  references,
  capturedAt = new Date(),
  database = prisma,
  transaction,
}: {
  payload: unknown;
  openId: string;
  references: readonly ChinaStatsSnapshotReferenceInput[];
  capturedAt?: Date;
  database?: PrismaClient;
  transaction?: Prisma.TransactionClient;
}) {
  const payload = parseChinaStatsSnapshotPayload(inputPayload);
  const identity = payload
    ? normalizeChinaStatsSubjectIdentity(payload.profile.riotId, payload.profile.areaId)
    : null;
  const stableOpenId = openId.trim();
  if (!payload || !identity || !stableOpenId || stableOpenId.length > 512) {
    throw new TypeError("A verified China Stats snapshot identity is required.");
  }

  const expected = new Map<string, "SOLO_DUO" | "FLEX">();
  for (const queue of ["SOLO_DUO", "FLEX"] as const) {
    const value = payload.queues[queue];
    if (value.status === "available") {
      for (const match of value.matches) expected.set(match.matchHandle, queue);
    }
  }
  const uniqueReferences = new Map(references.map((reference) => [reference.matchHandle, reference]));
  if (uniqueReferences.size !== expected.size || [...expected].some(([handle, queue]) => {
    const reference = uniqueReferences.get(handle);
    return !reference || reference.queue !== queue || !reference.providerGameId.trim() ||
      reference.providerGameId.trim().length > 256;
  })) {
    throw new TypeError("Snapshot match references do not match the public projection.");
  }

  const contentHash = chinaStatsSnapshotContentHash(payload);
  const write = async (writer: Prisma.TransactionClient) => {
    const subject = await writer.chinaStatsSubject.upsert({
      where: { areaId_openId: { areaId: identity.areaId, openId: stableOpenId } },
      create: {
        areaId: identity.areaId,
        canonicalRiotId: identity.riotId,
        openId: stableOpenId,
        lastAccessedAt: capturedAt,
      },
      update: {
        canonicalRiotId: identity.riotId,
        lastAccessedAt: capturedAt,
      },
      select: { id: true },
    });
    await writer.chinaStatsSubjectAlias.upsert({
      where: {
        areaId_normalizedRiotId: {
          areaId: identity.areaId,
          normalizedRiotId: identity.normalizedRiotId,
        },
      },
      create: {
        subjectId: subject.id,
        areaId: identity.areaId,
        riotId: identity.riotId,
        normalizedRiotId: identity.normalizedRiotId,
        observedAt: capturedAt,
      },
      update: {
        subjectId: subject.id,
        riotId: identity.riotId,
        observedAt: capturedAt,
      },
    });
    for (const reference of uniqueReferences.values()) {
      await writer.chinaStatsMatchReference.upsert({
        where: {
          subjectId_providerGameId: {
            subjectId: subject.id,
            providerGameId: reference.providerGameId.trim(),
          },
        },
        create: {
          subjectId: subject.id,
          matchHandle: reference.matchHandle,
          providerGameId: reference.providerGameId.trim(),
          queue: reference.queue,
          lastAccessedAt: capturedAt,
        },
        update: {
          matchHandle: reference.matchHandle,
          queue: reference.queue,
          lastAccessedAt: capturedAt,
        },
      });
    }
    await writer.chinaStatsSnapshot.upsert({
      where: { subjectId: subject.id },
      create: {
        subjectId: subject.id,
        payload: payload as unknown as Prisma.InputJsonValue,
        capturedAt,
        contentHash,
        projectionVersion: CHINA_STATS_SNAPSHOT_PROJECTION_VERSION,
      },
      update: {
        payload: payload as unknown as Prisma.InputJsonValue,
        capturedAt,
        contentHash,
        projectionVersion: CHINA_STATS_SNAPSHOT_PROJECTION_VERSION,
      },
    });
    return { subjectId: subject.id, capturedAt, contentHash };
  };
  if (transaction) return write(transaction);
  return database.$transaction(write, {
    isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
    maxWait: 10_000,
    timeout: 20_000,
  });
}
