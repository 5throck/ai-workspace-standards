// @version 1.0.0
/**
 * Shared server helpers for the overseas financial-sourcing API (design
 * 2026-12-15-overseas-financial-sourcing §9.1, §10.2, §12).
 *
 * - Idempotency-Key: 24h response replay keyed by (actor, route, key) with
 *   same-key/different-body -> 409 IDEMPOTENCY_CONFLICT. Uses the existing
 *   request_idempotency table (migration 0203) with an overseas operation
 *   namespace; stores the response envelope JSON in resource_id.
 * - Company jurisdiction hints read/validation (ISO alpha-2 + md_country).
 * - ProvenanceFact projection from StatementFactInput + missing reasons.
 */
import type { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { canonicalJson, IDEMPOTENCY_TTL_MS } from "../../../db/lib/request-idempotency.ts";
import { isKnownCountryIso2 } from "./country-taxonomy.ts";
import { catalogText } from "./localization/prose.ts";
import type { StatementFactInput } from "./financial-statement-facts.ts";
import {
  FINANCIAL_SOURCE_REASON_CODE_COUNT,
  isFinancialSourceReasonCode,
  type FinancialSourceReasonCode,
} from "./financial-source-reason-codes.ts";
import {
  createDbCacheStore,
  lookupSourceByCode,
  recordFetchAttempt,
  updateCompanySourceFetchState,
} from "../../../db/repositories/overseas-financial.repository.ts";
import { SecEdgarClient, SecEdgarError, resolveSecUserAgent } from "./sec-edgar-client.ts";
import { runOverseasFinancialFetchPipeline, type OverseasFetchPipelineResult } from "./overseas-financial-pipeline.ts";

export interface CompanyHints {
  country_iso: string | null;
  ticker: string | null;
  exchange: string | null;
  listing_jurisdictions: string[] | null;
}

export interface CompanyHintsRow {
  id: string;
  name_ko: string;
  name_en: string | null;
  country_iso: string | null;
  ticker: string | null;
  exchange: string | null;
  listing_jurisdictions_json: string | null;
}

export function getCompanyHintsRow(db: Database, companyId: string): CompanyHintsRow | null {
  const row = db
    .query(
      "SELECT id, name_ko, name_en, country_iso, ticker, exchange, listing_jurisdictions_json FROM md_company WHERE id = ?",
    )
    .get(companyId) as CompanyHintsRow | undefined;
  return row ?? null;
}

export function parseListingJurisdictions(raw: string | null): string[] | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    if (!Array.isArray(v)) return null;
    return v.filter((x): x is string => typeof x === "string");
  } catch {
    return null;
  }
}

export function hintsFromRow(row: CompanyHintsRow): CompanyHints {
  return {
    country_iso: row.country_iso,
    ticker: row.ticker,
    exchange: row.exchange,
    listing_jurisdictions: parseListingJurisdictions(row.listing_jurisdictions_json),
  };
}

export function hintsToRegistryInput(hints: CompanyHints): {
  country_iso: string | null;
  ticker: string | null;
  exchange: string | null;
  listing_jurisdictions: string[] | null;
} {
  return {
    country_iso: hints.country_iso,
    ticker: hints.ticker,
    exchange: hints.exchange,
    listing_jurisdictions: hints.listing_jurisdictions,
  };
}

export function validateIsoCountry(db: Database, value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (!/^[A-Z]{2}$/.test(value)) return null;
  if (!isKnownCountryIso2(value)) return null;
  const exists = db.query("SELECT 1 AS x FROM md_country WHERE iso_code = ?").get(value);
  if (!exists) return null;
  return value;
}

export class CompanyPatchValidationError extends Error {
  code = "INVALID_ISO_CODE";
  constructor(message: string) {
    super(message);
    this.name = "CompanyPatchValidationError";
  }
}

export interface CompanyPatchInput {
  country_iso?: string | null;
  ticker?: string | null;
  exchange?: string | null;
  listing_jurisdictions?: string[] | null;
}

export function normalizeCompanyPatch(db: Database, body: Record<string, unknown>): CompanyPatchInput {
  const out: CompanyPatchInput = {};
  if ("country_iso" in body) {
    if (body.country_iso === null || body.country_iso === "") out.country_iso = null;
    else {
      const iso = validateIsoCountry(db, body.country_iso);
      if (!iso)
        throw new CompanyPatchValidationError(
          "country_iso must be an officially assigned ISO 3166-1 alpha-2 code present in md_country",
        );
      out.country_iso = iso;
    }
  }
  if ("ticker" in body) {
    if (body.ticker === null || body.ticker === "") out.ticker = null;
    else if (typeof body.ticker === "string") out.ticker = body.ticker.trim().toUpperCase() || null;
    else throw new CompanyPatchValidationError("ticker must be a string or null");
  }
  if ("exchange" in body) {
    if (body.exchange === null || body.exchange === "") out.exchange = null;
    else if (typeof body.exchange === "string") out.exchange = body.exchange.trim().toUpperCase() || null;
    else throw new CompanyPatchValidationError("exchange must be a string or null");
  }
  if ("listing_jurisdictions" in body) {
    if (body.listing_jurisdictions === null) out.listing_jurisdictions = null;
    else if (Array.isArray(body.listing_jurisdictions)) {
      const unique: string[] = [];
      for (const raw of body.listing_jurisdictions) {
        const iso = validateIsoCountry(db, raw);
        if (!iso) {
          throw new CompanyPatchValidationError(
            "listing_jurisdictions entries must be officially assigned ISO 3166-1 alpha-2 codes present in md_country",
          );
        }
        if (!unique.includes(iso)) unique.push(iso);
      }
      out.listing_jurisdictions = unique;
    } else {
      throw new CompanyPatchValidationError("listing_jurisdictions must be an array of ISO alpha-2 codes or null");
    }
  }
  return out;
}

// ── Idempotency-Key (24h response replay) ───────────────────────────────────

export interface StoredIdempotentResponse {
  status: number;
  body: unknown;
}

export function readOverseasIdempotencyKey(request: Request): string | null {
  const raw = request.headers.get("idempotency-key");
  if (raw === null) return null;
  const key = raw.trim();
  if (!key || key.length > 200) return null;
  return key;
}

export function overseasRequestHash(route: string, companyId: string, body: unknown): string {
  return createHash("sha256")
    .update(canonicalJson({ route, company_id: companyId, body: body ?? null }))
    .digest("hex");
}

export type IdempotencyLookupResult =
  | { kind: "none" }
  | { kind: "replay"; response: StoredIdempotentResponse }
  | { kind: "conflict" };

export function lookupOverseasIdempotency(
  db: Database,
  opts: { actor: string; route: string; companyId: string; key: string; requestHash: string; now: string },
): IdempotencyLookupResult {
  purgeOverseasIdempotency(db, opts.now);
  const row = db
    .query(
      "SELECT request_hash, resource_id FROM request_idempotency WHERE actor_user_id = ? AND operation = ? AND idem_key = ?",
    )
    .get(opts.actor, opts.route, opts.key) as { request_hash: string; resource_id: string } | null;
  if (!row) return { kind: "none" };
  if (row.request_hash !== opts.requestHash) return { kind: "conflict" };
  try {
    const parsed = JSON.parse(row.resource_id) as StoredIdempotentResponse;
    if (typeof parsed.status === "number" && "body" in parsed) return { kind: "replay", response: parsed };
  } catch {
    /* fall through to conflict */
  }
  return { kind: "conflict" };
}

export function purgeOverseasIdempotency(db: Database, now: string): void {
  try {
    db.run("DELETE FROM request_idempotency WHERE expires_at < ? AND operation LIKE 'overseas_financial.%'", [now]);
  } catch {
    /* table absent on an unmigrated DB */
  }
}

export function storeOverseasIdempotency(
  db: Database,
  opts: {
    actor: string;
    route: string;
    companyId: string;
    key: string;
    requestHash: string;
    response: StoredIdempotentResponse;
    now: string;
  },
): void {
  const expiresAt = new Date(Date.parse(opts.now) + IDEMPOTENCY_TTL_MS).toISOString();
  try {
    db.run(
      `INSERT OR REPLACE INTO request_idempotency
         (actor_user_id, operation, idem_key, project_id, request_hash, resource_id, created_at, expires_at)
       VALUES (?,?,?,?,?,?,?,?)`,
      [
        opts.actor,
        opts.route,
        opts.key,
        opts.companyId,
        opts.requestHash,
        JSON.stringify(opts.response),
        opts.now,
        expiresAt,
      ],
    );
  } catch {
    /* idempotency is a dedupe convenience, never a write blocker */
  }
}

// ── ProvenanceFact (§9.1) + missing reasons ─────────────────────────────────

export interface ProvenanceFact {
  accountCode: string;
  conceptTag: string;
  value: number;
  unitCode: string;
  unitScale: number;
  unitKind: string;
  currency: string;
  accountingStandard: string;
  factOrigin: "stated" | "derived";
  derivation: unknown | null;
  derivationNote: string | null;
  periodStart: string;
  periodEnd: string;
  periodKind: string;
  fiscalYear: number;
  fiscalPeriod: string | null;
  source: {
    code: string;
    displayName: string | null;
    tier: "A" | "B" | "C" | null;
    attribution: string | null;
  };
  filing: {
    id: string;
    kind: string;
    url: string;
    date: string;
    acceptedAt: string | null;
  };
  reliabilityGrade: "A" | "B" | "C";
  verificationState: string;
  isActive: boolean;
  stale: boolean;
  isAmendment?: boolean;
  supersededBy?: string | null;
}

export function toProvenanceFact(f: StatementFactInput): ProvenanceFact {
  return {
    accountCode: f.accountCode,
    conceptTag: f.conceptTag,
    value: f.value,
    unitCode: f.unitCode,
    unitScale: f.unitScale,
    unitKind: f.unitKind,
    currency: f.currency,
    accountingStandard: f.accountingStandard,
    factOrigin: f.factOrigin,
    derivation: f.derivation,
    derivationNote: f.derivationNote,
    periodStart: f.periodStart,
    periodEnd: f.periodEnd,
    periodKind: f.periodKind,
    fiscalYear: f.fiscalYear,
    fiscalPeriod: f.fiscalPeriod,
    source: {
      code: f.sourceCode,
      displayName: f.sourceDisplayName,
      tier: f.sourceTier,
      attribution: f.sourceAttribution,
    },
    filing: {
      id: f.filingId,
      kind: f.filingKind,
      url: f.filingUrl,
      date: f.filingDate,
      acceptedAt: f.acceptedAt,
    },
    reliabilityGrade: f.reliabilityGrade,
    verificationState: f.verificationState,
    isActive: f.isActive,
    stale: f.stale,
    isAmendment: f.isAmendment,
    supersededBy: f.supersededBy,
  };
}

export const CORE_STATEMENT_ACCOUNTS = [
  "ifrs-full_Revenue",
  "ifrs-full_ProfitLossFromOperatingActivities",
  "ifrs-full_ProfitLoss",
  "ifrs-full_Equity",
  "ifrs-full_Liabilities",
] as const;

export interface MissingStatementAccount {
  account_code: string;
  reason_code: FinancialSourceReasonCode | null;
  message?: string;
}

export function computeMissingStatementAccounts(
  presentAccountCodes: Iterable<string>,
  linkFailureCode: string | null | undefined,
  opts: { hasAnyFacts: boolean; accountCodeFilter?: string | null },
): MissingStatementAccount[] {
  const present = new Set(presentAccountCodes);
  const targets = opts.accountCodeFilter ? [opts.accountCodeFilter] : [...CORE_STATEMENT_ACCOUNTS];
  const fallbackCode: FinancialSourceReasonCode | null = isFinancialSourceReasonCode(linkFailureCode)
    ? linkFailureCode
    : opts.hasAnyFacts
      ? "PARTIAL_COVERAGE"
      : null;
  return targets
    .filter((code) => !present.has(code))
    .map((account_code) => ({
      account_code,
      reason_code: fallbackCode,
      ...(fallbackCode ? {} : { message: catalogText("ko", "errors.codes.financial_disclosure_missing") }),
    }));
}

export function currencyConsistency(facts: Array<{ currency: string }>): {
  consistent: boolean;
  currencies: string[];
  reason_code: FinancialSourceReasonCode | null;
} {
  const currencies = [...new Set(facts.map((f) => f.currency))];
  if (currencies.length > 1) {
    return { consistent: false, currencies, reason_code: "CURRENCY_MISMATCH" };
  }
  return { consistent: true, currencies, reason_code: null };
}

export function sourceIdForCode(db: Database, sourceCode: string | null | undefined): string | null {
  if (!sourceCode) return null;
  return lookupSourceByCode(db, sourceCode.trim().toLowerCase())?.id ?? null;
}

export function idempotencyReplayResponse(stored: StoredIdempotentResponse): Response {
  return new Response(JSON.stringify(stored.body), {
    status: stored.status,
    headers: { "content-type": "application/json" },
  });
}

export async function persistIdempotentResponse(
  db: Database,
  opts: { actor: string; route: string; companyId: string; key: string | null; requestHash: string; now: string },
  response: Response,
): Promise<Response> {
  if (!opts.key) return response;
  if (response.status < 200 || response.status >= 300) return response;
  try {
    const text = await response.clone().text();
    const body = JSON.parse(text) as unknown;
    storeOverseasIdempotency(db, {
      actor: opts.actor,
      route: opts.route,
      companyId: opts.companyId,
      key: opts.key,
      requestHash: opts.requestHash,
      response: { status: response.status, body },
      now: opts.now,
    });
  } catch {
    /* never block the response on dedupe persistence */
  }
  return response;
}

// ── Fetch execution with an in-process test seam ───────────────────────────

export interface OverseasFetchRunnerInput {
  db: Database;
  companyId: string;
  cik: string;
  sourceCode: string;
  actor: string;
  now: string;
}

export type OverseasFetchRunner = (input: OverseasFetchRunnerInput) => Promise<OverseasFetchPipelineResult>;

let overseasFetchRunnerOverride: OverseasFetchRunner | null = null;

/** Test seam: inject a deterministic fetch runner (offline tests — no network). Pass null to restore. */
export function setOverseasFetchRunnerForTests(runner: OverseasFetchRunner | null): void {
  overseasFetchRunnerOverride = runner;
}

export async function executeOverseasFetch(input: OverseasFetchRunnerInput): Promise<OverseasFetchPipelineResult> {
  if (overseasFetchRunnerOverride) return overseasFetchRunnerOverride(input);
  const sourceCode = input.sourceCode.trim().toLowerCase();
  const source = lookupSourceByCode(input.db, sourceCode);
  const failedResult = (attemptId: string | null, detail: string): OverseasFetchPipelineResult => ({
    status: "failed",
    attemptId,
    outcomeCode: "FETCH_FAILED",
    outcomeDetail: detail,
    factCount: 0,
    derivedCount: 0,
    skippedCount: 0,
    unmappedCount: 0,
    reasonCounts: { FETCH_FAILED: 1 },
    requestCost: 0,
    latestFilingDate: null,
    extraction: null,
  });
  if (!source) return failedResult(null, `md_source row missing for ${sourceCode}`);
  try {
    const ua = resolveSecUserAgent(process.env);
    if (!ua.ok || !ua.userAgent) {
      const detail = `UA config missing/invalid (${ua.configKey})`;
      const attemptId = recordFetchAttempt(input.db, {
        companyId: input.companyId,
        sourceId: source.id,
        resourceType: "companyfacts",
        resourceKey: input.cik,
        outcomeCode: "FETCH_FAILED",
        outcomeDetail: detail,
        requestCost: 0,
        actor: input.actor,
        attemptedAt: input.now,
        createdAt: input.now,
      });
      updateCompanySourceFetchState(input.db, {
        companyId: input.companyId,
        sourceId: source.id,
        lastFetchAt: input.now,
        lastFailureCode: "FETCH_FAILED",
        lastFailureDetail: detail,
        now: input.now,
      });
      return failedResult(attemptId, detail);
    }
    const client = new SecEdgarClient({
      userAgent: ua.userAgent,
      cache: createDbCacheStore(input.db),
      env: process.env,
    });
    return await runOverseasFinancialFetchPipeline({
      db: input.db,
      client,
      companyId: input.companyId,
      cik: input.cik,
      sourceCode,
      actor: input.actor,
      now: input.now,
    });
  } catch (err) {
    const reason:
      | "FETCH_FAILED"
      | "FETCH_RATE_LIMITED"
      | "REQUEST_BUDGET_EXHAUSTED"
      | "SOURCE_DISABLED"
      | "NO_OFFICIAL_SOURCE" =
      err instanceof SecEdgarError
        ? (err.reasonCode as
            | "FETCH_FAILED"
            | "FETCH_RATE_LIMITED"
            | "REQUEST_BUDGET_EXHAUSTED"
            | "SOURCE_DISABLED"
            | "NO_OFFICIAL_SOURCE")
        : "FETCH_FAILED";
    const detail =
      err instanceof SecEdgarError ? err.detail : err instanceof Error ? err.message.slice(0, 200) : "fetch error";
    const attemptId = recordFetchAttempt(input.db, {
      companyId: input.companyId,
      sourceId: source.id,
      resourceType: "companyfacts",
      resourceKey: input.cik,
      outcomeCode: reason,
      outcomeDetail: detail,
      requestCost: 0,
      actor: input.actor,
      attemptedAt: input.now,
      createdAt: input.now,
    });
    updateCompanySourceFetchState(input.db, {
      companyId: input.companyId,
      sourceId: source.id,
      lastFetchAt: input.now,
      lastFailureCode: reason,
      lastFailureDetail: detail,
      now: input.now,
    });
    return {
      status: "failed",
      attemptId,
      outcomeCode: reason,
      outcomeDetail: detail,
      factCount: 0,
      derivedCount: 0,
      skippedCount: 0,
      unmappedCount: 0,
      reasonCounts: { [reason]: 1 },
      requestCost: 0,
      latestFilingDate: null,
      extraction: null,
    };
  }
}

export { FINANCIAL_SOURCE_REASON_CODE_COUNT };
