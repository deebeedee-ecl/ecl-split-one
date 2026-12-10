import { ChevronDown, Info } from "lucide-react";
import { INACTIVITY_GRACE_DAYS, INACTIVITY_LP_FLOOR, INACTIVITY_LP_LOSS_PER_DAY, STARTING_ELO } from "@/lib/elo";
import { SeasonRewards } from "./SeasonRewards";
import styles from "./RankedLadder.module.css";

export function SeasonInfo({ seasonId }: { seasonId?: string }) {
  const hasAnnouncement = seasonId === "ranked-2026-10-18";

  return (
    <details className={styles.seasonInfo}>
      <summary>
        <Info size={16} aria-hidden="true" />
        {seasonId ? "Season info & decay" : "Inactivity decay"}
        <ChevronDown size={16} aria-hidden="true" />
      </summary>
      <div className={styles.seasonSections}>
        {seasonId && (
          <section>
            <h2>Season rules</h2>
            {hasAnnouncement ? (
              <>
                <p className={styles.dateRange}>
                  <time dateTime="2026-10-18">18 October 2026</time>
                  {" – "}
                  <time dateTime="2027-01-14">14 January 2027</time>
                </p>
                <ul>
                  <li>Everyone started at 800 LP.</li>
                  <li>Win/loss records and streaks reset. Match history was preserved.</li>
                  <li>Normal LP scoring from game one, with no placement bonus.</li>
                </ul>
              </>
            ) : (
              <p>Everyone starts at {STARTING_ELO} LP. Scoring begins with the first game, and previous matches stay in history.</p>
            )}
          </section>
        )}
        <section>
          <h2>Inactivity decay</h2>
          <p>After a ranked inhouse game, the first {INACTIVITY_GRACE_DAYS} midnights in China (UTC+8) are penalty-free.</p>
          <p>From the next midnight, you lose up to {INACTIVITY_LP_LOSS_PER_DAY} LP per day until you reach {INACTIVITY_LP_FLOOR} ELO. Playing another ranked inhouse game resets the timer.</p>
        </section>
        {hasAnnouncement && <SeasonRewards />}
      </div>
    </details>
  );
}
