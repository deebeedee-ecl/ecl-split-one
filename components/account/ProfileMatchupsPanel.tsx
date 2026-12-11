"use client";

import { ArrowUpRight, Users } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { matchupExplorerHref } from "@/lib/matchup-links";
import type { ProfileMatchupRow, ProfileMatchups, ProfileOverallRow } from "@/lib/matchup-types";

type ListProps = {
  profileId: string;
  relationship: "with" | "against";
  rows: (ProfileMatchupRow | ProfileOverallRow)[];
  byRole: boolean;
};

function MatchupList({ profileId, relationship, rows, byRole }: ListProps) {
  const teammates = relationship === "with";
  const title = teammates ? (byRole ? "Role synergies" : "Teammates") : (byRole ? "Same-role opponents" : "Opponents");
  return (
    <div className="min-w-0 px-4 py-4 sm:px-6">
      <h4 className="text-sm font-black text-white">{title}</h4>
      {rows.length > 0 ? (
        <table className="mt-3 w-full table-fixed text-left text-xs">
          <caption className="sr-only">{title}, most games first</caption>
          <thead>
            <tr className="text-[10px] font-black uppercase tracking-[0.08em] text-[#8f97b5]">
              <th scope="col" className="w-[43%] pb-1">Player</th>
              <th scope="col" className="pb-1 text-right">Games</th>
              <th scope="col" className="pb-1 text-right">W / L</th>
              <th scope="col" className="pb-1 text-right">Win rate</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, 3).map(row => {
              const roles = "roleA" in row ? { roleA: row.roleA, roleB: row.roleB } : undefined;
              const combo = roles ? `${roles.roleA} ${teammates ? "+" : "vs"} ${roles.roleB}` : null;
              return (
                <tr key={`${row.player.id}:${combo ?? "overall"}`} className="group relative border-t border-white/[0.07] hover:bg-white/[0.035] focus-within:bg-white/[0.035]">
                  <th scope="row" className="py-2 pr-1">
                    <Link
                      prefetch={false}
                      href={matchupExplorerHref({ a: profileId, b: row.player.id, relationship, ...roles })}
                      aria-label={`Explore ${relationship} ${row.player.name}, ${combo ?? "all roles"}`}
                      className="block text-sm font-bold text-white after:absolute after:inset-0 group-hover:text-[#c9c2ff] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#36D7FF]"
                    >
                      <span className="block break-words">{row.player.name}</span>
                      {combo && <span className="block text-[10px] font-bold text-[#aeb5da]">{combo}</span>}
                    </Link>
                  </th>
                  <td className="text-right font-semibold tabular-nums text-[#aeb5da]">{row.games}</td>
                  <td className="text-right font-semibold tabular-nums text-[#aeb5da]">{row.wins}–{row.losses}</td>
                  <td className="text-right font-black tabular-nums text-white">{row.winRate == null ? "—" : `${row.winRate.toFixed(1)}%`}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <p className="mt-3 text-xs font-semibold text-[#aeb5da]">
          {byRole ? "No qualifying 5v5 role matchups this season." : "No shared games recorded this season."}
        </p>
      )}
    </div>
  );
}

export function ProfileMatchupsPanel({ profileId, accessToken }: { profileId: string; accessToken: string | null }) {
  const [byRole, setByRole] = useState(true);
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
            {(["By role", "Overall"] as const).map(label => {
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
        <div className="grid divide-y divide-white/[0.08] md:grid-cols-2 md:divide-x md:divide-y-0">
          <MatchupList profileId={profileId} relationship="with" byRole={byRole} rows={byRole ? result.synergies : result.overallTeammates} />
          <MatchupList profileId={profileId} relationship="against" byRole={byRole} rows={byRole ? result.opponents : result.overallOpponents} />
        </div>
      ) : (
        <p role="status" className="px-4 py-5 text-sm font-semibold text-[#aeb5da] sm:px-6">Loading matchup stats…</p>
      )}
    </section>
  );
}
