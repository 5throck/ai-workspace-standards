// @version 1.0.0
/**
 * S1 user-assisted source acquisition (design 2026-12-15-s1-search-source-acquisition-design
 * D-9/D-10/D-11, §4.4, §5.3).
 *
 * Responsibilities:
 *  - validate `{mode:"url", url}` / `{mode:"keywords", keywords[]}` requests and keyword lists;
 *  - per-user in-memory rate limit (10 requests / 60 s) + request deadline;
 *  - SSRF-safe URL fetch (source-fetch) with quote-verified extraction and prefill;
 *  - keyword research via web-research (analysis locale) with bounded fetch/extraction;
 *  - build `{candidates, reference_prefill, quotes, warnings}` from verified values only;
 *  - record exactly one `market_sizing_analysis.search_assist` audit summary (never raw URL/keywords);
 *  - never write to `market_external_reference` or trigger a pipeline run.
 *
 * Fetched text is transient request memory only and is never logged or persisted.
 */
import type { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { appendAudit } from "../../../db/lib/access-control.ts";
import { completeOrFallback, isLlmConfigured, type LlmMessage } from "./llm.ts";
import { promptAgent, renderPrompt } from "./prompts.ts";
import { scheduledOutputLocale } from "./output-locale.ts";
import { prose } from "./localization/prose.ts";
import { translateProseRef } from "./localization/server-prose.ts";
import type { Locale } from "../i18n/config.ts";
import { isAllowedUrlShape } from "./safe-fetch-text.ts";
import { fetchSource, wrapUntrustedSourceText, type SourceFetchDeps, type SourceFetchResult } from "./source-fetch.ts";
import {
  authorityFromUrl,
  checkPeriodWindow,
  evidenceQuoteInText,
  geographyMatches,
  judgeCandidateGeography,
  normalizeMarketSize,
  normalizeSourceMetadata,
  verifyQuoteInTextDetailed,
  type ExtractionSource,
} from "./source-extract.ts";
import { canonicalUrlKey, domainHintsForMarket, S1_SEARCH_BUDGET } from "./s1-query-expansion.ts";
import {
  inspectPublisherSeries,
  supportsPublisherSeriesUrl,
  supportsPublisherSeriesUrlForGeography,
  type PublisherSeriesEvidence,
} from "./s1-publisher-series.ts";
import { localeForMarket, type MarketGeography, type SearchLocaleProfile } from "./s1-search-locale.ts";
import type { SourceLineage } from "./s1-search-diagnostics.ts";
import { domainsForMarket, domainsFromUrls, type SourceDomainCategory } from "./s1-source-domains.ts";
import { getActiveSourceDomainRegistry } from "./s1-source-domains-store.ts";
import {
  allProvidersUnavailable,
  isPlaywrightProviderEnabled,
  isWebResearchConfigured,
  providerFailureCauses,
  researchSourcesDetailed,
  type ProviderDiag,
  type ResearchOptions,
  type ResearchSourcesDetailed,
  type WebSource,
} from "./web-research.ts";

export const MAX_SEARCH_KEYWORDS = 3;
export const MAX_KEYWORD_CHARS = 120;
export const MAX_SEARCH_ASSIST_URL_CHARS = 2_000;
export const SEARCH_ASSIST_REQUEST_TIMEOUT_MS = 20_000;
export const SEARCH_ASSIST_RATE_LIMIT_MAX = 10;
export const SEARCH_ASSIST_RATE_LIMIT_WINDOW_MS = 60_000;
export const SEARCH_ASSIST_MAX_CANDIDATES = S1_SEARCH_BUDGET.maxCandidatesPerStage;
export const SEARCH_ASSIST_MAX_FETCHES = S1_SEARCH_BUDGET.maxFetchesPerStage;
const SEARCH_ASSIST_PROMPT_TEXT_CHARS = 8_000;
const SEARCH_ASSIST_QUOTE_MAX_CHARS = 500;

// biome-ignore lint/suspicious/noControlCharactersInRegex: strip control/zero-width characters from user input
const CONTROL_ZERO_WIDTH = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;
// biome-ignore lint/suspicious/noControlCharactersInRegex: reject raw control characters in submitted URL
const RAW_CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
const QUERY_DELIMITER = /<<<|>>>/;

const SIZE_B_BOUNDS = { min: 0.01, max: 200_000 };
const YEAR_BOUNDS = { min: 2020, max: 2050 };
const CAGR_BOUNDS = { min: 0.001, max: 0.99 };
const CAGR_PCT_BOUNDS = { min: 0.1, max: 99 };

// ── Public response shapes (§5.3) ────────────────────────────────────────────

export interface SearchAssistCandidate {
  title: string;
  url: string;
  publisher?: string;
  publishedAt?: string;
  quote?: string;
  quoteVerified: boolean;
  lineage?: SourceLineage;
  skipReason?: string;
}

export interface ReferencePrefill {
  source_label?: string;
  source_url?: string;
  market_geography?: MarketGeography;
  base_year?: number;
  base_size_b?: number;
  target_year?: number;
  external_cagr_pct?: number;
  quote?: string;
  notes?: string;
}

export interface SearchAssistQuote {
  url: string;
  quote: string;
  verified: boolean;
}

export interface SearchAssistResult {
  candidates: SearchAssistCandidate[];
  reference_prefill: ReferencePrefill;
  quotes: SearchAssistQuote[];
  warnings: string[];
  publisher_series?: PublisherSeriesEvidence;
}

export type SearchAssistRequest =
  | { mode: "url"; url: string }
  | { mode: "publisher_series"; url: string }
  | { mode: "keywords"; keywords: string[] };

// ── Validation helpers (shared with rerun extra_queries) ─────────────────────

export interface KeywordValidationOptions {
  allowEmpty?: boolean;
  code?: string;
}

export type KeywordValidationResult = { ok: true; keywords: string[] } | { ok: false; code: string; message: string };

export function sanitizeKeyword(raw: string): string {
  return raw.normalize("NFKC").replace(CONTROL_ZERO_WIDTH, " ").replace(/\s+/g, " ").trim();
}

/** Validate/strip/dedupe a user keyword list (max 3, each <=120 chars, no control/delimiter chars). */
export function validateSearchKeywords(raw: unknown, opts: KeywordValidationOptions = {}): KeywordValidationResult {
  const code = opts.code ?? "invalid_keywords";
  if (!Array.isArray(raw)) {
    return { ok: false, code, message: "Keywords must be an array of strings." };
  }
  if (raw.length > MAX_SEARCH_KEYWORDS) {
    return { ok: false, code, message: `At most ${MAX_SEARCH_KEYWORDS} keywords are allowed.` };
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "string") {
      return { ok: false, code, message: "Each keyword must be a string." };
    }
    if (QUERY_DELIMITER.test(item)) {
      return { ok: false, code, message: "Keywords must not contain reserved delimiter tokens." };
    }
    const clean = sanitizeKeyword(item);
    if (!clean) {
      return { ok: false, code, message: "Keywords must not be empty." };
    }
    if (clean.length > MAX_KEYWORD_CHARS) {
      return { ok: false, code, message: `Each keyword must be ${MAX_KEYWORD_CHARS} characters or fewer.` };
    }
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  if (out.length === 0 && !opts.allowEmpty) {
    return { ok: false, code, message: "At least one keyword is required." };
  }
  return { ok: true, keywords: out };
}

export function validateSearchAssistUrl(
  raw: unknown,
): { ok: true; url: string } | { ok: false; status: 400 | 422; code: string; message: string } {
  if (typeof raw !== "string" || !raw.trim()) {
    return { ok: false, status: 400, code: "invalid_url", message: "A source URL is required." };
  }
  const trimmed = raw.trim();
  if (RAW_CONTROL_CHARS.test(trimmed)) {
    return { ok: false, status: 400, code: "invalid_url", message: "The URL contains control characters." };
  }
  if (trimmed.length > MAX_SEARCH_ASSIST_URL_CHARS) {
    return { ok: false, status: 422, code: "invalid_url", message: "The URL is too long." };
  }
  if (!isAllowedUrlShape(trimmed)) {
    return {
      ok: false,
      status: 400,
      code: "invalid_url",
      message: "Only public http/https URLs (ports 80/443, no credentials) are accepted.",
    };
  }
  return { ok: true, url: trimmed };
}

export type SearchAssistBodyValidation =
  | { ok: true; request: SearchAssistRequest }
  | { ok: false; status: 400 | 422; code: string; message: string };

export function validateSearchAssistBody(body: unknown): SearchAssistBodyValidation {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, status: 400, code: "invalid_request", message: "A JSON request body is required." };
  }
  const rec = body as Record<string, unknown>;
  if (rec.mode === "url" || rec.mode === "publisher_series") {
    const checked = validateSearchAssistUrl(rec.url);
    if (!checked.ok) return checked;
    if (rec.mode === "publisher_series" && !supportsPublisherSeriesUrl(checked.url)) {
      return {
        ok: false,
        status: 422,
        code: "unsupported_publisher_series",
        message:
          "Supported public publisher report families and their same-edition linked pages are accepted for this analysis geography.",
      };
    }
    return { ok: true, request: { mode: rec.mode, url: checked.url } };
  }
  if (rec.mode === "keywords") {
    const checked = validateSearchKeywords(rec.keywords, { allowEmpty: false, code: "invalid_keywords" });
    if (!checked.ok) return { ok: false, status: 422, code: checked.code, message: checked.message };
    return { ok: true, request: { mode: "keywords", keywords: checked.keywords } };
  }
  return {
    ok: false,
    status: 400,
    code: "invalid_request",
    message: 'mode must be "url", "keywords" or "publisher_series".',
  };
}

// ── Rate limiting (in-memory, per user) ──────────────────────────────────────

const rateBuckets = new Map<string, number[]>();
let rateClock: () => number = () => Date.now();

export type RateLimitDecision = { allowed: true } | { allowed: false; retryAfterSeconds: number };

export function checkSearchAssistRateLimit(userId: string, nowMs?: number): RateLimitDecision {
  const now = nowMs ?? rateClock();
  const existing = rateBuckets.get(userId) ?? [];
  const withinWindow = existing.filter((t) => now - t < SEARCH_ASSIST_RATE_LIMIT_WINDOW_MS);
  if (withinWindow.length >= SEARCH_ASSIST_RATE_LIMIT_MAX) {
    rateBuckets.set(userId, withinWindow);
    const oldest = withinWindow[0] ?? now;
    const retryAfterSeconds = Math.max(1, Math.ceil((SEARCH_ASSIST_RATE_LIMIT_WINDOW_MS - (now - oldest)) / 1_000));
    return { allowed: false, retryAfterSeconds };
  }
  withinWindow.push(now);
  rateBuckets.set(userId, withinWindow);
  if (rateBuckets.size > 5_000) {
    for (const [key, stamps] of rateBuckets) {
      if (stamps.length === 0 || now - stamps[stamps.length - 1] >= SEARCH_ASSIST_RATE_LIMIT_WINDOW_MS) {
        rateBuckets.delete(key);
      }
    }
  }
  return { allowed: true };
}

export function setSearchAssistClockForTests(fn: (() => number) | null): void {
  rateClock = fn ?? (() => Date.now());
}

export function resetSearchAssistRateLimitForTests(): void {
  rateBuckets.clear();
  rateClock = () => Date.now();
}

// ── Audit summary (never contains raw URL/keywords) ──────────────────────────

export function summarizeQueriesForAudit(queries: string[]): { count: number; hash: string } {
  const hash = createHash("sha256").update(queries.join("\n")).digest("hex").slice(0, 12);
  return { count: queries.length, hash };
}

export function summarizeSearchAssistForAudit(request: SearchAssistRequest): {
  mode: SearchAssistRequest["mode"];
  count: number;
  hash: string;
} {
  if (request.mode !== "keywords") {
    const hash = createHash("sha256").update(request.url).digest("hex").slice(0, 12);
    return { mode: request.mode, count: 1, hash };
  }
  const summary = summarizeQueriesForAudit(request.keywords);
  return { mode: "keywords", count: summary.count, hash: summary.hash };
}

// ── Injectable dependencies (tests replace network/LLM) ──────────────────────

export interface SearchAssistExtractCall {
  industry: string;
  instruction: string;
  analysisId: string;
  counts?: Record<string, number>;
  outputLocale: Locale;
  /** Rendered registry prompt messages (system + user) for defaultAskExtract. */
  messages: LlmMessage[];
}

export interface SearchAssistDeps {
  fetch?: (url: string, opts?: { respectRobots?: boolean }) => Promise<SourceFetchResult>;
  fetchDeps?: SourceFetchDeps;
  research?: (queries: string[], limit: number, opts: ResearchOptions) => Promise<ResearchSourcesDetailed>;
  askExtract?: (call: SearchAssistExtractCall) => Promise<Record<string, unknown> | null>;
  now?: () => number;
}

let testDepsOverride: SearchAssistDeps | null = null;

export function setSearchAssistDepsForTests(deps: SearchAssistDeps | null): void {
  testDepsOverride = deps;
}

export function resetSearchAssistStateForTests(): void {
  testDepsOverride = null;
  resetSearchAssistRateLimitForTests();
}

export class SearchAssistHttpError extends Error {
  constructor(
    public readonly status: 400 | 422 | 429,
    public readonly code: string,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "SearchAssistHttpError";
  }
}

interface AnalysisContext {
  analysisId: string;
  industryId: string;
  industryName: string;
  industryNameEn: string | null;
  ksicCode: string | null;
  marketGeography: MarketGeography;
  countryIso: string | null;
  /** Resolved output locale captured on the analysis row (defaults to registry default). */
  outputLocale: Locale;
  /** Active external reference source URL, when recorded (domain hint only). */
  referenceSourceUrl?: string | null;
}

function loadReferenceSourceUrl(db: Database, industryId: string): string | null {
  try {
    const row = db
      .query(
        `SELECT source_url FROM market_external_reference
         WHERE industry_id = ? AND source_url IS NOT NULL AND TRIM(source_url) <> ''
         ORDER BY version_no DESC, created_at DESC LIMIT 1`,
      )
      .get(industryId) as { source_url?: string | null } | null;
    return typeof row?.source_url === "string" && row.source_url.trim() ? row.source_url.trim() : null;
  } catch {
    return null;
  }
}

type AnalysisRow = {
  id: string;
  industry_id: string;
  market_geography: string | null;
  country_iso: string | null;
  output_locale?: string | null;
  name_ko: string;
  name_en: string | null;
  ksic_code: string | null;
};

function loadAnalysisContext(db: Database, analysisId: string): AnalysisContext | null {
  const baseSelect = `SELECT a.id, a.industry_id, a.market_geography, a.country_iso,
              i.name_ko, i.name_en, i.ksic_code
       FROM market_sizing_analysis a JOIN md_industry i ON i.id = a.industry_id
       WHERE a.id = ?`;
  let row: AnalysisRow | null = null;
  try {
    row = db
      .query(
        `SELECT a.id, a.industry_id, a.market_geography, a.country_iso, a.output_locale,
              i.name_ko, i.name_en, i.ksic_code
       FROM market_sizing_analysis a JOIN md_industry i ON i.id = a.industry_id
       WHERE a.id = ?`,
      )
      .get(analysisId) as AnalysisRow | null;
  } catch (err) {
    // Legacy/partial fixtures without migration 0225's output_locale column fall back to the default locale.
    if (!(err instanceof Error) || !/no such column:.*output_locale/i.test(err.message)) throw err;
    row = db.query(baseSelect).get(analysisId) as AnalysisRow | null;
  }
  if (!row) return null;
  return {
    analysisId: row.id,
    industryId: row.industry_id,
    industryName: row.name_ko,
    industryNameEn: row.name_en,
    ksicCode: row.ksic_code,
    // Legacy NULL geography is read as global (same rule as the S1 pipeline).
    marketGeography: row.market_geography === "domestic" ? "domestic" : "global",
    countryIso: row.country_iso ?? null,
    outputLocale: scheduledOutputLocale(row.output_locale),
    referenceSourceUrl: loadReferenceSourceUrl(db, row.industry_id),
  };
}

// ── Extraction (quote verified, prefill from accepted items only) ────────────

interface SourceEntry {
  url: string;
  title: string;
  source: WebSource;
  fetch: SourceFetchResult;
  combinedText: string;
  tablesText: string;
  bodyText: string;
  extractionSource: ExtractionSource;
}

interface AcceptedItem {
  url: string;
  quote: string;
  sizeB?: number;
  year?: number;
  targetYear?: number;
  cagrFraction?: number;
  marketGeography: MarketGeography;
  publisher?: string;
  reportTitle?: string;
  publishedAt?: string;
  author?: string;
  lineage: SourceLineage;
  extractionSource: ExtractionSource;
}

interface SourceOutcome {
  accepted: AcceptedItem[];
  verifiedQuotes: SearchAssistQuote[];
  rejectedReasons: string[];
}

interface ExtractionBatchResult {
  available: boolean;
  byUrl: Map<string, SourceOutcome>;
  warnings: string[];
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function pushUnique(list: string[], value: string): void {
  if (value && !list.includes(value)) list.push(value);
}

function cleanText(v: unknown, max: number): string | undefined {
  if (typeof v !== "string") return undefined;
  const cleaned = v.normalize("NFKC").replace(CONTROL_ZERO_WIDTH, " ").replace(/\s+/g, " ").trim();
  return cleaned ? cleaned.slice(0, max) : undefined;
}

function parseOptionalInteger(v: unknown): { present: boolean; ok: boolean; value?: number } {
  if (v === undefined || v === null || v === "") return { present: false, ok: true };
  if (typeof v === "number" && Number.isInteger(v)) {
    return { present: true, ok: v >= YEAR_BOUNDS.min && v <= YEAR_BOUNDS.max, value: v };
  }
  if (typeof v === "string" && /^\d{4}$/.test(v.trim())) {
    const n = Number(v.trim());
    return { present: true, ok: n >= YEAR_BOUNDS.min && n <= YEAR_BOUNDS.max, value: n };
  }
  return { present: true, ok: false };
}

function parseOptionalCagr(v: unknown): { present: boolean; ok: boolean; value?: number } {
  if (v === undefined || v === null || v === "") return { present: false, ok: true };
  if (typeof v !== "number" || !Number.isFinite(v)) return { present: true, ok: false };
  return { present: true, ok: v >= CAGR_BOUNDS.min && v <= CAGR_BOUNDS.max, value: v };
}

function parseOptionalCagrPct(v: unknown): { present: boolean; ok: boolean; value?: number } {
  if (v === undefined || v === null || v === "") return { present: false, ok: true };
  if (typeof v !== "number" || !Number.isFinite(v)) return { present: true, ok: false };
  return { present: true, ok: v >= CAGR_PCT_BOUNDS.min && v <= CAGR_PCT_BOUNDS.max, value: v / 100 };
}

function defaultLineage(): SourceLineage {
  return { kind: "direct", depth: 0, resolution: "explicit_url", verification: "quote_verified" };
}

function combinedFetchedText(result: SourceFetchResult): string {
  return result.kind === "pdf" ? result.text : [result.text, result.tablesText].filter(Boolean).join("\n\n");
}

function sourceExtractionKind(result: SourceFetchResult, quote: string): ExtractionSource {
  if (result.kind === "pdf") return "pdf";
  const inTables = result.tablesText ? verifyQuoteInTextDetailed(quote, result.tablesText).ok : false;
  const inBody = result.text ? verifyQuoteInTextDetailed(quote, result.text).ok : false;
  if (inTables && !inBody) return "table";
  return "full_text";
}

function numberedEntries(entries: SourceEntry[]): string {
  return entries
    .map((entry, i) => {
      const body = entry.combinedText.slice(0, SEARCH_ASSIST_PROMPT_TEXT_CHARS);
      const wrapped = wrapUntrustedSourceText({
        finalUrl: entry.url,
        fetchedAt: entry.fetch.fetchedAt || "unknown",
        text: body,
      });
      return `[${i}] ${entry.title} (${entry.url})\n${wrapped}`;
    })
    .join("\n");
}

async function defaultAskExtract(call: SearchAssistExtractCall): Promise<Record<string, unknown> | null> {
  if (!isLlmConfigured()) return null;
  const agent = promptAgent("s1.search_excerpt_extract.search_assist", {
    contextType: "market_sizing_analysis",
    contextId: call.analysisId,
    detail: {
      stage: "S1",
      step: "search_assist",
      role: "excerpt_extract",
      analysis_id: call.analysisId,
      outputLocale: call.outputLocale,
      ...(call.counts ? { counts: call.counts } : {}),
    },
  });
  const res = await completeOrFallback(call.messages, () => "NOT_JSON", {
    temperature: 0.2,
    maxTokens: 2_400,
    agent,
  });
  if (res.source !== "llm") return null;
  const text = res.text.replace(/```json|```/g, "");
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(text.slice(start, end + 1)) as unknown;
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

async function extractSourceItems(
  entries: SourceEntry[],
  ctx: AnalysisContext,
  deps: SearchAssistDeps,
): Promise<ExtractionBatchResult> {
  const byUrl = new Map<string, SourceOutcome>();
  for (const entry of entries) {
    byUrl.set(entry.url, { accepted: [], verifiedQuotes: [], rejectedReasons: [] });
  }
  const warnings: string[] = [];
  if (entries.length === 0) return { available: true, byUrl, warnings };

  const ask = deps.askExtract ?? defaultAskExtract;
  if (!deps.askExtract && !isLlmConfigured()) {
    pushUnique(warnings, "extraction_unavailable");
    return { available: false, byUrl, warnings };
  }

  let json: Record<string, unknown> | null = null;
  const rendered = renderPrompt("s1.search_excerpt_extract.search_assist", {
    params: { industry: ctx.industryName, numbered: numberedEntries(entries) },
    outputLocale: ctx.outputLocale,
  });
  const userInstruction = rendered.messages.find((m) => m.role === "user")?.content ?? "";
  try {
    json = await ask({
      industry: ctx.industryName,
      instruction: userInstruction,
      analysisId: ctx.analysisId,
      counts: { excerpts: entries.length },
      outputLocale: ctx.outputLocale,
      messages: rendered.messages,
    });
  } catch {
    json = null;
  }
  if (!json) {
    pushUnique(warnings, "extraction_unavailable");
    return { available: false, byUrl, warnings };
  }
  const rawItems = Array.isArray(json.items) ? json.items : [];

  for (const raw of rawItems) {
    if (!isRecord(raw)) continue;
    const idx = raw.excerpt_index;
    if (!Number.isInteger(idx) || (idx as number) < 0 || (idx as number) >= entries.length) {
      pushUnique(warnings, "excerpt_index_invalid");
      continue;
    }
    const entry = entries[idx as number];
    const out = byUrl.get(entry.url);
    if (!out) continue;
    const itemUrl = typeof raw.url === "string" ? raw.url.trim() : "";
    if (itemUrl !== entry.url) {
      pushUnique(warnings, "url_mismatch");
      continue;
    }

    const quoteRaw = typeof raw.quote === "string" ? raw.quote.trim().slice(0, SEARCH_ASSIST_QUOTE_MAX_CHARS) : "";
    if (!quoteRaw) {
      out.rejectedReasons.push("quote_not_found");
      pushUnique(warnings, "quote_not_found");
      continue;
    }
    const quoteCheck = verifyQuoteInTextDetailed(quoteRaw, entry.combinedText);
    if (!quoteCheck.ok) {
      out.verifiedQuotes.push({ url: entry.url, quote: quoteRaw, verified: false });
      out.rejectedReasons.push("quote_not_found");
      pushUnique(warnings, "quote_not_found");
      continue;
    }
    out.verifiedQuotes.push({ url: entry.url, quote: quoteRaw, verified: true });

    const geoEvidence =
      typeof raw.market_geography_evidence === "string"
        ? raw.market_geography_evidence.trim().slice(0, SEARCH_ASSIST_QUOTE_MAX_CHARS)
        : "";
    if (geoEvidence && !evidenceQuoteInText(geoEvidence, entry.combinedText)) {
      out.rejectedReasons.push("quote_not_found");
      pushUnique(warnings, "quote_not_found");
      continue;
    }

    const declared =
      raw.market_geography === "domestic" || raw.market_geography === "global" ? raw.market_geography : undefined;
    const judgement = judgeCandidateGeography({ declared, evidence: geoEvidence || undefined });
    const geoMatch = geographyMatches(ctx.marketGeography, judgement.state);
    if (!geoMatch.ok) {
      const reason = geoMatch.reason ?? "scope_mismatch";
      out.rejectedReasons.push(reason);
      pushUnique(warnings, reason);
      continue;
    }

    const yearParsed = parseOptionalInteger(raw.year);
    if (yearParsed.present && !yearParsed.ok) {
      out.rejectedReasons.push("value_out_of_bounds");
      pushUnique(warnings, "value_out_of_bounds");
      continue;
    }
    const targetYearParsed = parseOptionalInteger(raw.target_year);
    if (targetYearParsed.present && !targetYearParsed.ok) {
      out.rejectedReasons.push("value_out_of_bounds");
      pushUnique(warnings, "value_out_of_bounds");
      continue;
    }
    // The +5/-4 period window applies to the base/basis year only. A forward
    // target_year (e.g. 2035 in a 2025→2035 market forecast) is a valid external
    // reference projection and remains bounded by YEAR_BOUNDS (2020–2050) and
    // the existing coherence rules (validateExternalReferenceInput accepts
    // target_year > 2026). Rejecting it here emptied reference_prefill.
    let periodReason: string | null = null;
    if (yearParsed.value !== undefined) {
      const period = checkPeriodWindow(yearParsed.value);
      if (!period.inWindow) periodReason = period.reason ?? "period_out_of_window";
    }
    if (periodReason) {
      out.rejectedReasons.push(periodReason);
      pushUnique(warnings, periodReason);
      continue;
    }

    let cagrFraction: number | undefined;
    const cagrParsed = parseOptionalCagr(raw.cagr);
    if (cagrParsed.present && !cagrParsed.ok) {
      out.rejectedReasons.push("value_out_of_bounds");
      pushUnique(warnings, "value_out_of_bounds");
      continue;
    }
    if (cagrParsed.value !== undefined) cagrFraction = cagrParsed.value;
    if (cagrFraction === undefined) {
      const cagrPctParsed = parseOptionalCagrPct(raw.external_cagr_pct ?? raw.cagr_pct);
      if (cagrPctParsed.present && !cagrPctParsed.ok) {
        out.rejectedReasons.push("value_out_of_bounds");
        pushUnique(warnings, "value_out_of_bounds");
        continue;
      }
      if (cagrPctParsed.value !== undefined) cagrFraction = cagrPctParsed.value;
    }

    let sizeB: number | undefined;
    const hasSizeFields =
      raw.value !== undefined ||
      raw.unit !== undefined ||
      raw.currency !== undefined ||
      raw.size_b !== undefined ||
      raw.fx_rate !== undefined ||
      raw.fxRate !== undefined;
    if (hasSizeFields) {
      const norm = normalizeMarketSize({
        value: raw.value ?? raw.size_b,
        unit: raw.unit,
        currency: raw.currency,
        year: raw.year,
        fxRate: raw.fx_rate ?? raw.fxRate,
        fxDate: raw.fx_date ?? raw.fxDate,
      });
      if (!norm.ok) {
        out.rejectedReasons.push(norm.reason);
        pushUnique(warnings, norm.reason);
        continue;
      }
      if (norm.sizeB < SIZE_B_BOUNDS.min || norm.sizeB > SIZE_B_BOUNDS.max) {
        out.rejectedReasons.push("value_out_of_bounds");
        pushUnique(warnings, "value_out_of_bounds");
        continue;
      }
      sizeB = norm.sizeB;
    }

    const extractionSource = sourceExtractionKind(entry.fetch, quoteRaw);
    const authority = authorityFromUrl(entry.url);
    const meta = normalizeSourceMetadata({
      publisher: raw.publisher,
      reportTitle: raw.report_title ?? raw.reportTitle ?? raw.title,
      author: raw.author,
      publishedAt: raw.published_at ?? raw.publishedAt,
      reportUrl: entry.url,
      extractionSource,
    }).metadata;
    let publisher: string | undefined;
    if (meta.publisher && evidenceQuoteInText(meta.publisher, entry.combinedText)) {
      publisher = meta.publisher;
    } else if (authority.publisher) {
      publisher = authority.publisher;
    }

    out.accepted.push({
      url: entry.url,
      quote: quoteRaw,
      ...(sizeB !== undefined ? { sizeB } : {}),
      ...(yearParsed.value !== undefined ? { year: yearParsed.value } : {}),
      ...(targetYearParsed.value !== undefined ? { targetYear: targetYearParsed.value } : {}),
      ...(cagrFraction !== undefined ? { cagrFraction } : {}),
      marketGeography: ctx.marketGeography,
      ...(publisher ? { publisher } : {}),
      ...(meta.reportTitle ? { reportTitle: meta.reportTitle } : {}),
      ...(meta.publishedAt ? { publishedAt: meta.publishedAt } : {}),
      ...(meta.author ? { author: meta.author } : {}),
      lineage: defaultLineage(),
      extractionSource,
    });
  }

  return { available: true, byUrl, warnings };
}

function itemScore(item: AcceptedItem): number {
  let score = 0;
  if (item.sizeB !== undefined) score += 4;
  if (item.year !== undefined) score += 2;
  if (item.cagrFraction !== undefined) score += 1;
  if (item.targetYear !== undefined) score += 1;
  return score;
}

function roundNumber(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function buildReferencePrefill(accepted: AcceptedItem[], ctx: AnalysisContext): ReferencePrefill {
  if (accepted.length === 0) return {};
  const ranked = [...accepted].sort((a, b) => itemScore(b) - itemScore(a));
  const best = ranked[0];
  const prefill: ReferencePrefill = {
    source_url: best.url,
    market_geography: ctx.marketGeography,
    quote: best.quote.slice(0, SEARCH_ASSIST_QUOTE_MAX_CHARS),
    notes: translateProseRef(prose("payload.s1.search_assist.prefill_note"), ctx.outputLocale),
  };
  let label = best.publisher ?? best.reportTitle ?? best.author;
  if (!label) {
    try {
      label = new URL(best.url).hostname;
    } catch {
      label = undefined;
    }
  }
  if (label) prefill.source_label = label.slice(0, 200);
  if (best.year !== undefined) prefill.base_year = best.year;
  if (best.sizeB !== undefined) prefill.base_size_b = roundNumber(best.sizeB, 6);
  if (best.targetYear !== undefined) prefill.target_year = best.targetYear;
  if (best.cagrFraction !== undefined) prefill.external_cagr_pct = roundNumber(best.cagrFraction * 100, 2);
  return prefill;
}

function candidateLineage(accepted: AcceptedItem | undefined): SourceLineage | undefined {
  return accepted ? accepted.lineage : undefined;
}

function buildCandidateFromOutcome(
  entry: SourceEntry,
  outcome: SourceOutcome | undefined,
  warnings: string[],
): SearchAssistCandidate {
  const authority = authorityFromUrl(entry.url);
  const accepted = outcome?.accepted[0];
  const verifiedQuotes = outcome?.verifiedQuotes ?? [];
  const verifiedQuote = verifiedQuotes.find((q) => q.verified) ?? verifiedQuotes[0];
  const quote = accepted?.quote ?? verifiedQuote?.quote;
  const quoteVerified = accepted ? true : Boolean(verifiedQuote?.verified);
  let skipReason: string | undefined;
  if (!accepted) {
    skipReason = outcome?.rejectedReasons[0];
    if (!skipReason && verifiedQuotes.length === 0) {
      skipReason = "quote_not_found";
      pushUnique(warnings, "quote_not_found");
    }
  }
  const publisher = accepted?.publisher ?? authority.publisher;
  const title = accepted?.reportTitle ?? entry.fetch.title ?? entry.title ?? entry.url;
  const lineage = candidateLineage(accepted) ?? (verifiedQuote ? defaultLineage() : undefined);
  return {
    title: title.slice(0, 300),
    url: entry.url,
    ...(publisher ? { publisher: publisher.slice(0, 200) } : {}),
    ...(accepted?.publishedAt ? { publishedAt: accepted.publishedAt } : {}),
    ...(quote ? { quote: quote.slice(0, SEARCH_ASSIST_QUOTE_MAX_CHARS) } : {}),
    quoteVerified,
    ...(lineage ? { lineage } : {}),
    ...(skipReason ? { skipReason } : {}),
  };
}

function dedupeQuotes(quotes: SearchAssistQuote[]): SearchAssistQuote[] {
  const seen = new Set<string>();
  const out: SearchAssistQuote[] = [];
  for (const q of quotes) {
    const quote = q.quote.slice(0, SEARCH_ASSIST_QUOTE_MAX_CHARS);
    const key = `${q.url}\n${quote}`;
    if (!quote || seen.has(key)) continue;
    seen.add(key);
    out.push({ url: q.url, quote, verified: q.verified });
    if (out.length >= 30) break;
  }
  return out;
}

function finalizeWarnings(warnings: string[]): string[] {
  const out: string[] = [];
  for (const w of warnings) {
    if (typeof w === "string" && w.trim() && !out.includes(w)) out.push(w.slice(0, 200));
    if (out.length >= 30) break;
  }
  return out;
}

function failedFetchResult(url: string, reason: NonNullable<SourceFetchResult["reason"]>): SourceFetchResult {
  return {
    url,
    finalUrl: url,
    status: "failed",
    kind: "html",
    text: "",
    tablesText: "",
    links: [],
    fetchedAt: new Date().toISOString(),
    charCount: 0,
    reason,
    untrusted: true,
  };
}

async function fetchUrlSafe(
  url: string,
  deps: SearchAssistDeps,
  respectRobots: boolean,
  remainingMs?: number,
): Promise<SourceFetchResult> {
  try {
    if (deps.fetch) return await deps.fetch(url, { respectRobots });
    const configuredTimeout = deps.fetchDeps?.timeoutMs;
    const timeoutMs =
      remainingMs !== undefined && configuredTimeout !== undefined
        ? Math.max(1, Math.min(remainingMs, configuredTimeout))
        : (remainingMs ?? configuredTimeout);
    return await fetchSource(url, {
      ...(deps.fetchDeps ?? {}),
      respectRobots,
      ...(timeoutMs !== undefined ? { timeoutMs } : {}),
    });
  } catch {
    return failedFetchResult(url, "connection_failed");
  }
}

function categoryRank(category: string): number {
  switch (category) {
    case "government_official":
      return 0;
    case "financial_disclosure":
    case "research_institute":
      return 1;
    case "broker_research":
      return 2;
    case "industry_association":
      return 3;
    case "market_research":
      return 4;
    case "trade_press":
      return 5;
    default:
      return 6;
  }
}

async function runUrlMode(
  url: string,
  ctx: AnalysisContext,
  deps: SearchAssistDeps,
  warnings: string[],
): Promise<SearchAssistResult> {
  const now = deps.now ?? (() => Date.now());
  const deadlineAt = now() + SEARCH_ASSIST_REQUEST_TIMEOUT_MS;
  // Analyst-supplied URL: treated like safe-fetch-text analyst evidence (SSRF/redirect
  // guards stay on; robots is checked only for automatic candidate fetches per D-6).
  const result = await fetchUrlSafe(url, deps, false, Math.max(1, deadlineAt - now()));
  if (result.status !== "ok") {
    const reason = result.reason ?? "inaccessible";
    if (reason === "invalid_url" || reason === "ssrf_blocked") {
      throw new SearchAssistHttpError(
        422,
        reason,
        reason === "ssrf_blocked"
          ? "The URL resolves to a private, loopback or metadata address and is blocked."
          : "The URL is not an allowed public http/https URL.",
      );
    }
    pushUnique(warnings, reason);
    return {
      candidates: [
        {
          title: url.slice(0, 300),
          url,
          quoteVerified: false,
          skipReason: reason,
        },
      ],
      reference_prefill: {},
      quotes: [],
      warnings: finalizeWarnings(warnings),
    };
  }

  const combinedText = combinedFetchedText(result);
  if (!combinedText.trim()) {
    const reason = result.kind === "pdf" ? "pdf_text_empty" : "inaccessible";
    pushUnique(warnings, reason);
    return {
      candidates: [
        {
          title: (result.title ?? url).slice(0, 300),
          url: result.finalUrl || url,
          quoteVerified: false,
          skipReason: reason,
        },
      ],
      reference_prefill: {},
      quotes: [],
      warnings: finalizeWarnings(warnings),
    };
  }

  const excerptUrl = result.finalUrl || url;
  const entry: SourceEntry = {
    url: excerptUrl,
    title: result.title ?? url,
    source: { title: result.title ?? url, url: excerptUrl, snippet: combinedText.slice(0, 400) },
    fetch: result,
    combinedText,
    tablesText: result.tablesText,
    bodyText: result.text,
    extractionSource: result.kind === "pdf" ? "pdf" : "full_text",
  };
  const extracted = await extractSourceItems([entry], ctx, deps);
  for (const w of extracted.warnings) pushUnique(warnings, w);
  if (now() > deadlineAt) pushUnique(warnings, "budget_exhausted");
  const outcome = extracted.byUrl.get(entry.url);
  const candidate = buildCandidateFromOutcome(entry, outcome, warnings);
  const accepted = outcome?.accepted ?? [];
  return {
    candidates: [candidate],
    reference_prefill: buildReferencePrefill(accepted, ctx),
    quotes: dedupeQuotes(outcome?.verifiedQuotes ?? []),
    warnings: finalizeWarnings(warnings),
  };
}

async function runKeywordsMode(
  db: Database,
  keywords: string[],
  ctx: AnalysisContext,
  deps: SearchAssistDeps,
  warnings: string[],
): Promise<SearchAssistResult> {
  const now = deps.now ?? (() => Date.now());
  const deadlineAt = now() + SEARCH_ASSIST_REQUEST_TIMEOUT_MS;
  const locale: SearchLocaleProfile = localeForMarket({
    marketGeography: ctx.marketGeography,
    countryIso: ctx.countryIso,
  });

  const playwrightFallbackAllowed = isPlaywrightProviderEnabled();
  if (!deps.research && !isWebResearchConfigured() && !playwrightFallbackAllowed) {
    pushUnique(warnings, "web_research_not_configured");
    return { candidates: [], reference_prefill: {}, quotes: [], warnings: finalizeWarnings(warnings) };
  }

  // Registry hints (active external reference domain first, then market registry hints)
  // for provider targeting, plus bounded registry Playwright fallback when APIs fail.
  // The registry is loaded from the DB (active rows) with the shipped JSON fallback,
  // so admin edits take effect on the next search-assist call.
  const sourceDomainRegistry = getActiveSourceDomainRegistry(db);
  const fromUrls = domainsFromUrls(ctx.referenceSourceUrl ? [ctx.referenceSourceUrl] : [], 4, sourceDomainRegistry);
  const marketHints = domainHintsForMarket(sourceDomainRegistry, { marketGeography: ctx.marketGeography }, 8);
  const domainHints: string[] = [];
  for (const d of [...fromUrls, ...marketHints]) {
    if (!d || domainHints.includes(d)) continue;
    domainHints.push(d);
    if (domainHints.length >= 8) break;
  }
  const fallbackCategories: SourceDomainCategory[] =
    ctx.marketGeography === "domestic"
      ? ["research_institute", "government_official", "broker_research", "market_research", "industry_association"]
      : ["government_official", "research_institute", "market_research", "financial_disclosure"];
  const fallbackDomains = domainsForMarket(ctx.marketGeography, fallbackCategories, 4, sourceDomainRegistry);

  const research =
    deps.research ??
    ((queries: string[], limit: number, optsOptions: ResearchOptions) =>
      researchSourcesDetailed(queries, limit, optsOptions));

  let researchResult: ResearchSourcesDetailed;
  try {
    researchResult = await research(keywords, SEARCH_ASSIST_MAX_CANDIDATES, {
      locale,
      maxResultsPerQuery: 5,
      queryOrigins: keywords.map(() => "extra_query"),
      deadlineAt,
      providerTimeoutMs: Math.min(15_000, SEARCH_ASSIST_REQUEST_TIMEOUT_MS),
      ...(domainHints.length > 0 ? { domainHints } : {}),
      ...(fallbackDomains.length > 0 && keywords.length > 0
        ? {
            registryFallback: {
              domains: fallbackDomains,
              baseQuery: keywords[0],
              maxQueries: 2,
            },
          }
        : {}),
    });
  } catch {
    pushUnique(warnings, "search_failed");
    return { candidates: [], reference_prefill: {}, quotes: [], warnings: finalizeWarnings(warnings) };
  }

  const providers: ProviderDiag[] = researchResult.providers ?? [];
  for (const p of providers) {
    if (p.status !== "ok") pushUnique(warnings, `provider:${p.name}:${p.status}`);
  }
  for (const cause of providerFailureCauses(providers)) pushUnique(warnings, cause);
  if (allProvidersUnavailable(providers)) pushUnique(warnings, "all_providers_unavailable");

  const seenKeys = new Set<string>();
  const uniqueSources: WebSource[] = [];
  for (const source of researchResult.sources) {
    if (!source || typeof source.url !== "string" || !source.url.trim()) continue;
    const key = canonicalUrlKey(source.url);
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    if (uniqueSources.length >= SEARCH_ASSIST_MAX_CANDIDATES) {
      pushUnique(warnings, "candidate_cap");
      break;
    }
    uniqueSources.push(source);
  }

  if (uniqueSources.length === 0) {
    return { candidates: [], reference_prefill: {}, quotes: [], warnings: finalizeWarnings(warnings) };
  }

  const rankedForFetch = uniqueSources
    .map((source, index) => {
      const authority = authorityFromUrl(source.url);
      return {
        source,
        index,
        authority,
        tier: authority.credibilityTier,
        catRank: categoryRank(authority.sourceCategory),
      };
    })
    .sort((a, b) => a.tier - b.tier || a.catRank - b.catRank || a.index - b.index);

  const fetchEntries = new Map<string, SourceEntry>();
  const fetchFailures = new Map<string, string>();
  const extractionTargets: SourceEntry[] = [];
  let fetchedCount = 0;

  for (const ranked of rankedForFetch) {
    const source = ranked.source;
    if (fetchedCount >= SEARCH_ASSIST_MAX_FETCHES || now() >= deadlineAt) {
      fetchFailures.set(source.url, "budget_exhausted");
      pushUnique(warnings, "budget_exhausted");
      continue;
    }
    fetchedCount++;
    const result = await fetchUrlSafe(source.url, deps, true, Math.max(1, deadlineAt - now()));
    if (result.status !== "ok") {
      const reason = result.reason ?? "inaccessible";
      fetchFailures.set(source.url, reason);
      pushUnique(warnings, reason);
      continue;
    }
    const combinedText = combinedFetchedText(result);
    if (!combinedText.trim()) {
      const reason = result.kind === "pdf" ? "pdf_text_empty" : "inaccessible";
      fetchFailures.set(source.url, reason);
      pushUnique(warnings, reason);
      continue;
    }
    if (now() > deadlineAt) {
      fetchFailures.set(source.url, "budget_exhausted");
      pushUnique(warnings, "budget_exhausted");
      continue;
    }
    const entry: SourceEntry = {
      url: source.url,
      title: result.title ?? source.title ?? source.url,
      source,
      fetch: result,
      combinedText,
      tablesText: result.tablesText,
      bodyText: result.text,
      extractionSource: result.kind === "pdf" ? "pdf" : "full_text",
    };
    fetchEntries.set(source.url, entry);
    extractionTargets.push(entry);
  }

  const extracted: ExtractionBatchResult = await extractSourceItems(extractionTargets, ctx, deps);
  for (const w of extracted.warnings) pushUnique(warnings, w);

  const candidates: SearchAssistCandidate[] = [];
  const acceptedAll: AcceptedItem[] = [];
  const quoteCollector: SearchAssistQuote[] = [];
  for (const source of uniqueSources) {
    const entry =
      fetchEntries.get(source.url) ??
      ({
        url: source.url,
        title: source.title ?? source.url,
        source,
        fetch: failedFetchResult(source.url, "inaccessible"),
        combinedText: "",
        tablesText: "",
        bodyText: "",
        extractionSource: "full_text",
      } satisfies SourceEntry);
    const failureReason = fetchFailures.get(source.url);
    if (failureReason && !fetchEntries.has(source.url)) {
      const authority = authorityFromUrl(source.url);
      candidates.push({
        title: (source.title ?? source.url).slice(0, 300),
        url: source.url,
        ...(authority.publisher ? { publisher: authority.publisher.slice(0, 200) } : {}),
        quoteVerified: false,
        skipReason: failureReason,
      });
      continue;
    }
    const outcome = extracted.byUrl.get(source.url);
    if (outcome) {
      acceptedAll.push(...outcome.accepted);
      quoteCollector.push(...outcome.verifiedQuotes);
    }
    candidates.push(buildCandidateFromOutcome(entry, outcome, warnings));
  }

  return {
    candidates,
    reference_prefill: buildReferencePrefill(acceptedAll, ctx),
    quotes: dedupeQuotes(quoteCollector),
    warnings: finalizeWarnings(warnings),
  };
}

// ── Route handler core (validation, audit, rate limit, orchestration) ────────

export type SearchAssistHandlerResult =
  | { status: 200; data: SearchAssistResult }
  | { status: 400 | 404 | 422 | 429; code: string; message: string; details?: Record<string, unknown> };

export async function runSearchAssist(
  db: Database,
  input: { analysisId: string; userId: string; body: unknown },
): Promise<SearchAssistHandlerResult> {
  const validated = validateSearchAssistBody(input.body);
  if (!validated.ok) {
    return { status: validated.status, code: validated.code, message: validated.message };
  }
  const ctx = loadAnalysisContext(db, input.analysisId);
  if (!ctx) {
    return { status: 404, code: "not_found", message: "Analysis not found." };
  }

  const request = validated.request;
  if (request.mode === "publisher_series") {
    const supported = supportsPublisherSeriesUrlForGeography(request.url, ctx.marketGeography);
    if (!supported.ok) {
      return {
        status: 422,
        code: supported.reason,
        message:
          supported.reason === "geography_mismatch"
            ? "This publisher adapter serves a different market geography than the analysis."
            : "Unsupported public publisher report URL.",
      };
    }
  }
  const summary = summarizeSearchAssistForAudit(request);
  appendAudit(db, {
    actor: input.userId,
    action: "market_sizing_analysis.search_assist",
    target: `${ctx.analysisId}#search-assist:${summary.mode}:n${summary.count}:${summary.hash}`,
    now: new Date().toISOString(),
  });

  const rate = checkSearchAssistRateLimit(input.userId);
  if (!rate.allowed) {
    return {
      status: 429,
      code: "rate_limited",
      message: "Too many search-assist requests. Try again shortly.",
      details: { retry_after_seconds: rate.retryAfterSeconds },
    };
  }

  const deps = testDepsOverride ?? {};
  const warnings: string[] = [];
  try {
    if (request.mode === "publisher_series") {
      const publisher_series = await inspectPublisherSeries(request.url, {
        fetch: (url, remainingMs) => fetchUrlSafe(url, deps, true, remainingMs),
        now: deps.now,
      });
      return {
        status: 200,
        data: { publisher_series, candidates: [], reference_prefill: {}, quotes: [], warnings: [] },
      };
    }
    const data =
      request.mode === "url"
        ? await runUrlMode(request.url, ctx, deps, warnings)
        : await runKeywordsMode(db, request.keywords, ctx, deps, warnings);
    return { status: 200, data };
  } catch (err) {
    if (err instanceof SearchAssistHttpError) {
      return {
        status: err.status,
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      };
    }
    throw err;
  }
}
