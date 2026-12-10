export type FinalBuildItem = { id: string; name: string };

/** Zero is a recorded empty slot. A report with no usable slot data is unavailable. */
export function normalizeFinalItemSlots(values: unknown[]) {
  let recorded = false;
  const slots = Array.from({ length: 7 }, (_, index) => {
    const value = values[index];
    if (typeof value !== "number" && typeof value !== "string") return null;
    const text = String(value).trim();
    if (!/^\d{1,6}$/.test(text)) return null;
    recorded = true;
    return Number(text) === 0 ? null : String(Number(text));
  });
  return recorded ? slots : null;
}

export function readFinalItemSlots(player: Record<string, unknown> | null) {
  return player && normalizeFinalItemSlots(
    Array.from({ length: 7 }, (_, index) => player[`zhuangbei${index + 1}`]),
  );
}
