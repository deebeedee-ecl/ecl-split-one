"use client";

import dynamic from "next/dynamic";
import { useHubBootstrap } from "./HubBootstrapProvider";

const HubSplitTwoRegistration = dynamic(
  () => import("./HubSplitTwoRegistration").then((module) => module.HubSplitTwoRegistration),
  {
    ssr: false,
    loading: () => (
      <section className="rounded-[1.4rem] border border-white/[0.08] bg-[#191a1f] p-8 text-sm font-bold text-[#aeb5da]">
        Loading Split II archive...
      </section>
    ),
  },
);

export function HubDashboardSplitTwo() {
  const { status } = useHubBootstrap();

  // HubAccessGate owns the signed-out/profile-required messages. Keeping the
  // tournament tree unmounted here prevents its archive bundle from being
  // requested until the shared bootstrap has confirmed Hub access.
  if (status !== "authenticated") return null;

  return <HubSplitTwoRegistration />;
}
