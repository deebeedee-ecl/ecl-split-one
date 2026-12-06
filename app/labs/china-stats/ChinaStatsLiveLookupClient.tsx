"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { AlertTriangle, BarChart3, ChevronDown, ChevronUp, Clock3, FilterX, Loader2, RefreshCw, Search, Server, ShieldCheck, Swords, Wifi } from "lucide-react";
import {
  canRequestChinaStatsDetail,
  getChinaStatsDetailBudget,
  shouldRetainChinaStatsResult,
  type ChinaStatsDetailBudget,
  type ChinaStatsLookupTarget,
} from "@/lib/china-stats-demo-states";
import { splitRiotId } from "@/lib/riot-id";
import {
  CHINA_STATS_ALL_MATCH_FILTER,
  CHINA_STATS_UNAVAILABLE_MATCH_FILTER,
  DEFAULT_CHINA_STATS_MATCH_FILTERS,
  chinaStatsChampionFilterKey,
  chinaStatsParticipantProfileHref,
  deriveChinaStatsLiveMatchup,
  filterChinaStatsLiveMatches,
  summarizeChinaStatsLiveMatches,
  type ChinaStatsLiveDetail,
  type ChinaStatsLiveMatch,
  type ChinaStatsLiveMatchFilters,
  type ChinaStatsLiveMatchup,
  type ChinaStatsLiveProfile,
  type ChinaStatsLiveQueue,
  type ChinaStatsLiveRank,
} from "@/lib/china-stats-live";
import { CHINA_STATS_SERVERS, type ChinaStatsServerKey } from "@/lib/china-stats-servers";

type QueueState =
  | { status: "loading" }
  | { status: "available"; matches: ChinaStatsLiveMatch[] }
  | { status: "unavailable"; message: string };

type LiveSnapshot = {
  profile: ChinaStatsLiveProfile;
  queues: Record<ChinaStatsLiveQueue, QueueState>;
  target: ChinaStatsLookupTarget;
  historyStatus: "loading" | "ready";
  snapshotMeta: SnapshotMeta | null;
};

type SnapshotMeta = {
  capturedAt: string;
  freshness: "fresh" | "stale";
};

type BrokerProfileResponse = {
  capability: string;
  expiresAt: string;
  profile: ChinaStatsLiveProfile;
  snapshot?: SnapshotMeta;
  refreshJob?: { jobId: string; status: string } | null;
};

type PendingProfileResponse = {
  status: "pending";
  jobId: string;
  phase: "QUEUED" | "PROFILE";
};

type RefreshStatusResponse =
  | { status: "PENDING" | "PROCESSING"; phase: "QUEUED" | "PROFILE" | "HISTORY" | "DETAIL" | "FINALIZING"; profile: ChinaStatsLiveProfile | null }
  | { status: "COMPLETED"; terminalCode: "SNAPSHOT_REPLACED" | "DETAIL_REPLACED" }
  | { status: "FAILED" | "CANCELLED"; terminalCode: string };

type BrokerHistoryResponse = {
  profile: ChinaStatsLiveProfile;
  queues: Record<ChinaStatsLiveQueue, QueueState>;
  snapshot?: SnapshotMeta;
};

type BrokerDetailResponse = {
  detail: ChinaStatsLiveDetail;
  detailBudget: { used: number; remaining: number; maximum: number };
};

type PendingDetailResponse = {
  status: "pending";
  jobId: string;
  detailBudget: { used: number; remaining: number; maximum: number };
};

type DetailState =
  | { status: "loading" }
  | { status: "available"; detail: ChinaStatsLiveDetail }
  | { status: "unavailable"; message: string; retryable: boolean };

type LookupError = {
  message: string;
  target: ChinaStatsLookupTarget;
  retryable: boolean;
  scope: "profile" | "history";
};

type LoadingStage = "finding-player" | "loading-ranked-data";
type ProfileView = "history" | "matchups";

const MAX_DETAIL_REQUESTS = 5;

async function authenticatedPost<T>(path: string, input: unknown) {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (process.env.NODE_ENV !== "development") {
    const { supabase } = await import("@/lib/supabase");
    const { data } = await supabase.auth.getSession();
    const accessToken = data.session?.access_token;
    if (!accessToken) throw new Error("Sign in to search China ranked profiles.");
    headers.set("Authorization", `Bearer ${accessToken}`);
  }

  const response = await fetch(path, {
    method: "POST",
    headers,
    body: JSON.stringify(input),
    cache: "no-store",
  });
  const body = await response.json().catch(() => null) as ({ message?: unknown } & T) | null;
  if (!response.ok || !body) {
    throw new Error(typeof body?.message === "string"
      ? body.message
      : "Player data is temporarily unavailable. Try again shortly.");
  }
  return body;
}

function failureMessage(error: unknown) {
  return error instanceof Error ? error.message : "The player lookup failed.";
}

function selectQueueState(
  queues: LiveSnapshot["queues"],
  queue: ChinaStatsLiveMatchFilters["queue"],
): QueueState {
  if (queue !== "ALL") return queues[queue];
  const available = (Object.values(queues) as QueueState[]).filter(
    (state): state is Extract<QueueState, { status: "available" }> => state.status === "available",
  );
  if (available.length > 0) {
    return { status: "available", matches: available.flatMap((state) => state.matches) };
  }
  if ((Object.values(queues) as QueueState[]).some((state) => state.status === "loading")) {
    return { status: "loading" };
  }
  return {
    status: "unavailable",
    message: "Solo / Duo and Flex history are currently unavailable.",
  };
}

export function ChinaStatsLiveLookupClient({
  initialRiotId = "",
  initialServer = "ionia",
}: {
  initialRiotId?: string;
  initialServer?: ChinaStatsServerKey;
}) {
  const [riotId, setRiotId] = useState(initialRiotId);
  const [server, setServer] = useState<ChinaStatsServerKey>(initialServer);
  const [loading, setLoading] = useState(false);
  const [loadingStage, setLoadingStage] = useState<LoadingStage>("finding-player");
  const [error, setError] = useState<LookupError | null>(null);
  const [snapshot, setSnapshot] = useState<LiveSnapshot | null>(null);
  const [matchFilters, setMatchFilters] = useState<ChinaStatsLiveMatchFilters>(DEFAULT_CHINA_STATS_MATCH_FILTERS);
  const [expandedMatch, setExpandedMatch] = useState<string | null>(null);
  const [details, setDetails] = useState<Record<string, DetailState>>({});
  const [profileView, setProfileView] = useState<ProfileView>("history");
  const lookupCapability = useRef("");
  const requestedDetails = useRef(new Set<string>());
  const autoSearched = useRef("");
  const lookupInFlight = useRef(false);

  async function waitForRefresh(jobId: string, target: ChinaStatsLookupTarget) {
    for (let attempt = 0; attempt < 75; attempt += 1) {
      const state = await authenticatedPost<RefreshStatusResponse>("/api/china-stats/refresh", { jobId });
      if (state.status === "COMPLETED") {
        const ready = await authenticatedPost<BrokerProfileResponse>("/api/china-stats/lookup", {
          riotId: target.riotId,
          server: target.server,
          refresh: false,
        });
        if (!ready.capability || !ready.profile) throw new Error("The refreshed player snapshot is unavailable.");
        return ready;
      }
      if (state.status === "FAILED" || state.status === "CANCELLED") {
        throw new Error(state.terminalCode === "IDENTITY_NOT_FOUND" || state.terminalCode === "IDENTITY_MISMATCH"
          ? "That exact Riot ID could not be verified on the selected server."
          : "Player data is temporarily unavailable. Try again shortly.");
      }
      if ((state.status === "PENDING" || state.status === "PROCESSING") && state.profile) {
        setLoadingStage("loading-ranked-data");
        setSnapshot({
          profile: state.profile,
          target,
          historyStatus: "loading",
          queues: { SOLO_DUO: { status: "loading" }, FLEX: { status: "loading" } },
          snapshotMeta: null,
        });
      }
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
    throw new Error("Player refresh is taking longer than expected. Try again shortly.");
  }

  async function waitForDetailRefresh(jobId: string) {
    for (let attempt = 0; attempt < 45; attempt += 1) {
      const state = await authenticatedPost<RefreshStatusResponse>("/api/china-stats/refresh", { jobId });
      if (state.status === "COMPLETED" && state.terminalCode === "DETAIL_REPLACED") return;
      if (state.status === "FAILED" || state.status === "CANCELLED") {
        throw new Error("Match details are temporarily unavailable. Try again shortly.");
      }
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
    throw new Error("Match details are taking longer than expected. Try again shortly.");
  }

  async function search(targetRiotId = riotId, targetServer = server, forceRefresh = false) {
    if (lookupInFlight.current) return;
    const expected = splitRiotId(targetRiotId);
    if (!expected.riotName || !expected.riotTag) {
      setError({
        message: "Enter the exact full Riot ID, including #tag.",
        target: { riotId: targetRiotId, server: targetServer },
        retryable: false,
        scope: "profile",
      });
      return;
    }

    const target: ChinaStatsLookupTarget = {
      riotId: `${expected.riotName}#${expected.riotTag}`,
      server: targetServer,
    };
    const retainSnapshot = snapshot !== null
      && shouldRetainChinaStatsResult(snapshot.target, target);
    lookupInFlight.current = true;
    setLoading(true);
    setLoadingStage("finding-player");
    setError(null);
    if (!retainSnapshot) {
      setSnapshot(null);
      setMatchFilters(DEFAULT_CHINA_STATS_MATCH_FILTERS);
      setProfileView("history");
      setDetails({});
      setExpandedMatch(null);
      requestedDetails.current.clear();
      lookupCapability.current = "";
    }

    try {
      const initial = await authenticatedPost<BrokerProfileResponse | PendingProfileResponse>("/api/china-stats/lookup", {
        riotId: target.riotId,
        server: target.server,
        refresh: forceRefresh,
      });
      const result: BrokerProfileResponse = "status" in initial && initial.status === "pending"
        ? await waitForRefresh(initial.jobId, target)
        : initial as BrokerProfileResponse;
      if (!result.capability || !result.profile) {
        throw new Error("Some player data was incomplete. Try again shortly.");
      }
      lookupCapability.current = result.capability;
      setDetails({});
      setExpandedMatch(null);
      requestedDetails.current.clear();
      setLoadingStage("loading-ranked-data");
      setSnapshot({
        profile: result.profile,
        target,
        historyStatus: "loading",
        queues: {
          SOLO_DUO: { status: "loading" },
          FLEX: { status: "loading" },
        },
        snapshotMeta: result.snapshot ?? null,
      });
      try {
        const history = await authenticatedPost<BrokerHistoryResponse>("/api/china-stats/history", {
          capability: result.capability,
        });
        if (!history.profile || !history.queues) {
          throw new Error("Some ranked history was incomplete. Try again shortly.");
        }
        setSnapshot({
          profile: history.profile,
          target,
          historyStatus: "ready",
          queues: history.queues,
          snapshotMeta: history.snapshot ?? result.snapshot ?? null,
        });
      } catch (caught) {
        setSnapshot((current) => current && shouldRetainChinaStatsResult(current.target, target)
          ? {
              ...current,
              historyStatus: "ready",
              queues: {
                SOLO_DUO: { status: "unavailable", message: "Solo / Duo history is temporarily unavailable." },
                FLEX: { status: "unavailable", message: "Flex history is temporarily unavailable." },
              },
            }
          : current);
        setError({ message: failureMessage(caught), target, retryable: true, scope: "history" });
      }
    } catch (caught) {
      setError({ message: failureMessage(caught), target, retryable: true, scope: "profile" });
    } finally {
      lookupInFlight.current = false;
      setLoading(false);
    }
  }

  const runInitialSearch = useEffectEvent((targetRiotId: string, targetServer: ChinaStatsServerKey) => {
    void search(targetRiotId, targetServer);
  });

  useEffect(() => {
    const key = `${initialServer}:${initialRiotId.trim().toLocaleLowerCase("en-US")}`;
    if (!initialRiotId.trim() || autoSearched.current === key) return;
    autoSearched.current = key;
    runInitialSearch(initialRiotId, initialServer);
  }, [initialRiotId, initialServer]);

  async function loadDetail(match: ChinaStatsLiveMatch) {
    if (!lookupCapability.current || !snapshot) return;
    if (!canRequestChinaStatsDetail(requestedDetails.current, match.matchHandle, MAX_DETAIL_REQUESTS)) {
      setDetails((current) => ({
        ...current,
        [match.matchHandle]: {
          status: "unavailable",
          message: "You have opened five games in this search. Search this player again to open a different game.",
          retryable: false,
        },
      }));
      return;
    }

    requestedDetails.current.add(match.matchHandle);
    setDetails((current) => ({ ...current, [match.matchHandle]: { status: "loading" } }));
    try {
      const initial = await authenticatedPost<BrokerDetailResponse | PendingDetailResponse>("/api/china-stats/detail", {
        capability: lookupCapability.current,
        matchHandle: match.matchHandle,
      });
      let response: BrokerDetailResponse;
      if ("status" in initial && initial.status === "pending") {
        await waitForDetailRefresh(initial.jobId);
        response = await authenticatedPost<BrokerDetailResponse>("/api/china-stats/detail", {
          capability: lookupCapability.current,
          matchHandle: match.matchHandle,
        });
      } else {
        response = initial as BrokerDetailResponse;
      }
      setDetails((current) => ({ ...current, [match.matchHandle]: { status: "available", detail: response.detail } }));
    } catch (caught) {
      setDetails((current) => ({
        ...current,
        [match.matchHandle]: {
          status: "unavailable",
          message: failureMessage(caught),
          retryable: true,
        },
      }));
    }
  }

  async function toggleDetail(match: ChinaStatsLiveMatch) {
    if (!lookupCapability.current) return;
    if (expandedMatch === match.matchHandle) {
      setExpandedMatch(null);
      return;
    }
    setExpandedMatch(match.matchHandle);
    if (details[match.matchHandle]) return;
    await loadDetail(match);
  }

  async function retryDetail(match: ChinaStatsLiveMatch) {
    setExpandedMatch(match.matchHandle);
    await loadDetail(match);
  }

  const visibleQueue = snapshot ? selectQueueState(snapshot.queues, matchFilters.queue) : null;
  const detailBudget = getChinaStatsDetailBudget(requestedDetails.current, MAX_DETAIL_REQUESTS);
  const loadingMessage = loadingStage === "finding-player"
    ? "Finding the exact player and verifying the selected server."
    : "Player found. Loading ranked queues and recent performance.";

  return (
    <div className="space-y-6">
      <section className={snapshot
        ? "overflow-hidden rounded-2xl border border-white/[0.08] bg-[radial-gradient(circle_at_88%_0%,rgba(54,215,255,0.1),transparent_30%),#0d131d] p-4"
        : "overflow-hidden rounded-3xl border border-white/[0.08] bg-[radial-gradient(circle_at_88%_0%,rgba(54,215,255,0.13),transparent_29%),linear-gradient(135deg,#111925_0%,#0b111b_70%)] p-5 sm:p-7 lg:p-9"}
      >
        <div className={snapshot ? "grid gap-4 lg:grid-cols-[0.55fr_1fr] lg:items-end" : "grid gap-7 xl:grid-cols-[1fr_0.9fr] xl:items-end"}>
          <div>
            <p className="flex items-center gap-2 text-[11px] font-black uppercase tracking-[0.15em] text-[#36d7ff]"><Wifi size={15} /> China player search</p>
            {snapshot ? (
              <p className="mt-2 text-sm font-semibold text-[#98a8bf]">Look up another Ionia or Super Server player.</p>
            ) : (
              <>
                <h1 className="mt-3 text-3xl font-black tracking-[-0.045em] text-white sm:text-5xl">Search China ranked profiles.</h1>
                <p className="mt-4 max-w-2xl text-sm font-semibold leading-6 text-[#98a8bf] sm:text-base">Enter a full Riot ID to see rank, LP, recent form, champion pool, and match history on Ionia or Super Server.</p>
              </>
            )}
          </div>
          <div className={snapshot ? "grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(180px,0.55fr)_auto]" : "rounded-2xl border border-white/[0.09] bg-black/25 p-4"}>
            <label className={snapshot ? "sr-only" : "block text-[10px] font-black uppercase tracking-[0.13em] text-[#718096]"}>Full Riot ID</label>
            <div className={`${snapshot ? "" : "mt-2"} flex min-h-11 items-center gap-2 rounded-xl border border-white/[0.1] bg-[#080d14] px-3 focus-within:border-[#36d7ff]/55`}>
              <Search size={18} className="text-[#66758a]" />
              <input aria-label="Full Riot ID" value={riotId} onChange={(event) => setRiotId(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !loading) void search(); }} placeholder="Name#Tag" className="min-w-0 flex-1 bg-transparent text-sm font-bold text-white outline-none placeholder:text-[#536176]" />
            </div>
            <div className={snapshot ? "contents" : "mt-3 grid gap-2 sm:grid-cols-[1fr_auto]"}>
              <select aria-label="China server" value={server} onChange={(event) => setServer(event.target.value as ChinaStatsServerKey)} className="min-h-11 rounded-xl border border-white/[0.1] bg-[#080d14] px-3 text-sm font-bold text-white outline-none focus:border-[#36d7ff]/55">
                <option value="ionia">{`Ionia / ${CHINA_STATS_SERVERS.ionia.chineseName}`}</option>
                <option value="super-server">{`Super Server / ${CHINA_STATS_SERVERS["super-server"].chineseName}`}</option>
              </select>
              <button type="button" disabled={loading} onClick={() => void search()} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#1478b8] px-5 text-xs font-black uppercase tracking-[0.08em] text-white transition hover:bg-[#1596d5] disabled:cursor-wait disabled:opacity-60">{loading ? <Loader2 size={17} className="animate-spin" /> : <Search size={17} />}{loading ? "Searching" : snapshot ? "Change player" : "Search player"}</button>
            </div>
          </div>
        </div>
      </section>

      {!snapshot ? <div className="grid gap-3 md:grid-cols-3">
        <BoundaryNote icon={<ShieldCheck size={17} />} title="Exact player search" text="Use the full Riot ID, including the tag, to find the right account." />
        <BoundaryNote icon={<BarChart3 size={17} />} title="Rank and form" text="Compare Solo/Duo and Flex rank, LP, win rate, and recent champions." />
        <BoundaryNote icon={<Swords size={17} />} title="Match history" text="Open recent games for a complete 5v5 scoreboard and player stats." />
      </div> : null}

      {loading && snapshot ? (
        <LookupStatusNotice
          icon={<Loader2 size={18} className="animate-spin" />}
          title={loadingStage === "finding-player" ? "Refreshing this player" : "Profile and rank ready"}
          message={loadingMessage}
          tone="loading"
        />
      ) : null}
      {error ? (
        <LookupStatusNotice
          icon={<AlertTriangle size={18} />}
          title={error.scope === "history"
            ? "Profile loaded, but history is unavailable"
            : snapshot ? "Refresh unsuccessful" : "Player lookup unsuccessful"}
          message={error.message}
          tone="error"
          action={error.retryable ? (
            <button
              type="button"
              onClick={() => void search(error.target.riotId, error.target.server)}
              className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-red-100 px-4 text-xs font-black text-red-950 transition hover:bg-white"
            >
              <RefreshCw size={15} /> Try again
            </button>
          ) : undefined}
        />
      ) : null}
      {loading && !snapshot ? <ChinaStatsLookupSkeleton message={loadingMessage} /> : null}
      {snapshot ? (
        <LiveResult
          snapshot={snapshot}
          matchFilters={matchFilters}
          setMatchFilters={(value) => { setMatchFilters(value); setExpandedMatch(null); }}
          visibleQueue={visibleQueue}
          expandedMatch={expandedMatch}
          details={details}
          detailBudget={detailBudget}
          profileView={profileView}
          setProfileView={setProfileView}
          retryLookup={() => void search(snapshot.target.riotId, snapshot.target.server, true)}
          toggleDetail={toggleDetail}
          retryDetail={retryDetail}
          loadMatchup={loadDetail}
        />
      ) : null}
    </div>
  );
}

function LookupStatusNotice({
  icon,
  title,
  message,
  tone,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  message: string;
  tone: "loading" | "error";
  action?: React.ReactNode;
}) {
  const styles = tone === "loading"
    ? "border-cyan-300/20 bg-cyan-300/[0.06] text-cyan-100"
    : "border-red-400/25 bg-red-950/35 text-red-100";
  return <div role={tone === "error" ? "alert" : "status"} aria-live="polite" className={`flex flex-col gap-4 rounded-2xl border p-4 sm:flex-row sm:items-center sm:justify-between ${styles}`}><div className="flex items-start gap-3"><span className="mt-0.5 shrink-0">{icon}</span><span><span className="block text-sm font-black">{title}</span><span className="mt-1 block text-xs font-semibold leading-5 opacity-80">{message}</span></span></div>{action}</div>;
}

function ChinaStatsLookupSkeleton({ message }: { message: string }) {
  return <section role="status" aria-live="polite" aria-label="Loading player profile" className="space-y-4">
    <div className="rounded-3xl border border-cyan-300/15 bg-[#0d131d] p-5 sm:p-6">
      <div className="flex items-center gap-3 text-sm font-black text-cyan-100"><Loader2 size={18} className="animate-spin" /><span>{message}</span></div>
      <div className="mt-5 h-9 w-56 max-w-full animate-pulse rounded-xl bg-white/[0.07]" />
      <div className="mt-3 h-4 w-36 animate-pulse rounded-lg bg-white/[0.05]" />
    </div>
    <div className="grid gap-4 lg:grid-cols-3">{[0, 1, 2].map((item) => <div key={item} className="h-44 animate-pulse rounded-2xl border border-white/[0.08] bg-[#0d131d] p-5"><div className="h-3 w-24 rounded bg-white/[0.06]" /><div className="mt-5 h-8 w-32 rounded-lg bg-white/[0.07]" /><div className="mt-12 h-3 w-full rounded bg-white/[0.05]" /></div>)}</div>
    <div className="overflow-hidden rounded-3xl border border-white/[0.08] bg-[#0d131d]"><div className="border-b border-white/[0.08] p-5"><div className="h-3 w-28 animate-pulse rounded bg-white/[0.06]" /><div className="mt-3 h-7 w-44 animate-pulse rounded-lg bg-white/[0.07]" /></div>{[0, 1, 2].map((item) => <div key={item} className="grid grid-cols-[4rem_1fr_7rem] gap-4 border-b border-white/[0.05] p-5 last:border-0"><div className="h-4 animate-pulse rounded bg-white/[0.06]" /><div className="h-10 animate-pulse rounded-lg bg-white/[0.05]" /><div className="h-4 animate-pulse rounded bg-white/[0.05]" /></div>)}</div>
  </section>;
}

function BoundaryNote({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) {
  return <div className="rounded-2xl border border-white/[0.08] bg-[#0d131d] p-4"><div className="flex items-center gap-2 text-xs font-black text-white"><span className="text-[#36d7ff]">{icon}</span>{title}</div><p className="mt-2 text-xs font-semibold leading-5 text-[#718096]">{text}</p></div>;
}

function LiveResult({
  snapshot,
  matchFilters,
  setMatchFilters,
  visibleQueue,
  expandedMatch,
  details,
  detailBudget,
  profileView,
  setProfileView,
  retryLookup,
  toggleDetail,
  retryDetail,
  loadMatchup,
}: {
  snapshot: LiveSnapshot;
  matchFilters: ChinaStatsLiveMatchFilters;
  setMatchFilters: (filters: ChinaStatsLiveMatchFilters) => void;
  visibleQueue: QueueState | null;
  expandedMatch: string | null;
  details: Record<string, DetailState>;
  detailBudget: ChinaStatsDetailBudget;
  profileView: ProfileView;
  setProfileView: (view: ProfileView) => void;
  retryLookup: () => void;
  toggleDetail: (match: ChinaStatsLiveMatch) => Promise<void>;
  retryDetail: (match: ChinaStatsLiveMatch) => Promise<void>;
  loadMatchup: (match: ChinaStatsLiveMatch) => Promise<void>;
}) {
  const { profile } = snapshot;
  const loadedMatches = (Object.values(snapshot.queues) as QueueState[]).flatMap((state) => (
    state.status === "available" ? state.matches : []
  ));
  const filteredMatches = filterChinaStatsLiveMatches(loadedMatches, matchFilters);
  const selectedQueueState = matchFilters.queue === "ALL" ? null : snapshot.queues[matchFilters.queue];
  const selectedQueueMatchCount = matchFilters.queue === "ALL"
    ? loadedMatches.length
    : selectedQueueState?.status === "available"
      ? selectedQueueState.matches.length
      : 0;
  const unavailableSections = [
    snapshot.historyStatus === "ready" && profile.recentStatus === "unavailable" ? "recent performance" : null,
    snapshot.queues.SOLO_DUO.status === "unavailable" ? "Solo / Duo history" : null,
    snapshot.queues.FLEX.status === "unavailable" ? "Flex history" : null,
  ].filter((value): value is string => value !== null);

  return <div className="space-y-4">
    {unavailableSections.length > 0 ? <section role="status" className="flex flex-col gap-4 rounded-2xl border border-amber-300/20 bg-amber-300/[0.06] p-4 text-amber-100 sm:flex-row sm:items-center sm:justify-between"><div className="flex items-start gap-3"><AlertTriangle size={18} className="mt-0.5 shrink-0" /><div><p className="text-sm font-black">Some player data is unavailable</p><p className="mt-1 text-xs font-semibold leading-5 text-amber-100/75">Available sections are still complete. Retry to load {unavailableSections.join(", ")}.</p></div></div><button type="button" onClick={retryLookup} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-amber-100/25 px-4 text-xs font-black transition hover:bg-amber-100/10"><RefreshCw size={15} /> Retry player data</button></section> : null}
    {snapshot.snapshotMeta?.freshness === "stale" ? <section role="status" className="flex flex-col gap-4 rounded-2xl border border-amber-300/20 bg-amber-300/[0.06] p-4 text-amber-100 sm:flex-row sm:items-center sm:justify-between"><div className="flex items-start gap-3"><Clock3 size={18} className="mt-0.5 shrink-0" /><div><p className="text-sm font-black">Showing an older verified snapshot</p><p className="mt-1 text-xs font-semibold leading-5 text-amber-100/75">Captured {new Date(snapshot.snapshotMeta.capturedAt).toLocaleString()}. Refresh to request newer player data.</p></div></div><button type="button" onClick={retryLookup} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-amber-100/25 px-4 text-xs font-black transition hover:bg-amber-100/10"><RefreshCw size={15} /> Refresh player data</button></section> : null}
    <section className="overflow-hidden rounded-3xl border border-emerald-300/15 bg-[radial-gradient(circle_at_10%_0%,rgba(52,211,153,0.08),transparent_28%),#0d131d]">
      <div className="grid gap-px bg-white/[0.07] lg:grid-cols-[minmax(260px,1.2fr)_minmax(170px,0.75fr)_minmax(170px,0.75fr)_minmax(260px,1.1fr)]">
        <div className="bg-[#0d131d]/95 p-4 sm:p-5">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.13em] text-emerald-300"><ShieldCheck size={14} /> Player found</p>
              <h2 className="mt-2 truncate text-2xl font-black tracking-[-0.04em] text-white sm:text-3xl">{profile.riotId}</h2>
              <p className="mt-2 flex flex-wrap items-center gap-2 text-xs font-bold text-[#7f8ea3]"><Server size={14} />{profile.serverName}{profile.level !== null ? ` · Level ${profile.level}` : ""}</p>
            </div>
            <div className="shrink-0 text-right text-[10px] font-bold text-[#8290a4]"><span className="block font-black uppercase tracking-[0.1em] text-[#36d7ff]">Updated</span><span className="mt-1 block">{chinaDateTime(profile.fetchedAt)}</span></div>
          </div>
        </div>
        <LiveRankSummary label="Solo / Duo" rank={profile.ranks.solo} />
        <LiveRankSummary label="Flex" rank={profile.ranks.flex} />
        <LiveRecentSummary profile={profile} loading={snapshot.historyStatus === "loading"} />
      </div>
    </section>
    <div role="tablist" aria-label="Player data views" className="grid grid-cols-2 gap-1 rounded-2xl border border-white/[0.08] bg-[#080d14] p-1">
      {([
        ["history", "Match history"],
        ["matchups", "Matchups"],
      ] as const).map(([view, label]) => <button
        key={view}
        type="button"
        role="tab"
        aria-selected={profileView === view}
        onClick={() => setProfileView(view)}
        className={`min-h-11 rounded-xl px-4 text-xs font-black transition ${profileView === view ? "bg-[#1478b8] text-white shadow-[0_8px_24px_rgba(20,120,184,0.2)]" : "text-[#8290a4] hover:bg-white/[0.04] hover:text-white"}`}
      >{label}</button>)}
    </div>
    {profileView === "history" ? <div role="tabpanel">
      <LiveMatchHistory
        snapshot={snapshot}
        filters={matchFilters}
        setFilters={setMatchFilters}
        visibleQueue={visibleQueue}
        filteredMatches={filteredMatches}
        selectedQueueMatchCount={selectedQueueMatchCount}
        expandedMatch={expandedMatch}
        details={details}
        detailBudget={detailBudget}
        retryLookup={retryLookup}
        toggleDetail={toggleDetail}
        retryDetail={retryDetail}
      />
    </div> : <div role="tabpanel">
      <LiveMatchups
        snapshot={snapshot}
        details={details}
        detailBudget={detailBudget}
        loadMatchup={loadMatchup}
      />
    </div>}
  </div>;
}

function LiveRankSummary({ label, rank }: { label: string; rank: ChinaStatsLiveRank }) {
  return <div className="bg-[#0d131d]/95 p-4 sm:p-5">
    <p className="text-[10px] font-black uppercase tracking-[0.13em] text-[#718096]">{label}</p>
    <h3 className="mt-2 text-xl font-black text-cyan-100">{rank.label}</h3>
    <p className="mt-1 text-sm font-black text-white">{rank.lp === null ? "LP unavailable" : `${rank.lp.toLocaleString()} LP`}</p>
    <p className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[11px] font-bold text-[#718096]"><span>{rank.wins ?? "—"}W · {rank.losses ?? "—"}L</span><span className="text-emerald-300">{rank.winRate === null ? "Win rate unavailable" : `${rank.winRate.toFixed(1)}% win rate`}</span></p>
  </div>;
}

function LiveRecentSummary({ profile, loading }: { profile: ChinaStatsLiveProfile; loading: boolean }) {
  if (loading) return <div role="status" className="bg-[#0d131d]/95 p-4 sm:p-5"><p className="text-[10px] font-black uppercase tracking-[0.13em] text-[#718096]">Recent form</p><p className="mt-3 flex items-center gap-2 text-sm font-black text-cyan-100"><Loader2 size={16} className="animate-spin" /> Loading recent games</p></div>;
  if (!profile.recent) return <div className="bg-[#0d131d]/95 p-4 sm:p-5"><p className="text-[10px] font-black uppercase tracking-[0.13em] text-[#718096]">Recent form</p><p className="mt-3 text-sm font-black text-white">Recent stats unavailable</p><p className="mt-1 text-[11px] font-semibold text-[#718096]">Rank and match history are still available.</p></div>;

  return <div className="bg-[#0d131d]/95 p-4 sm:p-5">
    <div className="flex items-end justify-between gap-3">
      <div><p className="text-[10px] font-black uppercase tracking-[0.13em] text-[#718096]">Recent form</p><p className="mt-2 text-xl font-black text-white">{profile.recent.kda?.toFixed(2) ?? "—"} KDA</p></div>
      <p className="text-right text-[11px] font-bold text-[#8290a4]">{profile.recent.games ?? "—"} games<br /><span className="text-emerald-300">{profile.recent.wins ?? "—"} wins</span></p>
    </div>
    {profile.recent.champions.length > 0 ? <div className="mt-3 flex items-center gap-2" aria-label="Recent champions">{profile.recent.champions.slice(0, 3).map((champion) => <span key={champion.championId} className="flex min-w-0 items-center gap-1.5 rounded-lg bg-white/[0.035] p-1.5 pr-2"><Image src={`/lol/champions/${champion.championId}.png`} alt={champion.champion} width={28} height={28} className="h-7 w-7 rounded-md object-cover" /><span className="truncate text-[10px] font-black text-white">{champion.champion}</span></span>)}</div> : null}
    <p className="mt-2 text-[9px] font-semibold leading-4 text-[#526176]">Recent form may cover different games from the list below.</p>
  </div>;
}

function LiveQueueOverview({ matches }: { matches: ChinaStatsLiveMatch[] }) {
  const summary = summarizeChinaStatsLiveMatches(matches);
  const unresolvedGames = summary.games - summary.decidedGames;
  const topRoles = summary.roles.slice(0, 2);

  return <div className="border-b border-white/[0.08] bg-[#080d14]/75 p-4 sm:p-5">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <div>
        <p className="text-xs font-black uppercase tracking-[0.12em] text-[#8eeaff]">Last {summary.games} games</p>
        <p className="mt-1 text-xs font-semibold text-[#718096]">Win rate, recent form, role mix, and most-played champions from these loaded matches.</p>
      </div>
      <p className="text-xs font-bold text-[#64748b]">Newest match first</p>
    </div>
    <div className="grid gap-3 lg:grid-cols-[0.8fr_1.05fr_1.35fr]">
      <div className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4">
        <p className="text-xs font-black uppercase tracking-[0.1em] text-[#718096]">Record</p>
        <div className="mt-3 flex items-end justify-between gap-3">
          <div>
            <p className="text-3xl font-black text-white">{summary.winRate === null ? "—" : `${summary.winRate.toFixed(1)}%`}</p>
            <p className="mt-1 text-xs font-bold text-[#718096]">Win rate</p>
          </div>
          <p className="text-right text-sm font-black"><span className="text-emerald-300">{summary.wins}W</span><span className="mx-1.5 text-[#526176]">/</span><span className="text-red-300">{summary.losses}L</span></p>
        </div>
        {unresolvedGames > 0 && <p className="mt-3 text-xs font-semibold text-amber-200/80">{unresolvedGames} result{unresolvedGames === 1 ? "" : "s"} unavailable</p>}
      </div>

      <div className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4">
        <p className="text-xs font-black uppercase tracking-[0.1em] text-[#718096]">Recent form</p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {summary.recentForm.map((result, index) => <QueueFormPill key={`${index}-${result ?? "unknown"}`} result={result} />)}
        </div>
        <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-xs font-bold text-[#8290a4]">
          <span>{summary.currentStreak ? `${summary.currentStreak.length}${summary.currentStreak.result} streak` : "Streak unavailable"}</span>
          {topRoles.length > 0 && <span>Role mix:</span>}
          {topRoles.map((role) => <span key={role.role}>{role.role}: {role.games}</span>)}
        </div>
      </div>

      <div className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4">
        <p className="text-xs font-black uppercase tracking-[0.1em] text-[#718096]">Champion pool</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
          {summary.champions.slice(0, 3).map((champion) => <div key={champion.championId ?? champion.champion} className="flex min-w-0 items-center gap-2 rounded-xl bg-black/20 p-2">
            {champion.championId ? <Image src={`/lol/champions/${champion.championId}.png`} alt={champion.champion} width={36} height={36} className="h-9 w-9 shrink-0 rounded-lg object-cover" /> : <span className="h-9 w-9 shrink-0 rounded-lg bg-white/[0.06]" />}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-black text-white">{champion.champion}</span>
              <span className="mt-0.5 block text-[11px] font-bold text-[#718096]">{champion.games}G · {champion.winRate === null ? "WR —" : `${champion.winRate.toFixed(0)}% WR`}</span>
            </span>
          </div>)}
        </div>
      </div>
    </div>
  </div>;
}

function LiveMatchHistory({
  snapshot,
  filters,
  setFilters,
  visibleQueue,
  filteredMatches,
  selectedQueueMatchCount,
  expandedMatch,
  details,
  detailBudget,
  retryLookup,
  toggleDetail,
  retryDetail,
}: {
  snapshot: LiveSnapshot;
  filters: ChinaStatsLiveMatchFilters;
  setFilters: (filters: ChinaStatsLiveMatchFilters) => void;
  visibleQueue: QueueState | null;
  filteredMatches: ChinaStatsLiveMatch[];
  selectedQueueMatchCount: number;
  expandedMatch: string | null;
  details: Record<string, DetailState>;
  detailBudget: ChinaStatsDetailBudget;
  retryLookup: () => void;
  toggleDetail: (match: ChinaStatsLiveMatch) => Promise<void>;
  retryDetail: (match: ChinaStatsLiveMatch) => Promise<void>;
}) {
  const loadedMatches = (Object.values(snapshot.queues) as QueueState[]).flatMap((state) => (
    state.status === "available" ? state.matches : []
  ));
  const championOptions = [...new Map(loadedMatches.map((match) => [
    chinaStatsChampionFilterKey(match),
    match.champion,
  ])).entries()].sort((left, right) => left[1].localeCompare(right[1]));
  const roleOptions = [...new Set(loadedMatches.flatMap((match) => match.role ? [match.role] : []))].sort();
  const filtersActive = filters.queue !== DEFAULT_CHINA_STATS_MATCH_FILTERS.queue
    || filters.champion !== CHINA_STATS_ALL_MATCH_FILTER
    || filters.role !== CHINA_STATS_ALL_MATCH_FILTER
    || filters.result !== CHINA_STATS_ALL_MATCH_FILTER;

  return <section className="overflow-hidden rounded-3xl border border-white/[0.08] bg-[#0d131d]">
    <div className="flex flex-col gap-4 border-b border-white/[0.08] p-4 sm:p-5 lg:flex-row lg:items-end lg:justify-between">
      <div>
        <p className="text-[10px] font-black uppercase tracking-[0.13em] text-[#36d7ff]">Recent ranked games</p>
        <h2 className="mt-1 text-2xl font-black text-white">Match history</h2>
        <p className={`mt-2 text-xs font-bold ${detailBudget.exhausted ? "text-amber-200" : "text-[#64748b]"}`}>
          {detailBudget.exhausted
            ? "All five game details are open for this search"
            : `Open ${detailBudget.remaining} more game${detailBudget.remaining === 1 ? "" : "s"} for builds and full scoreboards`}
          <span className="sr-only">. {detailBudget.used} opened.</span>
        </p>
      </div>
      <p className="max-w-md text-xs font-semibold leading-5 text-[#718096]">Choose a game to see the final build, player stats, and complete 5v5 scoreboard.</p>
    </div>

    <div aria-label="Match history filters" className="grid gap-3 border-b border-white/[0.08] bg-[#0a1018] p-4 sm:grid-cols-2 sm:p-5 xl:grid-cols-[1fr_1fr_1fr_1fr_auto] xl:items-end">
      <LiveMatchFilterSelect label="Queue" value={filters.queue} onChange={(value) => setFilters({ ...filters, queue: value as ChinaStatsLiveMatchFilters["queue"] })}>
        <option value="ALL">All queues</option>
        <option value="SOLO_DUO">Solo / Duo</option>
        <option value="FLEX">Flex</option>
      </LiveMatchFilterSelect>
      <LiveMatchFilterSelect label="Champion" value={filters.champion} onChange={(value) => setFilters({ ...filters, champion: value })}>
        <option value={CHINA_STATS_ALL_MATCH_FILTER}>All champions</option>
        {championOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </LiveMatchFilterSelect>
      <LiveMatchFilterSelect label="Role" value={filters.role} onChange={(value) => setFilters({ ...filters, role: value })}>
        <option value={CHINA_STATS_ALL_MATCH_FILTER}>All roles</option>
        {roleOptions.map((role) => <option key={role} value={role}>{role}</option>)}
        <option value={CHINA_STATS_UNAVAILABLE_MATCH_FILTER}>Role unavailable</option>
      </LiveMatchFilterSelect>
      <LiveMatchFilterSelect label="Result" value={filters.result} onChange={(value) => setFilters({ ...filters, result: value as ChinaStatsLiveMatchFilters["result"] })}>
        <option value={CHINA_STATS_ALL_MATCH_FILTER}>All results</option>
        <option value="W">Wins</option>
        <option value="L">Losses</option>
        <option value={CHINA_STATS_UNAVAILABLE_MATCH_FILTER}>Result unavailable</option>
      </LiveMatchFilterSelect>
      <button
        type="button"
        onClick={() => setFilters(DEFAULT_CHINA_STATS_MATCH_FILTERS)}
        disabled={!filtersActive}
        className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-white/[0.1] px-4 text-xs font-black text-[#a9b7ca] transition hover:border-[#36d7ff]/35 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
      >
        <FilterX size={15} /> Reset
      </button>
    </div>

    {visibleQueue?.status === "available" && filteredMatches.length > 0 ? <LiveQueueOverview matches={filteredMatches} /> : null}
    {visibleQueue?.status === "loading" ? (
      <div role="status" className="m-5 flex items-center gap-3 rounded-xl border border-cyan-300/15 bg-cyan-300/[0.05] p-4 text-cyan-100">
        <Loader2 size={17} className="animate-spin" />
        <p className="text-sm font-bold">Rank is ready. Loading Solo / Duo and Flex history…</p>
      </div>
    ) : visibleQueue?.status === "unavailable" ? (
      <div role="status" className="m-5 flex flex-col gap-3 rounded-xl border border-amber-300/20 bg-amber-300/[0.06] p-4 text-amber-100 sm:flex-row sm:items-center sm:justify-between">
        <p className="flex items-start gap-2 text-sm font-bold"><AlertTriangle size={17} className="mt-0.5 shrink-0" />{visibleQueue.message}</p>
        <button type="button" onClick={retryLookup} className="inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border border-amber-100/25 px-3 text-xs font-black"><RefreshCw size={14} /> Retry</button>
      </div>
    ) : (
      <div className="divide-y divide-white/[0.06]">
        {filteredMatches.map((match) => <LiveMatchRow key={match.matchHandle} match={match} server={snapshot.target.server} expanded={expandedMatch === match.matchHandle} detail={details[match.matchHandle]} onToggle={() => void toggleDetail(match)} onRetry={() => void retryDetail(match)} />)}
        {visibleQueue?.status === "available" && selectedQueueMatchCount === 0 ? (
          <div role="status" className="p-10 text-center"><Search size={24} className="mx-auto text-[#64748b]" /><p className="mt-3 text-sm font-black text-white">No recent matches in this queue</p><p className="mt-1 text-xs font-semibold text-[#718096]">The queue loaded successfully but returned no ranked history.</p></div>
        ) : null}
        {visibleQueue?.status === "available" && selectedQueueMatchCount > 0 && filteredMatches.length === 0 ? (
          <div role="status" className="p-10 text-center"><FilterX size={24} className="mx-auto text-[#64748b]" /><p className="mt-3 text-sm font-black text-white">No matches match these filters</p><p className="mt-1 text-xs font-semibold text-[#718096]">The loaded history is still available. Reset or change a filter to see it.</p><button type="button" onClick={() => setFilters(DEFAULT_CHINA_STATS_MATCH_FILTERS)} className="mt-4 inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border border-white/[0.12] px-4 text-xs font-black text-white"><FilterX size={14} /> Reset filters</button></div>
        ) : null}
      </div>
    )}
  </section>;
}

function LiveMatchups({
  snapshot,
  details,
  detailBudget,
  loadMatchup,
}: {
  snapshot: LiveSnapshot;
  details: Record<string, DetailState>;
  detailBudget: ChinaStatsDetailBudget;
  loadMatchup: (match: ChinaStatsLiveMatch) => Promise<void>;
}) {
  const [expandedMatchup, setExpandedMatchup] = useState<string | null>(null);
  const matches = (Object.values(snapshot.queues) as QueueState[]).flatMap((state) => (
    state.status === "available" ? state.matches : []
  ));

  return <section className="overflow-hidden rounded-3xl border border-white/[0.08] bg-[#0d131d]">
    <div className="flex flex-col gap-4 border-b border-white/[0.08] p-4 sm:p-5 lg:flex-row lg:items-end lg:justify-between">
      <div>
        <p className="text-[10px] font-black uppercase tracking-[0.13em] text-[#36d7ff]">Role matchups</p>
        <h2 className="mt-1 text-2xl font-black text-white">End-of-game comparisons</h2>
        <p className={`mt-2 text-xs font-bold ${detailBudget.exhausted ? "text-amber-200" : "text-[#64748b]"}`}>
          {detailBudget.exhausted ? "Five games have been opened" : `${detailBudget.remaining} more ${detailBudget.remaining === 1 ? "game" : "games"} can be opened`}
          <span className="sr-only">. {detailBudget.used} opened across Match history and Matchups.</span>
        </p>
      </div>
      <p className="max-w-lg text-xs font-semibold leading-5 text-[#718096]">Compare the player with the opponent who played the same role. These numbers come from the final scoreboard; minute-by-minute play is not available.</p>
    </div>

    {snapshot.historyStatus === "loading" ? <div role="status" className="p-10 text-center"><Loader2 size={24} className="mx-auto animate-spin text-cyan-200" /><p className="mt-3 text-sm font-black text-white">Loading ranked matches</p><p className="mt-1 text-xs font-semibold text-[#718096]">Rank is already visible while Matchups waits for the same bounded history rows.</p></div> : matches.length === 0 ? <div role="status" className="p-10 text-center"><Swords size={24} className="mx-auto text-[#64748b]" /><p className="mt-3 text-sm font-black text-white">No ranked matches available for Matchups</p><p className="mt-1 text-xs font-semibold text-[#718096]">A successfully loaded Solo / Duo or Flex row is required before a final-state comparison can be requested.</p></div> : <div className="divide-y divide-white/[0.06]">
      {matches.map((match) => <LiveMatchupRow
        key={`${match.queue}-${match.matchHandle}`}
        match={match}
        server={snapshot.target.server}
        detail={details[match.matchHandle]}
        detailBudget={detailBudget}
        expanded={expandedMatchup === match.matchHandle}
        onLoad={() => {
          setExpandedMatchup(match.matchHandle);
          void loadMatchup(match);
        }}
        onRetry={() => void loadMatchup(match)}
        onToggle={() => setExpandedMatchup((current) => current === match.matchHandle ? null : match.matchHandle)}
      />)}
    </div>}
  </section>;
}

function LiveMatchupRow({
  match,
  server,
  detail,
  detailBudget,
  expanded,
  onLoad,
  onRetry,
  onToggle,
}: {
  match: ChinaStatsLiveMatch;
  server: ChinaStatsServerKey;
  detail?: DetailState;
  detailBudget: ChinaStatsDetailBudget;
  expanded: boolean;
  onLoad: () => void;
  onRetry: () => void;
  onToggle: () => void;
}) {
  const queueLabel = match.queue === "SOLO_DUO" ? "Solo / Duo" : "Flex";
  const resultLabel = match.result === "W" ? "WIN" : match.result === "L" ? "LOSS" : "N/A";

  if (!detail) {
    return <article className="grid gap-4 p-4 sm:p-5 lg:grid-cols-[minmax(160px,0.55fr)_minmax(240px,1fr)_minmax(240px,0.9fr)_auto] lg:items-center">
      <div className="flex min-w-0 items-center gap-3">
        {match.championId ? <Image src={`/lol/champions/${match.championId}.png`} alt={match.champion} width={42} height={42} className="h-10 w-10 shrink-0 rounded-xl object-cover" /> : <span className="h-10 w-10 shrink-0 rounded-xl bg-white/[0.05]" />}
        <div className="min-w-0">
          <p className="truncate text-sm font-black text-white">{match.champion}</p>
          <p className="mt-1 text-xs font-bold text-[#718096]">{match.role ?? "Role available after opening"}</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2 text-[11px] font-bold text-[#8290a4]"><span className="rounded-lg bg-white/[0.04] px-2.5 py-1.5">{queueLabel}</span><span className={`rounded-lg px-2.5 py-1.5 ${match.result === "W" ? "bg-emerald-300/10 text-emerald-300" : match.result === "L" ? "bg-red-300/10 text-red-300" : "bg-white/[0.04]"}`}>{resultLabel}</span><span className="rounded-lg bg-white/[0.04] px-2.5 py-1.5">{match.titleTime ?? "Time unavailable"}</span></div>
      <div className="rounded-xl border border-dashed border-white/[0.1] bg-black/10 px-3 py-2 text-[11px] font-semibold text-[#718096]">Open the game to compare both players, final builds, and team context.</div>
      <button type="button" onClick={onLoad} disabled={detailBudget.exhausted} className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#1478b8] px-4 text-xs font-black text-white transition hover:bg-[#1596d5] disabled:cursor-not-allowed disabled:bg-white/[0.06] disabled:text-[#64748b]"><Swords size={15} />{detailBudget.exhausted ? "Five games already opened" : "Compare this game"}</button>
    </article>;
  }

  if (detail.status === "loading") {
    return <article role="status" className="flex items-center gap-3 p-5 text-sm font-bold text-[#8eeaff]"><Loader2 size={17} className="animate-spin" />Loading final scoreboard matchup…</article>;
  }

  if (detail.status === "unavailable") {
    return <article role="status" className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between"><p className="flex items-start gap-2 text-sm font-bold text-amber-100"><AlertTriangle size={17} className="mt-0.5 shrink-0" />{detail.message}</p>{detail.retryable ? <button type="button" onClick={onRetry} className="inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border border-amber-100/25 px-3 text-xs font-black text-amber-100"><RefreshCw size={14} /> Retry matchup detail</button> : null}</article>;
  }

  const matchup = deriveChinaStatsLiveMatchup(detail.detail);
  if (matchup.status === "unavailable") {
    const message = matchup.reason === "searched-role-unavailable"
      ? "This final scoreboard does not contain a reliable normalized role for the searched player."
      : "This final scoreboard does not contain exactly one opponent on the searched player's normalized role.";
    return <article role="status" className="p-5"><p className="flex items-start gap-2 text-sm font-black text-white"><AlertTriangle size={17} className="mt-0.5 shrink-0 text-amber-200" />Same-role matchup unavailable</p><p className="mt-2 max-w-2xl text-xs font-semibold leading-5 text-[#718096]">{message} The complete scoreboard remains available in Match history.</p></article>;
  }

  if (!expanded) {
    return <LiveMatchupSummary match={match} server={server} matchup={matchup} onExpand={onToggle} />;
  }

  return <LiveMatchupCard match={match} server={server} detail={detail.detail} matchup={matchup} onCollapse={onToggle} />;
}

function LiveMatchupSummary({
  match,
  server,
  matchup,
  onExpand,
}: {
  match: ChinaStatsLiveMatch;
  server: ChinaStatsServerKey;
  matchup: Extract<ChinaStatsLiveMatchup, { status: "available" }>;
  onExpand: () => void;
}) {
  return <article className="grid gap-4 bg-[#0b1722] p-4 sm:p-5 xl:grid-cols-[minmax(130px,0.45fr)_minmax(460px,1.75fr)_minmax(260px,0.9fr)_auto] xl:items-center">
    <div><p className="text-[10px] font-black uppercase tracking-[0.12em] text-[#36d7ff]">{matchup.role}</p><p className="mt-1 text-xs font-bold text-[#8290a4]">{match.titleTime ?? "Time unavailable"}</p></div>
    <div className="grid gap-3 sm:grid-cols-[1fr_auto_1fr] sm:items-center">
      <MatchupSummaryPlayer player={matchup.searched} server={server} accent="cyan" />
      <span className="hidden text-xs font-black text-[#526176] sm:block">VS</span>
      <MatchupSummaryPlayer player={matchup.opponent} server={server} accent="amber" />
    </div>
    <div className="grid grid-cols-2 gap-2">
      <MatchupTeamMiniMetric label="Team kills" left={matchup.searchedTeam.kills} right={matchup.opponentTeam.kills} />
      <MatchupTeamMiniMetric label="Team gold" left={matchup.searchedTeam.gold} right={matchup.opponentTeam.gold} compact />
    </div>
    <button type="button" onClick={onExpand} aria-label="Show matchup comparison" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[#36d7ff]/25 bg-[#102538] px-4 text-xs font-black text-[#8eeaff] transition hover:border-[#36d7ff]/55 hover:bg-[#14314a]">Compare <ChevronDown size={16} /></button>
  </article>;
}

function MatchupSummaryPlayer({
  player,
  server,
  accent,
}: {
  player: Extract<ChinaStatsLiveMatchup, { status: "available" }>["searched"];
  server: ChinaStatsServerKey;
  accent: "cyan" | "amber";
}) {
  const mirrored = accent === "cyan";
  return <div className={`flex min-w-0 gap-3 rounded-xl border p-3 ${mirrored ? "flex-row-reverse border-cyan-300/15 bg-cyan-300/[0.04] text-right" : "border-amber-300/15 bg-amber-300/[0.035]"}`}>
    {player.championId ? <Image src={`/lol/champions/${player.championId}.png`} alt={player.champion} width={48} height={48} className="h-12 w-12 shrink-0 rounded-xl object-cover" /> : <span className="h-12 w-12 shrink-0 rounded-xl bg-white/[0.05]" />}
    <div className="min-w-0 flex-1">
      <ScoreboardParticipantIdentity riotId={player.riotId} profileRiotId={player.profileRiotId} server={server} />
      <p className="mt-0.5 text-[10px] font-bold text-[#718096]">{player.champion} · {player.kda ?? "K/D/A unavailable"} · {formatMatchupNumber(player.damage)} damage</p>
      <div aria-label="Final items" className={`mt-2 flex flex-wrap gap-1 ${mirrored ? "justify-end" : "justify-start"}`}>{player.items.map((itemId, slotIndex) => <ScoreboardItem key={`${slotIndex}-${itemId ?? "empty"}`} itemId={itemId} slot={slotIndex + 1} size="compact" />)}</div>
    </div>
  </div>;
}

function LiveMatchupCard({
  match,
  server,
  detail,
  matchup,
  onCollapse,
}: {
  match: ChinaStatsLiveMatch;
  server: ChinaStatsServerKey;
  detail: ChinaStatsLiveDetail;
  matchup: Extract<ChinaStatsLiveMatchup, { status: "available" }>;
  onCollapse: () => void;
}) {
  const queueLabel = match.queue === "SOLO_DUO" ? "Solo / Duo" : "Flex";
  const duration = formatChinaStatsDuration(detail.durationSeconds);
  return <article className="p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><p className="text-[10px] font-black uppercase tracking-[0.12em] text-[#36d7ff]">{matchup.role} matchup</p><p className="mt-1 text-xs font-bold text-[#718096]">{queueLabel} · {match.titleTime ?? "Time unavailable"}{duration ? ` · ${duration}` : ""}</p></div>
      <button type="button" onClick={onCollapse} className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-white/[0.1] bg-white/[0.04] px-3 text-[10px] font-black uppercase tracking-[0.1em] text-[#a9b7ca]">Hide comparison <ChevronUp size={14} /></button>
    </div>

    <div className="mt-4 grid gap-3 lg:grid-cols-2">
      <MatchupPlayerPanel label="Searched player" player={matchup.searched} result={matchup.searchedTeam.result} server={server} accent="cyan" />
      <MatchupPlayerPanel label="Same-role opponent" player={matchup.opponent} result={matchup.opponentTeam.result} server={server} accent="amber" />
    </div>

    <div className="mt-4 overflow-hidden rounded-2xl border border-white/[0.08] bg-[#080d14]/75">
      <MatchupExactRow label="K / D / A" left={matchup.searched.kda ?? "—"} right={matchup.opponent.kda ?? "—"} />
      <MatchupExactRow label="Post-game score" left={formatMatchupScore(matchup.searched.score)} right={formatMatchupScore(matchup.opponent.score)} />
      <MatchupComparisonBar label="Kill participation" left={matchup.searched.killParticipation} right={matchup.opponent.killParticipation} percentage />
      <MatchupComparisonBar label="Gold" left={matchup.searched.gold} right={matchup.opponent.gold} />
      <MatchupComparisonBar label="Champion damage" left={matchup.searched.damage} right={matchup.opponent.damage} />
    </div>

    <MatchupTeamContext searched={matchup.searchedTeam} opponent={matchup.opponentTeam} />

    {matchup.supportingCast ? <div className="mt-3 rounded-2xl border border-white/[0.08] bg-[#080d14]/75 p-4">
      <p className="text-[10px] font-black uppercase tracking-[0.11em] text-[#718096]">Key teammates · {matchup.supportingCast.role}</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <MatchupSupportingPlayer label={`Player's ${matchup.supportingCast.role.toLowerCase()}`} player={matchup.supportingCast.allied} server={server} />
        <MatchupSupportingPlayer label={`Opponent's ${matchup.supportingCast.role.toLowerCase()}`} player={matchup.supportingCast.enemy} server={server} />
      </div>
    </div> : null}
  </article>;
}

function MatchupPlayerPanel({
  label,
  player,
  result,
  server,
  accent,
}: {
  label: string;
  player: Extract<ChinaStatsLiveMatchup, { status: "available" }>["searched"];
  result: "Win" | "Loss" | "Unknown";
  server: ChinaStatsServerKey;
  accent: "cyan" | "amber";
}) {
  const mirrored = accent === "cyan";
  const accentStyles = accent === "cyan" ? "border-cyan-300/15 bg-cyan-300/[0.035]" : "border-amber-300/15 bg-amber-300/[0.03]";
  const resultStyles = result === "Win" ? "text-emerald-300" : result === "Loss" ? "text-red-300" : "text-[#8290a4]";
  return <div className={`rounded-2xl border p-4 ${accentStyles}`}>
    <div className={`flex flex-col gap-4 xl:items-center xl:justify-between ${mirrored ? "xl:flex-row-reverse" : "xl:flex-row"}`}>
      <div className={`flex min-w-0 items-center gap-3 ${mirrored ? "flex-row-reverse text-right" : ""}`}>
        {player.championId ? <Image src={`/lol/champions/${player.championId}.png`} alt={player.champion} width={56} height={56} className="h-14 w-14 shrink-0 rounded-xl object-cover" /> : <span className="h-14 w-14 shrink-0 rounded-xl bg-white/[0.05]" />}
        <div className="min-w-0"><p className="text-[9px] font-black uppercase tracking-[0.11em] text-[#718096]">{label}</p><ScoreboardParticipantIdentity riotId={player.riotId} profileRiotId={player.profileRiotId} server={server} /><p className="mt-1 truncate text-[11px] font-bold text-[#718096]">{player.champion}</p></div>
      </div>
      <div className={mirrored ? "xl:text-left" : "xl:text-right"}><span className={`text-xs font-black uppercase ${resultStyles}`}>{result}</span><MatchupStandout player={player} /></div>
    </div>
    <div aria-label="Final items" className={`mt-4 flex flex-wrap gap-1.5 ${mirrored ? "justify-end" : "justify-start"}`}>{player.items.map((itemId, slotIndex) => <ScoreboardItem key={`${slotIndex}-${itemId ?? "empty"}`} itemId={itemId} slot={slotIndex + 1} size="matchup" />)}</div>
  </div>;
}

function MatchupStandout({ player }: { player: Extract<ChinaStatsLiveMatchup, { status: "available" }>["searched"] }) {
  if (!player.wasMvp && !player.wasSvp) return null;
  return <span className={`ml-2 inline-flex rounded-md px-2 py-0.5 text-[10px] font-black ${player.wasMvp ? "bg-amber-300/15 text-amber-200" : "bg-cyan-300/10 text-cyan-200"}`}>{player.wasMvp ? "MVP" : "SVP"}</span>;
}

function MatchupExactRow({ label, left, right }: { label: string; left: string; right: string }) {
  return <div className="grid grid-cols-[1fr_minmax(110px,0.55fr)_1fr] items-center gap-3 border-b border-white/[0.06] px-4 py-3"><span className="text-right text-sm font-black text-white">{left}</span><span className="text-center text-[9px] font-black uppercase tracking-[0.1em] text-[#718096]">{label}</span><span className="text-sm font-black text-white">{right}</span></div>;
}

function MatchupComparisonBar({ label, left, right, percentage = false }: { label: string; left: number | null; right: number | null; percentage?: boolean }) {
  const maximum = percentage ? 100 : Math.max(left ?? 0, right ?? 0, 1);
  const display = (value: number | null) => value === null ? "—" : percentage ? `${value.toFixed(1)}%` : formatMatchupNumber(value);
  const width = (value: number | null) => value === null || value <= 0 ? 0 : Math.min(100, Math.max(3, (value / maximum) * 100));
  return <div className="grid gap-2 border-b border-white/[0.06] px-4 py-3 last:border-b-0 lg:grid-cols-[1fr_minmax(125px,0.34fr)_1fr] lg:items-center">
    <div className="grid grid-cols-[auto_1fr] items-center gap-3"><span className="min-w-12 text-right text-xs font-black text-white">{display(left)}</span><span className="h-2 overflow-hidden rounded-full bg-white/[0.06]"><span className="ml-auto block h-full rounded-full bg-gradient-to-l from-[#1596d5] to-[#44dcff]" style={{ width: `${width(left)}%` }} /></span></div>
    <span className="text-center text-[9px] font-black uppercase tracking-[0.1em] text-[#718096]">{label}</span>
    <div className="grid grid-cols-[1fr_auto] items-center gap-3"><span className="h-2 overflow-hidden rounded-full bg-white/[0.06]"><span className="block h-full rounded-full bg-gradient-to-r from-[#c6a744] to-[#f1d46a]" style={{ width: `${width(right)}%` }} /></span><span className="min-w-12 text-xs font-black text-white">{display(right)}</span></div>
  </div>;
}

function MatchupTeamContext({
  searched,
  opponent,
}: {
  searched: Extract<ChinaStatsLiveMatchup, { status: "available" }>["searchedTeam"];
  opponent: Extract<ChinaStatsLiveMatchup, { status: "available" }>["opponentTeam"];
}) {
  const pairs = [
    ["Kills", searched.kills, opponent.kills],
    ["Gold", searched.gold, opponent.gold],
    ["Towers", searched.turrets, opponent.turrets],
    ["Dragons", searched.dragons, opponent.dragons],
    ["Barons", searched.barons, opponent.barons],
  ] as const;
  return <div className="mt-3 overflow-hidden rounded-2xl border border-white/[0.08] bg-[#080d14]/75">
    <p className="border-b border-white/[0.06] px-4 py-3 text-center text-[10px] font-black uppercase tracking-[0.11em] text-[#36d7ff]">Team context</p>
    {pairs.map(([label, left, right]) => <MatchupComparisonBar key={label} label={label} left={left} right={right} />)}
  </div>;
}

function MatchupTeamMiniMetric({ label, left, right, compact = false }: { label: string; left: number | null; right: number | null; compact?: boolean }) {
  const hasValues = left !== null && right !== null;
  const total = (left ?? 0) + (right ?? 0);
  const leftWidth = hasValues && total > 0 ? ((left ?? 0) / total) * 100 : 50;
  const display = (value: number | null) => value === null ? "—" : compact ? formatMatchupNumber(value) : String(value);
  return <div className="rounded-xl border border-white/[0.06] bg-white/[0.025] px-3 py-2"><p className="text-center text-[8px] font-black uppercase tracking-[0.08em] text-[#526176]">{label}</p><p className="mt-1 text-center text-xs font-black"><span className="text-[#8eeaff]">{display(left)}</span><span className="px-1.5 text-[#526176]">·</span><span className="text-[#f1d46a]">{display(right)}</span></p>{hasValues ? <div className="mt-2 flex h-1.5 overflow-hidden rounded-full bg-white/[0.04]"><span className="bg-[#2bbfe8]" style={{ width: `${leftWidth}%` }} /><span className="flex-1 bg-[#d0b247]" /></div> : <div className="mt-2 h-1.5 rounded-full bg-white/[0.04]" />}</div>;
}

function MatchupSupportingPlayer({ label, player, server }: { label: string; player: ChinaStatsLiveDetail["teams"][number]["players"][number]; server: ChinaStatsServerKey }) {
  return <div className="flex min-w-0 items-center gap-3 rounded-xl bg-white/[0.03] p-3">
    {player.championId ? <Image src={`/lol/champions/${player.championId}.png`} alt={player.champion} width={34} height={34} className="h-9 w-9 shrink-0 rounded-lg object-cover" /> : <span className="h-9 w-9 shrink-0 rounded-lg bg-white/[0.05]" />}
    <div className="min-w-0"><p className="text-[9px] font-black uppercase tracking-[0.1em] text-[#526176]">{label}</p><ScoreboardParticipantIdentity riotId={player.riotId} profileRiotId={player.profileRiotId} server={server} /><p className="mt-0.5 truncate text-[10px] font-bold text-[#718096]">{player.champion} · {player.kda ?? "K/D/A unavailable"}</p></div>
  </div>;
}

function formatMatchupScore(value: number | null) {
  return value === null ? "—" : value.toLocaleString("en-GB", { maximumFractionDigits: 2 });
}

function formatMatchupNumber(value: number | null) {
  if (value === null) return "—";
  return new Intl.NumberFormat("en-GB", { notation: value >= 10_000 ? "compact" : "standard", maximumFractionDigits: 1 }).format(value);
}

function LiveMatchFilterSelect({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: React.ReactNode;
}) {
  return <label className="block text-[10px] font-black uppercase tracking-[0.11em] text-[#718096]">{label}<select aria-label={`${label} filter`} value={value} onChange={(event) => onChange(event.target.value)} className="mt-1.5 block min-h-10 w-full rounded-xl border border-white/[0.1] bg-[#101925] px-3 text-xs font-black normal-case tracking-normal text-white outline-none transition focus:border-[#36d7ff]/55">{children}</select></label>;
}

function QueueFormPill({ result }: { result: "W" | "L" | null }) {
  const styles = result === "W"
    ? "bg-emerald-400/15 text-emerald-300"
    : result === "L"
      ? "bg-red-400/15 text-red-300"
      : "bg-white/[0.06] text-[#718096]";
  return <span className={`flex h-7 w-7 items-center justify-center rounded-md text-xs font-black ${styles}`}>{result ?? "—"}</span>;
}

function LiveMatchRow({
  match,
  server,
  expanded,
  detail,
  onToggle,
  onRetry,
}: {
  match: ChinaStatsLiveMatch;
  server: ChinaStatsServerKey;
  expanded: boolean;
  detail?: DetailState;
  onToggle: () => void;
  onRetry: () => void;
}) {
  const queueLabel = match.queue === "SOLO_DUO" ? "Solo / Duo" : "Flex";
  const resultLabel = match.result === "W" ? "WIN" : match.result === "L" ? "LOSS" : "N/A";
  const resultStyles = match.result === "W"
    ? "border-emerald-300/25 bg-emerald-300/10 text-emerald-300"
    : match.result === "L"
      ? "border-red-300/25 bg-red-300/10 text-red-300"
      : "border-white/[0.1] bg-white/[0.04] text-[#a9b7ca]";
  const loadedDetail = detail?.status === "available" ? detail.detail : null;
  const searchedPlayer = loadedDetail?.teams.flatMap((team) => team.players).find((player) => player.searchedPlayer) ?? null;
  const duration = loadedDetail ? formatChinaStatsDuration(loadedDetail.durationSeconds) : null;
  const standout = searchedPlayer?.wasMvp || match.wasMvp
    ? "MVP"
    : searchedPlayer?.wasSvp || match.wasSvp
      ? "SVP"
      : null;

  return <article>
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={expanded}
      className={`grid w-full gap-3 px-4 py-3.5 text-left transition hover:bg-white/[0.025] sm:px-5 lg:grid-cols-[minmax(190px,0.72fr)_minmax(210px,0.82fr)_minmax(380px,1.7fr)_24px] lg:items-center ${expanded ? "bg-white/[0.02]" : ""}`}
    >
      <span className="flex flex-wrap items-center gap-2 lg:block">
        <span className={`inline-flex w-fit min-w-14 items-center justify-center rounded-lg border px-2 py-1.5 text-[11px] font-black ${resultStyles}`}>{resultLabel}</span>
        <span className="flex items-center gap-2 text-xs font-bold text-[#8290a4] lg:mt-2"><Clock3 size={14} />{match.titleTime ?? "Time unavailable"}</span>
        <span className="text-[10px] font-bold text-[#64748b] lg:mt-1 lg:block">{queueLabel} · {match.role ?? "Role unavailable"}</span>
      </span>
      <span className="flex min-w-0 items-center gap-3">
        {match.championId ? <Image src={`/lol/champions/${match.championId}.png`} alt={match.champion} width={52} height={52} className="h-[52px] w-[52px] shrink-0 rounded-xl object-cover ring-1 ring-white/[0.1]" /> : <span className="h-[52px] w-[52px] shrink-0 rounded-xl bg-white/[0.05]" />}
        <span className="min-w-0">
          <span className="block truncate text-base font-black text-white">{match.champion}</span>
          <span className="mt-1 flex flex-wrap items-center gap-1.5">
            {standout ? <span className={`inline-flex rounded-md px-2 py-0.5 text-[10px] font-black ${standout === "MVP" ? "bg-amber-300/15 text-amber-200" : "bg-cyan-300/10 text-cyan-200"}`}>{standout}</span> : null}
            {searchedPlayer?.score !== null && searchedPlayer?.score !== undefined ? <span className="inline-flex rounded-md bg-white/[0.06] px-2 py-0.5 text-[10px] font-black text-[#a9b7ca]">Score {searchedPlayer.score.toLocaleString("en-GB", { maximumFractionDigits: 2 })}</span> : null}
            {duration ? <span className="text-[10px] font-bold text-[#718096]">{duration}</span> : null}
          </span>
        </span>
      </span>
      {searchedPlayer ? <span className="grid gap-2">
        <span className="grid grid-cols-3 gap-2">
          <LiveMatchRowMetric label="K / D / A" value={searchedPlayer.kda ?? "—"} />
          <LiveMatchRowMetric label="Damage" value={formatMatchupNumber(searchedPlayer.damage)} />
          <LiveMatchRowMetric label="Gold" value={formatMatchupNumber(searchedPlayer.gold)} />
        </span>
        <span className="flex min-w-0 flex-wrap items-center gap-1.5" aria-label="Final build">
          {searchedPlayer.items.map((itemId, slotIndex) => <ScoreboardItem key={`${slotIndex}-${itemId ?? "empty"}`} itemId={itemId} slot={slotIndex + 1} size="row" />)}
        </span>
      </span> : <span className="flex min-h-[58px] items-center justify-between gap-3 rounded-xl border border-dashed border-white/[0.1] bg-black/10 px-4 py-3">
        <span><span className="block text-xs font-black text-[#c6d0df]">View game details</span><span className="mt-1 block text-[11px] font-semibold text-[#64748b]">Final build, K/D/A, damage, gold, and full scoreboard</span></span>
        <Swords size={17} className="shrink-0 text-[#36d7ff]" />
      </span>}
      <span className="justify-self-end text-[#718096]">{expanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}</span>
    </button>
    {expanded ? <div className="border-t border-white/[0.06] bg-[#080d14] p-4 sm:p-5">
      {!detail || detail.status === "loading" ? <p role="status" className="flex items-center gap-2 text-sm font-bold text-[#8eeaff]"><Loader2 size={17} className="animate-spin" />Loading match details…</p> : detail.status === "unavailable" ? <div role="status" className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><p className="flex items-center gap-2 text-sm font-bold text-amber-100"><AlertTriangle size={17} />{detail.message}</p>{detail.retryable ? <button type="button" onClick={onRetry} className="inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border border-amber-100/25 px-3 text-xs font-black text-amber-100"><RefreshCw size={14} /> Retry match details</button> : null}</div> : <LiveScoreboard detail={detail.detail} server={server} />}
    </div> : null}
  </article>;
}

function LiveMatchRowMetric({ label, value }: { label: string; value: string }) {
  return <span aria-label={`${label}: ${value}`} className="min-w-0 rounded-lg bg-black/20 px-2.5 py-2"><span className="block text-[8px] font-black uppercase tracking-[0.08em] text-[#526176]">{label}</span><span className="mt-0.5 block truncate text-xs font-black text-white">{value}</span></span>;
}

function LiveScoreboard({
  detail,
  server,
}: {
  detail: ChinaStatsLiveDetail;
  server: ChinaStatsServerKey;
}) {
  const duration = formatChinaStatsDuration(detail.durationSeconds);
  return <div>
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <p className="flex items-center gap-2 text-xs font-black uppercase tracking-[0.11em] text-[#8eeaff]"><Swords size={16} />{detail.gameType.replaceAll("_", " ")}{detail.gameMode ? ` / ${detail.gameMode}` : ""}</p>
      <p className="text-[11px] font-bold text-[#64748b]">Full match scoreboard{duration ? ` · ${duration}` : ""}</p>
    </div>
    <div className="grid gap-4 2xl:grid-cols-2">
      {detail.teams.map((team, index) => <div key={team.id} className="overflow-hidden rounded-2xl border border-white/[0.08]">
        <div className={`flex items-center justify-between px-4 py-3 text-xs font-black uppercase tracking-[0.1em] ${team.result === "Win" ? "bg-emerald-400/10 text-emerald-200" : team.result === "Loss" ? "bg-red-400/[0.07] text-red-200" : "bg-white/[0.04] text-[#a9b7ca]"}`}><span>Team {index + 1}</span><span>{team.result}</span></div>
        <div className="divide-y divide-white/[0.05]">
          {team.players.map((player, playerIndex) => <div key={`${team.id}-${playerIndex}`} className={`grid grid-cols-[36px_minmax(0,1fr)] items-center gap-x-2 gap-y-2 px-3 py-2.5 text-xs sm:grid-cols-[36px_minmax(110px,1fr)_72px_62px_68px_minmax(154px,auto)] ${player.searchedPlayer ? "bg-[#36d7ff]/[0.07]" : ""}`}>
            {player.championId ? <Image src={`/lol/champions/${player.championId}.png`} alt={player.champion} width={32} height={32} className="h-8 w-8 rounded-lg object-cover" /> : <span className="h-8 w-8 rounded-lg bg-white/[0.05]" />}
            <span className="min-w-0">
              <ScoreboardParticipantIdentity riotId={player.riotId} profileRiotId={player.profileRiotId} server={server} />
              <span className="mt-0.5 block truncate text-[10px] font-bold text-[#68778c]">{player.champion} / {player.role}</span>
              {player.wasMvp || player.wasSvp || player.score !== null ? <span className="mt-1 flex flex-wrap gap-1">
                {player.wasMvp ? <span className="rounded-md bg-amber-300/15 px-1.5 py-0.5 text-[9px] font-black text-amber-200">MVP</span> : null}
                {player.wasSvp ? <span className="rounded-md bg-cyan-300/10 px-1.5 py-0.5 text-[9px] font-black text-cyan-200">SVP</span> : null}
                {player.score !== null ? <span title="Numeric post-game score" className="rounded-md bg-white/[0.05] px-1.5 py-0.5 text-[9px] font-black text-[#8290a4]">Score {player.score.toLocaleString("en-GB", { maximumFractionDigits: 2 })}</span> : null}
              </span> : null}
            </span>
            <span className="col-start-2 grid grid-cols-3 gap-2 sm:contents">
              <ScoreboardMetric label="K / D / A" value={player.kda ?? "—"} />
              <ScoreboardMetric label="Gold" value={formatMatchupNumber(player.gold)} />
              <ScoreboardMetric label="Damage" value={formatMatchupNumber(player.damage)} />
            </span>
            <span aria-label="Final items" className="col-start-2 flex min-w-0 gap-1 sm:col-auto">
              {player.items.map((itemId, slotIndex) => <ScoreboardItem key={`${slotIndex}-${itemId ?? "empty"}`} itemId={itemId} slot={slotIndex + 1} />)}
            </span>
          </div>)}
        </div>
      </div>)}
    </div>
  </div>;
}

function ScoreboardMetric({ label, value }: { label: string; value: string }) {
  return <span aria-label={`${label}: ${value}`} className="min-w-0"><span className="block text-[8px] font-black uppercase tracking-[0.08em] text-[#526176]">{label}</span><span className="mt-0.5 block truncate text-[11px] font-black text-[#cbd5e1]">{value}</span></span>;
}

function ScoreboardItem({ itemId, slot, size = "scoreboard" }: { itemId: string | null; slot: number; size?: "scoreboard" | "row" | "compact" | "matchup" }) {
  const [failed, setFailed] = useState(false);
  const pixels = size === "matchup" ? 38 : size === "row" ? 30 : size === "compact" ? 26 : 22;
  const sizeStyles = size === "matchup"
    ? "h-[38px] w-[38px] rounded-lg"
    : size === "row"
      ? "h-[30px] w-[30px] rounded-lg"
      : size === "compact"
        ? "h-[26px] w-[26px] rounded-md"
        : "h-[22px] w-[22px] rounded-md";
  if (!itemId) return <span aria-label={`Empty final item slot ${slot}`} className={`${sizeStyles} shrink-0 border border-white/[0.07] bg-white/[0.025]`} />;
  if (failed) return <span aria-label={`Item ${itemId} image unavailable`} title={`Item ${itemId} image unavailable`} className={`flex ${sizeStyles} shrink-0 items-center justify-center border border-amber-200/15 bg-amber-200/[0.04] text-[9px] font-black text-amber-100/70`}>?</span>;
  return <Image src={`/lol/items/${itemId}.png`} alt={`Final item ${itemId}`} title={`Item ${itemId}`} width={pixels} height={pixels} onError={() => setFailed(true)} className={`${sizeStyles} shrink-0 object-cover ring-1 ring-white/[0.07]`} />;
}

function formatChinaStatsDuration(value: number | null) {
  if (value === null || value < 0) return null;
  const minutes = Math.floor(value / 60);
  const seconds = value % 60;
  return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
}

function ScoreboardParticipantIdentity({
  riotId,
  profileRiotId,
  server,
}: {
  riotId: string;
  profileRiotId: string | null;
  server: ChinaStatsServerKey;
}) {
  const href = chinaStatsParticipantProfileHref(profileRiotId, server);
  if (!href) return <span className="block truncate font-black text-white">{riotId}</span>;
  return <Link href={href} prefetch={false} className="block truncate font-black text-white underline decoration-[#36d7ff]/45 underline-offset-2 transition hover:text-[#8eeaff]">{profileRiotId}</Link>;
}

function chinaDateTime(value: string) {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Shanghai", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(value));
}
