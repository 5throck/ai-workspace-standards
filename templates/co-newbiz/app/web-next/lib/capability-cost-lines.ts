// ADR-0173 slice 1 (Proposed; decider approved Option A): S5 capability closing cost lines and
// milestone candidates. Pure and client-safe (no db, no node:crypto) so the S5 screen and the
// route share one derivation. Decision support only: reflection is a per-line human choice, the
// server recomputes every capability amount from the live judgement, nothing is a gate or a cap.
import capabilityCostData from "./capability-cost-lines.data.json";
import {
  JUDGEMENT_CATEGORIES,
  RESOLUTION_LABEL,
  resolutionLabel as resolutionLabelOf,
  type CapabilityGapRow,
  type GapResolution,
  type JudgementCategory,
  type MilestoneCandidate,
} from "./capability-gap.ts";
import { isStale, sha256Hex } from "./capability-linkage.ts";
import {
  findStaffingDuplicateWarnings,
  isStaffingPlanEntry,
  normalizeStaffingPlanEntry,
  staffingPlanAuditHash,
  staffingPlanChanged,
  staffingPlanOf,
  staffingPlanView,
  staffingSummaryVector,
  type StaffingPlanEntry,
  type StaffingDuplicateWarning,
  type StaffingPlanView,
} from "./staffing-plan.ts";
import { formatFixed, formatNumber, type Locale } from "./format.ts";
import { catalogText } from "./localization/prose.ts";

function ccl(locale: string | null | undefined, suffix: string, params: Record<string, string | number> = {}): string {
  return catalogText(locale ?? "ko", `components.capabilityCostLines.${suffix}`, params);
}
export {
  findStaffingDuplicateWarnings,
  isStaffingPlanEntry,
  staffingPlanOf,
  type StaffingDuplicateWarning,
  type StaffingPlanEntry,
  type StaffingPlanView,
};

export type CostCategory = JudgementCategory;
/** Categories a capability line may carry (cost side of the S8 vocabulary). */
export const CAPABILITY_COST_CATEGORIES: readonly CostCategory[] = JUDGEMENT_CATEGORIES;
/** UI label of a 분류 (labor/opex/capex). */
export const CATEGORY_LABEL: Record<CostCategory, string> = {
  labor: ccl("ko", "category.labor"),
  opex: ccl("ko", "category.opex"),
  capex: ccl("ko", "category.capex"),
};
/** Localized category label for the S8 cost category. */
export const categoryLabel = (category: CostCategory, locale = "ko"): string => ccl(locale, `category.${category}`);
export const CAPABILITY_BLOCK_TITLE = ccl("ko", "title.capabilityBlock");
export const MILESTONE_BLOCK_TITLE = ccl("ko", "title.milestoneBlock");
export const MILESTONE_START_NOTE = ccl("ko", "milestoneStartNote");
export const capabilityBlockTitle = (locale = "ko"): string => ccl(locale, "title.capabilityBlock");
export const milestoneBlockTitle = (locale = "ko"): string => ccl(locale, "title.milestoneBlock");
export const milestoneStartNote = (locale = "ko"): string => ccl(locale, "milestoneStartNote");

// ── Account sub-categories (ADR-0177 slice 1, design §2) ────────────────────
// Single source of the 세부 과목 vocabulary: 22 keys (capex 9, opex 10, labor 3; none under
// revenue/gov_rnd). Keys are stable ASCII; labels may be renamed without a data change. A
// sub-category never changes an S8 calculation path (only the top-level category does). Changes
// to this list require an ADR-0177 amendment. No unit prices or amounts live here.

export type SubCategoryKey =
  | "land_building"
  | "machinery"
  | "it_software"
  | "rnd_development"
  | "tech_license"
  | "patent_filing"
  | "fto_search"
  | "trademark_design"
  | "cert_equipment"
  | "rent_utility"
  | "materials"
  | "outsourcing"
  | "marketing_sales"
  | "insurance_tax_legal"
  | "product_cert"
  | "business_permit"
  | "cert_maintenance"
  | "patent_maintenance"
  | "opening_working_capital"
  | "direct_labor"
  | "recruiting_training"
  | "management_labor";

export interface SubCategoryDef {
  key: SubCategoryKey;
  label: string;
  parent: CostCategory;
  /** UI suggestion for a NEW row only; never overwrites a period a person set. */
  defaultPeriod: "monthly" | "yearly" | "lumpsum";
  /** Display group (optgroup) inside the parent; not a third level. */
  group?: string;
  /** Short treatment note shown as a hint (S8 or accounting caveat). */
  hint?: string;
}

const DEV_INTANGIBLE = ccl("ko", "group.developmentIntangible");
export const SUB_CATEGORIES: readonly SubCategoryDef[] = [
  { key: "land_building", label: ccl("ko", "sub.land_building"), parent: "capex", defaultPeriod: "lumpsum" },
  { key: "machinery", label: ccl("ko", "sub.machinery"), parent: "capex", defaultPeriod: "lumpsum" },
  {
    key: "it_software",
    label: ccl("ko", "sub.it_software"),
    parent: "capex",
    defaultPeriod: "lumpsum",
    hint: ccl("ko", "subHint.it_software"),
  },
  {
    key: "rnd_development",
    label: ccl("ko", "sub.rnd_development"),
    parent: "capex",
    defaultPeriod: "yearly",
    group: DEV_INTANGIBLE,
  },
  {
    key: "tech_license",
    label: ccl("ko", "sub.tech_license"),
    parent: "capex",
    defaultPeriod: "lumpsum",
    group: DEV_INTANGIBLE,
    hint: ccl("ko", "subHint.tech_license"),
  },
  {
    key: "patent_filing",
    label: ccl("ko", "sub.patent_filing"),
    parent: "capex",
    defaultPeriod: "lumpsum",
    group: DEV_INTANGIBLE,
  },
  {
    key: "fto_search",
    label: ccl("ko", "sub.fto_search"),
    parent: "capex",
    defaultPeriod: "lumpsum",
    group: DEV_INTANGIBLE,
  },
  {
    key: "trademark_design",
    label: ccl("ko", "sub.trademark_design"),
    parent: "capex",
    defaultPeriod: "lumpsum",
    group: DEV_INTANGIBLE,
  },
  { key: "cert_equipment", label: ccl("ko", "sub.cert_equipment"), parent: "capex", defaultPeriod: "lumpsum" },
  { key: "rent_utility", label: ccl("ko", "sub.rent_utility"), parent: "opex", defaultPeriod: "monthly" },
  { key: "materials", label: ccl("ko", "sub.materials"), parent: "opex", defaultPeriod: "yearly" },
  { key: "outsourcing", label: ccl("ko", "sub.outsourcing"), parent: "opex", defaultPeriod: "yearly" },
  { key: "marketing_sales", label: ccl("ko", "sub.marketing_sales"), parent: "opex", defaultPeriod: "yearly" },
  { key: "insurance_tax_legal", label: ccl("ko", "sub.insurance_tax_legal"), parent: "opex", defaultPeriod: "yearly" },
  { key: "product_cert", label: ccl("ko", "sub.product_cert"), parent: "opex", defaultPeriod: "lumpsum" },
  { key: "business_permit", label: ccl("ko", "sub.business_permit"), parent: "opex", defaultPeriod: "lumpsum" },
  { key: "cert_maintenance", label: ccl("ko", "sub.cert_maintenance"), parent: "opex", defaultPeriod: "yearly" },
  { key: "patent_maintenance", label: ccl("ko", "sub.patent_maintenance"), parent: "opex", defaultPeriod: "yearly" },
  {
    key: "opening_working_capital",
    label: ccl("ko", "sub.opening_working_capital"),
    parent: "opex",
    defaultPeriod: "lumpsum",
    hint: ccl("ko", "subHint.opening_working_capital"),
  },
  { key: "direct_labor", label: ccl("ko", "sub.direct_labor"), parent: "labor", defaultPeriod: "yearly" },
  {
    key: "recruiting_training",
    label: ccl("ko", "sub.recruiting_training"),
    parent: "labor",
    defaultPeriod: "lumpsum",
  },
  { key: "management_labor", label: ccl("ko", "sub.management_labor"), parent: "labor", defaultPeriod: "yearly" },
];

const SUB_BY_KEY: ReadonlyMap<string, SubCategoryDef> = new Map(SUB_CATEGORIES.map((d) => [d.key, d]));
export const SUB_CATEGORY_LABEL = Object.fromEntries(SUB_CATEGORIES.map((d) => [d.key, d.label])) as Record<
  SubCategoryKey,
  string
>;
export const SUB_CATEGORY_PARENT = Object.fromEntries(SUB_CATEGORIES.map((d) => [d.key, d.parent])) as Record<
  SubCategoryKey,
  CostCategory
>;
/** Label of the per-category row for lines without a sub-category. */
export const UNASSIGNED_SUB_LABEL = ccl("ko", "unassignedSub");
/** Localized label of a sub-category key. */
export const subCategoryLabel = (key: SubCategoryKey, locale = "ko"): string => ccl(locale, `sub.${key}`);
/** Localized hint of a sub-category key (empty when none). */
export const subCategoryHint = (key: SubCategoryKey, locale = "ko"): string => {
  const d = SUB_BY_KEY.get(key);
  if (!d?.hint) return "";
  return catalogText(locale, `components.capabilityCostLines.subHint.${key}`) || d.hint;
};
export const unassignedSubLabel = (locale = "ko"): string => ccl(locale, "unassignedSub");
/** Opex one-off sub-categories that the S8 `s5_plan` basis leaves out of the NPV (design §2.1). */
export const S5_PLAN_EXCLUDED_ONE_OFF: ReadonlySet<SubCategoryKey> = new Set<SubCategoryKey>([
  "product_cert",
  "business_permit",
  "opening_working_capital",
]);
/** Design §2.1 rule shown under the summary. */
export const SUB_CATEGORY_S8_NOTE = ccl("ko", "subCategoryS8Note");
export const subCategoryS8Note = (locale = "ko"): string => ccl(locale, "subCategoryS8Note");

export const isSubCategoryKey = (v: unknown): v is SubCategoryKey => typeof v === "string" && SUB_BY_KEY.has(v);
export const subCategoryDef = (key: unknown): SubCategoryDef | undefined =>
  typeof key === "string" ? SUB_BY_KEY.get(key) : undefined;
/** Sub-categories offered for a category (none for revenue/gov_rnd/unset). */
export const subCategoriesOf = (category: unknown): SubCategoryDef[] =>
  SUB_CATEGORIES.filter((d) => d.parent === category);
/** True when `sub` is a known key whose parent equals `category`. revenue/gov_rnd never have one. */
export function validSubCategory(category: unknown, sub: unknown): sub is SubCategoryKey {
  const d = subCategoryDef(sub);
  return !!d && d.parent === category;
}

/** Suggested sub-category for a capability judgement (design §5): resolution first, else the category's common default; null when no category. */
export function suggestSubCategory(
  resolution: GapResolution | null,
  category: CostCategory | null | undefined,
): SubCategoryKey | null {
  const byResolution: Partial<Record<GapResolution, SubCategoryKey>> = {
    build: "machinery",
    hire: "direct_labor",
    partner: "outsourcing",
    invest: "machinery",
  };
  const fallback: Record<CostCategory, SubCategoryKey> = {
    capex: "machinery",
    opex: "outsourcing",
    labor: "direct_labor",
  };
  const r = resolution ? byResolution[resolution] : undefined;
  if (!category) return r ?? null;
  return r && SUB_CATEGORY_PARENT[r] === category ? r : fallback[category];
}
/** ADR-0175 staffing defaults (fixed, read-only, no storage): derived salary lines and the recruiting one-off. */
export const STAFFING_SUB_CATEGORY = {
  salary: "direct_labor",
  recruiting: "recruiting_training",
} as const satisfies Record<string, SubCategoryKey>;

/** The judgement fields this feature reads (a subset of AttainabilityRowView, so server and client share it). */
export type LinkedSpendPeriod = "monthly" | "quarterly" | "yearly" | "lumpsum";

/** Korean labels for the recurring periods (promotion notes); lumpsum is labelled 일시불 separately. */
const PERIOD_LABEL_KO: Record<Exclude<LinkedSpendPeriod, "lumpsum">, string> = {
  monthly: ccl("ko", "period.monthly"),
  quarterly: ccl("ko", "period.quarterly"),
  yearly: ccl("ko", "period.yearly"),
};

export interface CostSourceRow {
  id: string;
  capability: string;
  resolution: GapResolution | null;
  /** 분류 (ADR-0173 amendment 2026-10-15): the judgement's own category; null = 미입력. */
  category: JudgementCategory | null;
  closing_cost_krw_m: number | null;
  months_to_attain: number | null;
  grade: string | null;
  /** Null when unconfirmed or stale (rowView clears it for stale rows). */
  confirmed_at: string | null;
  stale: boolean;
  /** 2026-10-18 decider ask — 판정이 고른 집행 주기 (금액 = 주기당 금액); null = 일시불 취급. */
  period: LinkedSpendPeriod | null;
}

export const sourceRowOf = (r: CapabilityGapRow): CostSourceRow => {
  const a = r.attainability;
  const stale = isStale(r);
  return {
    id: r.id,
    capability: r.capability,
    resolution: r.resolution,
    category: a?.category ?? null,
    period: a?.spendPeriod ?? null,
    closing_cost_krw_m: a?.closingCostKrwM ?? null,
    months_to_attain: a?.monthsToAttain ?? null,
    grade: a?.grade ?? null,
    confirmed_at: stale ? null : (a?.confirmedAt ?? null),
    stale,
  };
};

// ── Horizon meta (ADR-0174 slice 1) ─────────────────────────────────────────

/** 검토 기간 default — the S8 bc.horizon_years default (design 2/OD-2). */
export const DEFAULT_HORIZON_YEARS = 5;
/** 검토 기간 bounds; outside is a save-time 400 (design 5). */
export const MIN_HORIZON_YEARS = 1;
export const MAX_HORIZON_YEAR_LIMIT = 15;
export const PLAN_META_SOURCE = "plan_meta" as const;
/** The one meta entry in business_case_lines_json carrying the S5 검토 기간. */
export interface PlanMetaEntry {
  source: typeof PLAN_META_SOURCE;
  horizonYears: number;
  /** ADR-0176: decider-entered simulation assumption-range overrides (absent = ADR defaults). */
  simOverrides?: SimOverrides;
}

// ── Simulation assumption overrides (ADR-0176) ───────────────────────────────

/**
 * Decider-entered assumption-range overrides for the S5 투자 시뮬레이션 bands. Every key is
 * optional (absent = the ADR-0176 default constant); values widen OR narrow the band. These are
 * person-entered values — never auto-derived, never written by AI.
 */
export interface SimOverrides {
  salaryRange?: number;
  salaryIncreaseRangePp?: number;
  onCostRangePp?: number;
  rampShiftHalfYears?: number;
  capabilityRange?: number;
  manualLineRange?: number;
}
export const SIM_OVERRIDE_KEYS = [
  "salaryRange",
  "salaryIncreaseRangePp",
  "onCostRangePp",
  "rampShiftHalfYears",
  "capabilityRange",
  "manualLineRange",
] as const;
export type SimOverrideKey = (typeof SIM_OVERRIDE_KEYS)[number];
const isSimOverridesShape = (x: unknown): x is Record<string, unknown> =>
  !!x &&
  typeof x === "object" &&
  !Array.isArray(x) &&
  Object.keys(x as object).every((k) => (SIM_OVERRIDE_KEYS as readonly string[]).includes(k));
/** Client/route validation: every present key must be a finite number >= 0 (no upper clamp — permissive by design). */
export function validateSimOverrides(x: unknown): string | null {
  if (x === undefined || x === null) return null;
  if (!isSimOverridesShape(x)) return "Invalid simulation override shape (unknown key).";
  for (const k of SIM_OVERRIDE_KEYS) {
    const v = x[k];
    if (v === undefined) continue;
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0)
      return `Simulation override (${k}) must be a number >= 0.`;
  }
  return null;
}
/** Clean copy: only the known keys that hold a valid number >= 0; undefined when nothing survives. */
export function simOverridesOf(x: unknown): SimOverrides | undefined {
  if (!x || typeof x !== "object" || Array.isArray(x)) return undefined;
  const src = x as Record<string, unknown>;
  const out: Record<string, number> = {};
  let any = false;
  for (const k of SIM_OVERRIDE_KEYS) {
    const v = src[k];
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) {
      out[k] = v;
      any = true;
    }
  }
  return any ? (out as SimOverrides) : undefined;
}
export const isPlanMetaEntry = (x: unknown): x is PlanMetaEntry =>
  !!x && typeof x === "object" && (x as { source?: unknown }).source === PLAN_META_SOURCE;
/** Valid meta entry: integer horizon within bounds. Malformed entries are ignored by readers. */
export const planMetaEntryIsValid = (e: PlanMetaEntry): boolean =>
  Number.isInteger(e.horizonYears) && e.horizonYears >= MIN_HORIZON_YEARS && e.horizonYears <= MAX_HORIZON_YEAR_LIMIT;
/** First valid meta entry in a stored lines array; null when absent/invalid (readers default to 5). */
export function planMetaOf(lines: unknown): PlanMetaEntry | null {
  if (!Array.isArray(lines)) return null;
  for (const l of lines) if (isPlanMetaEntry(l) && planMetaEntryIsValid(l)) return l;
  return null;
}

/**
 * Per-line spending window (ADR-0174 slice 1). startYear defaults to 1;
 * endYear on a recurring line defaults to the horizon (unset = run through).
 * A lump sum spends in startYear only (endYear is meaningless for it).
 */
export const isValidYearValue = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1;

/**
 * ADR-0178 slice 1: `startYear: 0` marks a pre-launch (year-0, `시작 전`) investment. A person marks
 * each line; nothing is inferred from the category. Only a capex-category lump-sum line without an
 * end year is eligible (OD-2); every other line keeps the Y1.. rule and a 0 is rejected, never dropped.
 */
export const PRE_LAUNCH_START_YEAR = 0;
export const PRE_LAUNCH_LABEL = ccl("ko", "preLaunch");
export const preLaunchLabel = (locale = "ko"): string => ccl(locale, "preLaunch");
export const isPreLaunchLine = (l: { startYear?: unknown }): boolean => l.startYear === PRE_LAUNCH_START_YEAR;
export const preLaunchEligible = (l: { category?: unknown; period?: unknown }): boolean =>
  l.category === "capex" && isLumpsum(l.period);
export const PRE_LAUNCH_INELIGIBLE_MESSAGE =
  "Pre-launch investment (year 0) is allowed only for capex lump-sum lines — check the category and period or set the start year to 1 or later.";
/** Integer >= 0: the values a stored/posted manual startYear may carry through normalisation (0 is checked by validateLineYears). */
export const isStartYearValue = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;
/** 1 <= startYear <= endYear <= horizon (message names the rule for the 400); startYear 0 only for eligible pre-launch lines. */
export function validateLineYears(
  l: { startYear?: unknown; endYear?: unknown; category?: unknown; period?: unknown },
  horizon: number,
): string | null {
  if (l.startYear === undefined && l.endYear === undefined) return null;
  if (l.startYear === PRE_LAUNCH_START_YEAR) {
    if (!preLaunchEligible(l)) return PRE_LAUNCH_INELIGIBLE_MESSAGE;
    if (l.endYear !== undefined && l.endYear !== null) return "Pre-launch investment lines cannot have an end year.";
    return null;
  }
  if (l.startYear !== undefined && !isValidYearValue(l.startYear)) return "Start year must be an integer >= 1.";
  if (l.endYear !== undefined && !isValidYearValue(l.endYear)) return "End year must be an integer >= 1.";
  const s = (l.startYear as number | undefined) ?? 1;
  const e = (l.endYear as number | undefined) ?? s;
  if (e < s) return "End year cannot be earlier than the start year.";
  if (s > horizon) return `Start year must be within the review horizon (${horizon} years).`;
  if (e > horizon) return `End year must be within the review horizon (${horizon} years).`;
  return null;
}
/** Number of years a recurring line is active inside the horizon (design 3: max(0, min(end,N) − start + 1)). */
export const activeYearsOf = (startYear: number | undefined, endYear: number | null, horizon: number): number =>
  Math.max(0, Math.min(endYear ?? horizon, horizon) - Math.max(1, startYear ?? 1) + 1);

/** Capability default spend year from the judgement months (OD-6): ceil(months/12), minimum 1; Y1 when months unknown. */
export const capabilityDefaultStartYear = (monthsToAttain: number | null): number =>
  monthsToAttain !== null && monthsToAttain > 0 ? Math.max(1, Math.ceil(monthsToAttain / 12)) : 1;

/** Read-only end-year display (ADR-0173 amendment 2026-10-15): start + ceil(months/12) − 1; a 12-month spend starting Y1 ends Y1. */
/** Year vector of a linked line: 일시불 = 총액 at startYear; 연간 = 연간 금액 from startYear through the horizon
 *  (2026-10-18 decider ask — the cadence is person-editable). Consumers (totals, vectors) share this. */
export function capabilityYearVector(
  c: { startYear: number; endYear?: number; period: LinkedSpendPeriod; costKrwM: number },
  H: number,
): number[] {
  // 금액 = 주기당 금액 (수동 항목과 동일 규약). 연간 벡터 = 금액 × 주기계수를
  // 시작~종료 창구 매년 반영; 일시불 = 금액을 시작 연차 1회.
  const vec = Array<number>(Math.max(1, Math.floor(H))).fill(0);
  // period 미지정(레거시) = 일시불 취급 — 기존 소비처 호환.
  const period = c.period ?? "lumpsum";
  const start = Math.max(1, Math.min(c.startYear, vec.length));
  if (period === "lumpsum") {
    vec[start - 1] += c.costKrwM;
    return vec;
  }
  const annual = c.costKrwM * cadenceMultiplier(period as Exclude<LinkedSpendPeriod, "lumpsum">);
  const end = c.endYear !== undefined ? Math.max(start, Math.min(c.endYear, vec.length)) : vec.length;
  for (let i = start - 1; i < end; i++) vec[i] += annual;
  return vec;
}

export const capabilityEndYearOf = (startYear: number, monthsToAttain: number | null): number =>
  monthsToAttain !== null && monthsToAttain > 0 ? startYear + Math.ceil(monthsToAttain / 12) - 1 : startYear;

// ── Units ───────────────────────────────────────────────────────────────────

/** 백만원 to 억 for display: 2 decimals. The exact 백만원 value is always kept alongside. */
export const eokOf = (krwM: number): number => Math.round((krwM / 100) * 100) / 100;
/** Stored line amount (억, exact): 1 억 = 100 백만원. */
export const exactEokOf = (krwM: number): number => krwM / 100;
export const formatEok = (krwM: number, locale: Locale | string = "ko"): string =>
  catalogText(locale ?? "ko", "format.krwEokValue", {
    value: formatFixed(eokOf(krwM), 2, locale, { useGrouping: false }),
  });

// ADR-0173 amendment 2026-10-15 (decider): the S5 investment section shows and stores 백만원 (KRW million) everywhere.
/** Every line written from now on carries this marker; a line without it is legacy (amount in 억). */
export const AMOUNT_UNIT_KRW_M = "krw_m" as const;
/** 억 to 백만원, value-preserving: integer-safe rounding to 0.01 백만원 (0.35억 -> 35, no float drift). */
export const eokToKrwM = (eok: number): number => (Number.isFinite(eok) ? Math.round(eok * 10000) / 100 : 0);
/** A stored/posted line amount in 백만원: krw_m lines as is, legacy lines (no marker) converted from 억. */
export const lineAmountKrwM = (l: { amount?: unknown; amountUnit?: unknown }): number => {
  const n = typeof l.amount === "number" && Number.isFinite(l.amount) ? l.amount : Number(l.amount) || 0;
  return l.amountUnit === AMOUNT_UNIT_KRW_M ? Math.round(n * 100) / 100 : eokToKrwM(n);
};
/** "1,250백만원" (up to 2 decimals, thousands separators). */
export const formatKrwM = (krwM: number, locale: Locale | string = "ko"): string =>
  catalogText(locale ?? "ko", "format.krwMValue", {
    value: formatNumber(Math.round(krwM * 100) / 100, locale, { maximumFractionDigits: 2 }),
  });

// ── Manual line units (amountUnitConfirmed model, decider 2026-10-15) ────────
// A stored/posted manual line is CONFIRMED only when a human explicitly picked its unit in the UI
// (`amountUnitConfirmed: true`). Legacy lines (missing category/period/currency or carrying the
// old `kind`/`growth_rate` shape) are NEVER auto-converted: their original amount unit is unknown,
// so the earlier silent 억→백만원 stamp cannot be trusted. Unconfirmed lines are excluded from the
// totals and from the promotion copy until a person picks a unit and saves.

export type KrwAmountUnit = "krw" | "krw_k" | "krw_m" | "krw_eok";
export type FxAmountUnit = "fx_m" | "fx_eok";
export type AmountUnit = KrwAmountUnit | FxAmountUnit;
/** Full unit vocabulary the route accepts; anything else is rejected (no silent fallback). */
export const AMOUNT_UNITS: readonly AmountUnit[] = ["krw", "krw_k", "krw_m", "krw_eok", "fx_m", "fx_eok"];
const KRW_UNIT_TO_KRW_M: Record<KrwAmountUnit, number> = { krw: 1e-6, krw_k: 1e-3, krw_m: 1, krw_eok: 100 };
const isKrwUnit = (u: unknown): u is KrwAmountUnit => typeof u === "string" && u in KRW_UNIT_TO_KRW_M;
export const isFxUnit = (u: unknown): u is FxAmountUnit => u === "fx_m" || u === "fx_eok";
export const isKnownAmountUnit = (u: unknown): u is AmountUnit => isKrwUnit(u) || isFxUnit(u);
/** UI label of a unit in the viewer's locale; the fx labels need the line currency (e.g. "백만 USD"). */
export const amountUnitLabel = (u: AmountUnit, currency = "USD", locale: Locale | string = "ko"): string => {
  const key = isKrwUnit(u)
    ? ({ krw: "krw", krw_k: "krwK", krw_m: "krwM", krw_eok: "krwEok" } as const)[u]
    : u === "fx_m"
      ? "fxM"
      : "fxEok";
  return catalogText(locale ?? "ko", `format.amountUnit.${key}`, { currency });
};

/** Manual line shape as the UI holds it and the route stores it. Optional = unset, shown as "선택". */
export interface ManualCostLine {
  line: string;
  category?: "labor" | "opex" | "capex" | "revenue" | "gov_rnd";
  amount: number;
  amountUnit?: AmountUnit;
  /** True only after a human picked the unit in the UI and saved; never inferred. */
  amountUnitConfirmed?: boolean;
  /** Server-computed canonical 백만원 (0.01 rounding); null while unconfirmed or non-KRW. */
  amountKrwM?: number | null;
  currency?: "KRW" | "USD" | "EUR" | "JPY" | "CNY";
  period?: "monthly" | "quarterly" | "yearly" | "lumpsum";
  /** ADR-0174 slice 1: spending window in years (Y1..N). Unset = defaults. */
  startYear?: number;
  endYear?: number;
  note?: string;
  dupDismissed?: string[];
  /** Legacy info only (old shape): annual growth rate, kept read-only, never applied. */
  growthRate?: number;
  /** ADR-0177 slice 1: optional 세부 과목; its parent must equal `category`. Unset = 미지정. */
  subCategory?: SubCategoryKey;
  /** Read-only: an unknown/mismatched stored sub-category, shown once and dropped on the next save. */
  legacySubCategory?: string;
  /** UI-only stable row id for the saved/unsaved chip (strip with stripManualRowIds() before building a POST payload). */
  rowId?: string;
}

const MANUAL_CATEGORIES: readonly string[] = ["labor", "opex", "capex", "revenue", "gov_rnd"];
const MANUAL_CURRENCIES: readonly string[] = ["KRW", "USD", "EUR", "JPY", "CNY"];
const MANUAL_PERIODS: readonly string[] = ["monthly", "quarterly", "yearly", "lumpsum"];

// Cadence aliases seen in stored/LLM/legacy lines (Korean and English variants). Anything not
// listed stays unset (needs a human pick) rather than being guessed.
const PERIOD_ALIASES: Record<
  string,
  NonNullable<ManualCostLine["period"]>
> = capabilityCostData.periodAliases as Record<string, NonNullable<ManualCostLine["period"]>>;
/** Canonical cadence for any stored variant ("월", "Monthly", "month", ...); undefined when unknown. */
export function normalizePeriod(v: unknown): ManualCostLine["period"] {
  if (typeof v !== "string") return undefined;
  const k = v.trim().toLowerCase().replace(/\s+/g, "_");
  return PERIOD_ALIASES[k] ?? (MANUAL_PERIODS.includes(k) ? (k as ManualCostLine["period"]) : undefined);
}

/** Cadence read from the current field or legacy field names (cadence/periodicity/frequency). */
const rawPeriodOf = (raw: Record<string, unknown>): ManualCostLine["period"] =>
  normalizePeriod(raw.period) ??
  normalizePeriod(raw.cadence) ??
  normalizePeriod(raw.periodicity) ??
  normalizePeriod(raw.frequency);

/** Old demo/LLM shape that predates categories: `kind` (revenue/cost) and `growth_rate`. */
export const manualLineIsOldShape = (l: Record<string, unknown>): boolean => "kind" in l || "growth_rate" in l;
/** A line is legacy when it lacks category/period/currency or carries the old shape. */
export const manualLineIsLegacy = (l: Record<string, unknown>): boolean =>
  manualLineIsOldShape(l) || l.category === undefined || l.period === undefined || l.currency === undefined;

/**
 * Map a stored manual line to the current shape mapping ONLY what is certain. The amount is never
 * converted: a legacy amount's unit is unknown, so `amountUnit` is left unset for old-shape lines
 * (their earlier `krw_m` stamp came from the previous silent conversion and is dropped) and the
 * line stays unconfirmed until a human picks a unit. `kind:"revenue"` maps to category revenue;
 * `kind:"cost"` maps to nothing (category is a human choice, never defaulted to labor).
 * Missing currency is KRW; a missing period stays unset (yearly is only suggested in the UI when
 * `growth_rate` is present); `growth_rate` is kept as read-only info.
 */
export function normalizeLegacyLine(raw: Record<string, unknown>): ManualCostLine {
  const old = manualLineIsOldShape(raw);
  const kind = typeof raw.kind === "string" ? raw.kind : undefined;
  const category =
    typeof raw.category === "string" && MANUAL_CATEGORIES.includes(raw.category)
      ? (raw.category as ManualCostLine["category"])
      : kind === "revenue"
        ? ("revenue" as const)
        : undefined;
  const currency =
    typeof raw.currency === "string" && MANUAL_CURRENCIES.includes(raw.currency)
      ? (raw.currency as ManualCostLine["currency"])
      : ("KRW" as const);
  const period = rawPeriodOf(raw);
  const unit = raw.amountUnit;
  // An unconfirmed stored unit is not shown as if it were chosen: a unit select that already
  // displays it gives the person no way to confirm it (re-picking the same option fires no change),
  // so the row would stay excluded from every total with nothing visibly wrong. Leaving the unit
  // unset shows the "선택" placeholder until a person picks one; the amount is kept as entered.
  const confirmedFlag = raw.amountUnitConfirmed === true;
  const amountUnit = !old && confirmedFlag && isKnownAmountUnit(unit) ? unit : undefined;
  return {
    line: String(raw.line ?? ""),
    category,
    amount: typeof raw.amount === "number" && Number.isFinite(raw.amount) ? raw.amount : Number(raw.amount) || 0,
    amountUnit,
    amountUnitConfirmed: amountUnit !== undefined,
    amountKrwM: typeof raw.amountKrwM === "number" && Number.isFinite(raw.amountKrwM) ? raw.amountKrwM : null,
    currency,
    period,
    startYear: isStartYearValue(raw.startYear) ? raw.startYear : undefined,
    endYear: isValidYearValue(raw.endYear) ? raw.endYear : undefined,
    note: typeof raw.note === "string" ? raw.note : undefined,
    dupDismissed: Array.isArray(raw.dupDismissed) ? (raw.dupDismissed as string[]) : undefined,
    growthRate:
      typeof raw.growth_rate === "number"
        ? raw.growth_rate
        : typeof raw.growthRate === "number"
          ? raw.growthRate
          : undefined,
    ...subCategoryFieldsOf(category, raw.subCategory),
  };
}

/** Known + parent-matching key -> `subCategory`; any other non-empty string -> `legacySubCategory` (display only). */
function subCategoryFieldsOf(
  category: unknown,
  raw: unknown,
): Pick<ManualCostLine, "subCategory" | "legacySubCategory"> {
  if (raw === undefined || raw === null || raw === "") return {};
  if (validSubCategory(category, raw)) return { subCategory: raw };
  return typeof raw === "string" ? { legacySubCategory: raw } : {};
}

/**
 * Route-side check of a posted `subCategory` (ADR-0177): null when acceptable. An unknown key is
 * `invalid_sub_category`; a key under another parent (or any key on revenue/gov_rnd) is
 * `subcategory_parent_mismatch`. A line with no category takes the sub-category's parent.
 */
export function checkSubCategory(category: unknown, sub: unknown, label: string): CostLineError | null {
  if (sub === undefined || sub === null || sub === "") return null;
  const d = subCategoryDef(sub);
  if (!d) return { code: "invalid_sub_category", message: `${label}: unknown sub-category: ${String(sub)}` };
  if (category !== undefined && category !== null && category !== "" && d.parent !== category) {
    return {
      code: "subcategory_parent_mismatch",
      message: `${label}: sub-category '${d.label}' belongs to ${CATEGORY_LABEL[d.parent]} — it does not match the category.`,
    };
  }
  return null;
}

export type ManualLineIssue = "category" | "period" | "currency" | "unit";
/** What a row is missing before it may enter the totals: unset fields or an unconfirmed unit. */
export function manualLineIssues(l: ManualCostLine): ManualLineIssue[] {
  const out: ManualLineIssue[] = [];
  if (!l.category) out.push("category");
  if (!l.period) out.push("period");
  if (!l.currency) out.push("currency");
  if (!l.amountUnitConfirmed || !isKnownAmountUnit(l.amountUnit)) out.push("unit");
  return out;
}
/** Implicit unit confirmation: typing an amount in a row whose unit is already shown confirms that unit. Legacy rows (no unit shown) stay unconfirmed. */
export function confirmUnitOnAmountEdit<
  T extends { amount: number; amountUnit?: string; amountUnitConfirmed?: boolean },
>(l: T): T {
  if (l.amountUnitConfirmed || !l.amount || !isKnownAmountUnit(l.amountUnit)) return l;
  return { ...l, amountUnitConfirmed: true };
}
/** Currency switch: a confirmed KRW 백만/억 unit maps to its FX counterpart (and stays confirmed); anything else is cleared so the person must pick. */
export function unitOnCurrencyChange(
  prev: { amountUnit?: string; amountUnitConfirmed?: boolean },
  next: string,
): { amountUnit: AmountUnit | undefined; amountUnitConfirmed: boolean } {
  const wasConfirmed = prev.amountUnitConfirmed === true;
  if (next !== "KRW" && wasConfirmed && (prev.amountUnit === "krw_m" || prev.amountUnit === "krw_eok")) {
    return { amountUnit: prev.amountUnit === "krw_m" ? "fx_m" : "fx_eok", amountUnitConfirmed: true };
  }
  if (next === "KRW" && wasConfirmed && (prev.amountUnit === "fx_m" || prev.amountUnit === "fx_eok")) {
    return { amountUnit: prev.amountUnit === "fx_m" ? "krw_m" : "krw_eok", amountUnitConfirmed: true };
  }
  return { amountUnit: undefined, amountUnitConfirmed: false };
}
export const manualLineNeedsConfirm = (l: ManualCostLine): boolean => manualLineIssues(l).length > 0;

/**
 * Canonical 백만원 for a manual line; null when the unit is unknown/unconfirmed or the currency is
 * not KRW (no FX in this feature). The server-stored `amountKrwM` wins when present.
 */
/** Person-set FX rates (원/통화) — e.g. { USD: 1350 } from the opportunity's
 *  entry_market_fx rows (ADR-0181). Undefined/absent currency = the honest
 *  환율 미반영 exclusion (the line stays out of the totals). */
export type FxRates = Record<string, number>;

/** A foreign-currency line rewritten as KRW at the given rate — a COMPUTATION
 *  copy only: the stored entry keeps the original currency/amount/unit so the
 *  person's input is never mutated. Returns the line unchanged when the
 *  currency is KRW or no rate exists. */
export function manualLineInKrw<
  T extends { amount?: unknown; amountUnit?: unknown; amountKrwM?: unknown; currency?: unknown },
>(l: T, fxRates?: FxRates): T {
  const cur = (l.currency ?? "KRW") as string;
  if (cur === "KRW") return l;
  const rate = fxRates?.[cur];
  if (!rate || !(rate > 0)) return l;
  const n = typeof l.amount === "number" && Number.isFinite(l.amount) ? l.amount : 0;
  const round2 = (v: number) => Math.round(v * 100) / 100;
  if (l.amountUnit === "fx_m") {
    const krwM = round2(n * rate); // 백만 통화 × 원/통화 = 백만원
    return {
      ...l,
      amount: krwM,
      amountUnit: "krw_m",
      amountUnitConfirmed: true as const,
      amountKrwM: krwM,
      currency: "KRW",
    } as T;
  }
  if (l.amountUnit === "fx_eok") {
    const krwM = round2(n * rate * 100); // 억 통화 → 백만원 = ×rate×100
    return {
      ...l,
      amount: krwM,
      amountUnit: "krw_m",
      amountUnitConfirmed: true as const,
      amountKrwM: krwM,
      currency: "KRW",
    } as T;
  }
  return l;
}

export function convertManualLinesToKrw<T>(lines: ReadonlyArray<T>, fxRates?: FxRates): T[] {
  return fxRates && Object.keys(fxRates).length > 0
    ? (lines.map((l) =>
        manualLineInKrw(l as { amount?: unknown; amountUnit?: unknown; currency?: unknown }, fxRates),
      ) as T[])
    : [...lines];
}

export function manualLineKrwM(l: {
  amount?: unknown;
  amountUnit?: unknown;
  amountKrwM?: unknown;
  currency?: unknown;
}): number | null {
  if (l.currency !== undefined && l.currency !== "KRW") return null;
  // Derive from the live amount + unit first: a stored amountKrwM goes stale the moment the person
  // edits the amount or unit (and the server used to echo the stale value back on save).
  if (isKrwUnit(l.amountUnit)) {
    const n = typeof l.amount === "number" && Number.isFinite(l.amount) ? l.amount : Number(l.amount) || 0;
    return Math.round(n * KRW_UNIT_TO_KRW_M[l.amountUnit] * 100) / 100;
  }
  if (typeof l.amountKrwM === "number" && Number.isFinite(l.amountKrwM)) return Math.round(l.amountKrwM * 100) / 100;
  return null;
}

// ── Sanity guard (decision support only, never a cap) ────────────────────────
/** A single line over this many 백만원 (1,000억) gets a "금액이 매우 큽니다" chip. */
export const SANITY_LINE_KRW_M = 100_000;
/** A grand total over this many 백만원 (1조) gets the same dismissible chip. */
export const SANITY_TOTAL_KRW_M = 1_000_000;
export const sanityLineOversize = (krwM: number | null): boolean => krwM !== null && krwM > SANITY_LINE_KRW_M;
export const sanityTotalOversize = (krwM: number): boolean => krwM > SANITY_TOTAL_KRW_M;

// ── Category mapping (design 4.3, OD-2) ─────────────────────────────────────

export function suggestCategory(
  resolution: GapResolution | null,
  locale = "ko",
): {
  category: CostCategory;
  alternative: CostCategory | null;
  hint: string | null;
} {
  switch (resolution) {
    case "build":
      return { category: "capex", alternative: "labor", hint: null };
    case "hire":
      return { category: "labor", alternative: null, hint: null };
    case "partner":
      return { category: "opex", alternative: null, hint: null };
    case "invest":
      return { category: "capex", alternative: null, hint: null };
    default:
      return {
        category: "capex",
        alternative: null,
        hint: ccl(locale, "line.categoryHintUnsetRelation"),
      };
  }
}

// ── Basis hash (staleness of a reflected amount) ────────────────────────────

/** Legacy hash (pre-ADR-0173 amendment 2026-10-15): cost, months, resolution, grade, effective confirmation — no category. */
function costBasisHashC1(r: CostSourceRow): string {
  return `c1:${sha256Hex(JSON.stringify({ cost: r.closing_cost_krw_m, months: r.months_to_attain, resolution: r.resolution, grade: r.grade, confirmed: r.confirmed_at !== null })).slice(0, 16)}`;
}

/** Current hash (c2): adds the judgement-owned category to the c1 inputs. */
export function costBasisHash(r: CostSourceRow): string {
  return `c2:${sha256Hex(JSON.stringify({ cost: r.closing_cost_krw_m, months: r.months_to_attain, resolution: r.resolution, grade: r.grade, confirmed: r.confirmed_at !== null, category: r.category ?? null })).slice(0, 16)}`;
}

/**
 * Does a stored basis stamp still describe this row? c2 stamps compare against the c2 hash;
 * c1 stamps compare against the legacy no-category recomputation, so existing reflected rows
 * do not flip to 재판정 필요 just because the category field was introduced.
 */
export function basisHashMatches(stored: string, r: CostSourceRow): boolean {
  if (stored.startsWith("c1:")) return stored === costBasisHashC1(r);
  return stored === costBasisHash(r);
}

// ── Stored entries ──────────────────────────────────────────────────────────

export interface StoredCapabilityEntry {
  line: string;
  category: CostCategory;
  /** 백만원 (amountUnit "krw_m"); legacy entries without the marker hold 억. */
  amount: number;
  amountUnit?: typeof AMOUNT_UNIT_KRW_M;
  /** Capability amounts follow the judgement, so they are always confirmed. */
  amountUnitConfirmed?: true;
  currency: "KRW";
  /** 일시불(총액, 기본) 또는 연간(금액 = 연간 집행액, 검토 기간까지 반복). */
  period: "monthly" | "quarterly" | "yearly" | "lumpsum";
  /** Human spend-year override (ADR-0174 slice 1); unset = derived from the judgement months (OD-6). */
  startYear?: number;
  /** 2026-10-18 decider ask — spend-window end (연간 균분의 마지막 연차). Unset = derived from the judgement months. */
  endYear?: number;
  /** ADR-0177 slice 1: person-picked 세부 과목 (parent = category). Unset = 미지정. */
  subCategory?: SubCategoryKey;
  note: string;
  source: "capability";
  capabilityKey: string;
  reflected: boolean;
  basisHash: string;
  /** Last-seen exact 백만원 (informational; the live judgement is authoritative). */
  costKrwM: number;
  reflectedBy?: string;
  reflectedAt?: string;
}

export const isCapabilityEntry = (x: unknown): x is Partial<StoredCapabilityEntry> & { capabilityKey: string } =>
  !!x &&
  typeof x === "object" &&
  (x as { source?: unknown }).source === "capability" &&
  typeof (x as { capabilityKey?: unknown }).capabilityKey === "string";

// ── Derived lines ───────────────────────────────────────────────────────────

export interface CapabilityCostLine {
  capabilityKey: string;
  name: string;
  line: string;
  resolution: GapResolution | null;
  resolutionLabel: string;
  costKrwM: number;
  amountEok: number;
  suggestedCategory: CostCategory;
  alternativeCategory: CostCategory | null;
  categoryHint: string | null;
  /** The category in effect: the stored one when present, else the suggestion. */
  category: CostCategory;
  monthsToAttain: number | null;
  /** Spend-year default from the judgement months (OD-6, ADR-0174 slice 1). */
  defaultStartYear: number;
  /** Effective spend year: a stored/selected human override, else the default. */
  startYear: number;
  /** Read-only end-year display: start + ceil(months/12) − 1 (ADR-0173 amendment 2026-10-15); 연간 주기에서는 검토 기간까지 반복. */
  endYear: number;
  /** Effective cadence: 저장 entry → 판정 주기 → 일시불 (2026-10-18 decider ask). */
  period: "monthly" | "quarterly" | "yearly" | "lumpsum";
  /** 반영 가능 = confirmed and not stale; 참고(미반영) otherwise. */
  state: "reflectable" | "reference";
  stateLabel: string;
  /** Why the checkbox is disabled (only when it is not reflected yet). */
  disabledReason: string | null;
  /** Effective checkbox state: stored value, else the default rule (OD-1). */
  reflected: boolean;
  /** True when an entry for this capability is already stored. */
  persisted: boolean;
  stale: boolean;
  /** Reflected but the judgement is stale or changed since reflect time (OD-7): stays reflected, flagged. */
  needsRejudge: boolean;
  /** The category the S5 judgement carries, or null when unset (then `category` falls back to stored/suggested). */
  judgementCategory: JudgementCategory | null;
  /** ADR-0177: person-picked 세부 과목 stored on the entry (dropped when it no longer fits `category`); null = 미지정. */
  subCategory: SubCategoryKey | null;
  /** 제안 only (design §5): from the resolution and category; never applied automatically. */
  suggestedSubCategory: SubCategoryKey | null;
  /** Reflected amount differs from the live one (the amount follows the judgement). */
  amountChanged: boolean;
  previousAmountEok: number | null;
  previousAmountKrwM: number | null;
  basisHash: string;
}

export interface OrphanCapabilityEntry {
  capabilityKey: string;
  line: string;
  reflected: boolean;
  reason: "deleted" | "no_cost";
}

export interface CapabilityCostView {
  lines: CapabilityCostLine[];
  orphans: OrphanCapabilityEntry[];
  totals: {
    capabilityKrwM: number;
    reflectedKrwM: number;
    reflectedCount: number;
    needsRejudgeCount: number;
  };
}

export function deriveCapabilityCostLines(rows: CostSourceRow[], stored: unknown, locale = "ko"): CapabilityCostView {
  const entries = Array.isArray(stored) ? stored.filter(isCapabilityEntry) : [];
  const byKey = new Map(entries.map((e) => [e.capabilityKey, e]));
  const lines: CapabilityCostLine[] = [];
  for (const r of rows) {
    const cost = r.closing_cost_krw_m;
    if (cost === null || !(cost > 0)) continue;
    const e = byKey.get(r.id);
    const reflectable = r.confirmed_at !== null && !r.stale;
    const sug = suggestCategory(r.resolution);
    const reflected = e ? e.reflected === true : reflectable;
    const hash = costBasisHash(r);
    const storedAmount = typeof e?.amount === "number" ? lineAmountKrwM(e) : null;
    const judgementCategory = r.category ?? null;
    const category =
      judgementCategory ??
      (e && CAPABILITY_COST_CATEGORIES.includes(e.category as CostCategory)
        ? (e.category as CostCategory)
        : sug.category);
    const defaultStartYear = capabilityDefaultStartYear(r.months_to_attain);
    const startYear = isValidYearValue(e?.startYear) ? e.startYear : defaultStartYear;
    const rawSubCategory = e?.subCategory;
    const subCategory = validSubCategory(category, rawSubCategory) ? rawSubCategory : null;
    lines.push({
      subCategory,
      suggestedSubCategory: suggestSubCategory(r.resolution, category),
      capabilityKey: r.id,
      name: r.capability,
      line: ccl(locale, "line.capabilityClosingName", { capability: r.capability }),
      resolution: r.resolution,
      resolutionLabel: r.resolution ? resolutionLabelOf(r.resolution, locale) : ccl(locale, "line.resolutionUnset"),
      costKrwM: cost,
      amountEok: eokOf(cost),
      suggestedCategory: sug.category,
      alternativeCategory: sug.alternative,
      /** Judgement owns the category now; the suggestion's hint only applies while it is unset. */
      categoryHint: judgementCategory ? null : r.resolution ? ccl(locale, "line.categoryHintUnset") : sug.hint,
      category,
      /** The category the S5 judgement itself carries (ADR-0173 amendment 2026-10-15). */
      judgementCategory,
      monthsToAttain: r.months_to_attain,
      defaultStartYear,
      startYear,
      /** End year display: stored override, else start + ceil(months/12) − 1. 연간 주기에서는 이 창구까지 균분된다. */
      endYear: isValidYearValue(e?.endYear) ? e.endYear : capabilityEndYearOf(startYear, r.months_to_attain),
      // 주기 관리 주체 = 판정 (2026-10-18 decider ask) — 판정에 주기가 있으면 그 값을
      // 따르고, 없으면 저장 entry(기존 표에서 바꾼 값) → 일시불 순으로 폴백.
      period: r.period ?? e?.period ?? "lumpsum",
      state: reflectable ? "reflectable" : "reference",
      stateLabel: reflectable ? ccl(locale, "line.stateReflectable") : ccl(locale, "line.stateReference"),
      disabledReason:
        reflectable || e?.reflected === true
          ? null
          : r.stale
            ? ccl(locale, "line.disabledStale")
            : ccl(locale, "line.disabledUnconfirmed"),
      reflected,
      persisted: !!e,
      stale: r.stale,
      needsRejudge:
        reflected && (r.stale || (!!e && e.reflected === true && !!e.basisHash && !basisHashMatches(e.basisHash, r))),
      amountChanged: !!e && e.reflected === true && storedAmount !== null && Math.abs(storedAmount - cost) > 1e-6,
      previousAmountEok: storedAmount !== null ? eokOf(storedAmount) : null,
      previousAmountKrwM: storedAmount,
      basisHash: hash,
    });
  }
  const live = new Set(lines.map((l) => l.capabilityKey));
  const known = new Set(rows.map((r) => r.id));
  const orphans: OrphanCapabilityEntry[] = entries
    .filter((e) => !live.has(e.capabilityKey))
    .map((e) => ({
      capabilityKey: e.capabilityKey,
      line: String(e.line ?? ""),
      reflected: e.reflected === true,
      reason: known.has(e.capabilityKey) ? ("no_cost" as const) : ("deleted" as const),
    }));
  const reflected = lines.filter((l) => l.reflected);
  return {
    lines,
    orphans,
    totals: {
      capabilityKrwM: lines.reduce((s, l) => s + l.costKrwM, 0),
      reflectedKrwM: reflected.reduce((s, l) => s + l.costKrwM, 0),
      reflectedCount: reflected.length,
      needsRejudgeCount: reflected.filter((l) => l.needsRejudge).length,
    },
  };
}

// ── Double-count guard (design 4.6, OD-6) ───────────────────────────────────

export const normalizeName = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const tokensOf = (s: string): Set<string> =>
  new Set(
    s
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((t) => t.length > 0),
  );

/** Does the manual line look like the same item as the capability? Containment, >= 60% token overlap, or note mention. */
export function isLikelyDuplicate(capabilityName: string, manual: { line?: string; note?: string }): boolean {
  const cap = normalizeName(capabilityName);
  const man = normalizeName(manual.line ?? "");
  if (cap.length >= 2 && man.length >= 2 && (man.includes(cap) || cap.includes(man))) return true;
  const a = tokensOf(capabilityName);
  const b = tokensOf(manual.line ?? "");
  if (a.size > 0 && b.size > 0) {
    let common = 0;
    for (const t of a) if (b.has(t)) common += 1;
    if (common / Math.min(a.size, b.size) >= 0.6) return true;
  }
  const note = normalizeName(manual.note ?? "");
  return cap.length >= 2 && note.includes(cap);
}

export interface ManualLineLike {
  line: string;
  note?: string;
  dupDismissed?: string[];
  source?: unknown;
  subCategory?: unknown;
}
export interface DuplicateWarning {
  capabilityKey: string;
  capabilityName: string;
  manualIndex: number;
  manualLine: string /** ADR-0177: "sub_category" when it fired on the same 세부 과목; absent for the name rule. */;
  reason?: "sub_category";
}

/**
 * Warning only, never a block. A manual line can dismiss it per capability (`dupDismissed`).
 * ADR-0177 slice 1: the guard also compares 세부 과목 — a manual line carrying the same sub-category
 * as a reflected capability line warns even when the names differ.
 */
export function findDuplicateWarnings(
  reflectedLines: Array<Pick<CapabilityCostLine, "capabilityKey" | "name"> & { subCategory?: SubCategoryKey | null }>,
  manual: ManualLineLike[],
): DuplicateWarning[] {
  const out: DuplicateWarning[] = [];
  manual.forEach((m, i) => {
    if (m?.source === "capability" || !m?.line?.trim()) return;
    for (const c of reflectedLines) {
      if (m.dupDismissed?.includes(c.capabilityKey)) continue;
      const reason: "name" | "sub_category" | null = isLikelyDuplicate(c.name, m)
        ? "name"
        : c.subCategory && isSubCategoryKey(m.subCategory) && m.subCategory === c.subCategory
          ? "sub_category"
          : null;
      // `reason` is set only for the sub-category match, so name-based warnings keep their pre-ADR-0177 shape.
      if (reason)
        out.push({
          capabilityKey: c.capabilityKey,
          capabilityName: c.name,
          manualIndex: i,
          manualLine: m.line.trim(),
          ...(reason === "sub_category" ? { reason } : {}),
        });
    }
  });
  return out;
}

// ── Totals over all investment lines ────────────────────────────────────────

const ANNUAL: Record<string, number> = { monthly: 12, quarterly: 4, yearly: 1, lumpsum: 1 };

/** Payments per year for a cadence (monthly 12, quarterly 4, yearly/lumpsum/unset 1); accepts any alias. */
export const cadenceMultiplier = (period: unknown): number => ANNUAL[normalizePeriod(period) ?? "yearly"] ?? 1;
export const isLumpsum = (period: unknown): boolean => normalizePeriod(period) === "lumpsum";

/**
 * Single source of the per-year amount of a confirmed KRW manual line (백만원): recurring lines are
 * annualised (per-period amount x cadence) on every active year Y{start}..Y{end}; a lump sum lands
 * once on its start year. Every table, tile, chart and the item-row readout goes through this.
 */
export function manualLineYearVector(
  l: {
    category?: unknown;
    amount?: unknown;
    amountUnit?: unknown;
    amountKrwM?: unknown;
    currency?: unknown;
    period?: unknown;
    startYear?: number;
    endYear?: number;
  },
  horizon: number,
): number[] {
  const H = Math.max(1, Math.floor(horizon));
  const out: number[] = Array(H).fill(0);
  const v = manualLineKrwM(l);
  if (v === null) return out;
  // ADR-0178: a pre-launch (year-0) line is not part of Y1..YN - never moved into Y1; see preLaunchAmountOf.
  if (isPreLaunchLine(l)) return out;
  const start = Math.max(1, l.startYear ?? 1);
  if (isLumpsum(l.period)) {
    if (start <= H) out[start - 1] += v;
    return out;
  }
  const annual = v * cadenceMultiplier(l.period);
  for (let y = start; y <= Math.min(l.endYear ?? H, H); y++) out[y - 1] += annual;
  return out;
}

/**
 * ADR-0178 slice 1: the year-0 (`시작 전`) amount of confirmed KRW pre-launch lines (백만원). Counts only
 * eligible lines (capex lump sum, startYear 0) that the Y1.. totals would count otherwise (confirmed
 * unit, KRW). Zero when no line is marked - callers add it, so legacy results are unchanged.
 */
export function preLaunchAmountOf(
  lines: ReadonlyArray<{
    category?: unknown;
    amount?: unknown;
    amountUnit?: unknown;
    amountKrwM?: unknown;
    currency?: unknown;
    period?: unknown;
    startYear?: unknown;
    endYear?: unknown;
    amountUnitConfirmed?: unknown;
  }>,
): number {
  let sum = 0;
  for (const l of lines) {
    if (!isPreLaunchLine(l) || !preLaunchEligible(l)) continue;
    if (l.currency && l.currency !== "KRW") continue;
    if (manualLineNeedsConfirm(l as ManualCostLine)) continue;
    const v = manualLineKrwM(l);
    if (v === null) continue;
    sum += v;
  }
  return sum;
}

/** Row readout: annualised run-rate (null for lump sums) and the horizon total of a manual line, 백만원. */
export function manualLineAmounts(
  l: Parameters<typeof manualLineYearVector>[0],
  horizon: number,
): { annualKrwM: number | null; totalKrwM: number } | null {
  const v = manualLineKrwM(l);
  if (v === null) return null;
  const total =
    manualLineYearVector(l, horizon).reduce((a, n) => a + n, 0) + (isPreLaunchLine(l) && preLaunchEligible(l) ? v : 0);
  return {
    annualKrwM: isLumpsum(l.period) ? null : Math.round(v * cadenceMultiplier(l.period) * 100) / 100,
    totalKrwM: Math.round(total * 100) / 100,
  };
}

/** Whole years a recurring line is active inside the review horizon (start defaults Y1, end defaults the horizon). */
export function recurringActiveYears(
  startYear: number | undefined,
  endYear: number | undefined,
  horizon: number,
): number {
  const H = Math.max(1, Math.floor(horizon));
  const start = Math.max(1, startYear ?? 1);
  const end = Math.min(endYear ?? H, H);
  return Math.max(0, end - start + 1);
}

export interface InvestmentTotals {
  /** 백만원 (the displayed unit). */
  capabilityKrwM: number;
  reflectedKrwM: number;
  manualKrwM: number;
  grandKrwM: number;
  /** 억 equivalents (2 decimals), kept for older callers. */
  capabilityEok: number;
  reflectedEok: number;
  manualEok: number;
  /** 일시불 합계와 반복 항목의 검토 기간 합계(연 환산 x 활성 연수) — manualKrwM = lumpsum + recurring. */
  manualLumpsumKrwM: number;
  manualRecurringKrwM: number;
  /** Non-KRW manual lines are left out of the totals (no FX in this feature). */
  manualExcludedNonKrw: number;
  /** Manual lines missing category/period/currency/unit are left out until a person confirms them. */
  manualExcludedNeedsConfirm: number;
  grandEok: number;
  reflectedCount: number;
  needsRejudgeCount: number;
  /** ADR-0175: 인력 운영 계획 인건비 합계 (검토 기간 총액 + 채용 일회비, 백만원) — already inside grandKrwM, never also a manual line. */
  staffingKrwM: number;
  /** ADR-0178 slice 1: 시작 전(year-0) 일시불 설비투자 (백만원), already inside manualKrwM/lumpsum/grand; present only when a line is marked. */
  manualPreLaunchKrwM?: number;
  /** 인력 운영 계획 행 중 급여/가산율 미입력으로 인건비에서 제외된 행 수. */
  staffingNeedConfirmCount: number;
}

/** Manual cost lines count lump sums as entered and recurring lines annualised; revenue and 정부 R&D are not 투자비. */
export function investmentTotals(
  view: CapabilityCostView,
  reflectedKeys: ReadonlySet<string>,
  manual: Array<{
    category?: string;
    amount?: number;
    amountUnit?: string;
    amountUnitConfirmed?: boolean;
    amountKrwM?: number | null;
    currency?: string;
    period?: string;
    startYear?: number;
    endYear?: number;
  }>,
  staffing: StaffingPlanEntry | null = null,
  horizon: number = DEFAULT_HORIZON_YEARS,
): InvestmentTotals {
  const staffView = staffing ? staffingPlanView(staffing, horizon) : null;
  const staffingKrwM = staffView ? staffView.totalKrwM + staffView.recruitingTotalKrwM : 0;
  const reflected = view.lines.filter((l) => reflectedKeys.has(l.capabilityKey));
  const reflectedKrwM = reflected.reduce((s, l) => s + l.costKrwM, 0);
  let manualKrwM = 0;
  let lumpsumKrwM = 0;
  let recurringKrwM = 0;
  let excluded = 0;
  let excludedNeedsConfirm = 0;
  const preLaunch = preLaunchAmountOf(manual);
  for (const m of manual) {
    if (m.category === "revenue" || m.category === "gov_rnd") continue;
    if (manualLineNeedsConfirm(m as ManualCostLine)) {
      excludedNeedsConfirm += 1;
      continue;
    }
    if (m.currency && m.currency !== "KRW") {
      excluded += 1;
      continue;
    }
    const krwM = manualLineKrwM(m);
    if (krwM === null) {
      excludedNeedsConfirm += 1;
      continue;
    }
    // Same per-year vector as the summary/charts (annualised by cadence over the active years).
    const total = manualLineYearVector(m, horizon).reduce((a, n) => a + n, 0) + preLaunchAmountOf([m]);
    manualKrwM += total;
    if (isLumpsum(m.period)) lumpsumKrwM += total;
    else recurringKrwM += total;
  }
  const round2 = (n: number) => Math.round(n * 100) / 100;
  return {
    capabilityKrwM: round2(view.totals.capabilityKrwM),
    reflectedKrwM: round2(reflectedKrwM),
    manualKrwM: round2(manualKrwM),
    grandKrwM: round2(reflectedKrwM + manualKrwM + staffingKrwM),
    capabilityEok: eokOf(view.totals.capabilityKrwM),
    reflectedEok: eokOf(reflectedKrwM),
    manualEok: round2(manualKrwM / 100),
    manualLumpsumKrwM: round2(lumpsumKrwM),
    manualRecurringKrwM: round2(recurringKrwM),
    manualExcludedNonKrw: excluded,
    manualExcludedNeedsConfirm: excludedNeedsConfirm,
    ...(preLaunch > 0 ? { manualPreLaunchKrwM: round2(preLaunch) } : {}),
    grandEok: round2((reflectedKrwM + manualKrwM + staffingKrwM) / 100),
    reflectedCount: reflected.length,
    needsRejudgeCount: reflected.filter((l) => l.needsRejudge).length,
    staffingKrwM: round2(staffingKrwM),
    staffingNeedConfirmCount: staffView ? staffView.needConfirmCount : 0,
  };
}

// ── Investment summary (ADR-0174 slice 1) ───────────────────────────────────

/** Loose manual-line shape for the summary (subset of ManualCostLine plus optional timing). */
export interface SummaryLine {
  category?: string;
  amount?: number;
  amountUnit?: string;
  amountUnitConfirmed?: boolean;
  amountKrwM?: number | null;
  currency?: string;
  period?: string;
  startYear?: number;
  endYear?: number;
  subCategory?: string;
}

/** ADR-0177: one 세부 과목 subtotal (horizon total, cadence-annualised); key null = 미지정. */
export interface InvestmentSubCategoryRow {
  key: SubCategoryKey | null;
  label: string;
  totalKrwM: number /** ADR-0178 slice 1: the 시작 전 part of totalKrwM (only when > 0). */;
  preLaunchKrwM?: number /** Y1..YN values (백만원); sums per year to the category's schedule value. */;
  yearly: number[] /** Opex one-off left out of the NPV under s5_plan (design §2.1). */;
  s5PlanExcluded: boolean;
  hint?: string;
}
export interface InvestmentSubCategoryGroup {
  category: "labor" | "opex" | "capex";
  totalKrwM: number;
  rows: InvestmentSubCategoryRow[];
}

export interface InvestmentSummaryCategoryRow {
  category: "labor" | "opex" | "capex";
  annualKrwM: number;
  lumpsumKrwM: number;
  totalKrwM: number;
}

export interface InvestmentSummary {
  horizon: number;
  /** 연간(반복) 투자비 — run-rate of recurring cost lines, 백만원/년. */
  annualRecurringKrwM: number;
  /** 일시 투자비 — KRW lump sums, 백만원. */
  lumpsumKrwM: number;
  /** 총 투자비 over the horizon, 백만원 (includes labor/opex; capex subtotal separate). */
  totalKrwM: number;
  capexSubtotalKrwM: number;
  byCategory: InvestmentSummaryCategoryRow[];
  /** Y1..Y{horizon} per category, the investment total, and inflow rows (never inside 투자비). */
  schedule: Array<{
    year: number;
    labor: number;
    opex: number;
    capex: number;
    investmentTotal: number;
    revenue: number;
    govRnd: number;
  }>;
  excludedNonKrw: number;
  excludedNeedsConfirm: number;
  /** Recurring lines whose endYear exceeds the horizon (flagged, clamped to the horizon). */
  endYearExceedsHorizon: number;
  /** Capability lines whose spend year came from the milestone months (판정 기간에서 산정). */
  capabilitySpendFromMilestone: number;
  /** ADR-0175: 인건비 category's 인력 운영 계획 연동분 (총액 + 채용 일회비, 백만원); 0 without a plan. */
  staffingLaborKrwM: number;
  staffingNeedConfirmCount: number;
  /** ADR-0177 slice 1: per-category 세부 과목 subtotals; rows (incl. 미지정) reconcile exactly to byCategory. */
  bySubCategory: InvestmentSubCategoryGroup[];
  /** ADR-0178 slice 1: 시작 전(year-0) 일시불 설비투자 (백만원); inside totalKrwM/lumpsumKrwM/capexSubtotalKrwM/byCategory but NOT in schedule (Y1..YN). Present only when a line is marked. */
  preLaunchKrwM?: number;
}

/**
 * 투자비 요약 builder (ADR-0174 slice 1, design §3/§4). KRW-only; revenue and 정부 R&D are
 * shown in the schedule but never inside 투자비; non-KRW and unconfirmed-unit lines are
 * excluded and counted. Legacy defaults: no startYear = Y1, recurring without endYear runs
 * through the horizon, missing plan_meta = 5 years.
 */
export function buildInvestmentSummary(
  manual: SummaryLine[],
  capLines: CapabilityCostLine[],
  horizon: number,
  reflectedKeys: ReadonlySet<string>,
  staffing: StaffingPlanEntry | null = null,
): InvestmentSummary {
  const H = Math.max(1, Math.floor(horizon));
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const cats: Array<"labor" | "opex" | "capex"> = ["labor", "opex", "capex"];
  const annualByCat: Record<"labor" | "opex" | "capex", number> = { labor: 0, opex: 0, capex: 0 };
  const lumpByCat: Record<"labor" | "opex" | "capex", number> = { labor: 0, opex: 0, capex: 0 };
  const yearCat: Record<"labor" | "opex" | "capex", number[]> = {
    labor: Array(H).fill(0),
    opex: Array(H).fill(0),
    capex: Array(H).fill(0),
  };
  const inflow: Record<"revenue" | "gov_rnd", number[]> = { revenue: Array(H).fill(0), gov_rnd: Array(H).fill(0) };
  let excludedNonKrw = 0;
  let excludedNeedsConfirm = 0;
  let endYearExceedsHorizon = 0;
  // 세부 과목 subtotals per category ("" = 미지정), horizon totals in 백만원.
  const subTotals: Record<"labor" | "opex" | "capex", Map<string, number[]>> = {
    labor: new Map(),
    opex: new Map(),
    capex: new Map(),
  };
  // ADR-0178 slice 1: 시작 전 (year-0) capex lump sums, kept outside the Y1..YN schedule.
  let preLaunch = 0;
  const subPre = new Map<string, number>();
  const addSub = (cat: "labor" | "opex" | "capex", sub: unknown, vec: number[]) => {
    const k = validSubCategory(cat, sub) ? sub : "";
    const cur = subTotals[cat].get(k) ?? Array(H).fill(0);
    for (let i = 0; i < H; i++) cur[i] += vec[i] ?? 0;
    subTotals[cat].set(k, cur);
  };
  for (const m of manual) {
    const v = manualLineKrwM(m as ManualCostLine);
    if (m.category === "revenue" || m.category === "gov_rnd") {
      if (v === null) continue;
      const vec = manualLineYearVector(m, H);
      for (let i = 0; i < H; i++) inflow[m.category === "revenue" ? "revenue" : "gov_rnd"][i] += vec[i];
      continue;
    }
    if (manualLineNeedsConfirm(m as ManualCostLine)) {
      excludedNeedsConfirm += 1;
      continue;
    }
    if (m.currency && m.currency !== "KRW") {
      excludedNonKrw += 1;
      continue;
    }
    if (v === null) {
      excludedNeedsConfirm += 1;
      continue;
    }
    if (m.endYear !== undefined && m.endYear > H) endYearExceedsHorizon += 1;
    if (m.category !== "labor" && m.category !== "opex" && m.category !== "capex") continue;
    const cat = m.category as "labor" | "opex" | "capex";
    const vec = manualLineYearVector(m, H);
    for (let i = 0; i < H; i++) yearCat[cat][i] += vec[i];
    addSub(cat, m.subCategory, vec);
    const pre = preLaunchAmountOf([m]);
    if (pre > 0) {
      preLaunch += pre;
      const k = validSubCategory(cat, m.subCategory) ? m.subCategory : "";
      subPre.set(k, (subPre.get(k) ?? 0) + pre);
    }
    if (isLumpsum(m.period)) lumpByCat[cat] += vec.reduce((a, n) => a + n, 0) + pre;
    else annualByCat[cat] += v * cadenceMultiplier(m.period);
  }
  let capabilitySpendFromMilestone = 0;
  for (const c of capLines) {
    if (!reflectedKeys.has(c.capabilityKey)) continue;
    const vec = capabilityYearVector(c, H);
    for (let i = 0; i < H; i++) yearCat[c.category][i] += vec[i];
    addSub(c.category, c.subCategory, vec);
    if (c.period === "lumpsum") lumpByCat[c.category] += c.costKrwM;
    else
      annualByCat[c.category] +=
        Math.round(c.costKrwM * cadenceMultiplier(c.period as Exclude<LinkedSpendPeriod, "lumpsum">) * 100) / 100;
    if (c.startYear === c.defaultStartYear && c.monthsToAttain !== null && c.monthsToAttain > 0)
      capabilitySpendFromMilestone += 1;
  }
  // ADR-0175: the 인력 운영 계획 vector feeds the 인건비 category per year (derived, read-only,
  // never a manual line). Recurring run-rate = the last in-window year's cost; recruiting one-offs are lump sums.
  let staffingLaborKrwM = 0;
  let staffingNeedConfirmCount = 0;
  if (staffing) {
    const view = staffingPlanView(staffing, H);
    const vec = staffingSummaryVector(staffing, H);
    for (let i = 0; i < H; i++) yearCat.labor[i] += vec.annualByYear[i] + vec.recruitingByYear[i];
    const recruiting = vec.recruitingByYear.reduce((a, n) => a + n, 0);
    lumpByCat.labor += recruiting;
    // ADR-0177 defaults (fixed, read-only): plan salaries -> 직접 인건비, recruiting one-off -> 채용·교육비.
    addSub("labor", STAFFING_SUB_CATEGORY.salary, vec.annualByYear);
    addSub("labor", STAFFING_SUB_CATEGORY.recruiting, vec.recruitingByYear);
    annualByCat.labor += vec.annualByYear[Math.min(staffing.endYear, H) - 1] ?? 0;
    staffingLaborKrwM = view.totalKrwM + recruiting;
    staffingNeedConfirmCount = view.needConfirmCount;
  }
  const totalByCat: Record<"labor" | "opex" | "capex", number> = {
    labor: yearCat.labor.reduce((s, n) => s + n, 0),
    opex: yearCat.opex.reduce((s, n) => s + n, 0),
    capex: yearCat.capex.reduce((s, n) => s + n, 0) + preLaunch,
  };
  const byCategory = cats.map((c) => ({
    category: c,
    annualKrwM: round2(annualByCat[c]),
    lumpsumKrwM: round2(lumpByCat[c]),
    totalKrwM: round2(totalByCat[c]),
  }));
  const schedule = Array.from({ length: H }, (_, i) => {
    const catSum = cats.reduce((s, c) => s + yearCat[c][i], 0);
    return {
      year: i + 1,
      labor: round2(yearCat.labor[i]),
      opex: round2(yearCat.opex[i]),
      capex: round2(yearCat.capex[i]),
      investmentTotal: round2(catSum),
      revenue: round2(inflow.revenue[i]),
      govRnd: round2(inflow.gov_rnd[i]),
    };
  });
  return {
    horizon: H,
    annualRecurringKrwM: round2(cats.reduce((s, c) => s + annualByCat[c], 0)),
    lumpsumKrwM: round2(cats.reduce((s, c) => s + lumpByCat[c], 0)),
    totalKrwM: round2(cats.reduce((s, c) => s + totalByCat[c], 0)),
    capexSubtotalKrwM: round2(totalByCat.capex),
    byCategory,
    schedule,
    excludedNonKrw,
    excludedNeedsConfirm,
    endYearExceedsHorizon,
    capabilitySpendFromMilestone,
    staffingLaborKrwM: round2(staffingLaborKrwM),
    staffingNeedConfirmCount,
    bySubCategory: cats.map((c) =>
      subCategoryGroupOf(
        c,
        subTotals[c],
        schedule.map((r) => r[c]),
        totalByCat[c],
        c === "capex" ? subPre : undefined,
      ),
    ),
    ...(preLaunch > 0 ? { preLaunchKrwM: round2(preLaunch) } : {}),
  };
}

/** Rows of one category: vocabulary order, rows with any non-zero year only, then 미지정; each year sums exactly to the category's schedule value. */
function subCategoryGroupOf(
  cat: "labor" | "opex" | "capex",
  vecs: Map<string, number[]>,
  catYearly: number[],
  categoryTotal: number,
  pre?: Map<string, number>,
): InvestmentSubCategoryGroup {
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const H = catYearly.length;
  const rows: InvestmentSubCategoryRow[] = [];
  const push = (
    key: SubCategoryKey | null,
    label: string,
    vec: number[] | undefined,
    extra: Partial<InvestmentSubCategoryRow>,
    preKey: string,
  ) => {
    const yearly = Array.from({ length: H }, (_, i) => round2(vec?.[i] ?? 0));
    const p = round2(pre?.get(preKey) ?? 0);
    if (yearly.every((v) => v === 0) && !(p > 0)) return;
    rows.push({
      key,
      label,
      totalKrwM: 0,
      yearly,
      s5PlanExcluded: false,
      ...(p > 0 ? { preLaunchKrwM: p } : {}),
      ...extra,
    });
  };
  for (const d of subCategoriesOf(cat))
    push(
      d.key,
      d.label,
      vecs.get(d.key),
      { s5PlanExcluded: S5_PLAN_EXCLUDED_ONE_OFF.has(d.key), ...(d.hint ? { hint: d.hint } : {}) },
      d.key,
    );
  push(null, UNASSIGNED_SUB_LABEL, vecs.get(""), {}, "");
  // Per-cell 0.01 rounding can leave a cent of drift against the category's year value; fold it into that year's largest row.
  if (rows.length > 0) {
    for (let i = 0; i < H; i++) {
      const drift = round2(catYearly[i] - rows.reduce((a, r) => a + r.yearly[i], 0));
      if (drift === 0) continue;
      const big = rows.reduce((m, r) => (Math.abs(r.yearly[i]) > Math.abs(m.yearly[i]) ? r : m), rows[0]);
      big.yearly[i] = round2(big.yearly[i] + drift);
    }
  }
  for (const r of rows) r.totalKrwM = round2(r.yearly.reduce((a, n) => a + n, 0) + (r.preLaunchKrwM ?? 0));
  return { category: cat, totalKrwM: round2(categoryTotal), rows };
}

/** Task: per-year 투자비 합계 and per-row horizon totals of the 연도별 투자 계획 table (inflow rows reported separately, never in the total). */
export interface ScheduleTotals {
  yearTotals: number[];
  rowTotals: { labor: number; opex: number; capex: number };
  grandKrwM: number;
  inflow: {
    revenue: number;
    govRnd: number;
  } /** ADR-0178 slice 1: 시작 전 part, already inside rowTotals.capex and grandKrwM (only when > 0). */;
  preLaunchKrwM?: number;
}
export function scheduleTotals(summary: Pick<InvestmentSummary, "schedule" | "preLaunchKrwM">): ScheduleTotals {
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const s = summary.schedule;
  const sum = (f: (r: InvestmentSummary["schedule"][number]) => number) => round2(s.reduce((a, r) => a + f(r), 0));
  const pre = summary.preLaunchKrwM ?? 0;
  return {
    yearTotals: s.map((r) => round2(r.labor + r.opex + r.capex)),
    rowTotals: { labor: sum((r) => r.labor), opex: sum((r) => r.opex), capex: round2(sum((r) => r.capex) + pre) },
    grandKrwM: round2(sum((r) => r.labor + r.opex + r.capex) + pre),
    inflow: { revenue: sum((r) => r.revenue), govRnd: sum((r) => r.govRnd) },
    ...(pre > 0 ? { preLaunchKrwM: round2(pre) } : {}),
  };
}

export interface InvestmentChartData {
  /** Axis labels "Y1".."YN". */
  years: string[];
  /** Per-year stacks (백만원); labor already includes the staffing-derived labour. */
  stacks: { labor: number[]; opex: number[]; capex: number[] };
  /** Inflow series, never stacked into 투자비 (백만원). */
  revenue: number[];
  govRnd: number[];
  /** Running total of the per-year 투자비 (백만원). */
  cumulative: number[];
  composition: Array<{ category: "labor" | "opex" | "capex"; label: string; totalKrwM: number; percent: number }>;
  totalKrwM: number;
  staffingLaborKrwM: number;
  excludedNeedsConfirm: number;
  /** False when there is nothing to plot (no investment and no inflow). */
  hasData: boolean;
}

/** Pure chart-data builder over the 투자비 요약 (same numbers as the tables; no new derivation). */
export function buildInvestmentChartData(summary: InvestmentSummary): InvestmentChartData {
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const sched = summary.schedule;
  let run = summary.preLaunchKrwM ?? 0; // ADR-0178: 시작 전 투자 precedes Y1 in the running total
  const cumulative = sched.map((s) => {
    run += s.investmentTotal;
    return round2(run);
  });
  const total = summary.byCategory.reduce((a, r) => a + r.totalKrwM, 0);
  const composition = summary.byCategory.map((r) => ({
    category: r.category,
    label: CATEGORY_LABEL[r.category],
    totalKrwM: r.totalKrwM,
    // Full precision: the display owns the rounding (formatPct / PCT_DECIMALS), so a
    // composition share is never pre-quantised to one decimal before it is shown.
    percent: total > 0 ? (r.totalKrwM / total) * 100 : 0,
  }));
  const inflow = sched.some((s) => s.revenue !== 0 || s.govRnd !== 0);
  return {
    years: sched.map((s) => `Y${s.year}`),
    stacks: { labor: sched.map((s) => s.labor), opex: sched.map((s) => s.opex), capex: sched.map((s) => s.capex) },
    revenue: sched.map((s) => s.revenue),
    govRnd: sched.map((s) => s.govRnd),
    cumulative,
    composition,
    totalKrwM: summary.totalKrwM,
    staffingLaborKrwM: summary.staffingLaborKrwM,
    excludedNeedsConfirm: summary.excludedNeedsConfirm,
    hasData: total > 0 || inflow,
  };
}

export type CostLineError = {
  code:
    | "invalid_request"
    | "unknown_capability"
    | "invalid_category"
    | "amount_mismatch"
    | "not_reflectable"
    | "no_cost"
    | "invalid_amount_unit"
    | "invalid_sub_category"
    | "subcategory_parent_mismatch";
  message: string;
};

const AMOUNT_EPS = 1e-6;

/**
 * Validate and normalise the posted `business_case_lines`. Manual lines pass through untouched.
 * Capability entries are rebuilt from the live judgement: the client amount is never trusted (a
 * different number is rejected), the basis hash is server-computed, and reflecting a judgement
 * that is not confirmed/non-stale is only allowed when it was already reflected (OD-7).
 */
export function normalizeBusinessCaseLines(
  incoming: unknown,
  rows: CostSourceRow[],
  previous: unknown,
  actor: { userId: string; at: string },
):
  | { ok: true; lines: unknown[]; events: Array<{ action: string; target: string }> }
  | { ok: false; error: CostLineError } {
  if (!Array.isArray(incoming))
    return { ok: false, error: { code: "invalid_request", message: "business_case_lines must be an array." } };
  const byId = new Map(rows.map((r) => [r.id, r]));
  const prev = new Map(
    (Array.isArray(previous) ? previous.filter(isCapabilityEntry) : []).map((e) => [e.capabilityKey, e]),
  );
  const out: unknown[] = [];
  const events: Array<{ action: string; target: string }> = [];
  const seen = new Set<string>();
  const horizonRaw = planMetaOf(incoming);
  const horizon = horizonRaw ? horizonRaw.horizonYears : DEFAULT_HORIZON_YEARS;
  for (const raw of incoming) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw))
      return {
        ok: false,
        error: { code: "invalid_request", message: "Each business_case_lines item must be an object." },
      };
    if (isPlanMetaEntry(raw)) {
      // ADR-0176: an invalid simOverrides object is a hard 400 — a person typed these values,
      // so silent drops would hide their input (same reasoning as the staffing plan rows).
      const ovErr = validateSimOverrides((raw as PlanMetaEntry).simOverrides);
      if (ovErr) return { ok: false, error: { code: "invalid_request", message: ovErr } };
      // Exactly one valid meta entry is kept; additional/invalid ones are dropped silently (the
      // client writes the horizon, so an invalid one arriving here means a stale tab raced a save).
      if (planMetaEntryIsValid(raw) && !out.some(isPlanMetaEntry)) out.push(raw);
      continue;
    }
    if (isStaffingPlanEntry(raw)) {
      // ADR-0175 slice 1: exactly one validated staffing_plan entry is kept. An invalid entry is a
      // hard 400 — a person typed these rows, so silent drops would hide their input. The stamp
      // (updatedAt/updatedBy) is always refreshed to the calling actor; the audit event fires only
      // when the plan body actually changed (hash without salary values).
      const v = normalizeStaffingPlanEntry(raw, horizon);
      if (!v.ok) return { ok: false, error: { code: "invalid_request", message: v.message } };
      const prevPlan = staffingPlanOf(previous);
      if (!out.some(isStaffingPlanEntry)) {
        out.push({ ...v.entry, updatedAt: actor.at, updatedBy: actor.userId });
        if (staffingPlanChanged(prevPlan, v.entry))
          events.push({ action: "staffing_plan.updated", target: staffingPlanAuditHash(v.entry) });
      }
      continue;
    }
    if (!isCapabilityEntry(raw)) {
      // A manual line must not smuggle the capability markers.
      const {
        source: _s,
        capabilityKey: _k,
        reflected: _r,
        basisHash: _b,
        reflectedBy: _rb,
        reflectedAt: _ra,
        legacySubCategory: _ls,
        ...rest
      } = raw as Record<string, unknown>;
      // ADR-0177: a posted sub-category must be a known key under the line's category (400 otherwise);
      // a line without a category takes the sub-category's parent. legacySubCategory is never stored.
      const subErr = checkSubCategory(rest.category, rest.subCategory, String(rest.line ?? "") || "Item");
      if (subErr) return { ok: false, error: subErr };
      if (rest.subCategory === null || rest.subCategory === "") delete rest.subCategory;
      if (
        rest.subCategory !== undefined &&
        (rest.category === undefined || rest.category === null || rest.category === "")
      )
        rest.category = SUB_CATEGORY_PARENT[rest.subCategory as SubCategoryKey];
      if (!("amount" in rest) && rest.amountUnit === undefined && !("amountKrwM" in rest)) {
        out.push(rest);
        continue;
      }
      // Unknown units are rejected outright; there is no silent fallback unit.
      if (typeof rest.amountUnit === "string" && !AMOUNT_UNITS.includes(rest.amountUnit as AmountUnit)) {
        return {
          ok: false,
          error: { code: "invalid_amount_unit", message: `Unknown amount unit: ${rest.amountUnit}` },
        };
      }
      // No silent unit migration: the line keeps the amount and unit the person chose; the server
      // computes the canonical 백만원 only when the line is complete and its unit is confirmed.
      const m = normalizeLegacyLine(rest);
      const yearErr = validateLineYears(m, horizon);
      if (yearErr) return { ok: false, error: { code: "invalid_request", message: yearErr } };
      const confirmed = !manualLineNeedsConfirm(m);
      out.push({ ...m, amountUnitConfirmed: confirmed, amountKrwM: confirmed ? manualLineKrwM(m) : null });
      continue;
    }
    const key = raw.capabilityKey;
    const row = byId.get(key);
    if (!row || seen.has(key))
      return {
        ok: false,
        error: { code: "unknown_capability", message: `Capability row not found in the register: ${key}` },
      };
    seen.add(key);
    const cost = row.closing_cost_krw_m;
    if (cost === null || !(cost > 0))
      return {
        ok: false,
        error: {
          code: "no_cost",
          message: `${row.capability}: closing cost must be greater than 0 to enter investment cost.`,
        },
      };
    const category = raw.category ?? row.category ?? suggestCategory(row.resolution).category;
    if (!CAPABILITY_COST_CATEGORIES.includes(category as CostCategory))
      return {
        ok: false,
        error: {
          code: "invalid_category",
          message: `${row.capability}: category must be labor, opex, or capex.`,
        },
      };
    // The amount is stored and compared in 백만원; a client without the unit marker (legacy) sent 억.
    const live = cost;
    const rawAmount = raw.amount as unknown;
    const rawKrwM =
      typeof rawAmount === "number" && Number.isFinite(rawAmount)
        ? (raw as { amountUnit?: unknown }).amountUnit === AMOUNT_UNIT_KRW_M
          ? rawAmount
          : rawAmount * 100
        : null;
    if (rawAmount !== undefined && (rawKrwM === null || Math.abs(rawKrwM - live) > AMOUNT_EPS * 100)) {
      return {
        ok: false,
        error: {
          code: "amount_mismatch",
          message: `${row.capability}: the amount is set by the judgement (${formatKrwM(live)}) — change the judgement to change the amount. Refresh to see the latest judgement.`,
        },
      };
    }
    const reflected = raw.reflected === true;
    const before = prev.get(key);
    const wasReflected = before?.reflected === true;
    if (reflected && !wasReflected && (row.confirmed_at === null || row.stale)) {
      return {
        ok: false,
        error: {
          code: "not_reflectable",
          message: `${row.capability}: an unconfirmed judgement or one needing re-judging cannot be reflected in investment cost.`,
        },
      };
    }
    const rawSub = (raw as { subCategory?: unknown }).subCategory;
    const capSubErr = checkSubCategory(category, rawSub, row.capability);
    if (capSubErr) return { ok: false, error: capSubErr };
    const subCategory = isSubCategoryKey(rawSub) ? rawSub : undefined;
    if ((raw as { startYear?: unknown }).startYear === PRE_LAUNCH_START_YEAR) {
      return {
        ok: false,
        error: {
          code: "invalid_request",
          message: `${row.capability}: capability closing cost cannot be set as pre-launch investment (year 0) — execution years must be 1..${horizon}.`,
        },
      };
    }
    // 2026-10-18 decider report — a POST that omits startYear (e.g. a save for a
    // DIFFERENT row) must not wipe this row's saved spend-year override: fall back
    // to the previously stored value before falling to the months-derived default.
    const startYear = isValidYearValue((raw as { startYear?: unknown }).startYear)
      ? (raw as { startYear: number }).startYear
      : isValidYearValue(before?.startYear)
        ? (before as { startYear: number }).startYear
        : undefined;
    if (startYear !== undefined && (startYear < 1 || startYear > horizon)) {
      return {
        ok: false,
        error: { code: "invalid_request", message: `${row.capability}: execution year must be 1..${horizon}.` },
      };
    }
    // 2026-10-18 decider ask — the linked line's cadence is person-editable: 일시불(총액) or 연간(총액을 시작~종료 창구에 균분).
    const rawPeriod = normalizePeriod((raw as { period?: unknown }).period);
    if (
      rawPeriod !== undefined &&
      rawPeriod !== "lumpsum" &&
      rawPeriod !== "yearly" &&
      rawPeriod !== "monthly" &&
      rawPeriod !== "quarterly"
    ) {
      return {
        ok: false,
        error: {
          code: "invalid_request",
          message: `${row.capability}: period must be monthly, quarterly, yearly, or lumpsum.`,
        },
      };
    }
    const rawEndYear = (raw as { endYear?: unknown }).endYear;
    if (rawEndYear !== undefined && !isValidYearValue(rawEndYear)) {
      return {
        ok: false,
        error: {
          code: "invalid_request",
          message: `${row.capability}: end year must be an integer 1..${horizon}.`,
        },
      };
    }
    const rawStartForEnd = isValidYearValue((raw as { startYear?: unknown }).startYear)
      ? (raw as { startYear: number }).startYear
      : isValidYearValue(before?.startYear)
        ? (before as { startYear: number }).startYear
        : undefined;
    if (isValidYearValue(rawEndYear) && rawStartForEnd !== undefined && (rawEndYear as number) < rawStartForEnd) {
      return {
        ok: false,
        error: {
          code: "invalid_request",
          message: `${row.capability}: end year cannot be earlier than the start year.`,
        },
      };
    }
    out.push({
      line: ccl("ko", "line.capabilityClosingName", { capability: row.capability }),
      category,
      amount: live,
      amountUnit: AMOUNT_UNIT_KRW_M,
      amountUnitConfirmed: true,
      currency: "KRW",
      ...(rawPeriod ? { period: rawPeriod } : { period: "lumpsum" as const }),
      ...(isValidYearValue(rawEndYear) ? { endYear: rawEndYear as number } : {}),
      note: ccl("ko", "line.capabilityNote", {
        resolution: row.resolution ? RESOLUTION_LABEL[row.resolution] : ccl("ko", "line.capabilityNoteResolutionUnset"),
      }),
      ...(startYear !== undefined ? { startYear } : {}),
      ...(subCategory !== undefined ? { subCategory } : {}),
      source: "capability",
      capabilityKey: key,
      reflected,
      basisHash: costBasisHash(row),
      costKrwM: cost,
      ...(reflected
        ? wasReflected && before?.reflectedBy
          ? { reflectedBy: before.reflectedBy, reflectedAt: before.reflectedAt }
          : { reflectedBy: actor.userId, reflectedAt: actor.at }
        : {}),
    } satisfies Omit<StoredCapabilityEntry, "reflectedBy" | "reflectedAt"> & {
      reflectedBy?: string;
      reflectedAt?: string;
    });
    const target = `${key}:${cost}:${category}:${costBasisHash(row)}`;
    if (reflected && !wasReflected) events.push({ action: "capability_cost.reflect", target });
    else if (!reflected && wasReflected) events.push({ action: "capability_cost.unreflect", target });
    else if (
      reflected &&
      wasReflected &&
      typeof before?.amount === "number" &&
      Math.abs(lineAmountKrwM(before) - live) > 1e-6
    )
      events.push({ action: "capability_cost.amount_followed", target: `${key}:${lineAmountKrwM(before)}->${live}` });
  }
  // ADR-0175 slice 1: a lines-only POST that does not carry the staffing plan (e.g. the reflection
  // save) keeps the stored plan — delete is an explicit empty-rows save, never an omission.
  if (!out.some(isStaffingPlanEntry)) {
    const prev = staffingPlanOf(previous);
    if (prev) out.push(prev);
  }
  // Newly dismissed duplicate warnings.
  const dismissed = (xs: unknown) =>
    new Set(
      (Array.isArray(xs) ? xs : []).flatMap((x) =>
        x && typeof x === "object" && Array.isArray((x as { dupDismissed?: unknown }).dupDismissed)
          ? (x as { dupDismissed: string[] }).dupDismissed.map((k) => `${(x as { line?: string }).line ?? ""}|${k}`)
          : [],
      ),
    );
  const before = dismissed(previous);
  for (const d of dismissed(out))
    if (!before.has(d)) events.push({ action: "capability_cost.dup_dismissed", target: d });
  return { ok: true, lines: out, events };
}

// ── Promotion (server) ──────────────────────────────────────────────────────

export interface PromotionCapabilityLine {
  category: CostCategory;
  name: string /** 일시불 = 총액; 연간(균분) = 연간 집행액. */;
  krwM: number;
  note: string /** Spend year: stored override, else the milestone months (OD-6), else 1. */;
  startYear: number /** Windowed yearly: the last spend year; lumpsum = startYear. */;
  endYear?: number;
}

/**
 * Split stored lines for the greenfield promotion copy (ADR-0137/0138, ADR-0174 slice 2): `reflected:false`
 * entries and the `plan_meta` entry are excluded; reflected capability entries come back as exact 백만원 lump
 * sums recomputed from the live judgement (a deleted/zero-cost capability is skipped and listed); the plan
 * horizon from `plan_meta` (default 5) is returned for the copied model.
 */
export function splitForPromotion(
  lines: unknown[],
  rows: CostSourceRow[],
  fxRates?: FxRates,
): {
  manual: unknown[];
  capability: PromotionCapabilityLine[];
  skipped: string[];
  skippedManual: Array<{ line: string; reason: "unit_unconfirmed" | "currency_non_krw" }>;
  horizon: number;
} {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const manual: unknown[] = [];
  const capability: PromotionCapabilityLine[] = [];
  const skipped: string[] = [];
  const skippedManual: Array<{ line: string; reason: "unit_unconfirmed" | "currency_non_krw" }> = [];
  const horizon = planMetaOf(lines)?.horizonYears ?? DEFAULT_HORIZON_YEARS;
  for (const l of lines) {
    if (isPlanMetaEntry(l) || isStaffingPlanEntry(l)) continue; // staffing hand-off to S8 is ADR-0175 slice 2
    if (!isCapabilityEntry(l)) {
      const m = l as ManualCostLine;
      if (manualLineNeedsConfirm(m)) {
        skippedManual.push({ line: String(m.line ?? ""), reason: "unit_unconfirmed" });
        continue;
      }
      if (m.currency && m.currency !== "KRW" && !(fxRates && (fxRates[m.currency] ?? 0) > 0)) {
        // A foreign line with a person-set rate converts (manualLineInKrw below); without a rate it stays skipped (환율 미반영).
        skippedManual.push({ line: String(m.line ?? ""), reason: "currency_non_krw" });
        continue;
      }
      manual.push(fxRates ? manualLineInKrw(m, fxRates) : l);
      continue;
    }
    if (l.reflected !== true) continue;
    const row = byId.get(l.capabilityKey);
    const cost = row?.closing_cost_krw_m ?? null;
    if (!row || cost === null || !(cost > 0)) {
      skipped.push(l.capabilityKey);
      continue;
    }
    const category =
      row.category ??
      (CAPABILITY_COST_CATEGORIES.includes(l.category as CostCategory)
        ? (l.category as CostCategory)
        : suggestCategory(row.resolution).category);
    {
      const capStart = isValidYearValue(l.startYear) ? l.startYear : capabilityDefaultStartYear(row.months_to_attain);
      const capEnd = isValidYearValue(l.endYear) ? l.endYear : capabilityEndYearOf(capStart, row.months_to_attain);
      // 주기당 금액 semantics (the 판정 dialog's 금액): a recurring entry contributes
      // 금액 × 주기계수 in EVERY window year — capabilityYearVector parity. The old
      // 균분(cost/active) rule halved 연간 lines, and 월간/분기 rows collapsed to a
      // single start year with no ×12/×4.
      const recurringPeriod =
        l.period === "monthly" || l.period === "quarterly" || l.period === "yearly" ? l.period : null;
      const annual = recurringPeriod ? Math.round(cost * cadenceMultiplier(recurringPeriod) * 100) / 100 : cost;
      const periodFlag = recurringPeriod
        ? ccl("ko", "line.periodFlagRecurring", {
            period: PERIOD_LABEL_KO[recurringPeriod],
            start: capStart,
            end: capEnd,
          })
        : ccl("ko", "line.periodFlagLumpsum");
      const flags = [ccl("ko", "line.flagCapabilityClosing"), ccl("ko", "line.flagS5Link", { id: row.id }), periodFlag];
      if (row.stale || (!!l.basisHash && !basisHashMatches(l.basisHash, row)))
        flags.push(ccl("ko", "line.flagRejudgeNeeded"));
      capability.push({
        category,
        name: ccl("ko", "line.capabilityClosing", { capability: row.capability }),
        krwM: annual,
        note: flags.join(". "),
        startYear: capStart,
        endYear: recurringPeriod ? capEnd : capStart,
      });
    }
  }
  return { manual, capability, skipped, skippedManual, horizon };
}

// ── Milestone candidate ─────────────────────────────────────────────────────

export function milestoneDerivedHash(
  row: Pick<CapabilityGapRow, "id" | "capability" | "resolution">,
  months: number,
): string {
  return sha256Hex(JSON.stringify([row.id, row.capability.trim(), row.resolution ?? null, months])).slice(0, 16);
}

/** Candidate for a row, derived from the judgement; undefined when there is no period. Never client-supplied. */
export function milestoneCandidateOf(row: CapabilityGapRow): MilestoneCandidate | undefined {
  const months = row.attainability?.monthsToAttain ?? null;
  if (months === null || !(months > 0)) return undefined;
  return {
    name: ccl("ko", "line.milestoneName", { capability: row.capability.trim() }),
    months,
    resolution: row.resolution ?? null,
    rowId: row.id,
    derivedFromHash: milestoneDerivedHash(row, months),
  };
}

export interface MilestoneCandidateView extends MilestoneCandidate {
  /** Stale judgement: the candidate is shown with its prior months and flagged. */
  stale: boolean;
  /** The stored candidate no longer matches the judgement it was derived from. */
  outdated: boolean;
  /** False when derived on the fly because none was stored yet (legacy row). */
  stored: boolean;
}

export function milestoneCandidateView(row: CapabilityGapRow): MilestoneCandidateView | null {
  const stored = row.attainability?.milestoneCandidate;
  const live = milestoneCandidateOf(row);
  if (!stored && !live) return null;
  // biome-ignore lint/style/noNonNullAssertion: at least one of stored/live exists (guarded above); the other may be null
  const base = stored ?? live!;
  return {
    ...base,
    stale: isStale(row),
    outdated: !!stored && (!live || stored.derivedFromHash !== live.derivedFromHash),
    stored: !!stored,
  };
}

// ── Client selection overlay ────────────────────────────────────────────────

export interface CostSelection {
  reflected?: boolean;
  category?: CostCategory /** ADR-0177: null = explicitly cleared. */;
  subCategory?: SubCategoryKey | null /** 2026-10-18 decider ask: the linked line's cadence is person-editable (일시불/연간). */;
  period?: "lumpsum" | "yearly" /** 창구 끝 연차 (연간 균분의 마지막 해). */;
  endYear?: number;
}

/** Overlay the person's unsaved checkbox/category choices on the derived lines. */
export function applySelection(
  view: CapabilityCostView,
  sel: Readonly<Record<string, CostSelection>>,
): CapabilityCostLine[] {
  return view.lines.map((l) => {
    const s = sel[l.capabilityKey];
    if (!s) return l;
    const reflected = s.reflected ?? l.reflected;
    const category = s.category ?? l.category;
    const period = s.period ?? l.period;
    const endYear = s.endYear ?? l.endYear;
    const pickedSub = s.subCategory !== undefined ? s.subCategory : l.subCategory;
    // A category change drops a sub-category that no longer fits (the UI shows a chip for it).
    const subCategory = pickedSub && validSubCategory(category, pickedSub) ? pickedSub : null;
    return {
      ...l,
      reflected,
      category,
      period,
      endYear,
      subCategory,
      suggestedSubCategory: suggestSubCategory(l.resolution, category),
      needsRejudge: reflected && (l.stale || l.needsRejudge),
    };
  });
}

/** Payload entries for the saved capability lines: reflected ones, plus explicit un-checks of default/previously stored rows. */
export function selectionPayload(
  lines: CapabilityCostLine[],
  sel: Readonly<Record<string, CostSelection>>,
): Array<{
  source: "capability";
  capabilityKey: string;
  reflected: boolean;
  category: CostCategory;
  amount: number;
  amountUnit: typeof AMOUNT_UNIT_KRW_M;
  amountUnitConfirmed: true;
  period: LinkedSpendPeriod;
  endYear?: number;
  subCategory?: SubCategoryKey;
}> {
  return lines
    .filter((l) => l.reflected || l.persisted || sel[l.capabilityKey]?.reflected === false)
    .map((l) => ({
      source: "capability" as const,
      capabilityKey: l.capabilityKey,
      reflected: l.reflected,
      category: l.category,
      amount: l.costKrwM,
      amountUnit: AMOUNT_UNIT_KRW_M,
      amountUnitConfirmed: true as const,
      period: l.period,
      endYear: l.endYear,
      ...(l.subCategory ? { subCategory: l.subCategory } : {}),
    }));
}

// ── S5 reflection action (explicit save of the capability selections) ────────

export type LineSaveState = "saved" | "unsaved" | null;

/** Per capability line: reflected AND stored the same way = saved; any difference between the page and the stored entry = unsaved. */
export function lineSaveStates(
  lines: CapabilityCostLine[],
  stored: unknown,
  sel: Readonly<Record<string, CostSelection>>,
): Record<string, LineSaveState> {
  const entries = new Map(
    (Array.isArray(stored) ? stored.filter(isCapabilityEntry) : []).map((e) => [e.capabilityKey, e]),
  );
  const out: Record<string, LineSaveState> = {};
  for (const l of lines) {
    const e = entries.get(l.capabilityKey);
    const savedReflected = e?.reflected === true;
    const savedCategory =
      e && CAPABILITY_COST_CATEGORIES.includes(e.category as CostCategory)
        ? (e.category as CostCategory)
        : l.suggestedCategory;
    const touched = !!sel[l.capabilityKey];
    const savedSub = e && validSubCategory(savedCategory, e.subCategory) ? e.subCategory : null;
    const savedPeriod = e?.period ?? "lumpsum";
    const periodChanged = (sel[l.capabilityKey]?.period ?? l.period) !== savedPeriod;
    const subChanged = (l.subCategory ?? null) !== (savedSub ?? null);
    const savedPeriodMatch = (sel[l.capabilityKey]?.period ?? l.period ?? "lumpsum") === savedPeriod;
    if (
      l.reflected &&
      savedReflected &&
      l.category === savedCategory &&
      !subChanged &&
      !periodChanged &&
      savedPeriodMatch
    )
      out[l.capabilityKey] = "saved";
    else if (
      l.reflected !== savedReflected ||
      (l.reflected && (l.category !== savedCategory || subChanged || !savedPeriodMatch)) ||
      (touched && !e && l.reflected)
    )
      out[l.capabilityKey] = "unsaved";
    else out[l.capabilityKey] = null;
  }
  return out;
}
export const hasUnsavedReflection = (states: Record<string, LineSaveState>): boolean =>
  Object.values(states).some((s) => s === "unsaved");

/** The partial-save body: ONLY business_case_lines (manual lines as held + capability selections). */
export function reflectionBody(
  manual: Array<{ line: string }>,
  capLines: CapabilityCostLine[],
  sel: Readonly<Record<string, CostSelection>>,
): { business_case_lines: unknown[] } {
  return { business_case_lines: [...manual.filter((l) => l.line.trim()), ...selectionPayload(capLines, sel)] };
}

/** "N건 반영, 반영 합계 X백만원 — 투자비 전체 합계 Y백만원" */
export function reflectionSummary(
  totals: Pick<InvestmentTotals, "reflectedCount" | "reflectedKrwM" | "grandKrwM">,
  locale = "ko",
): string {
  return ccl(locale, "line.reflectionSummary", {
    reflected: totals.reflectedCount,
    reflectedTotal: formatKrwM(totals.reflectedKrwM),
    grandTotal: formatKrwM(totals.grandKrwM),
  });
}

// ── Unified investment item list (one list: manual lines, then reflected capability lines) ──

export type UnifiedRow =
  | { kind: "manual"; manualIndex: number }
  | {
      kind: "capability";
      capabilityKey: string;
      name: string;
      category: CostCategory;
      subCategory: SubCategoryKey | null;
      suggestedSubCategory: SubCategoryKey | null;
      krwM: number;
      note: string;
      saveState: LineSaveState;
      /** Effective cadence (stored/selected): 일시불 or 연간 (2026-10-18 decider ask). */
      period: LinkedSpendPeriod;
      /** Saved-reflected but unchecked on the page: shown until the reflect button saves the removal. */
      pendingRemoval: boolean;
      /** Saved-unreflected: stays listed (totals-excluded) so a 다시 반영 is possible in place (2026-10-18 decider report). */
      savedUnreflected?: boolean;
      needsRejudge: boolean;
    };

/**
 * Rows of the single investment item list: manual lines in held order (index kept for editing), reflected
 * capability lines (page state), saved-reflected lines the person just unchecked, and saved-unreflected
 * lines kept listed (totals-excluded) so a 다시 반영 is possible in place. Pure; the save payload is built elsewhere.
 */
export function unifiedInvestmentRows(
  manualLines: ReadonlyArray<unknown>,
  capLines: CapabilityCostLine[],
  capSel: Readonly<Record<string, CostSelection>>,
  states: Readonly<Record<string, LineSaveState>> = {},
  locale = "ko",
): UnifiedRow[] {
  const rows: UnifiedRow[] = manualLines.map((_, i) => ({ kind: "manual" as const, manualIndex: i }));
  for (const l of capLines) {
    const pendingRemoval = !l.reflected && l.persisted && capSel[l.capabilityKey]?.reflected === false;
    const savedUnreflected = !l.reflected && l.persisted && !pendingRemoval;
    // 2026-10-18 decider report — a 반영 해제 row used to vanish after the save
    // + reload, leaving no way to re-reflect from this table. Persisted rows now
    // stay listed (excluded from the totals until re-reflected).
    if (!l.reflected && !l.persisted && !pendingRemoval) continue;
    rows.push({
      kind: "capability",
      capabilityKey: l.capabilityKey,
      name: ccl(locale, "line.unifiedName", { name: l.name }),
      category: l.category,
      subCategory: l.subCategory,
      suggestedSubCategory: l.suggestedSubCategory,
      krwM: l.costKrwM,
      note: ccl(locale, "line.unifiedNote", {
        resolution: l.resolutionLabel,
        months:
          l.monthsToAttain !== null
            ? ccl(locale, "line.monthsSuffix", { months: l.monthsToAttain })
            : ccl(locale, "line.monthsNotEntered"),
      }),
      saveState: states[l.capabilityKey] ?? null,
      period: l.period,
      pendingRemoval,
      savedUnreflected,
      needsRejudge: l.needsRejudge,
    });
  }
  return rows;
}

/** Footer of the unified list: the count of listed items (pending removals excluded) and the sum, which is investmentTotals.grandKrwM. */
export function unifiedFooter(
  rows: UnifiedRow[],
  totals: Pick<InvestmentTotals, "grandKrwM"> & Partial<Pick<InvestmentTotals, "manualExcludedNeedsConfirm">>,
  locale = "ko",
): { count: number; text: string } {
  const count = rows.filter((r) => r.kind === "manual" || !r.pendingRemoval).length;
  const excluded = totals.manualExcludedNeedsConfirm ?? 0;
  // Listed-but-excluded rows are named in the footer so the sum never silently covers fewer rows than shown.
  const suffix = excluded > 0 ? ccl(locale, "line.unifiedFooterSuffix", { excluded }) : "";
  return { count, text: ccl(locale, "line.unifiedFooter", { count, total: formatKrwM(totals.grandKrwM), suffix }) };
}
