import { HubShell } from "../../_components/HubShell";
import { InhouseMatchDetailClient } from "../InhouseMatchHistoryClient";
import { fetchInhouseMatchDetail } from "@/lib/inhouse-matches";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function InhouseMatchPage({
  params,
}: {
  params: Promise<{ matchId: string }>;
}) {
  const { matchId } = await params;
  const match = await fetchInhouseMatchDetail(matchId);
  if (!match) notFound();

  return (
    <HubShell
      active="inhouses"
      eyebrow="Gameplay System"
      title="Inhouse Report"
      description="Full match statistics, draft, damage, objectives, and standouts."
      hideHeader
    >
      <InhouseMatchDetailClient match={match} />
    </HubShell>
  );
}
