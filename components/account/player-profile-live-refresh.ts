import {
  formatLzyumiRank,
  getLzyumiRankRows,
} from "@/lib/hub-profile";
import { LZYUMI_SNAPSHOT_VERSION } from "@/lib/lzyumi-snapshot-freshness";
import {
  fetchLzyumiBrowserResponse,
  unavailableLzyumiRecentStat,
  type LzyumiOptionalRecentStat,
} from "@/lib/lzyumi-browser-contract";
import {
  lzyumiIdentityFailureMessage,
  resolveLzyumiBrowserIdentity,
  type LzyumiIdentityAttemptKind,
  type SignedLzyumiIdentityAttempt,
} from "@/lib/lzyumi-browser-identity";
import type { PlayerProfileDto } from "@/lib/account-profile-dto";
import { loadPlayerProfile } from "./client-account";

export type RefreshProfileOptions = {
  targetProfileId?: string;
  reloadAccountProfile?: boolean;
  accessToken?: string | null;
};

const activeProfileRefreshes = new Map<string, Promise<PlayerProfileDto | null>>();

export async function refreshLzyumiProfile(
  profile: PlayerProfileDto,
  options: RefreshProfileOptions = {},
) {
  const existing = activeProfileRefreshes.get(profile.id);
  if (existing) return existing;

  const request = performLzyumiProfileRefresh(profile, options);
  activeProfileRefreshes.set(profile.id, request);
  try {
    return await request;
  } finally {
    if (activeProfileRefreshes.get(profile.id) === request) {
      activeProfileRefreshes.delete(profile.id);
    }
  }
}

async function performLzyumiProfileRefresh(
  profile: PlayerProfileDto,
  options: RefreshProfileOptions,
) {
  const token = options.accessToken;
  if (!token) throw new Error("Your session expired. Please log in again.");

  const expectedRiotId = profile.riotTag
    ? `${profile.riotName}#${profile.riotTag}`
    : profile.riotName;
  const areaId = Number(profile.chinaServerId);
  if (!profile.riotName || !profile.riotTag || !Number.isInteger(areaId) || areaId <= 0) {
    throw new Error("Your profile is missing a complete Riot ID or China server.");
  }

  const identityBundleResponse = await fetch("/api/lzyumi-sign?type=profile-refresh", {
    cache: "no-store",
    headers: { Authorization: `Bearer ${token}` },
  });
  const identityBundle = await identityBundleResponse.json().catch(() => null) as {
    attempts?: Array<{ kind?: unknown; url?: unknown }>;
    message?: unknown;
  } | null;
  if (!identityBundleResponse.ok) {
    throw new Error(
      typeof identityBundle?.message === "string"
        ? identityBundle.message
        : "Could not prepare the ECL.GG identity lookup.",
    );
  }

  const allowedKinds = new Set<LzyumiIdentityAttemptKind>([
    "bare-name",
    "full-id",
    "bare-name-with-open-id",
    "full-id-with-open-id",
    "open-id-only",
  ]);
  const identityAttempts = (identityBundle?.attempts ?? []).filter(
    (attempt): attempt is SignedLzyumiIdentityAttempt =>
      typeof attempt.kind === "string" &&
      allowedKinds.has(attempt.kind as LzyumiIdentityAttemptKind) &&
      typeof attempt.url === "string" &&
      attempt.url.length > 0,
  );
  if (
    identityAttempts.length === 0 ||
    identityAttempts.length > 5 ||
    identityAttempts.length !== identityBundle?.attempts?.length
  ) {
    throw new Error("ECL.GG returned an invalid identity lookup bundle.");
  }

  const identity = await resolveLzyumiBrowserIdentity({
    attempts: identityAttempts,
    expectedRiotId,
    expectedAreaId: areaId,
    lookup: (attempt) => fetchLzyumiBrowserResponse(attempt.url, "profile"),
  });
  if (identity.status !== "RESOLVED") {
    throw new Error(lzyumiIdentityFailureMessage(identity));
  }

  const rawProfile = identity.rawProfile;
  const openId = identity.openId;
  const signResponses = await Promise.all([
    fetch(`/api/lzyumi-sign?openId=${encodeURIComponent(openId)}&areaId=${areaId}&filter=2&allCount=20`),
    fetch(`/api/lzyumi-sign?openId=${encodeURIComponent(openId)}&areaId=${areaId}&filter=3&allCount=20`),
  ]);
  if (signResponses.some((response) => !response.ok)) {
    throw new Error("Could not prepare the ECL.GG history lookup.");
  }

  const signed = await Promise.all(signResponses.map((response) => response.json()));
  const urls = signed.map((entry) =>
    entry && typeof entry.url === "string" ? entry.url : null,
  );
  if (urls.some((url) => !url)) throw new Error("ECL.GG returned an invalid lookup URL.");

  const [soloResponse, flexResponse] = await Promise.all([
    fetchLzyumiBrowserResponse(urls[0]!, "history"),
    fetchLzyumiBrowserResponse(urls[1]!, "history"),
  ]);
  let recentStat: LzyumiOptionalRecentStat;
  try {
    const signResponse = await fetch(
      `/api/lzyumi-sign?type=recent&openId=${encodeURIComponent(openId)}&areaId=${areaId}`,
    );
    if (!signResponse.ok) throw new Error("Could not prepare recent stats.");
    const signedRecent = (await signResponse.json()) as { url?: unknown };
    if (typeof signedRecent.url !== "string") {
      throw new Error("ECL.GG returned an invalid recent-stat URL.");
    }
    recentStat = {
      status: "available",
      value: await fetchLzyumiBrowserResponse(signedRecent.url, "recent"),
    };
  } catch (error) {
    recentStat = unavailableLzyumiRecentStat(error);
  }

  const soloGames = soloResponse.data as unknown[];
  const flexGames = flexResponse.data as unknown[];
  const saveResponse = await fetch("/api/hub/refresh-my-profile", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      rawProfile,
      recentStat,
      soloResponse,
      flexResponse,
      targetProfileId: options.targetProfileId,
    }),
  });
  const saveResult = await saveResponse.json().catch(() => ({}));
  if (!saveResponse.ok) {
    throw new Error(saveResult.message ?? `Save failed (${saveResponse.status})`);
  }

  if (options.reloadAccountProfile) return loadPlayerProfile(token);

  const fetchedAt = typeof saveResult.fetchedAt === "string"
    ? saveResult.fetchedAt
    : null;
  if (!fetchedAt || Number.isNaN(new Date(fetchedAt).getTime())) {
    throw new Error("The refreshed profile did not include a valid snapshot timestamp.");
  }

  if (saveResult.skipped) return profile;

  const freshRanks = getLzyumiRankRows(rawProfile, null);
  const primaryRank = freshRanks.solo ?? freshRanks.flex;
  const formattedRank = formatLzyumiRank(primaryRank);

  return {
    ...profile,
    currentRank: formattedRank.label,
    lzyumiLastLookupAt: fetchedAt,
    lzyumiRawProfile: {
      ...rawProfile,
      _eclSnapshotVersion: LZYUMI_SNAPSHOT_VERSION,
      _eclFetchedAt: fetchedAt,
    },
    lzyumiRecentStat: recentStat.status === "available"
      ? {
          ...recentStat.value,
          _eclSnapshotVersion: LZYUMI_SNAPSHOT_VERSION,
          _eclFetchedAt: fetchedAt,
        }
      : null,
    lzyumiRankedGames: {
      _eclSnapshotVersion: LZYUMI_SNAPSHOT_VERSION,
      soloGames,
      flexGames,
    },
  } satisfies PlayerProfileDto;
}
