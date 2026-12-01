"use client";

import Image from "next/image";
import { useRef, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import type { TournamentData } from "@/lib/tournaments/match-types";
import type { MatchPayload } from "@/lib/tournaments/match-policy";
import champions from "@/public/lol/champions/champions.json";
import styles from "./split-ii.module.css";

type Report = TournamentData["reports"][number];
type Fixture = TournamentData["fixtures"][number];
type Selection = { kind: "game"; id: string } | { kind: "series"; fixtureId: string };

const duration = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
const date = (value: string) => new Date(value).toLocaleString("en-GB", {
  timeZone: "Asia/Shanghai",
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
}) + " CST";
const championNames = new Map(champions.map((champion) => [String(champion.id), champion.name]));
const payloadOf = (report: Report) => report.payload as unknown as MatchPayload;
const reportTime = (report: Report) => Date.parse(payloadOf(report).playedAt);
const reportOrder = (left: Report, right: Report) => reportTime(left) - reportTime(right)
  || left.gameNumber - right.gameNumber
  || left.id.localeCompare(right.id);

export default function TournamentResultList({ data }: { data: TournamentData }) {
  const [selection, setSelection] = useState<Selection | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const team = (id: string) => data.teams.find((entry) => entry.id === id)!;
  const reports = [...data.reports].sort(reportOrder);
  const fixtureReports = (fixtureId: string) => reports.filter((report) => report.fixtureId === fixtureId);
  const roundRobinReports = reports.filter((report) => data.fixtures.find((fixture) => fixture.id === report.fixtureId)?.stage === "ROUND_ROBIN");
  const seriesForStage = (stage: "SEMIFINAL" | "FINAL") => data.fixtures
    .filter((fixture) => fixture.stage === stage && fixtureReports(fixture.id).length > 0)
    .sort((left, right) => reportTime(fixtureReports(left.id)[0]) - reportTime(fixtureReports(right.id)[0]) || left.code.localeCompare(right.code));
  const semifinalSeries = seriesForStage("SEMIFINAL");
  const finalSeries = seriesForStage("FINAL");

  const selectedFixture = selection?.kind === "game"
    ? data.fixtures.find((fixture) => fixture.id === data.reports.find((report) => report.id === selection.id)?.fixtureId)
    : data.fixtures.find((fixture) => fixture.id === selection?.fixtureId);
  const selectedReports = selection?.kind === "game"
    ? reports.filter((report) => report.id === selection.id)
    : selectedFixture ? fixtureReports(selectedFixture.id) : [];
  const isSeries = selection?.kind === "series";

  const choose = (event: React.MouseEvent<HTMLButtonElement>, nextSelection: Selection) => {
    opener.current = event.currentTarget;
    setSelection(nextSelection);
  };

  const gameCard = (report: Report) => {
    const payload = payloadOf(report);
    const fixture = data.fixtures.find((entry) => entry.id === report.fixtureId)!;
    const winner = team(payload.winnerTeamId);
    const loser = team(fixture.homeTeamId === winner.id ? fixture.awayTeamId : fixture.homeTeamId);
    return <button
      key={report.id}
      className={styles.resultRow}
      onClick={(event) => choose(event, { kind: "game", id: report.id })}
      aria-label={`View ${winner.name} vs ${loser.name} match stats`}
    >
      <span className={`${styles.resultSide} ${styles.fixtureWin}`}><Image src={winner.logo} alt="" width={34} height={34} /><strong>{winner.name}</strong></span>
      <span className={styles.resultScore}><b className={styles.fixtureWin}>1</b><span>–</span><b className={styles.fixtureLoss}>0</b></span>
      <span className={`${styles.resultSide} ${styles.fixtureLoss}`}><Image src={loser.logo} alt="" width={34} height={34} /><strong>{loser.name}</strong></span>
      <span className={styles.resultOpen}>View match stats <ArrowUpRight size={15} /></span>
      <span className={styles.resultMeta}>{date(payload.playedAt)} · {duration(payload.durationSeconds)}</span>
    </button>;
  };

  const seriesCard = (fixture: Fixture) => {
    const home = team(fixture.homeTeamId);
    const away = team(fixture.awayTeamId);
    const games = fixtureReports(fixture.id);
    const homeWon = fixture.homeScore > fixture.awayScore;
    const winner = homeWon ? home : away;
    const loser = homeWon ? away : home;
    const winnerScore = homeWon ? fixture.homeScore : fixture.awayScore;
    const loserScore = homeWon ? fixture.awayScore : fixture.homeScore;
    const firstGame = payloadOf(games[0]);
    return <button
      key={fixture.id}
      className={styles.resultRow}
      onClick={(event) => choose(event, { kind: "series", fixtureId: fixture.id })}
      aria-label={`View ${fixture.stage === "FINAL" ? "Final" : `${fixture.code} semifinal`} ${winner.name} vs ${loser.name} series stats`}
    >
      <span className={`${styles.resultSide} ${styles.fixtureWin}`}><Image src={winner.logo} alt="" width={34} height={34} /><strong>{winner.name}</strong></span>
      <span className={styles.resultScore}><b className={styles.fixtureWin}>{winnerScore}</b><span>–</span><b className={styles.fixtureLoss}>{loserScore}</b></span>
      <span className={`${styles.resultSide} ${styles.fixtureLoss}`}><Image src={loser.logo} alt="" width={34} height={34} /><strong>{loser.name}</strong></span>
      <span className={styles.resultOpen}>View series stats <ArrowUpRight size={15} /></span>
      <span className={styles.resultMeta}>{date(firstGame.playedAt)} · {games.length} games · Bo{fixture.bestOf}</span>
    </button>;
  };

  const stage = (id: string, eyebrow: string, title: string, count: string, content: React.ReactNode) => <section className={styles.resultStage} aria-labelledby={id}>
    <header className={styles.resultStageHeading}>
      <div><p>{eyebrow}</p><h4 id={id}>{title}</h4></div>
      <span>{count}</span>
    </header>
    <div className={styles.matchCards}>{content}</div>
  </section>;

  const scoreboard = (report: Report, fixture: Fixture) => {
    const payload = payloadOf(report);
    return <article key={report.id} className={styles.seriesGame} aria-labelledby={isSeries ? `result-game-${report.id}` : undefined}>
      {isSeries && <header className={styles.seriesGameHeading}>
        <div><p>GAME {report.gameNumber}</p><h3 id={`result-game-${report.id}`}>{team(payload.winnerTeamId).name} win</h3></div>
        <span>{date(payload.playedAt)} · {duration(payload.durationSeconds)}</span>
      </header>}
      {!isSeries && <DialogDescription className={styles.resultMeta}>{date(payload.playedAt)} · {duration(payload.durationSeconds)}</DialogDescription>}
      {[payload.winnerTeamId, ...[fixture.homeTeamId, fixture.awayTeamId].filter((id) => id !== payload.winnerTeamId)].map((id) => <section key={id} aria-label={`${team(id).name}${isSeries ? ` game ${report.gameNumber}` : ""} scoreboard`}>
        <h4 className={`${styles.scoreTeamHeading} ${id === payload.winnerTeamId ? styles.fixtureWin : styles.fixtureLoss}`}><Image src={team(id).logo} alt="" width={30} height={30} />{team(id).name}<span>{id === payload.winnerTeamId ? "VICTORY" : "DEFEAT"}</span></h4>
        <div className={styles.tableScroll}><table className={`${styles.resultsTable} ${styles.scoreboard}`}>
          <thead><tr><th>Player / Champion</th><th>Items</th><th>K / D / A</th><th>Damage</th><th>Gold</th><th>Award</th></tr></thead>
          <tbody>{payload.players.filter((player) => player.teamId === id).map((player) => <tr key={player.profileId}>
            <th scope="row"><div className={styles.scorePlayer}>{player.champion && /^\d+$/.test(player.champion) ? <Image src={`/lol/champions/${player.champion}.png`} alt={championNames.get(player.champion) ?? `Champion ${player.champion}`} title={championNames.get(player.champion)} width={38} height={38} /> : <span className={styles.missingChampion}>?</span>}<span>{player.name}{player.substitute && <span className={styles.substituteBadge}>SUB</span>}<small>{player.riotId || "Riot ID hidden"}</small>{player.position && <small>{player.position}</small>}</span></div></th>
            <td>{player.items ? <div className={styles.scoreItems}>{player.items.map((item, index) => item ? <Image key={index} src={`/lol/items/${item}.png`} alt={`Item ${item}`} width={26} height={26} /> : <span key={index} className={styles.emptyItem} aria-label="Empty item slot" />)}</div> : <span className={styles.resultMeta}>Not reported</span>}</td>
            <td>{player.kills === undefined ? "Not reported" : `${player.kills} / ${player.deaths} / ${player.assists}`}</td>
            <td>{player.damage?.toLocaleString("en-GB") ?? "—"}</td><td>{player.gold?.toLocaleString("en-GB") ?? "—"}</td>
            <td>{player.mvp
              ? <span className={styles.mvpBadge}>MVP</span>
              : player.svp
                ? <span className={styles.svpBadge}>SVP</span>
                : null}</td>
          </tr>)}</tbody>
        </table></div>
      </section>)}
      {payload.note && <p className={styles.resultMeta}>{payload.note}</p>}
    </article>;
  };

  return <>
    {!reports.length ? <p className={styles.fixturesIntro}>No approved results yet. Games appear here after administrator review.</p> : <div className={styles.resultGroups}>
      {roundRobinReports.length > 0 && stage("round-robin-results", "LEAGUE STAGE / BO1", "Round robin", `${roundRobinReports.length} games`, roundRobinReports.map(gameCard))}
      {semifinalSeries.length > 0 && stage("semifinal-results", "PLAYOFFS / BO3", "Semifinals", `${semifinalSeries.length} series`, semifinalSeries.map(seriesCard))}
      {finalSeries.length > 0 && stage("final-results", "CHAMPIONSHIP / BO5", "Final", `${finalSeries.length} series`, finalSeries.map(seriesCard))}
    </div>}
    <Dialog open={Boolean(selectedFixture && selectedReports.length)} onOpenChange={(open) => { if (!open) setSelection(null); }}>
      <DialogContent className={styles.resultDialog} overlayClassName={styles.resultOverlay} onCloseAutoFocus={(event) => { event.preventDefault(); opener.current?.focus(); }}>
        {selectedFixture && selectedReports.length > 0 && <>
          <DialogTitle className={styles.resultTitle}>{team(selectedFixture.homeTeamId).name} vs {team(selectedFixture.awayTeamId).name}</DialogTitle>
          {isSeries && <DialogDescription className={styles.resultSeriesSummary}>{selectedFixture.stage === "FINAL" ? "Final" : "Semifinal"} · {selectedFixture.homeScore > selectedFixture.awayScore ? team(selectedFixture.homeTeamId).name : team(selectedFixture.awayTeamId).name} {Math.max(selectedFixture.homeScore, selectedFixture.awayScore)}–{Math.min(selectedFixture.homeScore, selectedFixture.awayScore)} {selectedFixture.homeScore > selectedFixture.awayScore ? team(selectedFixture.awayTeamId).name : team(selectedFixture.homeTeamId).name} · {selectedReports.length} games</DialogDescription>}
          {selectedReports.map((report) => scoreboard(report, selectedFixture))}
        </>}
      </DialogContent>
    </Dialog>
  </>;
}
