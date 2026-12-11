import { useState } from "react";
import { ScoreboardItem } from "@/components/ScoreboardItem";
import type { FinalBuildItem } from "@/lib/final-item-slots";
import styles from "./ProfileMatchHistoryList.module.css";

export function ProfileFinalBuild({ items, compact = false }: {
  items: (FinalBuildItem | null)[];
  compact?: boolean;
}) {
  const [hovered, setHovered] = useState<number | null>(null);
  const [focused, setFocused] = useState<number | null>(null);
  const activeSlot = hovered ?? focused;
  const activeItem = activeSlot == null ? null : items[activeSlot];

  return (
    <div className={compact ? styles.compactBuild : styles.build}>
      <div className={styles.buildHeading}>
        {!compact && <strong>Final build</strong>}
        {activeItem && <span aria-hidden="true">{activeItem.name}</span>}
      </div>
      <div className={styles.buildSlots} role="group" aria-label="Final build">
        {items.map((item, slot) => {
          const icon = <ScoreboardItem key={item?.id ?? "empty"} itemId={item?.id ?? null} name={item?.name} slot={slot + 1} size={compact ? "scoreboard" : "matchup"} />;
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
