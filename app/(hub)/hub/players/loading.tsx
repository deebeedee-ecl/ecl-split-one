import { HubShell } from "../_components/HubShell";

export default function PlayersLoading() {
  return (
    <HubShell
      active="players"
      eyebrow="Player Directory"
      title="Players"
      description="Loading the selected ECL player view."
      hideHeader
    >
      <section aria-busy="true" aria-live="polite" className="space-y-5">
        <p className="sr-only" role="status">Loading players</p>
        <div aria-hidden="true" className="space-y-5 motion-safe:animate-pulse motion-reduce:animate-none">
          <div className="h-9 w-32 max-w-full rounded-md bg-white/10" />
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-[minmax(10rem,1fr)_9rem_9rem]">
            <div className="col-span-2 h-11 rounded-lg bg-white/[0.06] sm:col-span-1" />
            <div className="h-11 rounded-lg bg-white/[0.06]" />
            <div className="h-11 rounded-lg bg-white/[0.06]" />
          </div>
          <div className="divide-y divide-white/[0.07] overflow-hidden rounded-xl border border-white/[0.08] bg-[#191a20]">
            {[0, 1, 2, 3, 4, 5].map((row) => (
              <div key={row} className="flex min-h-16 items-center gap-3 px-3 py-2 sm:px-4">
                <span className="size-10 shrink-0 rounded-lg bg-white/[0.08]" />
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="h-3 w-24 max-w-full rounded bg-white/10" />
                  <div className="h-2 w-32 max-w-full rounded bg-white/[0.06]" />
                </div>
                <span className="h-5 w-12 rounded-md bg-white/[0.06] sm:w-20" />
                <span className="hidden h-5 w-20 rounded-md bg-white/[0.06] sm:block" />
              </div>
            ))}
          </div>
        </div>
      </section>
    </HubShell>
  );
}
