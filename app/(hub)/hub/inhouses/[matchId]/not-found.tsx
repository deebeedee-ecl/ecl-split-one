import Link from "next/link";
import { HubShell } from "../../_components/HubShell";

export default function InhouseMatchNotFound() {
  return (
    <HubShell
      active="inhouses"
      eyebrow="Gameplay System"
      title="Inhouse Report"
      description="Full match statistics, draft, damage, objectives, and standouts."
      hideHeader
    >
      <section className="rounded-[1.4rem] border border-white/[0.08] bg-[#101420] px-6 py-16 text-center shadow-[0_24px_90px_rgba(0,0,0,0.34)]">
        <p className="text-xs font-black uppercase tracking-[0.16em] text-[#ff7088]">
          Match not found
        </p>
        <h1 className="mt-3 text-2xl font-black uppercase text-white">
          This inhouse report does not exist
        </h1>
        <p className="mx-auto mt-3 max-w-xl text-sm font-semibold leading-6 text-[#8f97c5]">
          The match ID may be invalid, or the result is not an accepted ranked inhouse.
        </p>
        <Link
          href="/hub/inhouses/archive"
          className="mt-6 inline-flex rounded-full border border-[#48f0df]/60 px-5 py-2 text-xs font-black uppercase tracking-[0.12em] text-[#48f0df] transition hover:bg-[#48f0df]/10"
        >
          View match archive
        </Link>
      </section>
    </HubShell>
  );
}
