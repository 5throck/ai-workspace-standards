// wacc-reference.ts — subject-parameterized WACC reference (ADR-0116 Phase 4;
// the user-approved structure: market-common parameters are shared, subject
// parameters (D/E) come from the asked company's facts). The reference is a
// PROPOSAL for the WACC input session — the human-confirmed scalar stays
// kind='user' on the project run; nothing here writes assumptions.
//
// Series and account ids are the ones seeded/produced by this workspace:
//   - series `ecos:721Y001:5020000` (국고채 3년)      → risk-free rate
//   - series `ecos:721Y001:7020000` (회사채 3년 AA−)  → credit-spread base
//   - fact_financial 부채총계/자본총계 (latest period) → observed D/E
// Beta is intentionally absent until the KRX price source lands (Phase 8) —
// the caller shows N/A with a reason instead of a placeholder.
import type { Database } from "bun:sqlite";
import { listEligibleStatementFacts, isRatioEligible, type StatementFactInput } from "./financial-statement-facts.ts";
import type { FinancialSourceReasonCode } from "./financial-source-reason-codes.ts";
import {
  resolveDisclosedRating,
  type BureauEvidence,
  type DisclosedMissStatus,
  type DisclosedRatingResult,
} from "./credit-rating-evidence.ts";
import {
  computeKdCrosscheck,
  deriveSyntheticRating,
  listIssuanceEvidence,
  type IssuanceEvidenceRow,
  type IssuanceStatus,
  type KdCrosscheck,
  type SyntheticResult,
} from "./credit-synthetic.ts";
import {
  loadKrCreditRatingRegistry,
  mapKofiaGradeSpread,
  mapRatingToSpread,
  type CreditRatingRegistry,
  type KofiaSpreadDetail,
  type MappedSpread,
  type SpreadBasis,
  type SpreadFlag,
  type SpreadInputs,
} from "./credit-spread-map.ts";
import {
  KOFIA_GRADES,
  KOFIA_PAGE_URL,
  KOFIA_SOURCE_CODE,
  KOFIA_SOURCE_LABEL,
  latestKofiaDate,
  readKofiaGradeReading,
} from "./kofia-grade-yield.ts";

export const RF_SERIES_ID = "ecos:721Y001:5020000";
export const CORP_BOND_SERIES_ID = "ecos:721Y001:7020000";
/** ADR-0208: corporate bond 3y BBB- (ECOS 721Y001 item 7030000), the lower anchor of the rating-to-spread map. */
export const CORP_BOND_BBBM_SERIES_ID = "ecos:721Y001:7030000";

export interface ReferenceEntry {
  key: string;
  label: string;
  value: number | null;
  as_of: string | null;
  anchor_ref: string | null;
  source_label: string | null;
  /** Why the value is null. Null whenever a value is present. */
  reason: string | null;
  /** Caveat attached to a present value (e.g. approximation). */
  note?: string | null;
  /** ADR-0208: rating, basis and derivation detail; present on the credit_spread entry only. */
  credit?: CreditSpreadDetail;
}

/**
 * Where the rating of a credit-spread suggestion came from, best evidence first: `disclosed` (corporate-bond rating of
 * a domestic agency), `bureau` (credit-information bureau issuer rating, lower confidence, ADR-0208 amendment
 * 2026-11-26), `synthetic` (interest-coverage estimate, slice 3), `default`.
 */
export type CreditRatingSource = "disclosed" | "bureau" | "synthetic" | "default";

/** One ECOS series the spread was built from (percent points). */
export interface SeriesUsed {
  role: "ktb_3y" | "aa_minus" | "bbb_minus" | "grade_yield";
  series_id: string;
  value_pct: number;
}

/** ADR-0208 additive fields of the credit_spread suggestion (stable shape; later slices fill the empty ones). */
export interface CreditSpreadDetail {
  /** Rating used for the mapping; null when the registry is unavailable (legacy behaviour). */
  rating: string | null;
  rating_source: CreditRatingSource | null;
  rating_stale: boolean;
  rating_agencies: Array<{ agency: string; grade: string; rated_on: string; outlook: string | null }>;
  rating_instrument: string | null;
  /** Date of the selected disclosed rating (YYYY-MM-DD; "at issuance" for a debt-securities registration). */
  rating_rated_on: string | null;
  source_rcept_no: string | null;
  /** dart_credit_rating_snapshot id the disclosed rating came from; the confirmation POST cites it. */
  credit_rating_snapshot_id: string | null;
  /** Where the disclosed rating was read: the business report or a debt-securities registration. */
  rating_evidence_kind: "business_report" | "debt_securities_filing" | null;
  /** Bureau basis only: the issuer-rating evidence (bureau, cash-flow grade, every row of the rating date). */
  rating_bureau: BureauEvidence | null;
  /** When both evidence sources produced a rating and they differ: the other one (the lower is used). */
  rating_alternative: {
    rating: string;
    rated_on: string;
    stale: boolean;
    source_rcept_no: string;
    evidence_kind: "business_report" | "debt_securities_filing";
  } | null;
  /** Why the disclosed rung produced no rating (null when it did). Never "unrated": a failed parse has its own value. */
  disclosed_status: DisclosedMissStatus | null;
  /** True when a collection could produce (more) evidence: the company has a DART code and no usable rating is cached. */
  collect_hint: boolean;
  /** How the spread was built; null when there is no spread value at all. */
  spread_basis: SpreadBasis | null;
  /** ADR-0208 slice 4: set only for the `kofia_grade` basis - the KOFIA grade yield and the same-date KTB 3y it came from. */
  kofia: KofiaSpreadDetail | null;
  /** Latest date with stored KOFIA data (null when none was collected, e.g. the collection switch is off). */
  kofia_latest_date: string | null;
  /** True only for a value interpolated between the two ECOS anchors (not a published difference). */
  derived: boolean;
  flags: SpreadFlag[];
  series_used: SeriesUsed[];
  anchors: MappedSpread["anchors"] | null;
  /** ADR-0208 slice 3: the interest-coverage (synthetic) evaluation; null when no company context or no registry table. */
  synthetic: SyntheticDetail | null;
  /** Set when a fresh synthetic estimate was used over an older (stale) disclosed or bureau rating that is still on file. */
  rating_superseded: {
    basis: "disclosed" | "bureau";
    rating: string;
    rated_on: string;
    source_rcept_no: string;
  } | null;
  /** Why the rating is what it is (rung that produced it, or why the ladder fell through). */
  reason_code: string | null;
  reason: string | null;
  /** Why the legacy AA- spread was kept instead of a rating-mapped one (null when mapped). */
  spread_reason_code: string | null;
  spread_reason: string | null;
  /** Implied actual borrowing cost vs the market-built Kd (never changes the number); null without company context. */
  crosscheck: KdCrosscheck | null;
  /** Recent corporate-bond issues (coupon and rating at issue) of the last 36 months; informational. */
  issuance_evidence: IssuanceEvidenceRow[];
  issuance_status: IssuanceStatus | null;
  /** Home pages of the registered domestic rating agencies: a human verification aid only (never fetched). */
  agency_links: Array<{ agency: string; home_url: string }>;
  /** Indicative Kd = latest Rf + spread, percent points; null when either is missing. The Ke comparison is the caller's. */
  kd_indicative_pct: number | null;
}

/** ADR-0208 slice 3: the synthetic (interest coverage) evaluation as returned in the credit_spread entry. */
export type SyntheticDetail =
  | {
      available: true;
      /** True when this estimate is the rating in use (rating_source "synthetic"). */
      used: boolean;
      rating: string;
      coverage_x: number;
      interest_source: "interest_expense" | "interest_paid" | "finance_costs";
      interest_is_proxy: boolean;
      fiscal_year: number;
      table_id: string;
      table_as_of: string;
      published_label: string | null;
      band_lower_x: number;
      band_upper_x: number | null;
      operating_income_krw_million: number;
      interest_expense_krw_million: number;
      loss_making: boolean;
      note: string;
    }
  | {
      available: false;
      used: false;
      reason_code: string;
      reason: string;
      /** True when re-syncing the company's DART financials could make the estimate available. */
      resync_hint: boolean;
    };

export interface WaccReference {
  subject: { company_id: string; name_ko: string | null };
  entries: ReferenceEntry[];
  spread_pct: number | null;
  missing: string[];
}

/** Latest observation (max revision per period) of one series, as
 *  {as_of: YYYY-MM, value}. Null when the series has no rows. */
function latestObservation(db: Database, seriesId: string): { asOf: string; value: number } | null {
  const row = db
    .query(
      `SELECT substr(p.start_date, 1, 7) AS ym, o.value
       FROM fact_market_observation o
       JOIN md_period p ON p.id = o.period_id
       WHERE o.series_id = ?
         AND o.revision_no = (SELECT MAX(revision_no) FROM fact_market_observation o2
                              WHERE o2.series_id = o.series_id AND o2.period_id = o.period_id)
       ORDER BY p.start_date DESC LIMIT 1`,
    )
    .get(seriesId) as { ym: string; value: number } | undefined;
  return row ? { asOf: row.ym, value: row.value } : null;
}

/** Observation (max revision) of one series for one YYYY-MM month. */
function observationAt(db: Database, seriesId: string, ym: string): { asOf: string; value: number } | null {
  const row = db
    .query(
      `SELECT o.value
       FROM fact_market_observation o
       JOIN md_period p ON p.id = o.period_id
       WHERE o.series_id = ? AND substr(p.start_date, 1, 7) = ?
         AND o.revision_no = (SELECT MAX(revision_no) FROM fact_market_observation o2
                              WHERE o2.series_id = o.series_id AND o2.period_id = o.period_id)
       LIMIT 1`,
    )
    .get(seriesId, ym) as { value: number } | undefined;
  return row ? { asOf: ym, value: row.value } : null;
}

/** Latest month in which BOTH series have an observation. */
function latestCommonMonth(db: Database, a: string, b: string): string | null {
  const row = db
    .query(
      `SELECT substr(p.start_date, 1, 7) AS ym
       FROM fact_market_observation o JOIN md_period p ON p.id = o.period_id
       WHERE o.series_id = ?
         AND substr(p.start_date, 1, 7) IN (
           SELECT substr(p2.start_date, 1, 7) FROM fact_market_observation o2
           JOIN md_period p2 ON p2.id = o2.period_id WHERE o2.series_id = ?)
       ORDER BY p.start_date DESC LIMIT 1`,
    )
    .get(a, b) as { ym: string } | undefined;
  return row?.ym ?? null;
}

/** Distinct YYYY-MM months in which a series has at least one observation, newest first. */
function monthsOf(db: Database, seriesId: string): string[] {
  const rows = db
    .query(
      `SELECT DISTINCT substr(p.start_date, 1, 7) AS ym
       FROM fact_market_observation o JOIN md_period p ON p.id = o.period_id
       WHERE o.series_id = ? ORDER BY ym DESC`,
    )
    .all(seriesId) as Array<{ ym: string }>;
  return rows.map((r) => r.ym);
}

/**
 * Month the rating-to-spread map works from (ADR-0208): the latest month in which KTB 3y, AA- AND BBB-
 * all exist; else the latest month KTB 3y has at least one anchor (AA- preferred on a tie). Null when
 * KTB 3y has no month in common with any anchor.
 */
function selectCreditMonth(db: Database): string | null {
  const ktb = new Set(monthsOf(db, RF_SERIES_ID));
  const aa = monthsOf(db, CORP_BOND_SERIES_ID).filter((m) => ktb.has(m));
  const bbbSet = new Set(monthsOf(db, CORP_BOND_BBBM_SERIES_ID));
  const bbb = [...bbbSet]
    .filter((m) => ktb.has(m))
    .sort()
    .reverse();
  const all = aa.find((m) => bbbSet.has(m));
  if (all) return all;
  const a = aa[0] ?? null;
  const b = bbb[0] ?? null;
  if (a && b) return a >= b ? a : b;
  return a ?? b;
}

/** The three ECOS observations of one month (KTB 3y required), percent points. */
function readSpreadInputs(db: Database, ym: string): SpreadInputs | null {
  const ktb = observationAt(db, RF_SERIES_ID, ym);
  if (!ktb) return null;
  return {
    asOf: ym,
    ktbPct: ktb.value,
    aaMinusPct: observationAt(db, CORP_BOND_SERIES_ID, ym)?.value ?? null,
    bbbMinusPct: observationAt(db, CORP_BOND_BBBM_SERIES_ID, ym)?.value ?? null,
  };
}

function seriesUsed(inputs: SpreadInputs): SeriesUsed[] {
  const out: SeriesUsed[] = [{ role: "ktb_3y", series_id: RF_SERIES_ID, value_pct: inputs.ktbPct }];
  if (inputs.aaMinusPct !== null)
    out.push({ role: "aa_minus", series_id: CORP_BOND_SERIES_ID, value_pct: inputs.aaMinusPct });
  if (inputs.bbbMinusPct !== null)
    out.push({ role: "bbb_minus", series_id: CORP_BOND_BBBM_SERIES_ID, value_pct: inputs.bbbMinusPct });
  return out;
}

/**
 * ADR-0208 slice 4: the KOFIA grade-yield spread of a rating, from stored observations only (the collection switch
 * gates fetching, not reading). `month` restricts to one YYYY-MM (the confirmation re-derivation); `notBefore` makes
 * KOFIA lose to a newer ECOS month (the suggestion keeps the most current basis). Null when KOFIA has no usable
 * reading for the rating (never collected, grade not published, non-positive spread): the ECOS bases then apply.
 */
function kofiaSpreadFor(
  db: Database,
  registry: CreditRatingRegistry,
  rating: string,
  opts: { month?: string | null; notBefore?: string | null },
): MappedSpread | null {
  const r = readKofiaGradeReading(db, rating, opts.month ?? null);
  if (!r) return null;
  if (opts.notBefore && r.month < opts.notBefore) return null;
  const mapped = mapKofiaGradeSpread(
    registry,
    rating,
    {
      date: r.date,
      month: r.month,
      gradeYieldPct: r.gradeYieldPct,
      ktbPct: r.ktbPct,
      aaMinusPct: r.aaMinusPct,
      bbbMinusPct: r.bbbMinusPct,
      seriesId: r.seriesId,
      ktbSeriesId: r.ktbSeriesId,
      sourceUrl: KOFIA_PAGE_URL,
      sourceLabel: KOFIA_SOURCE_LABEL,
    },
    KOFIA_GRADES,
  );
  return mapped.ok ? mapped : null;
}

function kofiaSeriesUsed(k: KofiaSpreadDetail): SeriesUsed[] {
  return [
    { role: "ktb_3y", series_id: k.ktb_series_id, value_pct: k.ktb_pct },
    { role: "grade_yield", series_id: k.series_id, value_pct: k.grade_yield_pct },
  ];
}

/**
 * Rating of the credit-spread suggestion (ADR-0208 D1). Ladder, best evidence first:
 *   fresh disclosed corporate-bond rating -> fresh credit-bureau issuer rating -> synthetic (interest coverage)
 *   -> a stale disclosed / bureau rating (still better evidence than a placeholder) -> the registry default.
 * A stale disclosed or bureau rating ranks BELOW a synthetic estimate (the ladder is stated in terms of fresh
 * ratings); the superseded rating stays visible in `superseded`. `disclosed` is the cache-only resolution (null = no
 * company context: legacy behaviour); `synthetic` is null when it was not evaluated.
 */
export function decideCreditRating(
  registry: CreditRatingRegistry,
  disclosed: DisclosedRatingResult | null = null,
  synthetic: SyntheticResult | null = null,
): {
  rating: string;
  source: CreditRatingSource;
  reason_code: string;
  reason: string;
  evidence: Extract<DisclosedRatingResult, { ok: true }> | null;
  synthetic: Extract<SyntheticResult, { ok: true }> | null;
  superseded: { basis: "disclosed" | "bureau"; rating: string; rated_on: string; source_rcept_no: string } | null;
  disclosed_status: DisclosedMissStatus | null;
} {
  const fromDisclosed = (d: Extract<DisclosedRatingResult, { ok: true }>) =>
    d.basis === "bureau"
      ? {
          rating: d.rating,
          source: "bureau" as const,
          reason_code: "bureau_issuer_rating",
          reason:
            `Credit-bureau issuer rating ${d.rating} (${d.rated_on}): the latest 기업신용평가 row of DART ` +
            `filing ${d.source_rcept_no} (lowest when several bureaus rated on that date). Lower confidence than a ` +
            `corporate-bond rating - confirm it individually; it is not part of apply-all.`,
          evidence: d,
          synthetic: null,
          superseded: null,
          disclosed_status: null,
        }
      : {
          rating: d.rating,
          source: "disclosed" as const,
          reason_code: "disclosed_rating",
          reason:
            `Disclosed corporate-bond rating ${d.rating} (${d.rated_on}): the lowest of the latest rating per ` +
            `domestic agency, read from DART filing ${d.source_rcept_no}.`,
          evidence: d,
          synthetic: null,
          superseded: null,
          disclosed_status: null,
        };
  if (disclosed?.ok && !disclosed.stale) return fromDisclosed(disclosed);
  if (synthetic?.ok) {
    return {
      rating: synthetic.rating,
      source: "synthetic",
      reason_code: "synthetic_rating",
      reason:
        `Synthetic rating ${synthetic.rating} from interest coverage ${synthetic.coverage_x}x (FY${synthetic.fiscal_year}). ` +
        `An estimate, not a rating issued by an agency${disclosed?.ok ? `; the ${disclosed.basis === "bureau" ? "credit-bureau" : "disclosed"} rating ${disclosed.rating} on file is stale` : ""}. ` +
        "Confirm it before relying on it.",
      evidence: null,
      synthetic,
      superseded: disclosed?.ok
        ? {
            basis: disclosed.basis,
            rating: disclosed.rating,
            rated_on: disclosed.rated_on,
            source_rcept_no: disclosed.source_rcept_no,
          }
        : null,
      disclosed_status: null,
    };
  }
  if (disclosed?.ok) return fromDisclosed(disclosed); // stale, and no synthetic estimate to prefer
  const status = disclosed ? disclosed.status : null;
  const synthPart =
    synthetic && !synthetic.ok ? ` Synthetic rung: ${synthetic.reason}` : " The synthetic rung is not available.";
  return {
    rating: registry.defaultRating,
    source: "default",
    reason_code:
      status === "rating_not_collected" ? "rating_not_collected" : "no_disclosed_rating_and_synthetic_unavailable",
    reason:
      status === "rating_not_collected"
        ? `${registry.defaultReason} (No disclosed rating has been collected for this company yet - run the credit-rating collection.${synthPart})`
        : `${registry.defaultReason} (No disclosed or bureau rating is available.${synthPart})`,
    evidence: null,
    synthetic: null,
    superseded: null,
    disclosed_status: status,
  };
}

export type DerivedCreditSpread =
  | {
      ok: true;
      rating: string;
      rating_source: CreditRatingSource;
      mapped: MappedSpread;
      /** Set when the rating is a disclosed one: the evidence the server re-derived it from. */
      disclosed: Extract<DisclosedRatingResult, { ok: true }> | null;
      /** Set when the rating is the synthetic one: coverage, interest source and period the server re-derived. */
      synthetic: Extract<SyntheticResult, { ok: true }> | null;
    }
  | { ok: false; reason_code: string; reason: string };

/**
 * Re-derive the credit spread at one ECOS month. Used by the confirmation audit (db/lib/wacc.ts) so that rating,
 * source and basis are recorded from stored evidence, never from the client. Pure read.
 * `corpCode` is the subject's DART code: with it the disclosed rating (cached snapshots) is resolved first; without
 * it (null/undefined) only the registry default applies (the slice-1 behaviour). `companyId` (slice 3) adds the
 * synthetic rung: coverage, interest source and period are re-derived from the stored financial facts.
 */
export function deriveCreditSpreadAt(
  db: Database,
  asOf: string,
  loaded?: ReturnType<typeof loadKrCreditRatingRegistry>,
  corpCode?: string | null,
  now: Date = new Date(),
  companyId?: string | null,
): DerivedCreditSpread {
  const reg = loaded ?? loadKrCreditRatingRegistry();
  if (!reg.ok) return { ok: false, reason_code: reg.reason_code, reason: reg.reason };
  const disclosed = corpCode === undefined ? null : resolveDisclosedRating(db, corpCode, reg.registry, now);
  const synthetic = companyId ? deriveSyntheticRating(db, companyId, reg.registry) : null;
  const decision = decideCreditRating(reg.registry, disclosed, synthetic);
  // Slice 4: KOFIA grade yield of the cited month outranks the ECOS bases (the suggestion cites that month).
  const kofiaMapped = kofiaSpreadFor(db, reg.registry, decision.rating, { month: asOf });
  if (kofiaMapped) {
    return {
      ok: true,
      rating: decision.rating,
      rating_source: decision.source,
      mapped: kofiaMapped,
      disclosed: decision.evidence,
      synthetic: decision.synthetic,
    };
  }
  const inputs = readSpreadInputs(db, asOf);
  if (!inputs) {
    return {
      ok: false,
      reason_code: "no_ecos_observations",
      reason: `No ECOS KTB 3y observation exists for ${asOf}.`,
    };
  }
  const mapped = mapRatingToSpread(reg.registry, decision.rating, inputs);
  if (!mapped.ok) return { ok: false, reason_code: mapped.reason_code, reason: mapped.reason };
  return {
    ok: true,
    rating: decision.rating,
    rating_source: decision.source,
    mapped,
    disclosed: decision.evidence,
    synthetic: decision.synthetic,
  };
}

function pctEntry(
  key: string,
  label: string,
  obs: { asOf: string; value: number } | null,
  sourceLabel: string,
): ReferenceEntry {
  return {
    key,
    label,
    value: obs ? obs.value : null,
    as_of: obs ? obs.asOf : null,
    anchor_ref: obs ? `src:${obs ? "ecos" : ""}` : null,
    source_label: obs ? sourceLabel : null,
    reason: obs ? null : "ECOS 시계열 미수집 — fetch --source ecos 먼저 실행",
  };
}

const RATED_CREDIT_LABEL = "Credit-rating spread (rating-mapped corporate bond yield minus KTB 3y)";

const EMPTY_CREDIT_DETAIL: CreditSpreadDetail = {
  rating: null,
  rating_source: null,
  rating_stale: false,
  rating_agencies: [],
  rating_instrument: null,
  rating_rated_on: null,
  source_rcept_no: null,
  credit_rating_snapshot_id: null,
  rating_evidence_kind: null,
  rating_bureau: null,
  rating_alternative: null,
  disclosed_status: null,
  collect_hint: false,
  spread_basis: null,
  kofia: null,
  kofia_latest_date: null,
  derived: false,
  flags: [],
  series_used: [],
  anchors: null,
  synthetic: null,
  rating_superseded: null,
  reason_code: null,
  reason: null,
  spread_reason_code: null,
  spread_reason: null,
  crosscheck: null,
  issuance_evidence: [],
  issuance_status: null,
  agency_links: [],
  kd_indicative_pct: null,
};

function syntheticDetail(r: SyntheticResult, registry: CreditRatingRegistry, used: boolean): SyntheticDetail {
  if (!r.ok) {
    return { available: false, used: false, reason_code: r.reason_code, reason: r.reason, resync_hint: r.resync_hint };
  }
  return {
    available: true,
    used,
    rating: r.rating,
    coverage_x: r.coverage_x,
    interest_source: r.interest_source,
    interest_is_proxy: r.interest_is_proxy,
    fiscal_year: r.fiscal_year,
    table_id: r.table_id,
    table_as_of: registry.synthetic?.table.asOf ?? "",
    published_label: r.band.publishedLabel,
    band_lower_x: r.band.lowerX,
    band_upper_x: r.band.upperX,
    operating_income_krw_million: r.operating_income_krw_million,
    interest_expense_krw_million: r.interest_expense_krw_million,
    loss_making: r.loss_making,
    note: r.note,
  };
}

/**
 * ADR-0208: the credit_spread entry. `legacy` is the AA- entry computed before (kept byte for byte when
 * nothing better can be built); `riskFree` supplies the Rf for the indicative Kd and the ECOS source label.
 */
function buildCreditSpreadEntry(
  db: Database,
  input: {
    legacy: ReferenceEntry;
    riskFree: ReferenceEntry;
    corpCode: string | null;
    companyId: string;
    now: Date;
  },
): ReferenceEntry {
  const { legacy, riskFree } = input;
  const rfPct = riskFree.value;
  // Slice 3 evidence that does not depend on the ECOS month: the cross-check is added once Kd is known.
  let slice3: Partial<CreditSpreadDetail> = {};
  const withCrosscheck = (
    detail: Partial<CreditSpreadDetail>,
    kdPct: number | null,
    registry: CreditRatingRegistry,
  ) => ({
    ...detail,
    ...slice3,
    crosscheck: computeKdCrosscheck(db, input.companyId, registry, kdPct),
  });
  let registryForCheck: CreditRatingRegistry | null = null;
  const keepLegacy = (detail: Partial<CreditSpreadDetail>): ReferenceEntry => {
    const kd = legacy.value !== null && rfPct !== null ? rfPct + legacy.value : null;
    return {
      ...legacy,
      credit: {
        ...EMPTY_CREDIT_DETAIL,
        ...(registryForCheck ? withCrosscheck(detail, kd, registryForCheck) : detail),
        spread_basis: legacy.value !== null ? "aa_minus_legacy" : null,
        kd_indicative_pct: kd,
      },
    };
  };

  const loaded = loadKrCreditRatingRegistry();
  if (!loaded.ok) return keepLegacy({ spread_reason_code: loaded.reason_code, spread_reason: loaded.reason });
  registryForCheck = loaded.registry;

  const disclosed = resolveDisclosedRating(db, input.corpCode, loaded.registry, input.now);
  const syntheticResult = deriveSyntheticRating(db, input.companyId, loaded.registry);
  const decision = decideCreditRating(loaded.registry, disclosed, syntheticResult);
  const ev = decision.evidence;
  const issuance = listIssuanceEvidence(db, input.corpCode, input.now);
  slice3 = {
    synthetic: syntheticDetail(syntheticResult, loaded.registry, decision.source === "synthetic"),
    rating_superseded: decision.superseded,
    issuance_evidence: issuance.rows,
    issuance_status: issuance.status,
  };
  const agencyLinks = loaded.registry.agencies
    .filter((a) => a.homeUrl !== null)
    .map((a) => ({ agency: a.id, home_url: a.homeUrl as string }));
  const ratingPart = {
    rating: decision.rating,
    rating_source: decision.source,
    reason_code: decision.reason_code,
    reason: decision.reason,
    rating_stale: ev?.stale ?? false,
    rating_agencies:
      ev?.agencies.map((a) => ({ agency: a.agency, grade: a.grade, rated_on: a.rated_on, outlook: a.outlook })) ?? [],
    rating_instrument: ev ? ev.instrument : null,
    rating_rated_on: ev?.rated_on ?? null,
    source_rcept_no: ev?.source_rcept_no ?? null,
    credit_rating_snapshot_id: ev?.snapshot_id ?? null,
    rating_evidence_kind: ev?.source_kind ?? null,
    rating_bureau: ev?.bureau ?? null,
    rating_alternative: ev?.alternative
      ? {
          rating: ev.alternative.rating,
          rated_on: ev.alternative.rated_on,
          stale: ev.alternative.stale,
          source_rcept_no: ev.alternative.source_rcept_no,
          evidence_kind: ev.alternative.source_kind,
        }
      : null,
    disclosed_status: decision.disclosed_status,
    collect_hint: !ev && disclosed.ok === false && disclosed.status !== "no_dart_corp_code",
    agency_links: agencyLinks,
    kofia_latest_date: latestKofiaDate(db),
  };
  const loadedRegistry = loaded.registry;
  const month = selectCreditMonth(db);
  const sourceNote = (): string =>
    decision.source === "default"
      ? ` Rating basis: default placeholder (${decision.reason_code}) - confirm the company's rating before relying on it.`
      : decision.source === "synthetic"
        ? ` Rating basis: synthetic estimate ${decision.rating} from interest coverage (not a rating issued by an agency) - confirm before relying on it.`
        : decision.source === "bureau"
          ? ` Rating basis: credit-bureau issuer rating ${decision.rating}${ev?.stale ? " (stale: older than the registry window)" : ""} from DART filing ${ev?.source_rcept_no} (lower confidence than a corporate-bond rating).`
          : ` Rating basis: disclosed ${decision.rating}${ev?.stale ? " (stale: older than the registry window)" : ""} from DART filing ${ev?.source_rcept_no}.`;
  // Slice 4: a stored KOFIA grade yield of the rating's own grade (same-date KTB 3y) outranks the ECOS bases unless the
  // ECOS data is of a newer month. The collection switch gates fetching only; stored observations are always read.
  const kofiaMapped = kofiaSpreadFor(db, loadedRegistry, decision.rating, { notBefore: month });
  if (kofiaMapped?.kofia) {
    const kd = rfPct !== null ? rfPct + kofiaMapped.spreadPct : null;
    return {
      key: "credit_spread",
      label: RATED_CREDIT_LABEL,
      value: kofiaMapped.spreadPct,
      as_of: kofiaMapped.anchors.as_of,
      anchor_ref: `src:${KOFIA_SOURCE_CODE}`,
      source_label: `${KOFIA_SOURCE_LABEL} (${kofiaMapped.kofia.date})`,
      reason: null,
      note: `${kofiaMapped.note}${sourceNote()}`,
      credit: {
        ...EMPTY_CREDIT_DETAIL,
        ...withCrosscheck(ratingPart, kd, loadedRegistry),
        spread_basis: kofiaMapped.basis,
        kofia: kofiaMapped.kofia,
        derived: false,
        flags: kofiaMapped.flags,
        series_used: kofiaSeriesUsed(kofiaMapped.kofia),
        anchors: kofiaMapped.anchors,
        kd_indicative_pct: kd,
      },
    };
  }
  const inputs = month ? readSpreadInputs(db, month) : null;
  if (!inputs) {
    return keepLegacy({
      ...ratingPart,
      spread_reason_code: "no_ecos_observations",
      spread_reason: "No common ECOS month for KTB 3y and a corporate-bond anchor - AA- legacy spread kept.",
    });
  }
  const mapped = mapRatingToSpread(loaded.registry, decision.rating, inputs);
  if (!mapped.ok) {
    return keepLegacy({
      ...ratingPart,
      series_used: seriesUsed(inputs),
      spread_reason_code: mapped.reason_code,
      spread_reason: `${mapped.reason} AA- legacy spread kept.`,
    });
  }
  return {
    key: "credit_spread",
    label: RATED_CREDIT_LABEL,
    value: mapped.spreadPct,
    as_of: mapped.anchors.as_of,
    anchor_ref: "src:ecos",
    // Same citation as the risk-free entry (both are ECOS 721Y001 monthly market rates).
    source_label: riskFree.source_label ?? legacy.source_label,
    reason: null,
    note: `${mapped.note}${sourceNote()}`,
    credit: {
      ...EMPTY_CREDIT_DETAIL,
      ...withCrosscheck(ratingPart, rfPct !== null ? rfPct + mapped.spreadPct : null, loadedRegistry),
      spread_basis: mapped.basis,
      derived: mapped.derived,
      flags: mapped.flags,
      series_used: seriesUsed(inputs),
      anchors: mapped.anchors,
      kd_indicative_pct: rfPct !== null ? rfPct + mapped.spreadPct : null,
    },
  };
}

// ── Overseas verified-statement WACC reference inputs (§6.1, OV-F-07) ───────

export interface OverseasWaccReferenceResult {
  available: boolean;
  observedDe: number | null;
  debt: number | null;
  equity: number | null;
  currency: string | null;
  fiscalYear: number | null;
  sourceCode: string | null;
  sourceDisplayName: string | null;
  filingUrl: string | null;
  filingDate: string | null;
  accountingStandard: string | null;
  reasonCode: FinancialSourceReasonCode | null;
  reason: string | null;
}

/**
 * Overseas D/E input read solely from the verified seam. Only tier-A verified
 * facts qualify for WACC reference inputs; a B/C/unverified fact is never used
 * and no estimate is generated. Missing inputs leave the existing default in
 * place with a reason.
 */
export function readOverseasWaccReference(db: Database, companyId: string): OverseasWaccReferenceResult {
  const base: OverseasWaccReferenceResult = {
    available: false,
    observedDe: null,
    debt: null,
    equity: null,
    currency: null,
    fiscalYear: null,
    sourceCode: null,
    sourceDisplayName: null,
    filingUrl: null,
    filingDate: null,
    accountingStandard: null,
    reasonCode: null,
    reason: null,
  };
  const all = listEligibleStatementFacts(db, { companyId, monetaryOnly: true }).filter(isRatioEligible);
  if (all.length === 0) {
    return { ...base, reason: "no verified overseas statement facts" };
  }
  const gradeA = all.filter((f) => f.reliabilityGrade === "A");
  if (gradeA.length === 0) {
    return {
      ...base,
      currency: all[0]?.currency ?? null,
      reasonCode: "PARTIAL_COVERAGE",
      reason: "only non-A-grade facts present; WACC reference uses tier-A verified facts only",
    };
  }
  const currencies = [...new Set(gradeA.map((f) => f.currency))];
  if (currencies.length > 1) {
    return {
      ...base,
      currency: currencies[0] ?? null,
      reasonCode: "CURRENCY_MISMATCH",
      reason: "facts span multiple currencies; refusing mixed-currency D/E",
    };
  }
  const annualish = (f: StatementFactInput): boolean =>
    (f.periodKind === "instant" && (f.fiscalPeriod === null || f.fiscalPeriod === "FY" || f.fiscalPeriod === "Q4")) ||
    (f.periodKind === "duration" &&
      (f.fiscalPeriod === "FY" || (f.durationDays !== null && f.durationDays >= 350 && f.durationDays <= 380)));
  const byYear = new Map<number, Record<string, StatementFactInput>>();
  for (const f of gradeA) {
    if (!annualish(f)) continue;
    const slot = byYear.get(f.fiscalYear) ?? {};
    const prev = slot[f.accountCode];
    if (!prev || f.periodEnd > prev.periodEnd) slot[f.accountCode] = f;
    byYear.set(f.fiscalYear, slot);
  }
  const years = [...byYear.keys()].sort((a, b) => b - a);
  for (const year of years) {
    const slot = byYear.get(year)!;
    const debtFact = slot["ifrs-full_Liabilities"];
    const equityFact = slot["ifrs-full_Equity"];
    if (!debtFact || !equityFact) continue;
    if (debtFact.currency !== equityFact.currency) {
      return {
        ...base,
        currency: debtFact.currency,
        reasonCode: "CURRENCY_MISMATCH",
        reason: "debt and equity facts have different currencies",
      };
    }
    if (debtFact.accountingStandard !== equityFact.accountingStandard) {
      return {
        ...base,
        currency: debtFact.currency,
        fiscalYear: year,
        reasonCode: "PARTIAL_COVERAGE",
        reason: "debt and equity facts use different accounting standards (not comparable)",
      };
    }
    const debt = debtFact.value * (debtFact.unitScale || 1);
    const equity = equityFact.value * (equityFact.unitScale || 1);
    if (equity === 0) {
      return {
        ...base,
        currency: debtFact.currency,
        fiscalYear: year,
        accountingStandard: debtFact.accountingStandard,
        reasonCode: "PARTIAL_COVERAGE",
        reason: "equity is zero — D/E undefined",
      };
    }
    return {
      available: true,
      observedDe: debt / equity,
      debt,
      equity,
      currency: debtFact.currency,
      fiscalYear: year,
      sourceCode: debtFact.sourceCode,
      sourceDisplayName: debtFact.sourceDisplayName,
      filingUrl: debtFact.filingUrl,
      filingDate: debtFact.filingDate,
      accountingStandard: debtFact.accountingStandard,
      reasonCode: null,
      reason: null,
    };
  }
  return {
    ...base,
    currency: currencies[0] ?? null,
    accountingStandard: gradeA[0]?.accountingStandard ?? null,
    reasonCode: "PARTIAL_COVERAGE",
    reason: "liabilities and equity not available for a common fiscal year",
  };
}

export function computeWaccReference(db: Database, subjectCompanyId: string, now: Date = new Date()): WaccReference {
  const company = db.query("SELECT id, name_ko, dart_corp_code FROM md_company WHERE id = ?").get(subjectCompanyId) as
    | { id: string; name_ko: string | null; dart_corp_code: string | null }
    | undefined;
  if (!company) throw new Error(`subject company '${subjectCompanyId}' not found`);

  const rf = latestObservation(db, RF_SERIES_ID);
  const corp = latestObservation(db, CORP_BOND_SERIES_ID);

  // Subject D/E from fact_financial (latest revision per account, latest year).
  const fin = db
    .query(
      `SELECT a.name_ko AS account, f.value, per.fiscal_year
       FROM fact_financial f
       JOIN md_account a ON a.id = f.account_id
       JOIN md_period per ON per.id = f.period_id
       WHERE f.company_id = ?
         AND f.revision_no = (SELECT MAX(f2.revision_no) FROM fact_financial f2
                              WHERE f2.company_id = f.company_id AND f2.period_id = f.period_id AND f2.account_id = f.account_id)
       ORDER BY per.fiscal_year DESC`,
    )
    .all(subjectCompanyId) as Array<{ account: string; value: number; fiscal_year: number }>;
  let latestYear = fin.length > 0 ? fin[0].fiscal_year : null;
  const pick = (account: string, year: number | null) =>
    fin.find((r) => r.account === account && (year === null || r.fiscal_year === year))?.value ?? null;
  const debt = pick("부채총계", latestYear);
  const equity = pick("자본총계", latestYear);
  let observedDe = debt !== null && equity !== null && equity !== 0 ? debt / equity : null;
  let overseasDe: OverseasWaccReferenceResult | null = null;
  if (observedDe === null) {
    overseasDe = readOverseasWaccReference(db, subjectCompanyId);
    if (overseasDe.available && overseasDe.observedDe !== null) {
      observedDe = overseasDe.observedDe;
      latestYear = overseasDe.fiscalYear;
    }
  }

  // Credit spread: 회사채(AA−) − 국고채 computed from the latest month in which
  // BOTH series have an observation (human-decision default, 2026-10-11).
  const commonMonth = rf && corp ? latestCommonMonth(db, RF_SERIES_ID, CORP_BOND_SERIES_ID) : null;
  const rfC = commonMonth ? observationAt(db, RF_SERIES_ID, commonMonth) : null;
  const corpC = commonMonth ? observationAt(db, CORP_BOND_SERIES_ID, commonMonth) : null;
  const spread = rfC && corpC ? corpC.value - rfC.value : null;
  let spreadReason: string | null = null;
  let spreadNote: string | null = null;
  if (spread === null) {
    spreadReason =
      rf && corp
        ? `Rf와 회사채 공통 월 없음 (Rf 최신 ${rf.asOf}, 회사채 최신 ${corp.asOf}) — 가산금리 미산출`
        : "ECOS 시계열 미수집 — fetch --source ecos 먼저 실행";
  } else {
    spreadNote =
      `${commonMonth} 기준 산출 (Rf·회사채 공통 최신 월${rf && rf.asOf !== commonMonth ? `; Rf 최신 월은 ${rf.asOf}` : ""}). ` +
      "개별 회사등급 미반영 근사값 — 필요 시 직접 입력으로 대체";
  }

  const entries: ReferenceEntry[] = [
    {
      key: "risk_free",
      label: "무위험이자율 (Rf) — 국고채 3년",
      value: rf ? rf.value : null,
      as_of: rf ? rf.asOf : null,
      anchor_ref: rf ? "src:ecos" : null,
      source_label: rf ? "한국은행 ECOS 시장금리(월별)" : null,
      reason: rf ? null : "ECOS 시계열 미수집 — fetch --source ecos 먼저 실행",
    },
    {
      key: "credit_spread",
      label: "신용등급 가산금리 (회사채 AA− − 국고채 3년)",
      value: spread,
      as_of: spread !== null ? commonMonth : null,
      anchor_ref: spread !== null ? "src:ecos" : null,
      source_label: spread !== null ? "한국은행 ECOS 시장금리(월별)" : null,
      reason: spreadReason,
      note: spreadNote,
    },
    {
      key: "observed_de",
      label: `관측 D/E${latestYear ? ` (${latestYear}.12)` : ""}`,
      value: observedDe,
      as_of: latestYear ? `${latestYear}-12-31` : null,
      anchor_ref: observedDe !== null ? (overseasDe?.available ? `src:${overseasDe.sourceCode}` : "src:dart") : null,
      source_label:
        observedDe !== null
          ? overseasDe?.available
            ? `${overseasDe.sourceDisplayName ?? overseasDe.sourceCode} (${overseasDe.currency}, ${overseasDe.accountingStandard})`
            : "DART 연결재무제표"
          : null,
      reason: observedDe === null ? "DART 재무 fact 없음 — 회사 화면에서 동기화" : null,
      note:
        observedDe !== null
          ? overseasDe?.available
            ? `장부가 D/E (해외 공시 ${overseasDe.filingDate ?? ""} ${overseasDe.filingUrl ?? ""}). 시가 D/E 아님 — 베타 재레버링 전 검토 필요`
            : "장부가 D/E (최신 사업연도 재무제표의 부채/자본), 시가 D/E 아님 — 베타 재레버링 전 검토 필요"
          : null,
    },
  ];

  // ADR-0208: rating-aware spread. The legacy AA- entry above is the fail-soft fallback (spread_basis
  // "aa_minus_legacy") whenever the registry, the ECOS months or the anchors cannot produce a figure.
  const legacyCredit = entries[1];
  entries[1] = buildCreditSpreadEntry(db, {
    legacy: legacyCredit,
    riskFree: entries[0],
    corpCode: company.dart_corp_code,
    companyId: company.id,
    now,
  });
  const finalSpread = entries[1].value;

  return {
    subject: { company_id: company.id, name_ko: company.name_ko },
    entries,
    spread_pct: finalSpread,
    missing: entries.filter((e) => e.value === null).map((e) => e.key),
  };
}
