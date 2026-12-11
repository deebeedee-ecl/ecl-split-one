"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { MatchupRoleLabel } from "@/components/account/MatchupRoleLabel";
import { matchupExplorerHref } from "@/lib/matchup-links";
import { parseMatchupQuery } from "@/lib/matchup-query";
import {
  MATCHUP_ROLES,
  type MatchupPlayer, type MatchupQuery, type MatchupResult, type MatchupRole,
} from "@/lib/matchup-types";
import { useHubBootstrap } from "../../_components/HubBootstrapProvider";
import directory from "../PlayerDirectory.module.css";
import styles from "./MatchupExplorer.module.css";

type ResponseState = {
  request: string; viewer: string; attempt: number;
} & ({ result: MatchupResult; error?: never } | { result?: never; error: string });

function useRecord(request: string | null) {
  const { status, profile, accessToken } = useHubBootstrap();
  const viewer = status === "authenticated" ? profile.id : null;
  const [state, setState] = useState<ResponseState | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!request || !viewer || !accessToken) return;
    const controller = new AbortController();
    const identity = { request, viewer, attempt };
    void fetch(request, {
      cache: "no-store", signal: controller.signal, headers: { Authorization: `Bearer ${accessToken}` },
    }).then(async response => {
      if (!response.ok) {
        if (!controller.signal.aborted) setState({
          ...identity, error: response.status === 404 ? "One of these players is unavailable." : "The matchup record could not be loaded.",
        });
        return;
      }
      const result = await response.json() as MatchupResult;
      if (!controller.signal.aborted) setState({ ...identity, result });
    }).catch(() => {
      if (!controller.signal.aborted) setState({ ...identity, error: "The matchup record could not be loaded." });
    });
    return () => controller.abort();
  }, [accessToken, attempt, request, viewer]);
  const current = state && accessToken && state.viewer === viewer && state.request === request && state.attempt === attempt ? state : null;
  return { current, retry: () => setAttempt(n => n + 1) };
}

function PlayerSelect({ label, players, value, other, onChange }: {
  label: string; players: MatchupPlayer[]; value: string; other: string; onChange: (id: string) => void;
}) {
  return <label className={styles.field}>
    <span>{label}</span>
    <select aria-label={label} value={value} onChange={e => onChange(e.target.value)}>
      <option value="">Select player</option>
      {players.map(p => <option key={p.id} value={p.id} disabled={p.id === other}>{p.name}</option>)}
    </select>
  </label>;
}

function RoleChoices({ name, value, onChange }: { name: string; value?: MatchupRole; onChange: (role: MatchupRole) => void }) {
  const groupName = useId();
  return <fieldset className={styles.roleChoices}>
    <legend>{name}’s role</legend>
    <div className={styles.roleOptions}>
      {MATCHUP_ROLES.map(role => (
        <label key={role}>
          <input type="radio" className="sr-only" name={groupName} value={role}
            checked={value === role} onChange={() => onChange(role)} />
          <MatchupRoleLabel role={role} />
        </label>
      ))}
    </div>
  </fieldset>;
}

const rate = (value: number | null) => value === null ? "—" : `${value.toFixed(1)}%`;

function RecordSummary({ query, a, b, result }: {
  query: MatchupQuery; a: string; b: string; result: MatchupResult;
}) {
  const specific = query.roleA && query.roleB;
  const metrics = [
    ["Games", result.games], ["Wins", result.wins], ["Losses", result.losses], ["Win rate", rate(result.winRate)],
  ] as const;

  return <>
    <header className={styles.resultHeading}>
      <h2>{a} {query.relationship} {b}</h2>
      <p>
        {query.period === "all" ? "All ranked seasons" : "Current season"} · {" "}
        {query.roleA && query.roleB ? <>
          <MatchupRoleLabel role={query.roleA} /> {query.relationship === "with" ? "+" : "vs"} <MatchupRoleLabel role={query.roleB} /> · 5v5
        </> : "Overall · All roles"} · {a}’s perspective
      </p>
    </header>
    <dl className={styles.metrics}>{metrics.map(([label, value]) =>
      <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
    )}</dl>
    {result.games === 0 ? (
      <p className={styles.message}>{specific ? "No recorded 5v5 games for this role combination." : "No recorded games for this selection."}</p>
    ) : !specific && result.breakdown.length > 0 && (
      <table className={styles.breakdown}>
        <caption>Breakdown by role</caption>
        <thead><tr><th scope="col">{a}</th><th scope="col">{b}</th><th scope="col">Games</th><th scope="col">W–L</th><th scope="col">Win rate</th></tr></thead>
        <tbody>{result.breakdown.map(row => <tr key={`${row.roleA}-${row.roleB}`}>
          <td>{row.roleA ? <MatchupRoleLabel role={row.roleA} /> : "Unassigned"}</td>
          <td>{row.roleB ? <MatchupRoleLabel role={row.roleB} /> : "Unassigned"}</td>
          <td>{row.games}</td><td>{row.wins}–{row.losses}</td><td>{rate(row.winRate)}</td>
        </tr>)}</tbody>
      </table>
    )}
  </>;
}

export function MatchupExplorer({ players }: { players: MatchupPlayer[] }) {
  const params = useSearchParams();
  const { query, error } = parseMatchupQuery(params);
  const a = players.find(p => p.id === query.a);
  const b = players.find(p => p.id === query.b);
  const invalid = error ?? ((query.a && !a) || (query.b && !b) ? "One of these players is unavailable. Choose a verified player." : null);
  const combo = params.has("roleA") || params.has("roleB");
  const request = a && b && !invalid ? `/api/hub/matchup-explorer?${params.toString()}` : null;
  const { current, retry } = useRecord(request);

  function change(patch: Partial<MatchupQuery>) {
    window.history.replaceState(null, "", matchupExplorerHref({ ...query, ...patch }));
  }
  function selectCombo() {
    if (combo && query.roleA && query.roleB) return;
    const pairs = current?.result?.breakdown.filter(row => row.roleA && row.roleB);
    const preferred = query.relationship === "against"
      ? pairs?.find(row => row.roleA === row.roleB) : pairs?.[0];
    change({ roleA: preferred?.roleA ?? "MID", roleB: preferred?.roleB ?? (query.relationship === "with" ? "JGL" : "MID") });
  }

  return <div className={directory.panel}>
    <div className={styles.filters}>
      <PlayerSelect label="Player A" players={players} value={a?.id ?? ""} other={query.b} onChange={id => change({ a: id })} />
      <fieldset className={styles.segment}><legend>Relationship</legend><div>
        {(["with", "against"] as const).map(value => <button key={value} type="button" aria-pressed={query.relationship === value}
          onClick={() => change({ relationship: value })}>{value === "with" ? "With" : "Against"}</button>)}
      </div></fieldset>
      <PlayerSelect label="Player B" players={players} value={b?.id ?? ""} other={query.a} onChange={id => change({ b: id })} />
      <fieldset className={styles.segment}><legend>Roles</legend><div>
        <button type="button" aria-pressed={!combo} onClick={() => change({ roleA: undefined, roleB: undefined })}>Overall</button>
        <button type="button" aria-pressed={combo} onClick={selectCombo}>Role combo</button>
      </div></fieldset>
      <label className={styles.field}><span>Period</span>
        <select aria-label="Period" value={query.period} onChange={e => change({ period: e.target.value === "all" ? "all" : "season" })}>
          <option value="season">Current season</option><option value="all">All ranked seasons</option>
        </select>
      </label>
    </div>
    {combo && <div className={styles.roles}>
      <RoleChoices name={a?.name ?? "Player A"} value={query.roleA} onChange={roleA => change({ roleA, roleB: query.roleB ?? "MID" })} />
      <RoleChoices name={b?.name ?? "Player B"} value={query.roleB} onChange={roleB => change({ roleA: query.roleA ?? "MID", roleB })} />
    </div>}
    <section className={directory.results} aria-label="Matchup result" aria-live="polite">
      {invalid ? <p role="alert" className={styles.message}>{invalid}</p>
        : !a || !b ? <p className={styles.message}>{players.length < 2 ? "At least two verified players are needed for a lookup."
          : a ? `Choose a second player to compare with ${a.name}.` : "Choose two players to see their inhouse record."}</p>
        : !current ? <p className={styles.message} role="status">Loading matchup…</p>
        : current.result ? <RecordSummary result={current.result} query={query} a={a.name} b={b.name} />
        : <div className={styles.message}><span role="alert">{current.error}</span> <button type="button" className={styles.retry} onClick={retry}>Try again</button></div>}
    </section>
  </div>;
}
