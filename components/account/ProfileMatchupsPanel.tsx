"use client";

import { ArrowUpRight, Users } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { matchupExplorerHref } from "@/lib/matchup-links";
import { PROFILE_MATCHUP_MIN_GAMES, type ProfileHighlights, type ProfileMatchupRow, type ProfileMatchups, type ProfileOverallRow } from "@/lib/matchup-types";

type HighlightLinkProps = {
  profileId: string;
  relationship: "with" | "against";
  row: ProfileOverallRow | ProfileMatchupRow;
  label: string;
  nickname?: string;
};

function HighlightLink({ profileId, relationship, row, label, nickname }: HighlightLinkProps) {
  const roles = "roleA" in row ? { roleA: row.roleA, roleB: row.roleB } : undefined;
  const combo = roles ? `${roles.roleA} ${relationship === "with" ? "+" : "vs"} ${roles.roleB}` : null;
  return (
    <Link
      prefetch={false}
      href={matchupExplorerHref({ a: profileId, b: row.player.id, relationship, period: "season", ...roles })}
      className="group flex items-center justify-between gap-3 border-t border-white/[0.07] py-3 text-sm hover:bg-white/[0.025] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#36D7FF]"
    >
      <span className="min-w-0">
        <span className="block text-xs font-semibold text-[#aeb5da]">
          {nickname && <span className="font-bold text-[#c9c2ff]">{nickname} · </span>}{label}
        </span>
        <span className="mt-1 block break-words text-base font-black text-white group-hover:text-[#c9c2ff]">{row.player.name}</span>
        {combo && <span className="block text-xs font-semibold text-[#aeb5da]">{combo}</span>}
      </span>
      <span className="shrink-0 text-right tabular-nums">
        <span className="block text-base font-black text-white">{row.winRate == null ? "—" : `${row.winRate.toFixed(1)}%`}<span className="sr-only"> win rate</span></span>
        <span className="block text-xs font-semibold text-[#aeb5da]">{row.wins}W–{row.losses}L · {row.games} games</span>
      </span>
    </Link>
  );
}

type GroupProps = Pick<HighlightLinkProps, "profileId" | "relationship"> & {
  highlights: ProfileHighlights<ProfileOverallRow | ProfileMatchupRow>;
  byRole: boolean;
};

function MatchupGroup({ profileId, relationship, highlights, byRole }: GroupProps) {
  const teammates = relationship === "with";
  const shared = { profileId, relationship };
  return (
    <div className="min-w-0 px-4 py-4 sm:px-6">
      <h4 className="mb-2 text-sm font-black text-white">
        {teammates ? "With teammates" : byRole ? "Against same-role opponents" : "Against opponents"}
      </h4>
      {highlights.kind === "empty" && <p className="py-3 text-xs text-[#aeb5da]">No {byRole ? "role combinations" : "player pairs"} with {PROFILE_MATCHUP_MIN_GAMES}+ games.</p>}
      {highlights.kind === "single" && <HighlightLink {...shared} row={highlights.record} label="Only qualifying record" />}
      {highlights.kind === "tied" && <HighlightLink {...shared} row={highlights.record} label="All qualifying records tied · One shown" />}
      {highlights.kind === "ranked" && (
        <>
          <HighlightLink {...shared} row={highlights.best} nickname={teammates ? "Biggest Homie" : undefined}
            label={teammates ? "Highest win rate together" : "Highest win rate against"} />
          <HighlightLink {...shared} row={highlights.worst} nickname={teammates ? undefined : "Biggest Nemesis"}
            label={teammates ? "Lowest win rate together" : "Lowest win rate against"} />
        </>
      )}
    </div>
  );
}

export function ProfileMatchupsPanel({ profileId, accessToken }: { profileId: string; accessToken: string | null }) {
  const [byRole, setByRole] = useState(false);
  const [result, setResult] = useState<ProfileMatchups | "error" | null>(null);
  const [attempt, setAttempt] = useState(0);
  const container = useRef<HTMLElement>(null);

  useEffect(() => {
    const element = container.current;
    if (!element || !accessToken) return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`/api/hub/player-matchups?profileId=${encodeURIComponent(profileId)}`, {
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: controller.signal,
          cache: "no-store",
        });
        if (!response.ok) throw new Error("Could not load matchups");
        const data: ProfileMatchups = await response.json();
        if (!controller.signal.aborted) setResult(data);
      } catch {
        if (!controller.signal.aborted) setResult("error");
      }
    }
    const observer = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        observer?.disconnect();
        void load();
      }
    }, { rootMargin: "320px" });
    if (observer) observer.observe(element);
    else void load();
    return () => {
      observer?.disconnect();
      controller.abort();
    };
  }, [profileId, accessToken, attempt]);

  return (
    <section ref={container} aria-label="Synergies and matchups" className="overflow-hidden rounded-[1.7rem] border border-white/[0.08] bg-[#191a1f] shadow-[0_18px_54px_rgba(0,0,0,0.34)]">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.08] px-4 py-5 sm:px-6">
        <div className="flex items-center gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-[#8b7cff]/14 text-[#c9c2ff]"><Users size={22} aria-hidden="true" /></span>
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.16em] text-[#8f97b5]">Active ranked-inhouse season</p>
            <h3 className="text-xl font-black text-white">Synergies &amp; matchups</h3>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div role="group" aria-label="Matchup scope" className="inline-flex rounded-lg bg-black/20 p-1 ring-1 ring-white/[0.08]">
            {(["Overall", "By role"] as const).map(label => {
              const selected = (label === "By role") === byRole;
              return (
                <button key={label} type="button" aria-pressed={selected} onClick={() => setByRole(label === "By role")}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-bold focus-visible:outline-2 focus-visible:outline-[#36D7FF] ${selected ? "bg-[#8b7cff]/20 text-[#c9c2ff]" : "text-[#aeb5da] hover:text-white"}`}>
                  {label}
                </button>
              );
            })}
          </div>
          <Link href={matchupExplorerHref({ a: profileId })} prefetch={false} className="inline-flex items-center gap-1 py-2 text-sm font-bold text-[#aeb5da] hover:text-white focus-visible:outline-2 focus-visible:outline-[#36D7FF]">
            Matchup Explorer <ArrowUpRight size={16} aria-hidden="true" />
          </Link>
        </div>
      </header>
      {result === "error" ? (
        <div className="flex flex-wrap items-center gap-3 px-4 py-5 text-sm text-[#aeb5da] sm:px-6">
          <span role="status">Matchup stats could not be loaded.</span>
          <button type="button" className="font-bold underline underline-offset-2" onClick={() => { setResult(null); setAttempt(i => i + 1); }}>Try again</button>
        </div>
      ) : result ? (
        <>
          <p className="border-b border-white/[0.08] px-4 py-2.5 text-xs font-semibold text-[#aeb5da] sm:px-6">
            This player’s win rate · {PROFILE_MATCHUP_MIN_GAMES}+ games per {byRole ? "5v5 role combination" : "player pair"}
          </p>
          <div className="grid divide-y divide-white/[0.08] md:grid-cols-2 md:divide-x md:divide-y-0">
            <MatchupGroup profileId={profileId} relationship="with" byRole={byRole} highlights={byRole ? result.synergies : result.overallTeammates} />
            <MatchupGroup profileId={profileId} relationship="against" byRole={byRole} highlights={byRole ? result.opponents : result.overallOpponents} />
          </div>
        </>
      ) : (
        <p role="status" className="px-4 py-5 text-sm font-semibold text-[#aeb5da] sm:px-6">Loading matchup stats…</p>
      )}
    </section>
  );
}
