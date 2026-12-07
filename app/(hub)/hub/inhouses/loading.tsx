export default function InhousesLoading() {
  return (
    <main className="fixed inset-0 z-[200] overflow-y-auto bg-[#030817] px-4 py-20 text-[#f2f2f2] [font-family:Poppins,Arial,sans-serif]">
      <section
        aria-busy="true"
        aria-live="polite"
        className="mx-auto max-w-4xl rounded-[1.4rem] border border-white/[0.08] bg-[#101420] px-6 py-16 text-center shadow-[0_24px_90px_rgba(0,0,0,0.34)]"
      >
        <p className="text-xs font-black uppercase tracking-[0.16em] text-[#48f0df]">
          Ranked Inhouses
        </p>
        <h1 className="mt-3 text-2xl font-black uppercase text-white">Loading match history</h1>
        <p className="mt-3 text-sm font-semibold text-[#8f97c5]">
          Reading the latest accepted inhouse results.
        </p>
      </section>
    </main>
  );
}
