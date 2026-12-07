import { HubShell } from "../../_components/HubShell";
import { InhouseArchiveClient } from "../InhouseMatchHistoryClient";
import { fetchInhouseArchiveMatches } from "@/lib/inhouse-matches";

export const dynamic = "force-dynamic";

export default async function InhouseArchivePage() {
  const liveMatches = await fetchInhouseArchiveMatches();

  return (
    <HubShell
      active="inhouses"
      eyebrow="Gameplay System"
      title="Recent Inhouse Archive"
      description="The latest accepted inhouse games with quick access to full post-game reports."
      hideHeader
    >
      <InhouseArchiveClient liveMatches={liveMatches} />
    </HubShell>
  );
}
