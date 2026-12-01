import Image from 'next/image';
import type { TournamentData } from '@/lib/tournaments/match-types';
import { denseRanks } from '@/lib/tournaments/ranking';
import { SPLIT_II_SEMIFINALS, SPLIT_II_SEMIFINAL_SIDE_RULE } from '@/lib/tournaments/split-ii-fixtures';
import TournamentResultList from './TournamentResultList';
import styles from './split-ii.module.css';
export const chinaTime=(value:string)=>new Date(value).toLocaleString('en-GB',{timeZone:'Asia/Shanghai',day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit',hour12:false})+' CST';
const totalWinTime=(seconds:number)=>`${Math.floor(seconds/3600)}:${String(Math.floor(seconds%3600/60)).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}`;
const shortDuration=(seconds:number|null)=>seconds===null?'—':`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;
const formatNumber=(value:number|null)=>value===null?'—':value.toLocaleString('en-US');
type Fixture=TournamentData['fixtures'][number];
type TournamentPlayer=TournamentData['players'][number];
function PerformanceList({players,value,games='statGames'}:{players:TournamentPlayer[];value:(player:TournamentPlayer)=>string;games?:'games'|'statGames'}){
  if(!players.length)return <p>No approved stats yet.</p>;
  return <ol className={styles.performanceList}>{players.map((player,index)=><li key={player.profileId}><b>{index+1}</b><div><strong>{player.name}</strong><span>{value(player)} <small>/ {player[games]} games</small></span></div></li>)}</ol>;
}
function PerformanceColumn({title,players,value}:{title:string;players:TournamentPlayer[];value:(player:TournamentPlayer)=>string}){
  return <section className={styles.performanceMetric}><h5>{title}</h5><PerformanceList players={players} value={value}/></section>;
}
function RankLaneList({players,value,rankValue}:{players:TournamentPlayer[];value:(player:TournamentPlayer)=>string;rankValue:(player:TournamentPlayer)=>number}){
  if(!players.length)return <p className={styles.statsEmpty}>No approved stats yet.</p>;
  const ranked=denseRanks(players,rankValue);
  const groups=[...new Set(ranked.map(({rank})=>rank))].map(rank=>({rank,players:ranked.filter(item=>item.rank===rank).map(({row})=>row)}));
  return <ol className={styles.rankLaneList}>{groups.map(group=><li key={group.rank} value={group.rank}><span className={styles.rankLaneNumber}>{String(group.rank).padStart(2,'0')}</span><div className={styles.rankLanePlayers}>{group.players.map(player=><strong key={player.profileId}>{player.name}</strong>)}</div><span className={styles.rankLaneValue}>{value(group.players[0])}</span></li>)}</ol>;
}
function FixtureRows({data,fixtures}:{data:TournamentData;fixtures:Fixture[]}){
  const team=(id:string)=>data.teams.find(t=>t.id===id)!;
  return <ol className={`${styles.fixtureList} ${styles.liveFixtureList}`}>{fixtures.map(f=>{
    const target=Math.floor(f.bestOf/2)+1;
    const homeWon=f.homeScore>=target,awayWon=f.awayScore>=target;
    const complete=homeWon||awayWon;
    const outcome=(won:boolean)=>complete?(won?styles.fixtureWin:styles.fixtureLoss):'';
    const definition=SPLIT_II_SEMIFINALS.find(row=>row.code===f.code);
    const selector=definition&&data.teams.find(t=>t.key===definition.gameOneSideSelection);
    return <li key={f.id}>
      <span className={styles.fixtureNumber}>{f.code.replace(/^RR/,'')}</span>
      <div className={`${styles.fixtureTeam} ${outcome(homeWon)}`}><Image src={team(f.homeTeamId).logo} alt="" width={28} height={28}/><strong>{team(f.homeTeamId).name}{complete&&<span className={styles.srOnly}>{homeWon?' — Win':' — Loss'}</span>}</strong></div>
      <span className={styles.fixtureVersus}>{f.homeScore||f.awayScore?<><span className={outcome(homeWon)}>{f.homeScore}</span> : <span className={outcome(awayWon)}>{f.awayScore}</span></>:'vs'}</span>
      <div className={`${styles.fixtureTeam} ${styles.fixtureOpponent} ${outcome(awayWon)}`}><strong>{team(f.awayTeamId).name}{complete&&<span className={styles.srOnly}>{awayWon?' — Win':' — Loss'}</span>}</strong><Image src={team(f.awayTeamId).logo} alt="" width={28} height={28}/></div>
      {!complete&&(selector||f.schedule)&&<p className={styles.fixtureSchedule}>{selector&&<>Game 1 side selection: {selector.name}.{f.schedule&&' '}</>}{f.schedule&&<>{chinaTime(f.schedule.at)} / {f.schedule.state==='CONFIRMED'?'Confirmed':'Awaiting opposing captain'}</>}</p>}
    </li>;
  })}</ol>;
}
export function LiveFixtures({data}:{data:TournamentData}){
  const roundRobin=data.fixtures.filter(f=>f.stage==='ROUND_ROBIN');
  const semifinals=data.fixtures.filter(f=>f.stage==='SEMIFINAL').sort((a,b)=>a.code.localeCompare(b.code));
  const finals=data.fixtures.filter(f=>f.stage==='FINAL').sort((a,b)=>a.code.localeCompare(b.code));
  const weeks=[...new Set(roundRobin.map(f=>f.week))].sort((a,b)=>a-b);
  return <section aria-labelledby="live-fixtures-heading">
    <div className={styles.sectionHeading}><div><p>ECL SPLIT II / FIXTURES</p><h3 id="live-fixtures-heading">Fixtures &amp; playoffs.</h3></div></div>
    <p className={styles.fixturesIntro}>Semifinals are Bo3 and the final is Bo5. Round-robin fixtures remain below as the completed league record. All scheduled times are China time.</p>
    <div className={styles.fixtureWeeks}>
      {finals.length>0&&<section className={styles.fixtureWeek} aria-labelledby="live-fixtures-final">
        <div className={styles.fixtureWeekHeading}><div><h4 id="live-fixtures-final">Final</h4><p>Championship series / first to three wins</p></div><span>Bo5</span></div>
        <FixtureRows data={data} fixtures={finals}/>
        <p className={styles.fixtureRule}>{SPLIT_II_SEMIFINAL_SIDE_RULE}</p>
      </section>}
      {semifinals.length>0&&<section className={styles.fixtureWeek} aria-labelledby="live-fixtures-semifinals">
        <div className={styles.fixtureWeekHeading}><div><h4 id="live-fixtures-semifinals">Semifinals</h4><p>{semifinals.length} series / first to two wins</p></div><span>Bo3</span></div>
        <FixtureRows data={data} fixtures={semifinals}/>
        <p className={styles.fixtureRule}>{SPLIT_II_SEMIFINAL_SIDE_RULE}</p>
      </section>}
      {weeks.map(week=>{
      const fixtures=roundRobin.filter(f=>f.week===week);
      return <section key={week} className={styles.fixtureWeek} aria-labelledby={`live-fixtures-week-${week}`}>
        <div className={styles.fixtureWeekHeading}><div><h4 id={`live-fixtures-week-${week}`}>Week {week}</h4><p>{fixtures.length} matches</p></div><span>{[...new Set(fixtures.map(f=>`Bo${f.bestOf}`))].join(' / ')}</span></div>
        <FixtureRows data={data} fixtures={fixtures}/>
      </section>;
    })}</div>
  </section>;
}
export function TournamentStandings({data}:{data:TournamentData|null}){
  if(!data)return <p className={styles.fixturesIntro}>Load tournament data to view standings.</p>;
  return <section aria-labelledby="standings-heading">
    <div className={styles.sectionHeading}><div><p>ECL SPLIT II / STANDINGS</p><h3 id="standings-heading">The league table.</h3></div></div>
    <div className={styles.tableScroll}><table className={styles.resultsTable}>
      <caption>Round robin / 1 point per win. Equal wins are ranked by lower total time in games won. Exact ties (*) remain provisional.</caption>
      <thead><tr><th scope="col">Team</th><th scope="col">Played</th><th scope="col">W</th><th scope="col">L</th><th scope="col">Win time</th><th scope="col">Points</th></tr></thead>
      <tbody>{data.standings.map(t=><tr key={t.id}><th scope="row">{t.name}{t.tied?' *':''}</th><td>{t.played}</td><td>{t.wins}</td><td>{t.losses}</td><td>{t.wins?totalWinTime(t.winTimeSeconds):'—'}</td><td>{t.wins}</td></tr>)}</tbody>
    </table></div>
  </section>;
}
export function TournamentResults({data}:{data:TournamentData|null}){
  if(!data)return <p className={styles.fixturesIntro}>Load tournament data to view approved results.</p>;
  return <section aria-labelledby="results-heading"><div className={styles.sectionHeading}><div><p>ECL SPLIT II / APPROVED RESULTS</p><h3 id="results-heading">Every game counts.</h3></div></div><TournamentResultList data={data}/></section>;
}
export function TournamentLeaders({data}:{data:TournamentData|null}){
  const summary=data?.summary;
  return <section aria-labelledby="leaders-heading">
    <div className={styles.sectionHeading}><div><p>ECL SPLIT II / PLAYER STATS</p><h3 id="leaders-heading">Setting the pace.</h3></div></div>
    <p className={styles.fixturesIntro}>Approved tournament games only. Ratio leaderboards require at least five complete games. Equal champion-pool and award totals share a rank. KDA = (kills + assists) / max(1, deaths); DPM = champion damage per minute; KP = participation in team kills.</p>
    <dl className={styles.tournamentSnapshot} aria-label="Split II tournament at a glance">
      <div><dt>Games played</dt><dd>{summary?.games??'—'}</dd></div>
      <div><dt>Total kills</dt><dd>{formatNumber(summary?.totalKills??null)}</dd></div>
      <div><dt>Kills / game</dt><dd>{formatNumber(summary?.killsPerGame??null)}</dd></div>
      <div><dt>Average game</dt><dd>{shortDuration(summary?.averageDurationSeconds??null)}</dd></div>
      <div><dt>Unique champions</dt><dd>{summary?.uniqueChampions??'—'}</dd></div>
    </dl>
    <div className={styles.statsGroupHeading}><h4>Performance leaders</h4><span>Minimum 5 complete games</span></div>
    <div className={styles.performanceBoard}>
      <PerformanceColumn title="Top KDA" players={data?.leaders.kda??[]} value={player=>player.kda?.toFixed(2)??'—'}/>
      <PerformanceColumn title="Top kills" players={data?.leaders.kills??[]} value={player=>formatNumber(player.kills)}/>
      <PerformanceColumn title="Damage / minute" players={data?.leaders.damagePerMinute??[]} value={player=>`${formatNumber(player.damagePerMinute)} DPM`}/>
      <PerformanceColumn title="Kill participation" players={data?.leaders.killParticipation??[]} value={player=>`${formatNumber(player.killParticipation)}%`}/>
    </div>
    <section aria-labelledby="champion-pool-leaders" data-stat-board="champion-pool">
      <div className={styles.statsGroupHeading}><h4 id="champion-pool-leaders">Champion diversity</h4><span>Players sharing a value share a rank</span></div>
      <div className={styles.rankBoard}><RankLaneList players={data?.leaders.championPool??[]} value={player=>`${player.championCount} champions`} rankValue={player=>player.championCount}/></div>
    </section>
    <section aria-labelledby="awards-leaders">
      <div className={styles.statsGroupHeading}><h4 id="awards-leaders">Tournament awards</h4><span>MVP / winning team · SVP / losing team</span></div>
      <div className={styles.awardsBoard}>
        <section className={styles.awardPanel} aria-labelledby="mvp-leaders"><h5 id="mvp-leaders">Most valuable player</h5><div className={styles.rankBoard}><RankLaneList players={data?.leaders.mvps??[]} value={player=>`${player.mvps} MVP${player.mvps===1?'':'s'}`} rankValue={player=>player.mvps}/></div></section>
        <section className={styles.awardPanel} aria-labelledby="svp-leaders"><h5 id="svp-leaders">Standout losing player</h5><div className={styles.rankBoard}><RankLaneList players={data?.leaders.svps??[]} value={player=>`${player.svps} SVP${player.svps===1?'':'s'}`} rankValue={player=>player.svps}/></div></section>
      </div>
    </section>
  </section>;
}
