"use client";

import { useEffect } from "react";

export default function InhousesError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  useEffect(() => {
    console.error("Inhouse history failed to load", error);
  }, [error]);

  return (
    <main className="fixed inset-0 z-[200] overflow-y-auto bg-[#030817] px-4 py-20 text-[#f2f2f2] [font-family:Poppins,Arial,sans-serif]">
      <section
        role="alert"
        className="mx-auto max-w-4xl rounded-[1.4rem] border border-[#ff7088]/35 bg-[#101420] px-6 py-16 text-center shadow-[0_24px_90px_rgba(0,0,0,0.34)]"
      >
        <p className="text-xs font-black uppercase tracking-[0.16em] text-[#ff7088]">
          Ranked Inhouses
        </p>
        <h1 className="mt-3 text-2xl font-black uppercase text-white">Match history is unavailable</h1>
        <p className="mx-auto mt-3 max-w-xl text-sm font-semibold leading-6 text-[#8f97c5]">
          We could not load the accepted inhouse results. No sample or cached result is being shown.
        </p>
        <button
          type="button"
          onClick={() => unstable_retry()}
          className="mt-6 rounded-full border border-[#48f0df]/60 px-5 py-2 text-xs font-black uppercase tracking-[0.12em] text-[#48f0df] transition hover:bg-[#48f0df]/10"
        >
          Try again
        </button>
      </section>
    </main>
  );
}
