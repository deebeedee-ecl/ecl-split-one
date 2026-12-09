import Link from "next/link";
import { Archive, ArrowRight } from "lucide-react";
import { eventLifecycleLabel, worldCupEvent } from "@/lib/event-lifecycle";

export function WorldCupArchiveNotice() {
  return (
    <section className="mb-5 grid gap-4 border border-[#36D7FF]/28 bg-[#061C4A]/92 p-5 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center">
      <span className="flex h-11 w-11 items-center justify-center rounded-full border border-[#77CFFF]/35 bg-[#0755C9]/18 text-[#77CFFF]">
        <Archive size={20} />
      </span>
      <div>
        <p className="text-xs font-black uppercase tracking-[0.16em] text-[#77CFFF]">
          {eventLifecycleLabel(worldCupEvent)}
        </p>
        <p className="mt-2 text-sm font-semibold leading-6 text-[#C9DFEB]">
          This event has ended. Rosters and records remain read-only; team creation,
          applications, and captain decisions are closed.
        </p>
      </div>
      <Link
        href={worldCupEvent.publicHref}
        className="inline-flex min-h-10 items-center justify-center gap-2 border border-[#77CFFF]/35 px-4 text-xs font-black uppercase tracking-[0.12em] text-white transition hover:border-white hover:bg-[#0797F2]/18"
      >
        Archive overview
        <ArrowRight size={15} />
      </Link>
    </section>
  );
}
