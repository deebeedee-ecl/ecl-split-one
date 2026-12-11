"use client";

import Link from "next/link";
import { HubShell } from "../../_components/HubShell";
import directory from "../PlayerDirectory.module.css";

export default function ExplorerError({ reset }: { reset: () => void }) {
  return (
    <HubShell active="players" eyebrow="Players" title="Matchup Explorer" description="">
      <div className={directory.directory}>
        <p role="alert" className={directory.description}>Matchup data could not be loaded.</p>
        <div className="mt-3 flex flex-wrap items-center gap-4">
          <button onClick={reset} type="button" className={directory.explorerLink}>Try again</button>
          <Link href="/hub/players" className={directory.verified}>Player Directory</Link>
        </div>
      </div>
    </HubShell>
  );
}
