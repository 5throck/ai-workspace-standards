// @version 1.0.0
/**
 * Overseas fetch → extract → store pipeline (design §4.1, §9.1, §10.2).
 * Uses the SEC EDGAR adapter for cached fetch, XBRL extraction for facts, and the
 * repository for md_period/facts/staging_unmapped/fetch-attempt persistence.
 * No LLM estimate path exists here: missing/unparseable data is recorded as a
 * reason code, never filled.
 */
import type { Database } from "bun:sqlite";
import { type SecEdgarClient, SecEdgarError, type SecCacheResourceType } from "./sec-edgar-client.ts";
import { checkSourceFetchable } from "./financial-source-registry.ts";
import { extractCompanyFacts, type ExtractionResult } from "./overseas-financial-extract.ts";
import type { FinancialSourceReasonCode } from "./financial-source-reason-codes.ts";
import {
  lookupSourceByCode,
  recordFetchAttempt,
  storeExtractionResult,
  updateCompanySourceFetchState,
} from "../../../db/repositories/overseas-financial.repository.ts";

export interface OverseasFetchPipelineOptions {
  db: Database;
  client: SecEdgarClient;
  companyId: string;
  cik: string;
  sourceCode?: string;
  actor?: string;
  now?: string;
}

export interface OverseasFetchPipelineResult {
  status: "completed" | "failed";
  attemptId: string | null;
  outcomeCode: string;
  outcomeDetail: string | null;
  factCount: number;
  derivedCount: number;
  skippedCount: number;
  unmappedCount: number;
  reasonCounts: Partial<Record<FinancialSourceReasonCode, number>>;
  requestCost: number;
  latestFilingDate: string | null;
  extraction: ExtractionResult | null;
}

function countReasons(
  skipped: Array<{ reasonCode: FinancialSourceReasonCode }>,
): Partial<Record<FinancialSourceReasonCode, number>> {
  const out: Partial<Record<FinancialSourceReasonCode, number>> = {};
  for (const s of skipped) out[s.reasonCode] = (out[s.reasonCode] ?? 0) + 1;
  return out;
}

function submissionsHaveFiling(primary: Record<string, unknown> | null): boolean {
  if (!primary) return false;
  const recent = (primary.filings as { recent?: { form?: unknown[]; accessionNumber?: unknown[] } } | undefined)
    ?.recent;
  const forms = recent?.form;
  const accns = recent?.accessionNumber;
  if (Array.isArray(forms) && forms.length > 0) return true;
  if (Array.isArray(accns) && accns.length > 0) return true;
  return false;
}

export async function runOverseasFinancialFetchPipeline(
  opts: OverseasFetchPipelineOptions,
): Promise<OverseasFetchPipelineResult> {
  const sourceCode = (opts.sourceCode ?? "sec_edgar").trim().toLowerCase();
  const actor = opts.actor ?? "system";
  const now = opts.now ?? new Date().toISOString();
  const db = opts.db;
  const source = lookupSourceByCode(db, sourceCode);
  if (!source) {
    return {
      status: "failed",
      attemptId: null,
      outcomeCode: "NO_OFFICIAL_SOURCE",
      outcomeDetail: `md_source row missing for ${sourceCode}`,
      factCount: 0,
      derivedCount: 0,
      skippedCount: 0,
      unmappedCount: 0,
      reasonCounts: {},
      requestCost: 0,
      latestFilingDate: null,
      extraction: null,
    };
  }

  const fetchable = checkSourceFetchable(sourceCode);
  if (!fetchable.allowed) {
    const attemptId = recordFetchAttempt(db, {
      companyId: opts.companyId,
      sourceId: source.id,
      resourceType: "index",
      resourceKey: opts.cik,
      outcomeCode: fetchable.reasonCode,
      outcomeDetail: `registry tier_state=${fetchable.record?.tierState ?? "missing"}`,
      requestCost: 0,
      actor,
      attemptedAt: now,
      createdAt: now,
    });
    updateCompanySourceFetchState(db, {
      companyId: opts.companyId,
      sourceId: source.id,
      lastFetchAt: now,
      lastFailureCode: fetchable.reasonCode,
      lastFailureDetail: `tier_state=${fetchable.record?.tierState ?? "missing"}`,
      now,
    });
    return {
      status: "failed",
      attemptId,
      outcomeCode: fetchable.reasonCode,
      outcomeDetail: `source ${sourceCode} is not enabled`,
      factCount: 0,
      derivedCount: 0,
      skippedCount: 0,
      unmappedCount: 0,
      reasonCounts: {},
      requestCost: 0,
      latestFilingDate: null,
      extraction: null,
    };
  }

  let primarySubmissions: Record<string, unknown> | null = null;
  let companyFactsPayload: Record<string, unknown>;
  try {
    const submissions = await opts.client.fetchSubmissions(opts.cik);
    primarySubmissions = submissions.primary;
    const facts = await opts.client.fetchCompanyFacts(opts.cik);
    companyFactsPayload = facts.data;
  } catch (err) {
    const reasonCode: FinancialSourceReasonCode = err instanceof SecEdgarError ? err.reasonCode : "FETCH_FAILED";
    const detail =
      err instanceof SecEdgarError ? err.detail : err instanceof Error ? err.message.slice(0, 200) : "fetch error";
    const httpStatus = err instanceof SecEdgarError ? err.httpStatus : null;
    const attemptId = recordFetchAttempt(db, {
      companyId: opts.companyId,
      sourceId: source.id,
      resourceType: "companyfacts",
      resourceKey: opts.cik,
      httpStatus,
      outcomeCode: reasonCode,
      outcomeDetail: detail,
      requestCost: opts.client.requestCost,
      actor,
      attemptedAt: now,
      createdAt: now,
    });
    updateCompanySourceFetchState(db, {
      companyId: opts.companyId,
      sourceId: source.id,
      lastFetchAt: now,
      lastFailureCode: reasonCode,
      lastFailureDetail: detail,
      now,
    });
    return {
      status: "failed",
      attemptId,
      outcomeCode: reasonCode,
      outcomeDetail: detail,
      factCount: 0,
      derivedCount: 0,
      skippedCount: 0,
      unmappedCount: 0,
      reasonCounts: { [reasonCode]: 1 },
      requestCost: opts.client.requestCost,
      latestFilingDate: null,
      extraction: null,
    };
  }

  const extraction = extractCompanyFacts(companyFactsPayload, {
    companyId: opts.companyId,
    cik: opts.cik,
    sourceId: source.id,
    sourceCode,
    reliabilityGrade: source.reliability_grade,
    fetchedAt: now,
    now,
  });

  const stored = storeExtractionResult(db, {
    companyId: opts.companyId,
    sourceId: source.id,
    extraction,
    actor,
    now,
  });
  const factCount = stored.insertedStated;
  const derivedCount = stored.insertedDerived;
  const total = factCount + derivedCount;
  const reasonCounts = countReasons(stored.skipped);

  let outcomeCode: string;
  let status: "completed" | "failed";
  let outcomeDetail: string | null = null;
  if (total === 0) {
    status = "failed";
    if (reasonCounts.HTML_ONLY_NO_XBRL) outcomeCode = "HTML_ONLY_NO_XBRL";
    else if (reasonCounts.UNPARSEABLE_FILING) outcomeCode = "UNPARSEABLE_FILING";
    else if (stored.unmapped.length > 0 || reasonCounts.UNSUPPORTED_TAXONOMY) outcomeCode = "UNSUPPORTED_TAXONOMY";
    else if (submissionsHaveFiling(primarySubmissions) && !submissionsHaveXbrlFacts(companyFactsPayload))
      outcomeCode = "HTML_ONLY_NO_XBRL";
    else outcomeCode = "PARTIAL_COVERAGE";
    outcomeDetail = `no facts stored; skipped=${stored.skipped.length}, unmapped=${stored.unmapped.length}`;
  } else {
    status = "completed";
    const hasGaps = stored.skipped.length > 0 || stored.unmapped.length > 0;
    outcomeCode = hasGaps ? "PARTIAL_COVERAGE" : "OK";
    outcomeDetail = hasGaps
      ? `stored ${factCount} stated + ${derivedCount} derived; skipped=${stored.skipped.length}, unmapped=${stored.unmapped.length}`
      : null;
  }

  const attemptId = recordFetchAttempt(db, {
    companyId: opts.companyId,
    sourceId: source.id,
    resourceType: "companyfacts",
    resourceKey: opts.cik,
    httpStatus: 200,
    outcomeCode,
    outcomeDetail,
    factCount,
    derivedCount,
    requestCost: opts.client.requestCost,
    actor,
    attemptedAt: now,
    createdAt: now,
  });

  updateCompanySourceFetchState(db, {
    companyId: opts.companyId,
    sourceId: source.id,
    lastFetchAt: now,
    lastFilingDate: stored.latestFilingDate,
    lastFailureCode: outcomeCode === "OK" ? null : outcomeCode,
    lastFailureDetail: outcomeDetail,
    now,
  });

  return {
    status,
    attemptId,
    outcomeCode,
    outcomeDetail,
    factCount,
    derivedCount,
    skippedCount: stored.skipped.length,
    unmappedCount: stored.unmapped.length,
    reasonCounts,
    requestCost: opts.client.requestCost,
    latestFilingDate: stored.latestFilingDate,
    extraction,
  };
}

function submissionsHaveXbrlFacts(payload: Record<string, unknown>): boolean {
  const facts = payload.facts;
  return Boolean(facts && typeof facts === "object" && Object.keys(facts as Record<string, unknown>).length > 0);
}

export type { SecCacheResourceType };
