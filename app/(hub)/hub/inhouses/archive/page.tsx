import { HubShell } from "../../_components/HubShell";
import { InhouseArchiveClient } from "../InhouseMatchHistoryClient";
import { fetchInhouseArchivePageCached } from "@/lib/inhouse-read-cache";
import { InvalidInhouseArchiveCursorError } from "@/lib/inhouse-matches";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function InhouseArchivePage({
  searchParams,
}: {
  searchParams: Promise<{ after?: string | string[] }>;
}) {
  const afterParam = (await searchParams).after;
  const after = typeof afterParam === "string" ? afterParam : null;
  let archivePage;
  try {
    archivePage = await fetchInhouseArchivePageCached(after);
  } catch (error) {
    if (error instanceof InvalidInhouseArchiveCursorError) notFound();
    throw error;
  }

  return (
    <HubShell
      active="inhouses"
      eyebrow="Gameplay System"
      title="Recent Inhouse Archive"
      description="The latest accepted inhouse games with quick access to full post-game reports."
      hideHeader
    >
      <InhouseArchiveClient
        liveMatches={archivePage.matches}
        nextCursor={archivePage.nextCursor}
        isFirstPage={!after}
      />
    </HubShell>
  );
}
