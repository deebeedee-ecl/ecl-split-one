"use client";

import Link from "next/link";
import type { LiveMatchData } from "@/lib/inhouse-match-dto";
import { useMemo, useState } from "react";
import { InhouseMatchReport } from "./InhouseMatchViews";

export function InhouseMatchHistoryClient({ liveMatches }: { liveMatches: LiveMatchData[] }) {
  const recentMatches = liveMatches.slice(0, 5);
  const [selectedId, setSelectedId] = useState(recentMatches[0]?.routeId ?? "");
  const selected = useMemo(
    () => recentMatches.find((match) => match.routeId === selectedId) ?? recentMatches[0],
    [selectedId, recentMatches],
  );

  if (!selected) {
    return (
      <section className="rounded-[1.4rem] border border-white/[0.08] bg-[#101420] px-6 py-16 text-center shadow-[0_24px_90px_rgba(0,0,0,0.34)]">
        <p className="text-xs font-black uppercase tracking-[0.16em] text-[#48f0df]">
          Ranked Inhouses
        </p>
        <h2 className="mt-3 text-2xl font-black uppercase text-white">
          No ranked inhouse matches yet
        </h2>
        <p className="mx-auto mt-3 max-w-xl text-sm font-semibold leading-6 text-[#8f97c5]">
          Completed ranked inhouses will appear here after their results are accepted.
        </p>
      </section>
    );
  }

  return (
    <div className="grid gap-7 2xl:grid-cols-[20rem_minmax(0,1fr)]">
      <aside className="rounded-[1.7rem] border border-white/[0.07] bg-[#101420] p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-black text-white">Match History</h2>
          <Link
            href="/hub/inhouses/archive"
            className="rounded-full border border-white/[0.10] px-3 py-1 text-[0.65rem] font-black uppercase tracking-[0.12em] text-[#48f0df] transition hover:border-[#48f0df]/70 hover:bg-[#48f0df]/10"
          >
            Recent archive
          </Link>
        </div>
        <div className="mt-5 space-y-3">
          {recentMatches.map((match, index) => {
            const isRedCard = index % 2 === 0;
            const isSelected = selected.id === match.id;

            return (
              <button
                key={match.routeId}
                type="button"
                onClick={() => setSelectedId(match.routeId)}
                className="w-full rounded-2xl border p-4 text-left transition hover:brightness-110"
                style={{
                  background: isRedCard
                    ? "linear-gradient(135deg, #8f1627 0%, #5c0b16 48%, #2a0409 100%)"
                    : "linear-gradient(135deg, #050609 0%, #101116 100%)",
                  borderColor: isSelected
                    ? isRedCard
                      ? "rgba(255, 112, 128, 0.92)"
                      : "rgba(255, 255, 255, 0.72)"
                    : isRedCard
                      ? "rgba(255, 35, 56, 0.48)"
                      : "rgba(255, 255, 255, 0.08)",
                  boxShadow: isSelected && isRedCard
                    ? "0 0 34px rgba(255, 35, 56, 0.18)"
                    : undefined,
                }}
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-black uppercase tracking-[0.14em] text-[#8f97c5]">
                    {match.id}
                  </span>
                  <span className="text-xs font-bold text-[#48f0df]">{match.date}</span>
                </div>
                <p className="mt-3 text-sm font-black leading-5 text-white">
                  {match.blue} vs {match.red}
                </p>
                <p className="mt-3 text-lg font-black text-white">{match.score}</p>
              </button>
            );
          })}
        </div>
      </aside>

      <InhouseMatchReport match={selected} />
    </div>
  );
}
