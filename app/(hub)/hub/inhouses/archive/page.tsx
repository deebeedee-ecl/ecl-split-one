import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { HubShell } from "../../_components/HubShell";
import { InhouseArchiveClient } from "../InhouseMatchHistoryClient";
import { fetchInhouseArchivePageCached } from "@/lib/inhouse-read-cache";
import { InvalidInhouseArchiveCursorError } from "@/lib/inhouse-matches";
import {
  PERFORMANCE_REQUEST_HEADER,
  withPerformanceTrace,
} from "@/lib/performance-timing";

export const dynamic = "force-dynamic";

export default async function InhouseArchivePage({
  searchParams,
}: {
  searchParams: Promise<{ after?: string | string[] }>;
}) {
  const afterParam = (await searchParams).after;
  const after = typeof afterParam === "string" ? afterParam : null;
  const requestHeaders = await headers();
  return withPerformanceTrace({
    route: "hub.inhouses.archive.page",
    requestId: requestHeaders.get(PERFORMANCE_REQUEST_HEADER),
  }, async (trace) => {
    let archivePage;
    try {
      archivePage = await trace.phase(
        "server.read-model",
        () => fetchInhouseArchivePageCached(after),
      );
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
  });
}
