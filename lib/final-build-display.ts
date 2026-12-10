import catalog from "@/public/lol/items/items.json";
import type { FinalBuildItem } from "./final-item-slots";

const catalogItems: Record<string, { name: string }> = catalog.data;

export function describeFinalBuild(slots: (string | null)[] | null): (FinalBuildItem | null)[] | null {
  return slots?.map(id => id ? { id, name: catalogItems[id]?.name ?? `Item ${id}` } : null) ?? null;
}
