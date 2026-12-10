import type { InactivityStatus } from "@/lib/elo";
import styles from "./RankedLadder.module.css";

function statusText(status: InactivityStatus) {
  switch (status.kind) {
    case "pending":
      return {
        label: `Decay in ${status.daysUntil}d`,
        detail: `Inactivity decay starts in ${status.daysUntil} calendar ${status.daysUntil === 1 ? "day" : "days"}, at midnight in China.`,
      };
    case "active":
      return { label: "Decay active", detail: "Inactivity decay is reducing this rating. Playing a ranked inhouse game resets the timer." };
    case "floor":
      return { label: "Decay paused", detail: "This rating is at or below the inactivity decay floor." };
    case "unplayed":
      return { label: "No games", detail: "The decay timer starts after the first ranked inhouse game." };
  }
}

export function DecayStatus({ status }: { status: InactivityStatus }) {
  const { label, detail } = statusText(status);
  return (
    <span className={styles.decayStatus} data-state={status.kind} title={detail}>
      <span aria-hidden="true">{label}</span>
      <span className="sr-only">{detail}</span>
    </span>
  );
}
