import Image from "next/image";
import Link from "next/link";
import { HUB_ROLE_ICONS, hubRoleLabel } from "@/lib/hub-profile";
import { DecayStatus } from "./DecayStatus";
import { peakRankDescription, type LadderRow } from "./ladder-types";
import styles from "./StandingsTable.module.css";

const columns = ["Rank", "Player", "Peak rank", "ELO", "Record", "Win %", "Streak", "Role"];

export function StandingsTable({ rows }: { rows: LadderRow[] }) {
  if (!rows.length) return null;

  return (
    <div className={styles.panel}>
      <table className={styles.table} role="table">
        <caption className="sr-only">Ranked inhouse standings</caption>
        <thead role="rowgroup">
          <tr role="row">
            {columns.map(label => (
              <th key={label} scope="col" role="columnheader" title={label === "Peak rank" ? peakRankDescription : undefined}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {rows.map(row => (
            <tr key={row.rank} role="row">
              <td role="cell" className={styles.rank}>#{row.rank}</td>
              <td role="cell" className={styles.player}>
                {row.profileId ? (
                  <Link href={`/hub/players/${row.profileId}`} prefetch={false}>
                    {row.displayName}
                  </Link>
                ) : <strong>{row.displayName}</strong>}
                {row.riotId && <span className={styles.riotId}>{row.riotId}</span>}
              </td>
              <td role="cell" className={styles.peak}>
                <span className={styles.mobileLabel} aria-hidden="true">Peak rank</span>
                {row.peakRank == null ? <><span aria-hidden="true">—</span><span className="sr-only">Unavailable</span></> : `#${row.peakRank}`}
              </td>
              <td role="cell" className={styles.elo}>
                <span className={styles.mobileLabel} aria-hidden="true">ELO</span>
                {row.elo}
                <DecayStatus status={row.inactivity} />
              </td>
              <td role="cell" className={styles.record}>
                <span className={styles.mobileLabel} aria-hidden="true">Record</span>
                <span className={styles.win}>{row.wins}<span className="sr-only"> wins</span></span>
                <span className={styles.dash} aria-hidden="true">–</span>
                <span className={styles.loss}>{row.losses}<span className="sr-only"> losses</span></span>
              </td>
              <td role="cell" className={styles.winRate}>
                <span className={styles.mobileLabel} aria-hidden="true">Win %</span>
                {row.winRate}
              </td>
              <td role="cell" className={styles.streak}>
                <span className={styles.mobileLabel} aria-hidden="true">Streak</span>
                <span className={row.streak.startsWith("W") ? styles.win : row.streak.startsWith("L") ? styles.loss : undefined}>
                  {row.streak}
                </span>
              </td>
              <td role="cell" className={styles.role}>
                <span className={styles.mobileLabel} aria-hidden="true">Role</span>
                {row.primaryRole ? (
                  <span className={styles.roleValue}>
                    <Image src={HUB_ROLE_ICONS[row.primaryRole]} alt="" width={15} height={15} unoptimized />
                    {hubRoleLabel(row.primaryRole)}
                  </span>
                ) : "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
