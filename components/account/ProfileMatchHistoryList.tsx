import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, ChevronDown, Clock3 } from "lucide-react";
import { useState, type CSSProperties } from "react";
import { ScoreboardItem } from "@/components/ScoreboardItem";
import type { FinalBuildItem } from "@/lib/final-item-slots";
import { HUB_ROLE_ICONS, normalizeHubRole } from "@/lib/hub-profile";
import { championName, roleName } from "@/lib/lzyumi-display";
import champions from "@/public/lol/champions/champions.json";
import styles from "./ProfileMatchHistoryList.module.css";

const names = new Map(champions.map(({ id, name }) => [String(id), name]));

export type ProfileMatchHistoryEntry = {
  id: string;
  isWin: boolean | null;
  championId?: string | null;
  role?: string | null;
  dateLabel?: string | null;
  gameLabel?: string | null;
  durationLabel?: string | null;
  href?: string;
  award?: "MVP" | "SVP" | null;
  kda?: string | null;
  items?: (FinalBuildItem | null)[] | null;
  lpChange?: number | null;
  eloBefore?: number | null;
  eloAfter?: number | null;
  detail?: string | null;
};

function ExpandedBuild({ items }: { items: (FinalBuildItem | null)[] }) {
  const [hovered, setHovered] = useState<number | null>(null);
  const [focused, setFocused] = useState<number | null>(null);
  const activeSlot = hovered ?? focused;
  const activeItem = activeSlot == null ? null : items[activeSlot];

  return (
    <div className={styles.build}>
      <div className={styles.buildHeading}>
        <strong>Final build</strong>
        {activeItem && <span aria-hidden="true">{activeItem.name}</span>}
      </div>
      <div className={styles.buildSlots} role="group" aria-label="Final build">
        {items.map((item, slot) => {
          const icon = <ScoreboardItem key={item?.id ?? "empty"} itemId={item?.id ?? null} name={item?.name} slot={slot + 1} size="matchup" />;
          return (
            <span key={slot} className={slot === 6 ? styles.trinket : undefined}>
              {item ? (
                <button
                  type="button"
                  aria-label={item.name}
                  onPointerEnter={event => { if (event.pointerType === "mouse") setHovered(slot); }}
                  onPointerLeave={() => setHovered(null)}
                  onFocus={() => { setHovered(null); setFocused(slot); }}
                  onBlur={() => setFocused(null)}
                  onClick={event => event.currentTarget.focus()}
                >
                  {icon}
                </button>
              ) : icon}
            </span>
          );
        })}
      </div>
    </div>
  );
}

export function ProfileMatchHistoryList({ entries, label, inhouse = false }: {
  entries: ProfileMatchHistoryEntry[];
  label: string;
  inhouse?: boolean;
}) {
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? entries : entries.slice(0, 6);
  const showKda = inhouse || entries.some(game => game.kda != null);
  const showItems = inhouse || entries.some(game => game.items != null);
  const showRating = inhouse || entries.some(game => game.lpChange != null || game.eloAfter != null);
  const columns = [
    inhouse ? "minmax(4.25rem, 0.65fr)" : "clamp(7.5rem, 13cqw, 13rem)",
    "minmax(0, 1.65fr)",
    showKda && "minmax(4.4rem, 0.8fr)", showItems && "minmax(11.5rem, 1.3fr)",
    showRating && "minmax(4.4rem, 0.7fr)", "1rem",
  ].filter(Boolean).join(" ");
  return (
    <div className={styles.history} style={{ "--history-columns": columns } as CSSProperties} data-match-history={inhouse ? "inhouse" : "ranked"}>
      <div aria-hidden="true" className={`${styles.grid} ${styles.headings}`}>
        <span>Result</span><span>{inhouse ? "Champion / Match" : "Champion / Role"}</span>
        {showKda && <span>KDA</span>}
        {showItems && <span>Final items</span>}
        {showRating && <span className={styles.right}>LP / Rating</span>}
      </div>
      <ul className={styles.list} aria-label={label}>
        {visible.map(game => {
          const champ = championName(game.championId, names);
          const outcome = game.isWin === null ? "Unknown" : game.isWin ? "Win" : "Loss";
          const hasRatingPair = game.eloBefore != null && game.eloAfter != null;
          const expandable = Boolean(game.href || game.detail || hasRatingPair || game.items);
          const roleLabel = game.role && roleName(game.role);
          const iconRole = normalizeHubRole(roleLabel) ?? normalizeHubRole(game.role);
          const meta = [roleLabel, game.gameLabel].filter(Boolean).join(" · ");
          const summary = (
            <>
              <span className={styles.outcome}>
                <span className={styles.resultLine}>
                  <span className={styles.badge} data-result={outcome}>{outcome}</span>
                  {game.durationLabel && (
                    <span className={styles.duration}>
                      <Clock3 aria-hidden="true" size={12} />
                      <span className="sr-only">Duration </span>{game.durationLabel}
                    </span>
                  )}
                </span>
                {game.dateLabel && <span className={styles.secondary}>{game.dateLabel}</span>}
              </span>
              <span className={styles.champion}>
                {game.championId && names.has(game.championId) && <Image className={styles.portrait} src={`/lol/champions/${game.championId}.png`} width={36} height={36} alt="" />}
                <span className={styles.identity}>
                  <strong>{champ}</strong>
                  {meta && <span className={styles.secondary}>
                    {iconRole && <Image className={styles.roleIcon} src={HUB_ROLE_ICONS[iconRole]} width={15} height={15} alt="" />}
                    {meta}
                  </span>}
                  {game.award && <span className={styles.award} data-award={game.award}>{game.award}</span>}
                </span>
              </span>
              {showKda && <span className={styles.kda}><span className={styles.mobileLabel}>KDA </span>{game.kda ?? "—"}</span>}
              {showItems && <span className={styles.items} role="group" aria-label="Final items">
                {game.items ? game.items.map((item, slot) => (
                  <span key={slot} className={slot === 6 ? styles.trinket : undefined}>
                    <ScoreboardItem key={item?.id ?? "empty"} itemId={item?.id ?? null} name={item?.name} slot={slot + 1} />
                  </span>
                )) : <span className={styles.secondary}>Not recorded</span>}
              </span>}
              {showRating && <span className={styles.rating}>
                {game.lpChange != null && <strong data-change={Math.sign(game.lpChange)}>{game.lpChange > 0 ? "+" : ""}{game.lpChange} LP</strong>}
                {game.eloAfter != null && <span className={styles.secondary}>{game.eloAfter} ELO</span>}
              </span>}
              {expandable && <ChevronDown size={15} className={styles.chevron} aria-hidden="true" />}
            </>
          );
          return (
            <li key={game.id}>
              {expandable ? (
                <details>
                  <summary className={styles.grid}>{summary}</summary>
                  <div className={styles.detail}>
                    {hasRatingPair && <p><strong>Match rating</strong> {game.eloBefore} → {game.eloAfter} ELO</p>}
                    {game.items && <ExpandedBuild items={game.items} />}
                    {game.detail && <p>{game.detail}</p>}
                    {game.href && <Link href={game.href}>View {game.gameLabel || "match"} <ArrowUpRight size={14} aria-hidden="true" /></Link>}
                  </div>
                </details>
              ) : <div className={styles.grid}>{summary}</div>}
            </li>
          );
        })}
      </ul>
      {entries.length > 6 && <div className={styles.footer}>
        <span aria-live="polite">{visible.length} of {entries.length} matches</span>
        <button type="button" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>
          {showAll ? "Show latest 6 matches" : inhouse ? `View all inhouse matches (${entries.length})` : `View all matches (${entries.length})`}
        </button>
      </div>}
    </div>
  );
}
