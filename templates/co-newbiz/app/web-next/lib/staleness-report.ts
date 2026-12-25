// @version 1.0.0
/** Pure assembly of the cross-stage staleness report (read-only inputs). */

export type StalenessStatus = "ok" | "stale" | "missing" | "not_applicable";

export interface StalenessItem {
  area: "s2_entry_market" | "s5_pin" | "s8_scenarios";
  status: StalenessStatus;
  detail: string;
  reasons?: string[];
  data?: Record<string, unknown>;
}

export interface StalenessReport {
  generated_at: string;
  ok: boolean;
  stale_count: number;
  items: StalenessItem[];
}

export function buildStalenessReport(items: StalenessItem[], generatedAt: string): StalenessReport {
  const staleCount = items.filter((i) => i.status === "stale").length;
  return { generated_at: generatedAt, ok: staleCount === 0, stale_count: staleCount, items };
}
