import { HubShell } from "../_components/HubShell";

export default function PlayersLoading() {
  return (
    <HubShell
      active="players"
      eyebrow="Player Directory"
      title="Players"
      description="Loading the selected ECL player view."
    >
      <section
        aria-busy="true"
        aria-live="polite"
        className="space-y-4"
      >
        <p className="sr-only" role="status">
          Loading players
        </p>
        <div className="h-28 animate-pulse rounded-[1.3rem] border border-[#0797F2]/24 bg-[#061C4A]/72 motion-reduce:animate-none" />
        <div className="overflow-hidden rounded-[0.9rem] border border-[#0797F2]/22 bg-[#061C4A]/72">
          {[0, 1, 2, 3].map((row) => (
            <div
              key={row}
              className="grid min-h-[4.75rem] animate-pulse grid-cols-[1.5fr_1fr] items-center gap-5 border-b border-[#36D7FF]/10 px-4 last:border-b-0 motion-reduce:animate-none"
            >
              <span className="h-4 w-2/3 rounded bg-white/10" />
              <span className="h-4 w-1/2 justify-self-end rounded bg-[#36D7FF]/10" />
            </div>
          ))}
        </div>
      </section>
    </HubShell>
  );
}
