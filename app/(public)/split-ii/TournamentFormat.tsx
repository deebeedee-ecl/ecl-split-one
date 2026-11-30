import Image from "next/image";
import type { TournamentData } from "@/lib/tournaments/match-types";
import { SPLIT_II_SEMIFINALS, SPLIT_II_SEMIFINAL_SIDE_RULE, SPLIT_II_TEAMS } from "@/lib/tournaments/split-ii-fixtures";
import styles from "./split-ii.module.css";

const teams = Object.entries(SPLIT_II_TEAMS).map(([logo, team]) => ({ logo, ...team }));
type Fixture = TournamentData["fixtures"][number];

function seriesWinner(data: TournamentData | null, fixture: Fixture | undefined) {
  if (!data || !fixture) return null;
  const target = Math.floor(fixture.bestOf / 2) + 1;
  const winnerId = fixture.homeScore >= target
    ? fixture.homeTeamId
    : fixture.awayScore >= target
      ? fixture.awayTeamId
      : null;
  return winnerId ? data.teams.find((team) => team.id === winnerId)?.name ?? null : null;
}

function teamName(data: TournamentData | null, id: string | undefined, fallback: string) {
  return id && data?.teams.find((team) => team.id === id)?.name || fallback;
}

function seriesScore(fixture: Fixture | undefined) {
  return fixture && (fixture.homeScore > 0 || fixture.awayScore > 0)
    ? `${fixture.homeScore}–${fixture.awayScore}`
    : "vs";
}

export default function TournamentFormat({ data }: { data: TournamentData | null }) {
  const liveSemifinals = data?.fixtures.filter((fixture) => fixture.stage === "SEMIFINAL") ?? [];
  const final = data?.fixtures.find((fixture) => fixture.stage === "FINAL");
  const champion = seriesWinner(data, final);

  return (
    <section className={styles.formatPanel} aria-labelledby="format-heading">
      <div className={styles.sectionHeading}><div><p>ECL SPLIT II / TOURNAMENT FORMAT</p><h3 id="format-heading">The road to the title.</h3></div></div>
      <dl className={styles.formatStats}>
        <div><dt>Teams</dt><dd>5</dd></div>
        <div><dt>League games</dt><dd>10</dd></div>
        <div><dt>Round robin</dt><dd>Bo1</dd></div>
        <div><dt>Advance</dt><dd>Top 4</dd></div>
      </dl>
      <ul className={styles.formatTeams} aria-label="Participating teams">{teams.map(team => <li key={team.logo}><Image src={`/split-ii/teams/${team.logo}.png`} alt="" width={36} height={36} /><div><strong>{team.name}</strong><span>{team.tag}</span></div></li>)}</ul>

      <section className={styles.formatCard} aria-labelledby="league-format-heading">
        <div className={styles.formatCardTitle}><span>01</span><h4 id="league-format-heading">Round robin / Bo1</h4></div>
        <p>Every team plays every other team once. Each team plays four Bo1 games, for ten league games in total. A win earns one point.</p>
        <div className={styles.formatQualification}><span>1st</span><span>2nd</span><span>3rd</span><span>4th</span><strong>Advance to semifinals</strong></div>
        <p className={styles.formatElimination}>5th place is eliminated after any required tie-breakers.</p>
      </section>

      <section className={styles.formatCard} aria-labelledby="playoff-format-heading">
        <div className={styles.formatCardTitle}><span>02</span><h4 id="playoff-format-heading">Playoffs / Bo3 semifinals + Bo5 final</h4></div>
        <div className={styles.formatBracket} aria-label="Best-of-three semifinals lead to the best-of-five final">
          <div className={styles.formatSemifinals}>{SPLIT_II_SEMIFINALS.map((semifinal,index)=>{
            const live = liveSemifinals.find((fixture) => fixture.code === semifinal.code);
            const winner = seriesWinner(data, live);
            return <div key={semifinal.code} className={styles.formatMatch}><p>SEMIFINAL {index+1} / Bo3</p><div><strong>{semifinal.homeSeed}. {teamName(data, live?.homeTeamId, SPLIT_II_TEAMS[semifinal.home].name)}</strong><span>{seriesScore(live)}</span><strong>{semifinal.awaySeed}. {teamName(data, live?.awayTeamId, SPLIT_II_TEAMS[semifinal.away].name)}</strong></div><small>{winner ? `${winner} advance` : `Game 1 side selection: ${SPLIT_II_TEAMS[semifinal.gameOneSideSelection].name}`}</small></div>;
          })}</div>
          <div className={`${styles.formatMatch} ${styles.formatFinal}`}><p>FINAL / Bo5 / 29 NOVEMBER</p><div><strong>{teamName(data, final?.homeTeamId, "Winner SF1")}</strong><span>{seriesScore(final)}</span><strong>{teamName(data, final?.awayTeamId, "Winner SF2")}</strong></div><span className={styles.formatChampion}>{champion ? `${champion} / ECL SPLIT II CHAMPIONS` : "ECL SPLIT II CHAMPIONS"}</span></div>
        </div>
        <p className={styles.formatSeries}>Semifinals are best of three; the final is best of five. Win two games in a semifinal or three games in the final to take the series. {SPLIT_II_SEMIFINAL_SIDE_RULE}</p>
      </section>

      <section className={styles.formatCard} aria-labelledby="tie-format-heading">
        <div className={styles.formatCardTitle}><span>03</span><h4 id="tie-format-heading">Tie-breakers</h4></div>
        <p>Teams tied on wins are ranked by their total time in games they won. The lower total winning time receives the higher seed.</p>
        <p>If two or more teams have exactly the same number of wins and total winning time, their places remain provisional until the tournament organiser resolves the tie.</p>
      </section>
    </section>
  );
}
