import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, ChevronDown } from "lucide-react";
import { useState, type CSSProperties } from "react";
import { ScoreboardItem } from "@/components/ScoreboardItem";
import type { FinalBuildItem } from "@/lib/final-item-slots";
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
  href?: string;
  award?: "MVP" | "SVP" | null;
  kda?: string | null;
  items?: (FinalBuildItem | null)[] | null;
  lpChange?: number | null;
  eloBefore?: number | null;
  eloAfter?: number | null;
  detail?: string | null;
};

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
    "minmax(4.25rem, 0.65fr)", "minmax(0, 1.65fr)",
    showKda && "minmax(4.4rem, 0.8fr)", showItems && "minmax(11.5rem, 1.3fr)",
    showRating && "minmax(4.4rem, 0.7fr)", "1rem",
  ].filter(Boolean).join(" ");
  return (
    <div className={styles.history} style={{ "--history-columns": columns } as CSSProperties} data-match-history={inhouse ? "inhouse" : "ranked"}>
      <div aria-hidden="true" className={`${styles.grid} ${styles.headings}`}>
        <span>Result</span><span>Champion / Match</span>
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
          const meta = [game.role && roleName(game.role), game.gameLabel].filter(Boolean).join(" · ");
          const summary = (
            <>
              <span className={styles.outcome}>
                <span className={styles.badge} data-result={outcome}>{outcome}</span>
                {game.dateLabel && <span className={styles.secondary}>{game.dateLabel}</span>}
              </span>
              <span className={styles.champion}>
                {game.championId && names.has(game.championId) && <Image className={styles.portrait} src={`/lol/champions/${game.championId}.png`} width={36} height={36} alt="" />}
                <span className={styles.identity}>
                  <strong>{champ}</strong>
                  {meta && <span className={styles.secondary}>{meta}</span>}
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
                    {game.items && <p><strong>Final build</strong> {game.items.map(item => item?.name ?? "Empty slot").join(" · ")}</p>}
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
