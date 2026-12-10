import { ChevronDown, Gift } from "lucide-react";
import styles from "./RankedLadder.module.css";

export function SeasonRewards() {
  return (
    <details className={styles.rewards}>
      <summary>
        <Gift size={16} aria-hidden="true" />
        Season rewards
        <ChevronDown size={16} aria-hidden="true" />
      </summary>
      <p>Rewards are based on the final ladder standings.</p>
      <dl className={styles.rewardList}>
        <div>
          <dt>1st place</dt>
          <dd>Signed Faker merchandise or other pro-player merchandise <small>(subject to availability)</small></dd>
        </div>
        <div>
          <dt>2nd place</dt>
          <dd>300 RMB</dd>
        </div>
        <div>
          <dt>3rd place</dt>
          <dd>150 RMB</dd>
        </div>
      </dl>
    </details>
  );
}
