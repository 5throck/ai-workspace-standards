// Deterministic financial analysis derived from DART accounts — no LLM.
// Part of the ADR-0093 company-profile expansion: the profile pipeline used to
// store raw accounts only; this module turns them into YoY trends and ratios
// (per S1's "quantitative content is computed, not asked" discipline).
//
// Never throws: missing accounts are reported in missingAccounts, and every
// derived value is null when its inputs are incomplete rather than guessed.
import companyFinancialsData from "./company-financials.data.json";
import type { DartFinancials } from "./dart-client.ts";
import { isRatioEligible, listEligibleStatementFacts, type StatementFactInput } from "./financial-statement-facts.ts";
import type { FinancialSourceReasonCode } from "./financial-source-reason-codes.ts";
import { catalogText } from "./localization/prose.ts";

function cf(locale: string, suffix: string, params: Record<string, string | number> = {}): string {
  return catalogText(locale, `components.companyFinancials.${suffix}`, params);
}

export interface FinancialSeriesPoint {
  year: string;
  value: number | null;
}

export interface FinancialSeries {
  key: "revenue" | "operatingProfit" | "netIncome" | "totalEquity" | "totalDebt";
  label: string;
  points: FinancialSeriesPoint[];
}

export interface FinancialRatioRow {
  year: string;
  revenueGrowth?: number | null;
  operatingMargin?: number | null;
  netMargin?: number | null;
  debtRatio?: number | null;
  roe?: number | null;
}

export interface FinancialAnalysis {
  available: boolean;
  years: string[];
  series: FinancialSeries[];
  ratios: FinancialRatioRow[];
  missingAccounts: string[];
  notes: string[];
}

/** Korean DART account names → canonical series keys (first match wins). */
const ALIASES = companyFinancialsData.aliases as Array<{ key: FinancialSeries["key"]; names: string[] }>;

const r4 = (v: number): number => Math.round(v * 10000) / 10000;

export function deriveFinancialAnalysis(dart: DartFinancials, locale = "ko"): FinancialAnalysis {
  const out: FinancialAnalysis = {
    available: false,
    years: [],
    series: [],
    ratios: [],
    missingAccounts: [],
    notes: [],
  };
  if (!dart.found || !dart.items?.length) {
    out.notes.push(
      dart.error ? cf(locale, "note.dartFetchFailed", { error: dart.error }) : cf(locale, "note.dartNoData"),
    );
    return out;
  }
  const items = dart.items as Array<{ name: string; value: number; unit?: string; year?: string }>;
  // unit normalization — DART filings report in KRW / million KRW / 100M KRW; normalize all to 100M KRW.
  // Ratios are unit-invariant but YoY/chart labels are not.
  const units = [...new Set(items.map((i) => i.unit ?? "").filter(Boolean))];
  const toEok = (v: number, unit?: string): number => {
    if (!unit) return v; // 단위 미기재 — 과거 계약상 억원 가정
    const u = unit.toUpperCase();
    if (u === "KRW" || u === "원") return v / 1e8; // KRW -> 100M KRW
    if (u.includes("백만")) return v / 100; // million KRW -> 100M KRW
    return v; // 100M KRW (default)
  };
  if (units.length > 1) out.notes.push(cf(locale, "note.mixedUnits", { units: units.join(", ") }));
  else if (units[0]?.toUpperCase() === "KRW") out.notes.push(cf(locale, "note.krwConverted"));

  const years = [...new Set(items.map((i) => i.year ?? "").filter(Boolean))].sort();
  if (years.length === 0) {
    out.notes.push(cf(locale, "note.noYearTag"));
    return out;
  }
  out.years = years;
  out.available = true;

  for (const alias of ALIASES) {
    const matched = items.filter((i) => alias.names.includes(i.name));
    const label = cf(locale, `series.${alias.key}`);
    if (matched.length === 0) {
      out.missingAccounts.push(label);
      continue;
    }
    // Dedup: keep the first item per account+year. Since dart-client v1.3.0 one
    // year adopts exactly one statement basis (per-year CFS→BFS fallback), so the
    // fetch path can no longer produce CFS/BFS overlap for the same account+year —
    // this guard is now dead-letter defense for payloads fetched by older versions.
    const byYear = new Map<string, number>();
    for (const it of matched) {
      const y = it.year ?? years[years.length - 1];
      if (!byYear.has(y)) byYear.set(y, toEok(it.value, it.unit));
    }
    out.series.push({
      key: alias.key,
      label,
      points: years.map((y) => ({ year: y, value: byYear.get(y) ?? null })),
    });
  }

  const seriesOf = (key: FinancialSeries["key"]): Map<string, number> => {
    const s = out.series.find((x) => x.key === key);
    return new Map(
      (s?.points ?? [])
        .filter((p): p is { year: string; value: number } => p.value !== null)
        .map((p) => [p.year, p.value]),
    );
  };
  const rev = seriesOf("revenue");
  const op = seriesOf("operatingProfit");
  const ni = seriesOf("netIncome");
  const eq = seriesOf("totalEquity");
  const debt = seriesOf("totalDebt");

  for (const y of years) {
    const prev = years[years.indexOf(y) - 1];
    const r = rev.get(y);
    const row: FinancialRatioRow = { year: y };
    const revPrev = prev ? rev.get(prev) : undefined;
    const opY = op.get(y);
    const niY = ni.get(y);
    const eqY = eq.get(y);
    const debtY = debt.get(y);
    row.revenueGrowth = r !== undefined && revPrev ? r4(r / revPrev - 1) : null;
    row.operatingMargin = r !== undefined && opY !== undefined ? r4(opY / r) : null;
    row.netMargin = r !== undefined && niY !== undefined ? r4(niY / r) : null;
    row.debtRatio = eqY !== undefined && debtY !== undefined ? r4(debtY / eqY) : null;
    row.roe = eqY !== undefined && niY !== undefined ? r4(niY / eqY) : null;
    out.ratios.push(row);
  }
  if (dart.fsDiv === "BFS") out.notes.push(cf(locale, "note.bfsOnly"));
  if (dart.fsDiv === "mixed") out.notes.push(cf(locale, "note.mixedFsDiv"));
  if (dart.integrity === "warning")
    out.notes.push(cf(locale, "note.integrityWarning", { notes: (dart.integrityNotes ?? []).join("; ") }));
  return out;
}

// ── Overseas neutral StatementFactInput consumer (§6.1, OV-F-07/08) ─────────
//
// The DART path above is intentionally untouched. Overseas facts match ONLY
// via canonical IFRS accountCode + currency/unitCode (never Korean account
// names or a KRW assumption). C/unverified/HTML/unparseable rows never enter
// because every input passes `isRatioEligible` and the seam returns verified
// A/B dimensionless consolidated active facts only.

export interface OverseasFinancialAnalysis extends FinancialAnalysis {
  source: "overseas";
  currency: string | null;
  unitCode: string | null;
  unitScale: number | null;
  accountingStandard: string | null;
  reasonCode: FinancialSourceReasonCode | null;
  notComparableReason: "CURRENCY_MISMATCH" | "ACCOUNTING_STANDARD_MISMATCH" | null;
  reason: string | null;
  factCount: number;
}

const STATEMENT_SERIES: Array<{ key: FinancialSeries["key"]; label: string; accountCode: string }> = [
  { key: "revenue", label: "Revenue", accountCode: "ifrs-full_Revenue" },
  { key: "operatingProfit", label: "Operating profit", accountCode: "ifrs-full_ProfitLossFromOperatingActivities" },
  { key: "netIncome", label: "Net income", accountCode: "ifrs-full_ProfitLoss" },
  { key: "totalEquity", label: "Total equity", accountCode: "ifrs-full_Equity" },
  { key: "totalDebt", label: "Total liabilities", accountCode: "ifrs-full_Liabilities" },
];

function isAnnualDuration(f: StatementFactInput): boolean {
  if (f.periodKind === "instant") return f.fiscalPeriod === null || f.fiscalPeriod === "FY" || f.fiscalPeriod === "Q4";
  if (f.fiscalPeriod === "FY") return true;
  return f.durationDays !== null && f.durationDays >= 350 && f.durationDays <= 380;
}

export interface StatementAnalysisOptions {
  currency?: string | null;
  accountingStandard?: string | null;
}

export function emptyOverseasFinancialAnalysis(
  reason: string,
  reasonCode: FinancialSourceReasonCode | null = null,
): OverseasFinancialAnalysis {
  return {
    source: "overseas",
    available: false,
    years: [],
    series: [],
    ratios: [],
    missingAccounts: STATEMENT_SERIES.map((s) => s.accountCode),
    notes: [],
    currency: null,
    unitCode: null,
    unitScale: null,
    accountingStandard: null,
    reasonCode,
    notComparableReason: null,
    reason,
    factCount: 0,
  };
}

export function deriveStatementFinancialAnalysis(
  facts: StatementFactInput[],
  opts: StatementAnalysisOptions = {},
): OverseasFinancialAnalysis {
  const eligible = facts.filter((f) => isRatioEligible(f));
  if (eligible.length === 0) {
    return emptyOverseasFinancialAnalysis("no_verified_statement_facts");
  }

  const currencies = [...new Set(eligible.map((f) => f.currency))];
  const standards = [...new Set(eligible.map((f) => f.accountingStandard))];
  const currency = currencies[0] ?? null;
  const accountingStandard = standards[0] ?? null;
  const expectedCurrency = opts.currency ? opts.currency.trim().toUpperCase() : null;

  if (currencies.length > 1 || (expectedCurrency && currency !== expectedCurrency)) {
    const out = emptyOverseasFinancialAnalysis("currency_mismatch", "CURRENCY_MISMATCH");
    out.notComparableReason = "CURRENCY_MISMATCH";
    out.currency = currency;
    out.accountingStandard = accountingStandard;
    out.factCount = eligible.length;
    out.notes.push("CURRENCY_MISMATCH — facts span different currencies (no conversion without a recorded FX rate)");
    return out;
  }
  if (standards.length > 1 || (opts.accountingStandard && accountingStandard !== opts.accountingStandard)) {
    const out = emptyOverseasFinancialAnalysis("accounting_standard_mismatch", null);
    out.notComparableReason = "ACCOUNTING_STANDARD_MISMATCH";
    out.currency = currency;
    out.accountingStandard = accountingStandard;
    out.factCount = eligible.length;
    out.notes.push("ACCOUNTING_STANDARD_MISMATCH — comparison requires one accounting standard");
    return out;
  }

  // Same account must not mix units/scales across periods.
  for (const def of STATEMENT_SERIES) {
    const forAccount = eligible.filter((f) => f.accountCode === def.accountCode);
    const unitKeys = new Set(forAccount.map((f) => `${f.unitCode}:${f.unitScale}`));
    if (unitKeys.size > 1) {
      const out = emptyOverseasFinancialAnalysis("unit_mismatch", "CURRENCY_MISMATCH");
      out.notComparableReason = "CURRENCY_MISMATCH";
      out.currency = currency;
      out.accountingStandard = accountingStandard;
      out.factCount = eligible.length;
      out.notes.push(`CURRENCY_MISMATCH — ${def.accountCode} mixes units (${[...unitKeys].join(", ")})`);
      return out;
    }
  }

  const annual = eligible.filter(isAnnualDuration);
  if (annual.length === 0) {
    return emptyOverseasFinancialAnalysis("no_annual_statement_facts");
  }

  // Latest period_end per (accountCode, fiscalYear).
  const latestByCell = new Map<string, StatementFactInput>();
  for (const f of annual) {
    const key = `${f.accountCode}|${f.fiscalYear}`;
    const prev = latestByCell.get(key);
    if (!prev || f.periodEnd > prev.periodEnd) latestByCell.set(key, f);
  }
  const years = [...new Set([...latestByCell.values()].map((f) => String(f.fiscalYear)))].sort();
  if (years.length === 0) {
    return emptyOverseasFinancialAnalysis("no_annual_statement_facts");
  }

  const baseAmount = (f: StatementFactInput): number => f.value * (f.unitScale || 1);
  const out: OverseasFinancialAnalysis = {
    source: "overseas",
    available: true,
    years,
    series: [],
    ratios: [],
    missingAccounts: [],
    notes: [],
    currency,
    unitCode: eligible[0]?.unitCode ?? null,
    unitScale: eligible[0]?.unitScale ?? null,
    accountingStandard,
    reasonCode: null,
    notComparableReason: null,
    reason: null,
    factCount: eligible.length,
  };

  for (const def of STATEMENT_SERIES) {
    const cells = new Map<string, number>();
    for (const f of latestByCell.values()) {
      if (f.accountCode !== def.accountCode) continue;
      cells.set(String(f.fiscalYear), baseAmount(f));
    }
    if (cells.size === 0) {
      out.missingAccounts.push(def.accountCode);
      continue;
    }
    out.series.push({
      key: def.key,
      label: def.label,
      points: years.map((y) => ({ year: y, value: cells.get(y) ?? null })),
    });
  }

  const seriesOf = (key: FinancialSeries["key"]): Map<string, number> => {
    const s = out.series.find((x) => x.key === key);
    return new Map(
      (s?.points ?? [])
        .filter((p): p is { year: string; value: number } => p.value !== null)
        .map((p) => [p.year, p.value]),
    );
  };
  const rev = seriesOf("revenue");
  const op = seriesOf("operatingProfit");
  const ni = seriesOf("netIncome");
  const eq = seriesOf("totalEquity");
  const debt = seriesOf("totalDebt");
  for (const y of years) {
    const prev = years[years.indexOf(y) - 1];
    const r = rev.get(y);
    const row: FinancialRatioRow = { year: y };
    const revPrev = prev ? rev.get(prev) : undefined;
    const opY = op.get(y);
    const niY = ni.get(y);
    const eqY = eq.get(y);
    const debtY = debt.get(y);
    row.revenueGrowth = r !== undefined && revPrev ? r4(r / revPrev - 1) : null;
    row.operatingMargin = r !== undefined && opY !== undefined ? r4(opY / r) : null;
    row.netMargin = r !== undefined && niY !== undefined ? r4(niY / r) : null;
    row.debtRatio = eqY !== undefined && debtY !== undefined ? r4(debtY / eqY) : null;
    row.roe = eqY !== undefined && niY !== undefined ? r4(niY / eqY) : null;
    out.ratios.push(row);
  }
  if (out.missingAccounts.length > 0) {
    out.reasonCode = "PARTIAL_COVERAGE";
    out.notes.push(`PARTIAL_COVERAGE — missing accounts: ${out.missingAccounts.join(", ")}`);
  }
  return out;
}

/** Read the verified seam for one company and derive the neutral analysis. */
export function deriveOverseasFinancialAnalysis(
  db: Parameters<typeof listEligibleStatementFacts>[0],
  companyId: string,
  opts: StatementAnalysisOptions = {},
): OverseasFinancialAnalysis {
  const facts = listEligibleStatementFacts(db, { companyId, monetaryOnly: true });
  return deriveStatementFinancialAnalysis(facts, opts);
}
