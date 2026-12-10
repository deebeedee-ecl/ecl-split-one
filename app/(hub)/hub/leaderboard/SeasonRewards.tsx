import styles from "./RankedLadder.module.css";

export function SeasonRewards() {
  return (
    <section>
      <h2>Season rewards</h2>
      <p>Based on the final ladder standings.</p>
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
    </section>
  );
}
