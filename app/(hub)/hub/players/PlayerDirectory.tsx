"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowDown, ArrowUp, ArrowUpDown, BadgeCheck, ChevronDown, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { HUB_ROLE_ICONS, hubRoleLabel, type HubRole } from "@/lib/hub-profile";
import { sortDirectoryPlayers, type DirectorySortKey, type SortDirection } from "./directory-sort";
import { useDirectoryAvatars } from "./use-directory-avatars";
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

function RoleFilter({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <label className={styles.roleFilter} data-active={Boolean(value)}>
      <span>Role</span>
      <select aria-label="Role" value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">All roles</option>
        {roles.map((role) => <option key={role} value={role}>{hubRoleLabel(role)}</option>)}
      </select>
      <ChevronDown size={15} aria-hidden="true" />
    </label>
  );
}

const sortColumns: Record<DirectorySortKey, { label: string; initial: SortDirection }> = {
  player: { label: "Player", initial: "asc" },
  roles: { label: "Roles", initial: "asc" },
  inhouse: { label: "ECL rank", initial: "asc" },
  games: { label: "Inhouse games", initial: "desc" },
  solo: { label: "Solo/Duo", initial: "desc" },
  flex: { label: "Flex", initial: "desc" },
};
const sortKeys = Object.keys(sortColumns) as DirectorySortKey[];
const roleOrderLabel = "Primary / Secondary";
type DirectoryOrder = { key: DirectorySortKey; direction: SortDirection };
const defaultOrder: DirectoryOrder = { key: "player", direction: "asc" };

function SortControls({ order, onSort }: { order: DirectoryOrder; onSort: (key: DirectorySortKey) => void }) {
  const ascending = order.direction === "asc";
  const DirectionIcon = ascending ? ArrowUp : ArrowDown;
  const directionLabel = ascending ? "Ascending" : "Descending";
  const current = `Sorted by ${sortColumns[order.key].label}, ${directionLabel.toLowerCase()}.`;

  return (
    <>
      <span className="sr-only" id="directory-sort-status" role="status">{current}</span>
      <div className={styles.columns} role="group" aria-label="Sort players by column">
        {sortKeys.map((key) => {
          const selected = key === order.key;
          const { label } = sortColumns[key];
          const Icon = selected ? DirectionIcon : ArrowUpDown;
          return (
            <button key={key} type="button" data-active={selected} aria-label={`Sort by ${label}`}
              aria-describedby={selected ? "directory-sort-status" : undefined}
              onClick={() => onSort(key)}>
              <span>
                {label}
                {key === "roles" && <small>{roleOrderLabel}</small>}
                {key === "games" && <small>This season</small>}
              </span>
              <Icon size={13} aria-hidden="true" />
            </button>
          );
        })}
      </div>
      <div className={styles.mobileSort}>
        <label className={styles.sortSelect}>
          <span>Sort by</span>
          <select aria-label="Sort by" value={order.key} onChange={(event) => onSort(event.target.value as DirectorySortKey)}>
            {sortKeys.map((key) => <option key={key} value={key}>{sortColumns[key].label}</option>)}
          </select>
        </label>
        <button type="button" className={styles.sortDirection} aria-label={`Switch to ${ascending ? "descending" : "ascending"} order`}
          aria-describedby="directory-sort-status" onClick={() => onSort(order.key)}>
          <DirectionIcon size={14} aria-hidden="true" /> {directionLabel}
        </button>
        <span className={styles.mobileRoleKey}>Roles · {roleOrderLabel}</span>
      </div>
    </>
  );
}

function PlayerRoles({ primary, secondary }: { primary: HubRole | null; secondary: HubRole | null }) {
  const primaryName = primary && hubRoleLabel(primary);
  const secondaryName = secondary && hubRoleLabel(secondary);
  return (
    <span className={styles.roles} role="group"
      aria-label={`Primary role: ${primaryName ?? "Not set"}. Secondary role: ${secondaryName ?? "Not set"}.`}>
      <span className={styles.primaryRole} aria-hidden="true">
        {primary && <Image src={HUB_ROLE_ICONS[primary]} alt="" width={14} height={14} unoptimized />}
        {primaryName ?? "—"}
      </span>
      {secondary && (
        <span className={styles.secondaryRole} aria-hidden="true">
          <span className={styles.roleDivider}>/</span>
          <Image src={HUB_ROLE_ICONS[secondary]} alt="" width={14} height={14} unoptimized />
          {secondaryName}
        </span>
      )}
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

function PlayerRow({ player, avatarUrl }: { player: DirectoryPlayer; avatarUrl?: string }) {
  const [expanded, setExpanded] = useState(false);
  const [failedAvatar, setFailedAvatar] = useState<string>();
  const { inhouse, solo, flex } = player;
  const statsId = `directory-stats-${player.id}`;

  return (
    <li className={styles.row} data-expanded={expanded}>
      <Link href={`/hub/players/${player.id}`} prefetch={false} className={styles.identity}>
        <span aria-hidden="true" className={styles.monogram}>
          {avatarUrl && avatarUrl !== failedAvatar ? (
            <Image src={avatarUrl} alt="" width={36} height={36} unoptimized
              onError={() => setFailedAvatar(avatarUrl)} />
          ) : initials(player.name)}
        </span>
        <span className={styles.identityText}>
          <strong>{player.name}</strong>
          <span>{player.riotId ?? "Riot ID hidden"}</span>
        </span>
      </Link>
      <PlayerRoles primary={player.primaryRole} secondary={player.secondaryRole} />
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

export function PlayerDirectory({ players, description }: { players: DirectoryPlayer[]; description: string }) {
  const [query, setQuery] = useState("");
  const [role, setRole] = useState("");
  const [primaryOnly, setPrimaryOnly] = useState(false);
  const [played, setPlayed] = useState(false);
  const [order, setOrder] = useState<DirectoryOrder>(defaultOrder);
  const [page, setPage] = useState(1);
  const search = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLDivElement>(null);

  const term = query.trim().toLowerCase();
  const hasFilters = Boolean(term || role || played);
  const canClear = hasFilters || order.key !== defaultOrder.key || order.direction !== defaultOrder.direction;
  const filtered = useMemo(() => {
    const matches = players.filter((player) =>
      (!role || player.primaryRole === role || (!primaryOnly && player.secondaryRole === role)) &&
      (!played || (player.inhouse?.gamesPlayed ?? 0) > 0) &&
      (!term || player.name.toLowerCase().includes(term) || player.riotId?.toLowerCase().includes(term))
    );
    return sortDirectoryPlayers(matches, order.key, order.direction);
  }, [players, role, primaryOnly, played, term, order]);
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pages);
  const start = (currentPage - 1) * pageSize;
  const visible = useMemo(() => filtered.slice(start, start + pageSize), [filtered, start]);
  const avatars = useDirectoryAvatars(visible);

  function clearFilters() {
    setQuery("");
    setRole("");
    setPrimaryOnly(false);
    setPlayed(false);
    setOrder(defaultOrder);
    setPage(1);
    search.current?.focus();
  }

  function changeOrder(key: DirectorySortKey) {
    setOrder((previous) => {
      if (key !== previous.key) return { key, direction: sortColumns[key].initial };
      return { key, direction: previous.direction === "asc" ? "desc" : "asc" };
    });
    setPage(1);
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
        <p className={styles.description}>{description}</p>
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
            <RoleFilter value={role} onChange={(nextRole) => {
              setRole(nextRole);
              if (!nextRole) setPrimaryOnly(false);
              setPage(1);
            }} />
            <label className={styles.checkFilter} data-filter="primary">
              <input type="checkbox" disabled={!role} checked={primaryOnly}
                onChange={(event) => { setPrimaryOnly(event.target.checked); setPage(1); }} />
              Primary only
            </label>
            <label className={styles.checkFilter} data-filter="played">
              <input type="checkbox" checked={played}
                onChange={(event) => { setPlayed(event.target.checked); setPage(1); }} />
              Played inhouse this season
            </label>
            <button type="button" className={styles.clearFilters} disabled={!canClear} onClick={clearFilters}>
              Clear filters
            </button>
          </div>
        )}
        <div ref={results} tabIndex={-1} role="region" aria-label="Player results" className={styles.results}>
          {hasFilters && (
            <div className={styles.filterSummary}>
              <span role="status">{filtered.length} of {players.length} players</span>
            </div>
          )}
          {visible.length > 0 ? (
            <>
              <SortControls order={order} onSort={changeOrder} />
              <ul className={styles.list}>
                {visible.map((player) => <PlayerRow key={player.id} player={player} avatarUrl={avatars?.[player.id]} />)}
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
