"use client";

import Image from "next/image";
import Link from "next/link";
import { Crown, Trophy } from "lucide-react";
import { useMemo, useState } from "react";
import { HUB_ROLE_ICONS, hubRoleLabel, playerInitials } from "@/lib/hub-profile";
import { useDirectoryAvatars } from "../players/use-directory-avatars";
import { DecayStatus } from "./DecayStatus";
import { peakRankDescription, type LadderRow } from "./ladder-types";
import styles from "./RankedLadder.module.css";

function PodiumPlace({ row, avatar }: { row: LadderRow; avatar?: string }) {
  const [broken, setBroken] = useState<string>();
  return (
    <li className={styles.place} data-rank={row.rank} value={row.rank}>
      <div className={styles.contender}>
        <div className={styles.crest} aria-hidden="true">
          {row.rank === 1 && <Crown className={styles.crown} size={24} strokeWidth={1.7} />}
          <span className={styles.medallion}>
            {avatar && avatar !== broken ? (
              <Image src={avatar} width={80} height={80} unoptimized alt="" onError={() => setBroken(avatar)} />
            ) : playerInitials(row.displayName)}
          </span>
        </div>
        <div className={styles.identity}>
          <h3>
            {row.profileId ? (
              <Link prefetch={false} href={`/hub/players/${row.profileId}`}>{row.displayName}</Link>
            ) : row.displayName}
          </h3>
          {row.riotId && <p className={styles.riot}>{row.riotId}</p>}
          {row.primaryRole && (
            <span className={styles.role}>
              <Image src={HUB_ROLE_ICONS[row.primaryRole]} width={13} height={13} alt="" unoptimized />
              {hubRoleLabel(row.primaryRole)}
            </span>
          )}
        </div>
      </div>
      <div className={styles.plinth}>
        <div className={styles.score}>
          <div className={styles.position}>
            <span className={styles.rank}><span>#</span>{row.rank}</span>
            {row.peakRank != null && (
              <span className={styles.peak} title={peakRankDescription}>
                Peak<span className="sr-only"> rank this season</span> #{row.peakRank}
              </span>
            )}
          </div>
          <div className={styles.rating}>
            <strong>{row.elo} <small>ELO</small></strong>
            <DecayStatus status={row.inactivity} />
          </div>
        </div>
        <div className={styles.form}>
          <span className={styles.record}><b className={styles.win}>{row.wins}W</b> <b className={styles.loss}>{row.losses}L</b></span>
          <span>{row.winRate} WR</span>
          <span className={styles.streak} data-result={row.streak[0]}><span className="sr-only">Streak </span>{row.streak}</span>
        </div>
      </div>
    </li>
  );
}

export function RankedPodium({ rows }: { rows: LadderRow[] }) {
  const profiles = useMemo(() => rows.flatMap(row => row.profileId ? [{ id: row.profileId }] : []), [rows]);
  const avatars = useDirectoryAvatars(profiles);
  return (
    <section className={styles.arena} aria-labelledby="ladder-podium">
      <header className={styles.arenaHeader}>
        <h2 id="ladder-podium"><Trophy size={17} aria-hidden="true" /> Podium</h2>
        <span>Ranked Inhouse</span>
      </header>
      <ol className={styles.podium} data-places={rows.length} aria-labelledby="ladder-podium">
        {rows.map(row => <PodiumPlace key={row.profileId ?? row.rank} row={row}
          avatar={row.profileId ? avatars?.[row.profileId] : undefined} />)}
      </ol>
    </section>
  );
}
