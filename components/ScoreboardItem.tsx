"use client";

import Image from "next/image";
import { useState } from "react";

const sizes = {
  scoreboard: { pixels: 22, style: "size-[22px] rounded-md" },
  row: { pixels: 30, style: "size-[30px] rounded-lg" },
  compact: { pixels: 26, style: "size-[26px] rounded-md" },
  matchup: { pixels: 38, style: "size-[38px] rounded-lg" },
};

export function ScoreboardItem({ itemId, name, slot, size = "scoreboard" }: {
  itemId: string | null;
  name?: string;
  slot: number;
  size?: keyof typeof sizes;
}) {
  const [failed, setFailed] = useState(false);
  const { pixels, style } = sizes[size];
  if (!itemId) {
    return <span role="img" aria-label={`Empty final item slot ${slot}`} className={`${style} shrink-0 border border-white/[0.07] bg-white/[0.025]`} />;
  }
  const label = name ?? `Item ${itemId}`;
  if (failed) {
    const message = `${label} image unavailable`;
    return <span role="img" aria-label={message} title={message} className={`flex ${style} shrink-0 items-center justify-center border border-white/10 bg-white/5 text-xs text-white/70`}>?</span>;
  }
  return <Image src={`/lol/items/${itemId}.png`} alt={name ?? `Final item ${itemId}`} title={label} width={pixels} height={pixels} onError={() => setFailed(true)} className={`${style} shrink-0 object-cover ring-1 ring-white/[0.07]`} />;
}
