type RankedMatchDetail = {
  kda?: string;
  itemIds?: (string | null)[];
};

/** Only these two verified participant fields may enter a ranked history row. */
export function readRankedMatchDetail(value: unknown): RankedMatchDetail | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const { kda, itemIds } = value as Record<string, unknown>;
  const result: RankedMatchDetail = {};
  if (typeof kda === "string" && /^\d{1,3}\/\d{1,3}\/\d{1,3}$/.test(kda)) {
    result.kda = kda;
  }
  if (
    Array.isArray(itemIds) && itemIds.length === 7 &&
    Array.from(itemIds).every(id => id === null || (typeof id === "string" && /^[1-9]\d{0,5}$/.test(id)))
  ) {
    result.itemIds = [...itemIds];
  }
  return result.kda || result.itemIds ? result : null;
}
