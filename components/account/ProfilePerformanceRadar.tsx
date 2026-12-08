"use client";

import { Trophy } from "lucide-react";
import {
  PolarAngleAxis,
  PolarGrid,
  Radar,
  RadarChart,
  ResponsiveContainer,
} from "recharts";

export default function ProfilePerformanceRadar({
  data,
  loading,
}: {
  data: Array<{ label: string; value: number }>;
  loading: boolean;
}) {
  const chartData = data.length
    ? data
    : ["Mechanics", "Damage", "Teamplay", "Economy", "Consistency"].map((label) => ({
        label,
        value: 0,
      }));

  return (
    <section className="rounded-[1.7rem] border border-white/[0.08] bg-[#191a1f] p-6 shadow-[0_18px_54px_rgba(0,0,0,0.34)]">
      <div className="flex items-center gap-3">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#8b7cff]/14 text-[#c9c2ff]">
          <Trophy size={27} />
        </span>
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.16em] text-[#6b7280]">
            Inhouse Only
          </p>
          <h3 className="text-xl font-black text-white">Performance Radar</h3>
        </div>
      </div>
      <div className="mt-3 h-56 w-full" aria-label="Inhouse performance ratings">
        <ResponsiveContainer
          width="100%"
          height="100%"
          minWidth={1}
          minHeight={224}
          initialDimension={{ width: 320, height: 224 }}
        >
          <RadarChart data={chartData} outerRadius="62%">
            <PolarGrid stroke="rgba(174,181,218,0.18)" />
            <PolarAngleAxis
              dataKey="label"
              tick={{ fill: "#aeb5da", fontSize: 10, fontWeight: 800 }}
            />
            <Radar
              dataKey="value"
              stroke="#ff4058"
              fill="#ff1728"
              fillOpacity={0.28}
              strokeWidth={2}
              isAnimationActive={!loading}
            />
          </RadarChart>
        </ResponsiveContainer>
      </div>
      <p className="text-xs font-semibold leading-5 text-[#6b7280]">
        {loading
          ? "Loading recorded inhouse performance..."
          : "Calculated from KDA, damage, participation, gold, and game-to-game consistency."}
      </p>
    </section>
  );
}
