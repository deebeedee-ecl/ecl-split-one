import Image from "next/image";
import { useEffect, useState } from "react";
import { championName, roleName } from "@/lib/lzyumi-display";
import type { ProfileScoreboard, ProfileScoreboardPlayer } from "@/lib/profile-inhouse-scoreboard";
import { ProfileFinalBuild } from "./ProfileFinalBuild";
import styles from "./ProfileMatchHistoryList.module.css";

export type LoadProfileScoreboard = (statId: string, signal: AbortSignal) => Promise<ProfileScoreboard>;

const damageFormat = new Intl.NumberFormat("en");

function TeamScoreboard({ team, players, championNames, maxDamage }: {
  team: "Allies" | "Enemies";
  players: ProfileScoreboardPlayer[];
  championNames: ReadonlyMap<string, string>;
  maxDamage: number;
}) {
  return (
    <table className={styles.teamTable} data-team={team}>
      <caption>{team}</caption>
      <thead>
        <tr>{["Player", "KDA", "Damage dealt", "Final items", "LP"].map(label => <th key={label} scope="col">{label}</th>)}</tr>
      </thead>
      <tbody>
        {players.map((player, index) => {
          const champ = player.championId && championName(player.championId, championNames);
          const meta = [champ, player.role && roleName(player.role)].filter(Boolean).join(" · ");
          return (
            <tr key={index} data-subject={player.isSubject || undefined}>
              <th scope="row" className={styles.scoreIdentity}>
                <div className={styles.champion}>
                  {player.championId && championNames.has(player.championId) && (
                    <Image src={`/lol/champions/${player.championId}.png`} alt="" width={30} height={30} className={styles.scorePortrait} />
                  )}
                  <span className={styles.identity}>
                    <span>{player.name}{player.isSubject && <span className="sr-only"> (profile player)</span>}</span>
                    {meta && <span className={styles.secondary}>{meta}</span>}
                  </span>
                </div>
              </th>
              <td className={styles.scoreKda}>
                <span className={styles.statLabel} aria-hidden="true">KDA </span>
                {player.kills != null && player.deaths != null && player.assists != null ? (
                  <>
                    <span className="sr-only">{player.kills} kills, {player.deaths} deaths, {player.assists} assists</span>
                    <span className={styles.scoreLine} aria-hidden="true">
                      {player.kills}<span className={styles.slash}>/</span>
                      <span className={styles.deaths}>{player.deaths}</span>
                      <span className={styles.slash}>/</span>{player.assists}
                    </span>
                  </>
                ) : "—"}
              </td>
              <td className={styles.scoreDamage}>
                <span className={styles.statLabel} aria-hidden="true">Damage dealt </span>
                {player.damage == null ? "—" : `${player.damageApproximate ? "≈" : ""}${damageFormat.format(player.damage)}`}
                {player.damage != null && (
                  <span className={styles.damageTrack} aria-hidden="true">
                    <span style={{ width: `${100 * player.damage / maxDamage}%` }} />
                  </span>
                )}
              </td>
              <td className={styles.scoreItems}>
                {player.items ? <ProfileFinalBuild items={player.items} compact /> : <span className={styles.secondary}>Not recorded</span>}
              </td>
              <td className={styles.scoreLp} data-change={Math.sign(player.lpChange ?? 0)}>
                {player.lpChange == null ? "—" : `${player.lpChange > 0 ? "+" : ""}${player.lpChange} LP`}
              </td>
            </tr>
          );
        })}
        {players.length === 0 && <tr><td colSpan={5} className={styles.emptyTeam}>No players recorded.</td></tr>}
      </tbody>
    </table>
  );
}

export function ProfileInhouseScoreboard({ statId, loadScoreboard, championNames }: {
  statId: string;
  loadScoreboard: LoadProfileScoreboard;
  championNames: ReadonlyMap<string, string>;
}) {
  const [scoreboard, setScoreboard] = useState<ProfileScoreboard | "loading" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    loadScoreboard(statId, controller.signal).then(board => {
      if (!controller.signal.aborted) setScoreboard(board);
    }).catch(() => {
      if (!controller.signal.aborted) setScoreboard("error");
    });
    return () => controller.abort();
  }, [statId, loadScoreboard, attempt]);

  if (scoreboard === "error") return (
    <div className={styles.scoreStatus}>
      <span role="status">Couldn’t load the scoreboard.</span>
      <button type="button" onClick={() => { setScoreboard("loading"); setAttempt(value => value + 1); }}>Try again</button>
    </div>
  );
  if (scoreboard === "loading") return <p className={styles.scoreStatus} role="status">Loading scoreboard…</p>;
  const players = [...scoreboard.allies, ...scoreboard.enemies];
  const maxDamage = Math.max(1, ...players.map(player => player.damage ?? 0));
  return (
    <div className={styles.scoreboard}>
      <TeamScoreboard team="Allies" players={scoreboard.allies} championNames={championNames} maxDamage={maxDamage} />
      <TeamScoreboard team="Enemies" players={scoreboard.enemies} championNames={championNames} maxDamage={maxDamage} />
    </div>
  );
}
