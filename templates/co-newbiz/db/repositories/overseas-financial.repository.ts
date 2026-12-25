// @version 1.0.0
/**
 * Overseas financial-sourcing repository (design 2026-12-15-overseas-financial-sourcing
 * §5.2, §12). Owns writes for md_period, fact_financial_statement, staging_unmapped,
 * resolution/fetch attempts, company_financial_source_link and financial_source_cache.
 * Reads for consumers go through app/web-next/lib/financial-statement-facts.ts (the seam).
 */
import type { Database } from "bun:sqlite";
import { ulid } from "../lib/ulid.ts";
import {
  buildCanonicalPeriod,
  toMdPeriodRow,
  type CanonicalPeriod,
} from "../../app/web-next/lib/financial-statement-periods.ts";
import {
  validateDerivedFact,
  type ExtractedFact,
  type ExtractionResult,
  type SkippedFact,
  type UnmappedConceptRecord,
} from "../../app/web-next/lib/overseas-financial-extract.ts";
import type {
  FinancialSourceCacheRow,
  FinancialSourceCacheStore,
  SecCacheResourceType,
} from "../../app/web-next/lib/sec-edgar-client.ts";

// ── Master data lookups ─────────────────────────────────────────────────────

export function lookupSourceByCode(
  db: Database,
  code: string,
): { id: string; code: string; reliability_grade: "A" | "B" | "C" } | null {
  const row = db.query("SELECT id, code, reliability_grade FROM md_source WHERE code = ?").get(code) as
    | { id: string; code: string; reliability_grade: "A" | "B" | "C" }
    | undefined;
  return row ?? null;
}

export function lookupAccountIdByIfrsCode(db: Database, ifrsCode: string): string | null {
  const row = db.query("SELECT id FROM md_account WHERE ifrs_code = ?").get(ifrsCode) as { id: string } | undefined;
  return row?.id ?? null;
}

function unitExists(db: Database, unitCode: string): boolean {
  return Boolean(db.query("SELECT 1 AS x FROM md_unit WHERE code = ?").get(unitCode));
}

function currencyExists(db: Database, currency: string): boolean {
  return Boolean(db.query("SELECT 1 AS x FROM md_currency WHERE iso_code = ?").get(currency));
}

export function ensureMdPeriod(db: Database, period: CanonicalPeriod, now: string = new Date().toISOString()): string {
  const existing = db
    .query("SELECT id FROM md_period WHERE period_type = ? AND start_date = ? AND end_date = ?")
    .get(period.periodType, period.startDate, period.endDate) as { id: string } | undefined;
  if (existing) return existing.id;
  const row = toMdPeriodRow(period);
  db.run(
    "INSERT OR IGNORE INTO md_period (id, period_type, start_date, end_date, fiscal_year, created_at) VALUES (?,?,?,?,?,?)",
    [row.id, row.period_type, row.start_date, row.end_date, row.fiscal_year, now],
  );
  return row.id;
}

export function recordStagingUnmapped(
  db: Database,
  rawValue: string,
  attemptedMasterTable: string,
  now: string = new Date().toISOString(),
): string {
  const existing = db
    .query("SELECT id FROM staging_unmapped WHERE raw_value = ? AND attempted_master_table = ?")
    .get(rawValue, attemptedMasterTable) as { id: string } | undefined;
  if (existing) return existing.id;
  const id = ulid();
  db.run("INSERT INTO staging_unmapped (id, raw_value, attempted_master_table, first_seen_at) VALUES (?,?,?,?)", [
    id,
    rawValue,
    attemptedMasterTable,
    now,
  ]);
  return id;
}

// ── fact_financial_statement store ──────────────────────────────────────────

export interface StoreExtractionOptions {
  companyId: string;
  sourceId: string;
  extraction: ExtractionResult;
  actor?: string;
  now?: string;
}

export interface StoreExtractionResult {
  insertedStated: number;
  insertedDerived: number;
  skipped: SkippedFact[];
  unmapped: UnmappedConceptRecord[];
  periodIds: string[];
  latestFilingDate: string | null;
}

const FACT_INSERT_COLUMNS = [
  "id",
  "company_id",
  "period_id",
  "period_start",
  "period_end",
  "period_kind",
  "fiscal_year",
  "fiscal_period",
  "fiscal_year_end",
  "duration_days",
  "account_id",
  "concept_tag",
  "dimensions_json",
  "dimensions_hash",
  "dimension_scope",
  "is_consolidated",
  "value",
  "unit_code",
  "unit_kind",
  "currency",
  "decimals",
  "accounting_standard",
  "fact_origin",
  "derivation_json",
  "derivation_note",
  "source_id",
  "reliability_grade",
  "verification_state",
  "filing_kind",
  "filing_id",
  "filing_url",
  "filing_date",
  "accepted_at",
  "is_amendment",
  "amends_filing_id",
  "superseded_by",
  "filing_sequence",
  "is_active",
  "revision_no",
  "fetched_at",
  "created_at",
  "raw_payload",
] as const;

function factAlreadyExists(db: Database, f: ExtractedFact): boolean {
  const row = db
    .query(
      `SELECT id FROM fact_financial_statement
        WHERE source_id = ? AND filing_id = ? AND concept_tag = ? AND dimensions_hash = ?
          AND period_start = ? AND period_end = ? AND currency = ? AND unit_code = ? AND fact_origin = ?`,
    )
    .get(
      f.sourceId,
      f.filingId,
      f.conceptTag,
      f.dimensionsHash,
      f.periodStart,
      f.periodEnd,
      f.currency,
      f.unitCode,
      f.factOrigin,
    ) as { id: string } | undefined;
  return Boolean(row);
}

function insertFact(db: Database, f: ExtractedFact, periodId: string, accountId: string): boolean {
  if (factAlreadyExists(db, f)) return false;
  const values = [
    f.id,
    f.companyId,
    periodId,
    f.periodStart,
    f.periodEnd,
    f.periodKind,
    f.fiscalYear,
    f.fiscalPeriod,
    f.fiscalYearEnd,
    f.durationDays,
    accountId,
    f.conceptTag,
    f.dimensionsJson,
    f.dimensionsHash,
    f.dimensionScope,
    f.isConsolidated ? 1 : 0,
    f.value,
    f.unitCode,
    f.unitKind,
    f.currency,
    f.decimals,
    f.accountingStandard,
    f.factOrigin,
    f.derivationJson,
    f.derivationNote,
    f.sourceId,
    f.reliabilityGrade,
    f.verificationState,
    f.filingKind,
    f.filingId,
    f.filingUrl,
    f.filingDate,
    f.acceptedAt,
    f.isAmendment ? 1 : 0,
    f.amendsFilingId,
    f.supersededBy,
    f.filingSequence,
    f.isActive ? 1 : 0,
    f.revisionNo,
    f.fetchedAt,
    f.createdAt,
    f.rawPayload,
  ];
  const placeholders = FACT_INSERT_COLUMNS.map(() => "?").join(",");
  db.run(`INSERT INTO fact_financial_statement (${FACT_INSERT_COLUMNS.join(",")}) VALUES (${placeholders})`, values);
  return true;
}

/**
 * Store an extraction result: md_period canonical rows, mapped facts, derived
 * facts (derivation json validated first), staging_unmapped entries. Missing
 * accounts/units are never auto-created — the fact is skipped with a reason.
 */
export function storeExtractionResult(db: Database, opts: StoreExtractionOptions): StoreExtractionResult {
  const { companyId, sourceId, extraction } = opts;
  const now = opts.now ?? new Date().toISOString();
  const skipped: SkippedFact[] = [...extraction.skipped];
  const unmapped: UnmappedConceptRecord[] = [...extraction.unmapped];
  const periodIds = new Set<string>();
  let insertedStated = 0;
  let insertedDerived = 0;

  for (const u of extraction.unmapped) {
    recordStagingUnmapped(db, u.rawValue, u.attemptedMasterTable, now);
  }

  const statedById = new Map<string, ExtractedFact>();
  for (const f of extraction.statedFacts) {
    if (f.companyId !== companyId || f.sourceId !== sourceId) {
      skipped.push({ conceptTag: f.conceptTag, reasonCode: "UNPARSEABLE_FILING", detail: "company/source mismatch" });
      continue;
    }
    const accountId = lookupAccountIdByIfrsCode(db, f.accountIfrsCode);
    if (!accountId) {
      recordStagingUnmapped(db, f.accountIfrsCode, "md_account", now);
      unmapped.push({
        rawValue: f.accountIfrsCode,
        attemptedMasterTable: "md_account",
        reasonCode: "UNSUPPORTED_TAXONOMY",
        detail: "mapped account missing from md_account",
      });
      skipped.push({ conceptTag: f.conceptTag, reasonCode: "UNPARSEABLE_FILING", detail: "md_account row missing" });
      continue;
    }
    if (!unitExists(db, f.unitCode)) {
      skipped.push({
        conceptTag: f.conceptTag,
        reasonCode: "UNPARSEABLE_FILING",
        detail: `md_unit missing: ${f.unitCode}`,
      });
      continue;
    }
    if (!currencyExists(db, f.currency)) {
      skipped.push({
        conceptTag: f.conceptTag,
        reasonCode: "CURRENCY_MISMATCH",
        detail: `md_currency missing: ${f.currency}`,
      });
      continue;
    }
    const period = buildCanonicalPeriod({
      periodKind: f.periodKind,
      periodStart: f.periodStart,
      periodEnd: f.periodEnd,
      fiscalYear: f.fiscalYear,
      fiscalPeriod: f.fiscalPeriod,
      fiscalYearEnd: f.fiscalYearEnd,
      durationDays: f.durationDays,
    });
    const periodId = ensureMdPeriod(db, period, now);
    periodIds.add(periodId);
    statedById.set(f.id, f);
    if (insertFact(db, f, periodId, accountId)) insertedStated += 1;
  }

  for (const f of extraction.derivedFacts) {
    const validation = validateDerivedFact(f, statedById);
    if (!validation.valid) {
      skipped.push({
        conceptTag: f.conceptTag,
        reasonCode: "UNPARSEABLE_FILING",
        detail: `derivation rejected: ${validation.detail}`,
      });
      continue;
    }
    const accountId = lookupAccountIdByIfrsCode(db, f.accountIfrsCode);
    if (!accountId) {
      skipped.push({ conceptTag: f.conceptTag, reasonCode: "UNPARSEABLE_FILING", detail: "md_account row missing" });
      continue;
    }
    if (!unitExists(db, f.unitCode) || !currencyExists(db, f.currency)) {
      skipped.push({ conceptTag: f.conceptTag, reasonCode: "CURRENCY_MISMATCH", detail: "unit/currency missing" });
      continue;
    }
    const period = buildCanonicalPeriod({
      periodKind: f.periodKind,
      periodStart: f.periodStart,
      periodEnd: f.periodEnd,
      fiscalYear: f.fiscalYear,
      fiscalPeriod: f.fiscalPeriod,
      fiscalYearEnd: f.fiscalYearEnd,
      durationDays: f.durationDays,
    });
    const periodId = ensureMdPeriod(db, period, now);
    periodIds.add(periodId);
    if (insertFact(db, f, periodId, accountId)) insertedDerived += 1;
  }

  const filingDates = extraction.statedFacts
    .map((f) => f.filingDate)
    .filter(Boolean)
    .sort();
  return {
    insertedStated,
    insertedDerived,
    skipped,
    unmapped,
    periodIds: [...periodIds],
    latestFilingDate: filingDates.length ? filingDates[filingDates.length - 1] : null,
  };
}

// ── company_financial_source_link / attempts ────────────────────────────────

export interface CompanySourceLinkRow {
  id: string;
  company_id: string;
  source_id: string;
  identifier_kind: string | null;
  identifier_value: string | null;
  resolution_state: "resolved" | "ambiguous" | "unresolved" | "no_official_source";
  resolution_path: "deterministic" | "human" | null;
  resolved_by: string | null;
  resolved_at: string | null;
  candidates_json: string | null;
  resolution_request_json: string | null;
  last_fetch_at: string | null;
  last_filing_date: string | null;
  last_failure_code: string | null;
  last_failure_detail: string | null;
  created_at: string;
  updated_at: string;
}

export interface UpsertSourceLinkInput {
  companyId: string;
  sourceId: string;
  identifierKind?: string | null;
  identifierValue?: string | null;
  resolutionState: CompanySourceLinkRow["resolution_state"];
  resolutionPath?: "deterministic" | "human" | null;
  resolvedBy?: string | null;
  resolvedAt?: string | null;
  candidates?: unknown;
  resolutionRequest?: unknown;
  lastFetchAt?: string | null;
  lastFilingDate?: string | null;
  lastFailureCode?: string | null;
  lastFailureDetail?: string | null;
  now?: string;
}

export function getCompanySourceLink(db: Database, companyId: string, sourceId: string): CompanySourceLinkRow | null {
  const row = db
    .query("SELECT * FROM company_financial_source_link WHERE company_id = ? AND source_id = ?")
    .get(companyId, sourceId) as CompanySourceLinkRow | undefined;
  return row ?? null;
}

export function listCompanySourceLinks(db: Database, companyId: string): CompanySourceLinkRow[] {
  return db
    .query("SELECT * FROM company_financial_source_link WHERE company_id = ? ORDER BY created_at, id")
    .all(companyId) as CompanySourceLinkRow[];
}

export function upsertCompanyFinancialSourceLink(db: Database, input: UpsertSourceLinkInput): string {
  const now = input.now ?? new Date().toISOString();
  const existing = getCompanySourceLink(db, input.companyId, input.sourceId);
  const candidatesJson =
    input.candidates === undefined
      ? (existing?.candidates_json ?? null)
      : typeof input.candidates === "string"
        ? input.candidates
        : JSON.stringify(input.candidates);
  const requestJson =
    input.resolutionRequest === undefined
      ? (existing?.resolution_request_json ?? null)
      : typeof input.resolutionRequest === "string"
        ? input.resolutionRequest
        : JSON.stringify(input.resolutionRequest);
  if (existing) {
    db.run(
      `UPDATE company_financial_source_link
          SET identifier_kind = ?, identifier_value = ?, resolution_state = ?, resolution_path = ?,
              resolved_by = ?, resolved_at = ?, candidates_json = ?, resolution_request_json = ?,
              last_fetch_at = ?, last_filing_date = ?, last_failure_code = ?, last_failure_detail = ?,
              updated_at = ?
        WHERE id = ?`,
      [
        input.identifierKind !== undefined ? input.identifierKind : existing.identifier_kind,
        input.identifierValue !== undefined ? input.identifierValue : existing.identifier_value,
        input.resolutionState,
        input.resolutionPath !== undefined ? input.resolutionPath : existing.resolution_path,
        input.resolvedBy !== undefined ? input.resolvedBy : existing.resolved_by,
        input.resolvedAt !== undefined ? input.resolvedAt : existing.resolved_at,
        candidatesJson,
        requestJson,
        input.lastFetchAt !== undefined ? input.lastFetchAt : existing.last_fetch_at,
        input.lastFilingDate !== undefined ? input.lastFilingDate : existing.last_filing_date,
        input.lastFailureCode !== undefined ? input.lastFailureCode : existing.last_failure_code,
        input.lastFailureDetail !== undefined ? input.lastFailureDetail : existing.last_failure_detail,
        now,
        existing.id,
      ],
    );
    return existing.id;
  }
  const id = ulid();
  db.run(
    `INSERT INTO company_financial_source_link
       (id, company_id, source_id, identifier_kind, identifier_value, resolution_state, resolution_path,
        resolved_by, resolved_at, candidates_json, resolution_request_json, last_fetch_at,
        last_filing_date, last_failure_code, last_failure_detail, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      id,
      input.companyId,
      input.sourceId,
      input.identifierKind ?? null,
      input.identifierValue ?? null,
      input.resolutionState,
      input.resolutionPath ?? null,
      input.resolvedBy ?? null,
      input.resolvedAt ?? null,
      candidatesJson,
      requestJson,
      input.lastFetchAt ?? null,
      input.lastFilingDate ?? null,
      input.lastFailureCode ?? null,
      input.lastFailureDetail ?? null,
      now,
      now,
    ],
  );
  return id;
}

export function updateCompanySourceFetchState(
  db: Database,
  input: {
    companyId: string;
    sourceId: string;
    lastFetchAt: string;
    lastFilingDate?: string | null;
    lastFailureCode?: string | null;
    lastFailureDetail?: string | null;
    now?: string;
  },
): void {
  const now = input.now ?? new Date().toISOString();
  db.run(
    `UPDATE company_financial_source_link
        SET last_fetch_at = ?, last_filing_date = COALESCE(?, last_filing_date),
            last_failure_code = ?, last_failure_detail = ?, updated_at = ?
      WHERE company_id = ? AND source_id = ?`,
    [
      input.lastFetchAt,
      input.lastFilingDate ?? null,
      input.lastFailureCode ?? null,
      input.lastFailureDetail ?? null,
      now,
      input.companyId,
      input.sourceId,
    ],
  );
}

export interface ResolutionAttemptInput {
  companyId: string;
  sourceId: string | null;
  input: unknown;
  candidates?: unknown;
  outcomeCode: string;
  outcomeDetail?: string | null;
  actor: string;
  attemptedAt?: string;
}

export function recordResolutionAttempt(db: Database, input: ResolutionAttemptInput): string {
  const id = ulid();
  const inputJson = typeof input.input === "string" ? input.input : JSON.stringify(input.input);
  const candidatesJson =
    input.candidates === undefined || input.candidates === null
      ? null
      : typeof input.candidates === "string"
        ? input.candidates
        : JSON.stringify(input.candidates);
  db.run(
    `INSERT INTO company_financial_source_resolution_attempt
       (id, company_id, source_id, attempted_at, input_json, candidates_json, outcome_code, outcome_detail, actor)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    [
      id,
      input.companyId,
      input.sourceId,
      input.attemptedAt ?? new Date().toISOString(),
      inputJson,
      candidatesJson,
      input.outcomeCode,
      input.outcomeDetail ?? null,
      input.actor,
    ],
  );
  return id;
}

export function listResolutionAttempts(
  db: Database,
  companyId: string,
  sourceId?: string | null,
): Array<Record<string, unknown>> {
  if (sourceId) {
    return db
      .query(
        "SELECT * FROM company_financial_source_resolution_attempt WHERE company_id = ? AND source_id = ? ORDER BY attempted_at, id",
      )
      .all(companyId, sourceId) as Array<Record<string, unknown>>;
  }
  return db
    .query("SELECT * FROM company_financial_source_resolution_attempt WHERE company_id = ? ORDER BY attempted_at, id")
    .all(companyId) as Array<Record<string, unknown>>;
}

export interface FetchAttemptInput {
  companyId: string;
  sourceId: string;
  attemptedAt?: string;
  resourceType: "index" | "companyfacts" | "companyconcept" | "filing";
  resourceKey: string;
  httpStatus?: number | null;
  outcomeCode: string;
  outcomeDetail?: string | null;
  factCount?: number;
  derivedCount?: number;
  requestCost?: number;
  actor: string;
  createdAt?: string;
}

export function recordFetchAttempt(db: Database, input: FetchAttemptInput): string {
  const id = ulid();
  const now = input.createdAt ?? input.attemptedAt ?? new Date().toISOString();
  db.run(
    `INSERT INTO financial_source_fetch_attempt
       (id, company_id, source_id, attempted_at, resource_type, resource_key, http_status, outcome_code,
        outcome_detail, fact_count, derived_count, request_cost, actor, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      id,
      input.companyId,
      input.sourceId,
      input.attemptedAt ?? now,
      input.resourceType,
      input.resourceKey,
      input.httpStatus ?? null,
      input.outcomeCode,
      input.outcomeDetail ?? null,
      input.factCount ?? 0,
      input.derivedCount ?? 0,
      input.requestCost ?? 0,
      input.actor,
      now,
    ],
  );
  return id;
}

export function listFetchAttempts(db: Database, companyId: string, sourceId?: string | null) {
  if (sourceId) {
    return db
      .query(
        "SELECT * FROM financial_source_fetch_attempt WHERE company_id = ? AND source_id = ? ORDER BY attempted_at, id",
      )
      .all(companyId, sourceId) as Array<Record<string, unknown>>;
  }
  return db
    .query("SELECT * FROM financial_source_fetch_attempt WHERE company_id = ? ORDER BY attempted_at, id")
    .all(companyId) as Array<Record<string, unknown>>;
}

// ── financial_source_cache store ────────────────────────────────────────────

export function createDbCacheStore(db: Database): FinancialSourceCacheStore {
  return {
    get(sourceId: string, resourceKey: string): FinancialSourceCacheRow | null {
      const row = db
        .query("SELECT * FROM financial_source_cache WHERE source_id = ? AND resource_key = ?")
        .get(sourceId, resourceKey) as FinancialSourceCacheRow | undefined;
      return row ?? null;
    },
    put(row: FinancialSourceCacheRow): void {
      db.run(
        `INSERT INTO financial_source_cache
           (source_id, resource_key, resource_type, http_status, etag, last_modified, fetched_at,
            expires_at, payload_json, content_hash)
         VALUES (?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(source_id, resource_key) DO UPDATE SET
           resource_type = excluded.resource_type, http_status = excluded.http_status,
           etag = excluded.etag, last_modified = excluded.last_modified,
           fetched_at = excluded.fetched_at, expires_at = excluded.expires_at,
           payload_json = excluded.payload_json, content_hash = excluded.content_hash`,
        [
          row.source_id,
          row.resource_key,
          row.resource_type satisfies SecCacheResourceType,
          row.http_status,
          row.etag,
          row.last_modified,
          row.fetched_at,
          row.expires_at,
          row.payload_json,
          row.content_hash,
        ],
      );
    },
    touch(sourceId: string, resourceKey: string, fetchedAt: string, expiresAt: string): void {
      db.run(
        "UPDATE financial_source_cache SET fetched_at = ?, expires_at = ? WHERE source_id = ? AND resource_key = ?",
        [fetchedAt, expiresAt, sourceId, resourceKey],
      );
    },
  };
}

// ── Resolution decision → attempt (append-only) + latest link projection ────

export function applyResolutionDecision(
  db: Database,
  input: {
    companyId: string;
    sourceId: string | null;
    resolutionInput: unknown;
    decision: {
      resolutionState: "resolved" | "ambiguous" | "unresolved" | "no_official_source";
      resolutionPath: "deterministic" | "human" | null;
      sourceCode: string | null;
      reasonCode: string | null;
      outcomeDetail: string | null;
      identifier: { kind: string; value: string } | null;
      candidates: unknown[];
    };
    actor: string;
    attemptedAt?: string;
  },
): { attemptId: string; linkId: string | null } {
  const now = input.attemptedAt ?? new Date().toISOString();
  const outcomeCode = input.decision.reasonCode ?? "RESOLVED";
  const attemptId = recordResolutionAttempt(db, {
    companyId: input.companyId,
    sourceId: input.sourceId,
    input: input.resolutionInput,
    candidates: input.decision.candidates.length ? input.decision.candidates : undefined,
    outcomeCode,
    outcomeDetail: input.decision.outcomeDetail,
    actor: input.actor,
    attemptedAt: now,
  });
  let linkId: string | null = null;
  if (input.sourceId) {
    linkId = upsertCompanyFinancialSourceLink(db, {
      companyId: input.companyId,
      sourceId: input.sourceId,
      identifierKind: input.decision.resolutionState === "resolved" ? (input.decision.identifier?.kind ?? null) : null,
      identifierValue:
        input.decision.resolutionState === "resolved" ? (input.decision.identifier?.value ?? null) : null,
      resolutionState: input.decision.resolutionState,
      resolutionPath: input.decision.resolutionPath,
      resolvedBy: input.decision.resolutionState === "resolved" ? input.actor : null,
      resolvedAt: input.decision.resolutionState === "resolved" ? now : null,
      candidates: input.decision.candidates.length ? input.decision.candidates : undefined,
      resolutionRequest: input.resolutionInput,
      lastFailureCode: input.decision.resolutionState === "resolved" ? null : (input.decision.reasonCode ?? null),
      lastFailureDetail: input.decision.resolutionState === "resolved" ? null : (input.decision.outcomeDetail ?? null),
      now,
    });
  }
  return { attemptId, linkId };
}
