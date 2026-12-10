"use client";

import Image from "next/image";
import Link from "next/link";
import { BadgeCheck, ChevronDown, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { HUB_ROLE_ICONS, hubRoleLabel, type HubRole } from "@/lib/hub-profile";
import styles from "./PlayerDirectory.module.css";

export type DirectoryPlayer = {
  id: string;
  name: string;
  riotId: string | null;
  primaryRole: HubRole | null;
  secondaryRole: HubRole | null;
  inhouse: { rank: number; elo: number; gamesPlayed: number } | null;
  solo: { tier: string; lp: number | null } | null;
  flex: { tier: string; lp: number | null } | null;
};

const pageSize = 24;
const roles: HubRole[] = ["TOP", "JNG", "MID", "ADC", "SUPP", "FILL"];

function RoleFilter({ label, value, onChange }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className={styles.roleFilter} data-active={Boolean(value)}>
      <span>{label}</span>
      <select aria-label={label + " role"} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">All roles</option>
        {roles.map((role) => <option key={role} value={role}>{hubRoleLabel(role)}</option>)}
      </select>
      <ChevronDown size={15} aria-hidden="true" />
    </label>
  );
}

function Role({ role, label }: { role: HubRole | null; label: string }) {
  return (
    <span className={styles.role}>
      <span className={styles.roleLabel}>{label}</span>
      {role ? (
        <span className={styles.roleValue}>
          <Image src={HUB_ROLE_ICONS[role]} alt="" width={17} height={17} unoptimized />
          {hubRoleLabel(role)}
        </span>
      ) : <span className={styles.missing}>Not set</span>}
    </span>
  );
}

function initials(name: string) {
  const words = name.trim().split(/\s+/u);
  if (words.length > 1) return (Array.from(words[0])[0] + Array.from(words[words.length - 1])[0]).toUpperCase();
  return Array.from(words[0]).slice(0, 2).join("").toUpperCase() || "·";
}

function Metric({ label, value, detail }: {
  label: string;
  value?: string | number;
  detail?: string;
}) {
  return (
    <span className={styles.metric}>
      <span className={styles.metricLabel}>{label}</span>
      {value == null
        ? <span className={styles.missing} aria-label="Unavailable">—</span>
        : <b>{value}</b>}
      {detail && <span className={styles.metricDetail}>{detail}</span>}
    </span>
  );
}

function QueueRank({ label, rank }: { label: string; rank: DirectoryPlayer["solo"] }) {
  return <Metric label={label} value={rank?.tier} detail={rank?.lp != null ? `${rank.lp} LP` : undefined} />;
}

function PlayerRow({ player }: { player: DirectoryPlayer }) {
  const [expanded, setExpanded] = useState(false);
  const { inhouse, solo, flex } = player;
  const statsId = `directory-stats-${player.id}`;

  return (
    <li className={styles.row} data-expanded={expanded}>
      <Link href={`/hub/players/${player.id}`} prefetch={false} className={styles.identity}>
        <span aria-hidden="true" className={styles.monogram}>{initials(player.name)}</span>
        <span className={styles.identityText}>
          <strong>{player.name}</strong>
          <span>{player.riotId ?? "Riot ID hidden"}</span>
        </span>
      </Link>
      <span className={styles.roles}>
        <Role label="Primary" role={player.primaryRole} />
        <Role label="Secondary" role={player.secondaryRole} />
      </span>
      <span className={styles.ecl}>
        <Metric label="ECL rank" value={inhouse ? `#${inhouse.rank}` : undefined}
          detail={inhouse ? `${inhouse.elo} ELO` : undefined} />
      </span>
      <button type="button" className={styles.toggle} aria-expanded={expanded} aria-controls={statsId}
        onClick={() => setExpanded(!expanded)}>
        {expanded ? "Hide stats" : "More stats"} <ChevronDown size={13} aria-hidden="true" />
      </button>
      <div className={styles.moreStats} id={statsId}>
        <Metric label="Season games" value={inhouse?.gamesPlayed} />
        <QueueRank label="Solo/Duo" rank={solo} />
        <QueueRank label="Flex" rank={flex} />
      </div>
      <ChevronRight size={17} aria-hidden="true" className={styles.arrow} />
    </li>
  );
}

export function PlayerDirectory({ players }: { players: DirectoryPlayer[] }) {
  const [query, setQuery] = useState("");
  const [primary, setPrimary] = useState("");
  const [secondary, setSecondary] = useState("");
  const [page, setPage] = useState(1);
  const search = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);

  const term = query.trim().toLowerCase();
  const hasFilters = Boolean(term || primary || secondary);
  const filtered = useMemo(() => players.filter((player) =>
    (!primary || player.primaryRole === primary) &&
    (!secondary || player.secondaryRole === secondary) &&
    (!term || player.name.toLowerCase().includes(term) || player.riotId?.toLowerCase().includes(term))
  ), [players, primary, secondary, term]);
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pages);
  const start = (currentPage - 1) * pageSize;
  const visible = filtered.slice(start, start + pageSize);

  function clearFilters() {
    setQuery("");
    setPrimary("");
    setSecondary("");
    setPage(1);
    search.current?.focus();
  }

  function changePage(next: number) {
    setPage(next);
    results.current?.focus({ preventScroll: true });
    results.current?.scrollIntoView({ block: "start" });
  }

  return (
    <section className={styles.directory} aria-labelledby="player-directory-title">
      <header className={styles.heading}>
        <span className={styles.verified}>
          <BadgeCheck size={16} aria-hidden="true" />
          {players.length} verified {players.length === 1 ? "player" : "players"}
        </span>
        <h1 id="player-directory-title">Players</h1>
      </header>
      <div className={styles.panel}>
        {players.length > 0 && (
          <div className={styles.filters} role="search" aria-label="Player directory">
            <label className={styles.search}>
              <Search size={18} aria-hidden="true" />
              <input ref={search} type="search" aria-label="Search by player name or Riot ID"
                placeholder="Search by name or Riot ID" value={query}
                onChange={(event) => { setQuery(event.target.value); setPage(1); }} />
            </label>
            <RoleFilter label="Primary" value={primary} onChange={(role) => { setPrimary(role); setPage(1); }} />
            <RoleFilter label="Secondary" value={secondary} onChange={(role) => { setSecondary(role); setPage(1); }} />
          </div>
        )}
        <div ref={results} tabIndex={-1} role="region" aria-label="Player results" className={styles.results}>
          {hasFilters && (
            <div className={styles.filterSummary}>
              <span role="status">{filtered.length} of {players.length} players</span>
              <button type="button" onClick={clearFilters}>Clear filters</button>
            </div>
          )}
          {visible.length > 0 ? (
            <>
              <div aria-hidden="true" className={styles.columns}>
                <span>Player</span><span>Roles</span><span>ECL rank</span>
                <span>Inhouse games <small>This season</small></span><span>Solo/Duo</span><span>Flex</span>
              </div>
              <ul className={styles.list}>
                {visible.map((player) => <PlayerRow key={player.id} player={player} />)}
              </ul>
            </>
          ) : (
            <p className={styles.empty}>{players.length ? "No players match your filters." : "No verified players yet."}</p>
          )}
          {pages > 1 && (
            <nav className={styles.paging} aria-label="Player results pages">
              <span role="status">{start + 1}–{start + visible.length} of {filtered.length} players</span>
              <div>
                <button type="button" aria-label="Previous page" disabled={currentPage === 1}
                  onClick={() => changePage(currentPage - 1)}><ChevronLeft size={17} /></button>
                <span>{currentPage} / {pages}</span>
                <button type="button" aria-label="Next page" disabled={currentPage === pages}
                  onClick={() => changePage(currentPage + 1)}><ChevronRight size={17} /></button>
              </div>
            </nav>
          )}
        </div>
      </div>
    </section>
  );
}
