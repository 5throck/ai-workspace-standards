// Client-safe types and formatting for business-target standards
// (md_business_target, ADR-0114). Split from lib/business-targets.ts so the
// admin console and the fs evidence table can format values in the browser —
// the server module owns the DB logic and re-exports from here.

import { fmtNpvEok } from "./npv-format.ts";
import { formatNumber, formatPct, type Locale } from "./format.ts";
import { catalogText } from "./localization/prose.ts";

export type TargetDirection = "gte" | "lte"; // gte = 이상, lte = 이하

export type TargetUnit = "krw_m" | "pct" | "years" | "none";

export interface MetricPreset {
  key: string;
  label: string; // Korean UI label
  direction: TargetDirection;
  unit: TargetUnit;
  /** false → the fs evidence table shows "수동 확인" instead of a computed actual. */
  computable: boolean;
}

/** Curated presets — stored as metric_key rows so operators can add rows without
 * a migration; anything outside this list must use metric_key='custom' + label. */
export const METRIC_PRESETS: MetricPreset[] = (
  [
    ["revenue", "gte", "krw_m"],
    ["operating_margin", "gte", "pct"],
    ["period", "lte", "years"],
    ["npv", "gte", "krw_m"],
    ["irr", "gte", "pct"],
  ] as const
).map(([key, direction, unit]) => ({
  key,
  label: catalogText("ko", `components.businessTargetsFormat.metric.${key}`),
  direction,
  unit,
  computable: true,
}));

export function metricPresetLabel(metricKey: string, locale = "ko"): string {
  return catalogText(locale, `components.businessTargetsFormat.metric.${metricKey}`);
}

export const CUSTOM_METRIC_KEY = "custom";

const DIRECTIONS = new Set<TargetDirection>(["gte", "lte"]);

export function parseDirection(value: unknown): TargetDirection | null {
  return typeof value === "string" && DIRECTIONS.has(value as TargetDirection) ? (value as TargetDirection) : null;
}

export function parseTargetValue(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function presetFor(metricKey: string): MetricPreset | null {
  return METRIC_PRESETS.find((p) => p.key === metricKey) ?? null;
}

/** Storage units (ADR-0061 money = KRW millions, ratios for %) vs the input
 * units the UI collects from the operator. */
export interface UnitSpec {
  /** Operator-facing unit label next to the value input. */
  inputLabel: string;
  /** multiplier: stored = input × factor. */
  factor: number;
}

export function unitSpec(unit: TargetUnit, locale = "ko"): UnitSpec {
  if (unit === "krw_m")
    return { inputLabel: catalogText(locale, "components.businessTargetsFormat.unit.krw_m"), factor: 100 };
  if (unit === "pct") return { inputLabel: "%", factor: 0.01 };
  if (unit === "years")
    return { inputLabel: catalogText(locale, "components.businessTargetsFormat.unit.years"), factor: 1 };
  return { inputLabel: "", factor: 1 };
}

/** Display formatting shared by the admin console and the fs evidence table.
 * Money targets are stored in KRW millions (ADR-0061) and shown in 억원. */
export function formatTargetValue(value: number, unit: TargetUnit, locale: Locale | string = "ko"): string {
  if (unit === "krw_m") return fmtNpvEok(value, locale);
  // A `pct` target is stored as a RATIO (the editor's input factor is 0.01), so
  // the helper's default `unit: "ratio"` applies — not `unit: "percent"`.
  if (unit === "pct") return formatPct(value, { locale });
  if (unit === "none") return formatNumber(value, locale, { maximumFractionDigits: 2 });
  return catalogText(locale, "components.businessTargetsFormat.format.years", {
    value: formatNumber(value, locale, { maximumFractionDigits: 1 }),
  });
}

export function formatDirectionLabel(direction: TargetDirection, locale = "ko"): string {
  return catalogText(locale, `components.businessTargetsFormat.direction.${direction}`);
}

export function formatDirectionSymbol(direction: TargetDirection): string {
  return direction === "gte" ? "≥" : "≤";
}
