import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { listMatchupPlayers } from "@/lib/matchup-data";
import { HubShell } from "../../_components/HubShell";
import directory from "../PlayerDirectory.module.css";
import { MatchupExplorer } from "./MatchupExplorer";

export const dynamic = "force-dynamic";
export const preferredRegion = "icn1";

export default async function MatchupExplorerPage() {
  const players = await listMatchupPlayers();

  return (
    <HubShell active="players" eyebrow="Players" title="Matchup Explorer" description="" hideHeader>
      <section className={directory.directory} aria-labelledby="matchup-explorer-title">
        <header className={directory.heading}>
          <Link href="/hub/players" className={directory.verified}>
            <ChevronLeft size={15} aria-hidden="true" /> Player Directory
          </Link>
          <h1 id="matchup-explorer-title">Matchup Explorer</h1>
          <p className={directory.description}>Compare two players’ ranked inhouse results together or on opposing teams.</p>
        </header>
        <MatchupExplorer players={players} />
      </section>
    </HubShell>
  );
}
