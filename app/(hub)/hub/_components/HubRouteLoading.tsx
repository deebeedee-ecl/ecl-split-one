export function HubRouteLoading({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string;
  title: string;
  description: string;
}) {
  return (
    <section
      aria-busy="true"
      aria-live="polite"
      className="mx-auto max-w-4xl border border-white/[0.08] bg-[#101420] px-6 py-16 text-center shadow-[0_24px_90px_rgba(0,0,0,0.34)]"
    >
      <p className="text-xs font-black uppercase tracking-[0.16em] text-[#36D7FF]">
        {eyebrow}
      </p>
      <h1 className="mt-3 text-2xl font-black uppercase text-white">{title}</h1>
      <p className="mt-3 text-sm font-semibold text-[#aeb5da]" role="status">
        {description}
      </p>
      <div
        aria-hidden="true"
        className="motion-safe:animate-pulse motion-reduce:animate-none mx-auto mt-8 h-2 w-40 max-w-full rounded-full bg-[#36D7FF]/25"
      />
    </section>
  );
}
