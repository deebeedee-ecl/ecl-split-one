import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, ShieldCheck } from "lucide-react";
import BroadcastType from "./BroadcastType";
import { splitTwoEvent } from "@/lib/event-lifecycle";

export const metadata: Metadata = {
  title: "ECL SPLIT II | Expat China League",
  description: "BallBreakers are ECL Split II champions after defeating Zero 3–1 in the best-of-five final. Review the bracket, results and player stats in the ECL Hub.",
  robots: { index: false, follow: false },
};

export default function SplitTwoPage() {
  return (
    <main className="min-h-[calc(100vh-64px)] bg-[#0b0c0f] text-[#eef1f8]">
      <section className="bg-[#0035f8] px-6 py-12 sm:py-16" aria-labelledby="split-ii-title">
        <div className="mx-auto max-w-5xl">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-white/80">Expat China League / 2026</p>
          <h1 id="split-ii-title" className="mt-8 max-w-3xl"><BroadcastType text="ECL SPLIT II" className="block h-auto w-full" /></h1>
          <p className="mt-8 text-sm font-black italic tracking-wide">AGAINST ALL ODDS</p>
        </div>
      </section>
      <section className="mx-auto max-w-5xl px-6 py-12 sm:py-16" aria-labelledby="split-ii-champions-title">
        <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#dfbd73]">Tournament complete / 3,000 RMB first prize</p>
        <h2 id="split-ii-champions-title" className="mt-5 max-w-2xl text-4xl uppercase leading-tight sm:text-5xl [font-family:Anton,Impact,sans-serif]">BallBreakers are Split II champions.</h2>
        <p className="mt-5 max-w-2xl text-sm leading-7 text-[#adb7cb]">BallBreakers defeated Zero 3–1 in the best-of-five final. BallBreakers advanced over Phoenix, while Zero reached the final through Exodus. The complete bracket, every approved game and final player statistics are available in the ECL Hub.</p>
        <div className="mt-6 flex max-w-2xl items-start gap-3 text-sm leading-6 text-[#c5cede]"><ShieldCheck size={20} className="mt-0.5 shrink-0 text-[#dfbd73]" /><p>Official Split II records are separate from ranked inhouse scores and remain available as the tournament archive.</p></div>
        <Link href="/hub/dashboard" className="mt-8 inline-flex min-h-12 items-center justify-center gap-4 rounded-sm bg-[#0035f8] px-6 py-4 text-sm font-bold uppercase tracking-wide text-white transition hover:bg-[#0028c2] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#8ca3ff]">View tournament results <ArrowRight size={18} /></Link>
        <Link href="/split-ii/rules" className="mt-5 block w-fit text-sm text-[#a9bbff] underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#8ca3ff]">Read the tournament rules and Terms of Service</Link>
        <dl className="mt-12 grid grid-cols-2 gap-x-6 gap-y-7 border-t border-[#2a303e] pt-7 sm:grid-cols-4">
          {[
            ["Draft day", splitTwoEvent.dates.draft],
            ["Play begins", splitTwoEvent.dates.begins],
            ["Finals", splitTwoEvent.dates.finals],
            ["Champion", "BallBreakers"],
          ].map(([label, value]) => <div key={label}><dt className="text-xs text-[#929fb5]">{label}</dt><dd className="mt-2 text-base font-bold">{value}</dd></div>)}
        </dl>
      </section>
    </main>
  );
}
