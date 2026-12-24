// @version 1.0.0
/**
 * Financial-source registry — pure jurisdiction/listing-hint → eligible source
 * resolution (design 2026-12-15-overseas-financial-sourcing §2.2, §2.4, OV-F-02/10).
 *
 * Rules:
 *  - `country_iso` is DOMICILE. SEC EDGAR is eligible for any domicile on a US
 *    listing hint or a confirmed CIK (FPI) and never overwrites domicile.
 *  - Ordered precedence: SEC (1) → GB Companies House (2) → JP EDINET (3) →
 *    EU ESEF/BRIS (4) → CA SEDAR+ (5) → AU ASIC (6) → NO_OFFICIAL_SOURCE (7).
 *  - Hint conflicts (e.g. domicile GB + US exchange without a confirmed CIK)
 *    list the eligible candidates but do NOT auto-select — human confirmation.
 *  - No hints → null + JURISDICTION_MISSING (never guess).
 */
import {
  SOURCE_MANIFEST,
  type SourceRegistryRecord,
  type SourceTierState,
  validateSourceRegistryRecord,
} from "./financial-source-manifest.ts";
import type { FinancialSourceReasonCode } from "./financial-source-reason-codes.ts";

export interface CompanyJurisdictionHints {
  country_iso?: string | null;
  ticker?: string | null;
  exchange?: string | null;
  listing_jurisdictions?: string[] | null;
  /** Optional confirmed identifier hint (e.g. an already-resolved SEC CIK). */
  cik?: string | null;
}

/** Shape stored in company_financial_source_link.resolution_request_json. */
export interface ResolutionRequestPayload extends CompanyJurisdictionHints {
  source_code?: string;
}

export interface NormalizedJurisdictionHints {
  countryIso: string | null;
  ticker: string | null;
  exchange: string | null;
  listingJurisdictions: string[];
  cik: string | null;
}

export interface EligibleSource {
  sourceCode: string;
  priority: number;
  tier: SourceRegistryRecord["tier"];
  tierState: SourceTierState;
  adapterType: SourceRegistryRecord["adapterType"];
  rateLimitPerSecond: number;
  rateLimitBurst: number;
  uaConfigKey: string;
  baseUrl: string;
  allowedHosts: string[];
  attributionText: string;
  reason?: string;
}

export interface RegistryResolution {
  hints: NormalizedJurisdictionHints;
  status: "ok" | "needs_input" | "no_source" | "ambiguous";
  /** All eligible sources in deterministic precedence order. */
  eligible: EligibleSource[];
  /** Highest-precedence enabled source when no human confirmation is required. */
  primary: EligibleSource | null;
  reasonCode?: FinancialSourceReasonCode;
  requiresHumanConfirmation: boolean;
  ambiguity?: { reasonCode: "IDENTIFIER_AMBIGUOUS"; detail: string; candidateSources: string[] };
  conflicts: string[];
}

/** Common US listing venue codes (md_company.exchange values). */
const US_EXCHANGES = new Set([
  "NYSE",
  "NASDAQ",
  "NASDAQGS",
  "NASDAQGM",
  "NASDAQCM",
  "NYSEAMERICAN",
  "AMEX",
  "NYSEARCA",
  "CBOE",
  "BATS",
  "OTC",
  "OTCQX",
  "OTCQB",
  "OTCBB",
  "OTCMKTS",
]);

const ISO2 = /^[A-Z]{2}$/;

function normalizeIso2(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim().toUpperCase();
  return ISO2.test(v) ? v : null;
}

export function normalizeJurisdictionHints(
  input: CompanyJurisdictionHints | ResolutionRequestPayload,
): NormalizedJurisdictionHints {
  const listing = Array.isArray(input.listing_jurisdictions)
    ? input.listing_jurisdictions.map((c) => normalizeIso2(c)).filter((c): c is string => c !== null)
    : [];
  const countryIso = normalizeIso2(input.country_iso);
  const exchange =
    typeof input.exchange === "string" && input.exchange.trim() ? input.exchange.trim().toUpperCase() : null;
  const ticker = typeof input.ticker === "string" && input.ticker.trim() ? input.ticker.trim().toUpperCase() : null;
  const cikRaw = typeof input.cik === "string" ? input.cik.replace(/\D/g, "") : "";
  const cik = cikRaw ? cikRaw.padStart(10, "0") : null;
  return {
    countryIso,
    ticker,
    exchange,
    listingJurisdictions: listing,
    cik,
  };
}

export function isUsListingHint(hints: NormalizedJurisdictionHints): boolean {
  if (hints.cik) return true;
  if (hints.countryIso === "US") return true;
  if (hints.listingJurisdictions.includes("US")) return true;
  if (hints.exchange && US_EXCHANGES.has(hints.exchange)) return true;
  return false;
}

export function hasAnyHint(hints: NormalizedJurisdictionHints): boolean {
  return Boolean(
    hints.countryIso || hints.ticker || hints.exchange || hints.listingJurisdictions.length > 0 || hints.cik,
  );
}

const SOURCE_BY_CODE = new Map(SOURCE_MANIFEST.map((r) => [r.code, r]));

export function listRegistryRecords(): readonly SourceRegistryRecord[] {
  return SOURCE_MANIFEST;
}

export function getRegistryRecord(sourceCode: string): SourceRegistryRecord | null {
  return SOURCE_BY_CODE.get(sourceCode.trim().toLowerCase()) ?? null;
}

export function isSourceEnabled(sourceCode: string): boolean {
  const rec = getRegistryRecord(sourceCode);
  return rec?.tierState === "enabled";
}

export function validateRegistryManifest(): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const rec of SOURCE_MANIFEST) {
    for (const p of validateSourceRegistryRecord(rec)) problems.push(`${rec.code}: ${p}`);
    if (seen.has(rec.code)) problems.push(`${rec.code}: duplicate code`);
    seen.add(rec.code);
    if (rec.adapterType === "structured_api" && rec.allowedHosts.length === 0)
      problems.push(`${rec.code}: structured_api requires allowed_hosts`);
  }
  return problems;
}

function toEligible(rec: SourceRegistryRecord, priority: number, reason?: string): EligibleSource {
  return {
    sourceCode: rec.code,
    priority,
    tier: rec.tier,
    tierState: rec.tierState,
    adapterType: rec.adapterType,
    rateLimitPerSecond: rec.rateLimitPerSecond,
    rateLimitBurst: rec.rateLimitBurst,
    uaConfigKey: rec.uaConfigKey,
    baseUrl: rec.baseUrl,
    allowedHosts: [...rec.allowedHosts],
    attributionText: rec.attributionText,
    ...(reason ? { reason } : {}),
  };
}

function candidateSources(
  hints: NormalizedJurisdictionHints,
): Array<{ rec: SourceRegistryRecord; priority: number; reason?: string }> {
  const out: Array<{ rec: SourceRegistryRecord; priority: number; reason?: string }> = [];
  const add = (code: string, priority: number, reason?: string) => {
    const rec = getRegistryRecord(code);
    if (!rec) return;
    if (out.some((c) => c.rec.code === code)) return;
    out.push({ rec, priority, reason });
  };

  const usHint = isUsListingHint(hints);
  if (usHint) {
    const why = hints.cik ? "sec_cik_confirmed" : hints.countryIso === "US" ? "domicile_us" : "us_listing_hint_fpi";
    add("sec_edgar", 1, why);
  }

  if (hints.countryIso) {
    if (hints.countryIso === "GB") add("companies_house", 2, "domicile_gb");
    else if (hints.countryIso === "JP") add("edinet", 3, "domicile_jp");
    else if (hints.countryIso === "CA") add("sedar_plus", 5, "domicile_ca");
    else if (hints.countryIso === "AU") add("asic", 6, "domicile_au");
    else {
      const esef = getRegistryRecord("esef_bris");
      if (esef?.jurisdictions.includes(hints.countryIso)) add("esef_bris", 4, "domicile_eu");
    }
  }
  out.sort((a, b) => a.priority - b.priority);
  return out;
}

/**
 * Deterministic jurisdiction/listing hint → eligible source list.
 * Returns `status: "ambiguous"` when a cross-jurisdiction hint conflict exists
 * (e.g. GB domicile + US exchange without a confirmed CIK) so the caller waits
 * for a human pick instead of selecting automatically.
 */
export function resolveEligibleSources(input: CompanyJurisdictionHints | ResolutionRequestPayload): RegistryResolution {
  const hints = normalizeJurisdictionHints(input);
  if (!hasAnyHint(hints)) {
    return {
      hints,
      status: "needs_input",
      eligible: [],
      primary: null,
      reasonCode: "JURISDICTION_MISSING",
      requiresHumanConfirmation: false,
      conflicts: [],
    };
  }

  const candidates = candidateSources(hints);
  if (candidates.length === 0) {
    return {
      hints,
      status: "no_source",
      eligible: [],
      primary: null,
      reasonCode: "NO_OFFICIAL_SOURCE",
      requiresHumanConfirmation: false,
      conflicts: [],
    };
  }

  const eligible = candidates.map((c) => toEligible(c.rec, c.priority, c.reason));
  const enabled = eligible.filter((e) => e.tierState === "enabled");

  // Cross-jurisdiction conflict: non-US domicile maps to another official source
  // while a US listing hint exists — no confirmed CIK to disambiguate.
  const nonUsCandidate = candidates.some((c) => c.rec.code !== "sec_edgar");
  const usCandidate = candidates.some((c) => c.rec.code === "sec_edgar");
  const conflict = nonUsCandidate && usCandidate && !hints.cik;
  const conflicts = conflict ? ["JURISDICTION_HINT_CONFLICT"] : [];

  if (conflict) {
    return {
      hints,
      status: "ambiguous",
      eligible,
      primary: null,
      reasonCode: "IDENTIFIER_AMBIGUOUS",
      requiresHumanConfirmation: true,
      ambiguity: {
        reasonCode: "IDENTIFIER_AMBIGUOUS",
        detail: "JURISDICTION_HINT_CONFLICT",
        candidateSources: eligible.map((e) => e.sourceCode),
      },
      conflicts,
    };
  }

  if (enabled.length === 0) {
    return {
      hints,
      status: "no_source",
      eligible,
      primary: null,
      reasonCode: "NO_OFFICIAL_SOURCE",
      requiresHumanConfirmation: false,
      conflicts,
    };
  }

  return {
    hints,
    status: "ok",
    eligible,
    primary: enabled[0],
    requiresHumanConfirmation: false,
    conflicts,
  };
}

/** Fetch gate for one named source (§10.1 SOURCE_DISABLED). */
export function checkSourceFetchable(
  sourceCode: string,
):
  | { allowed: true; record: SourceRegistryRecord }
  | { allowed: false; reasonCode: FinancialSourceReasonCode; record: SourceRegistryRecord | null } {
  const record = getRegistryRecord(sourceCode);
  if (!record) return { allowed: false, reasonCode: "NO_OFFICIAL_SOURCE", record: null };
  if (record.tierState !== "enabled") {
    return { allowed: false, reasonCode: "SOURCE_DISABLED", record };
  }
  if (record.adapterType !== "structured_api" && record.adapterType !== "index_api") {
    return { allowed: false, reasonCode: "SOURCE_DISABLED", record };
  }
  return { allowed: true, record };
}

/** Registry presentation row for GET /api/financial-source-registry (internal approval ref masked). */
export function publicRegistryRecord(rec: SourceRegistryRecord) {
  return {
    sourceCode: rec.code,
    displayName: rec.displayName,
    tier: rec.tier,
    jurisdictions: [...rec.jurisdictions],
    regulatorJurisdiction: rec.regulatorJurisdiction,
    acceptsAnyDomicile: rec.acceptsAnyDomicile,
    identifierKinds: [...rec.identifierKinds],
    tierState: rec.tierState,
    adapterType: rec.adapterType,
    baseUrl: rec.baseUrl,
    tosUrl: rec.tosUrl,
    licenseSpdx: rec.licenseSpdx,
    licenseTextRef: rec.licenseTextRef,
    attributionText: rec.attributionText,
    robotsPolicy: rec.robotsPolicy,
    cacheTtlIndexSeconds: rec.cacheTtlIndexSeconds,
    cacheTtlFilingSeconds: rec.cacheTtlFilingSeconds,
    rateLimitPerSecond: rec.rateLimitPerSecond,
    rateLimitBurst: rec.rateLimitBurst,
    contactRequired: rec.contactRequired,
    approved: Boolean(rec.approvedAt && rec.approvalEvidenceRef),
  };
}

/** Tier eligibility helper (§2.1, OV-F-19): only A/B may be financial evidence; C only unverified. */
export function tierAllowsVerifiedFact(tier: string): boolean {
  return tier === "A" || tier === "B";
}

export function tierAllowsRatioInput(tier: string): boolean {
  return tier === "A" || tier === "B";
}
