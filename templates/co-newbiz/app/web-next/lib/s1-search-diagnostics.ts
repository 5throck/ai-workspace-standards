// S1 search diagnostics payload (design 2026-12-15-s1-search-source-acquisition, D-10 / D-17 / §5.1).
// Pure + JSON-serializable: builder helpers return new objects, scrubbing removes secrets/bodies and
// caps query (200) / quote (500) lengths. No DB or LLM imports.
import { ulid } from "../../../db/lib/ulid.ts";
import {
  localeDiagnosticFromProfile,
  localeDiagnosticsForMarket,
  type MarketGeography,
  type SearchLocaleProfile,
  type SearchMarketContext,
} from "./s1-search-locale.ts";

export interface SearchDiagnosticsLocale {
  gl: string;
  hl: string;
  locale_fallback: boolean;
}

export interface SearchDiagnosticsProvider {
  name: string;
  status: string;
  http?: number;
  circuitOpen?: boolean;
  resultCount?: number;
}

export interface SearchDiagnosticsQuery {
  query: string;
  origin: string;
  family?: string;
  providers: SearchDiagnosticsProvider[];
  resultCount: number;
}

export interface SearchDiagnosticsSkipped {
  url?: string;
  reason: string;
  detail?: string;
}

export interface SearchDiagnosticsRound {
  round: number;
  queries: SearchDiagnosticsQuery[];
  groundedCount: number;
  skipped: SearchDiagnosticsSkipped[];
}

export interface SourceLineage {
  kind?: string;
  depth?: number;
  resolution?: string;
  verification?: string;
  [key: string]: unknown;
}

export interface SearchDiagnosticsCandidate {
  title: string;
  url: string;
  publisher?: string;
  credibilityTier?: number;
  category?: string;
  status: string;
  reason?: string;
  lineage?: SourceLineage;
  quote?: string;
}

export interface SearchDiagnosticsTotals {
  queries: number;
  candidates: number;
  fetches: number;
  groundedItems: number;
  llmExpansionCalls: number;
  durationMs: number;
}

export interface SearchDiagnostics {
  search_run_id: string;
  analysis_id?: string;
  stage?: string;
  started_at: string;
  finished_at?: string;
  geography: MarketGeography;
  locale: SearchDiagnosticsLocale;
  rounds: SearchDiagnosticsRound[];
  candidates: SearchDiagnosticsCandidate[];
  totals: SearchDiagnosticsTotals;
  failure_causes?: string[];
}

/** View shape exposed by GET /api/market-overview/analyses/[id] (D-9/D-10; derived from the latest failure). */
export interface SearchDiagnosticsView {
  failed_at?: string;
  geography: MarketGeography;
  locale: SearchDiagnosticsLocale;
  rounds: SearchDiagnosticsRound[];
  candidates: SearchDiagnosticsCandidate[];
  totals: SearchDiagnosticsTotals;
  failure_causes?: string[];
  search_run_id?: string;
}

export interface CreateSearchDiagnosticsInput {
  geography?: MarketGeography;
  ctx?: Pick<SearchMarketContext, "marketGeography" | "countryIso">;
  locale?: SearchLocaleProfile | SearchDiagnosticsLocale;
  search_run_id?: string;
  analysis_id?: string;
  stage?: string;
  started_at?: string;
  startedAtMs?: number;
  nowMs?: number;
}

export function newSearchRunId(nowMs: number = Date.now()): string {
  return ulid(nowMs);
}

function isDiagnosticLocale(value: SearchLocaleProfile | SearchDiagnosticsLocale): value is SearchDiagnosticsLocale {
  return Object.hasOwn(value, "locale_fallback");
}

function resolveLocale(
  input: Pick<CreateSearchDiagnosticsInput, "geography" | "ctx" | "locale">,
): SearchDiagnosticsLocale {
  if (input.locale) {
    if (isDiagnosticLocale(input.locale)) {
      return {
        gl: input.locale.gl,
        hl: input.locale.hl,
        locale_fallback: input.locale.locale_fallback === true,
      };
    }
    return localeDiagnosticFromProfile(input.locale);
  }
  if (input.ctx) return localeDiagnosticsForMarket(input.ctx);
  return localeDiagnosticsForMarket({ marketGeography: input.geography ?? "domestic" });
}

export function createSearchDiagnostics(input: CreateSearchDiagnosticsInput = {}): SearchDiagnostics {
  const geography = input.geography ?? input.ctx?.marketGeography ?? "domestic";
  const nowMs = input.nowMs ?? input.startedAtMs ?? Date.now();
  const startedAtMs = input.startedAtMs ?? nowMs;
  const started_at = input.started_at ?? new Date(startedAtMs).toISOString();
  const runId = input.search_run_id?.trim() || ulid(nowMs);
  return {
    search_run_id: runId,
    ...(input.analysis_id ? { analysis_id: input.analysis_id } : {}),
    ...(input.stage ? { stage: input.stage } : {}),
    started_at,
    geography,
    locale: resolveLocale(input),
    rounds: [],
    candidates: [],
    totals: {
      queries: 0,
      candidates: 0,
      fetches: 0,
      groundedItems: 0,
      llmExpansionCalls: 0,
      durationMs: 0,
    },
    failure_causes: [],
  };
}

function recomputeTotals(diag: SearchDiagnostics): SearchDiagnosticsTotals {
  return {
    ...diag.totals,
    queries: diag.rounds.reduce((n, r) => n + r.queries.length, 0),
    candidates: diag.candidates.length,
  };
}

export interface AddRoundInput {
  round: number;
  queries?: SearchDiagnosticsQuery[];
  groundedCount?: number;
  skipped?: SearchDiagnosticsSkipped[];
}

/** Insert or replace a round (by round number) and recompute query/candidate totals. */
export function addRound(
  diag: SearchDiagnostics,
  roundInput: SearchDiagnosticsRound | AddRoundInput,
): SearchDiagnostics {
  const normalized: SearchDiagnosticsRound = {
    round: roundInput.round,
    queries: [...(roundInput.queries ?? [])],
    groundedCount: roundInput.groundedCount ?? 0,
    skipped: [...(roundInput.skipped ?? [])],
  };
  const rounds = [...diag.rounds.filter((r) => r.round !== normalized.round), normalized].sort(
    (a, b) => a.round - b.round,
  );
  const next = { ...diag, rounds };
  return { ...next, totals: recomputeTotals(next) };
}

export function recordQuery(diag: SearchDiagnostics, round: number, query: SearchDiagnosticsQuery): SearchDiagnostics {
  const existing = diag.rounds.find((r) => r.round === round);
  if (!existing) return addRound(diag, { round, queries: [query] });
  const rounds = diag.rounds.map((r) => (r.round === round ? { ...r, queries: [...r.queries, query] } : r));
  const next = { ...diag, rounds };
  return { ...next, totals: recomputeTotals(next) };
}

export function recordSkipped(
  diag: SearchDiagnostics,
  round: number,
  skipped: SearchDiagnosticsSkipped | SearchDiagnosticsSkipped[],
): SearchDiagnostics {
  const items = Array.isArray(skipped) ? skipped : [skipped];
  const existing = diag.rounds.find((r) => r.round === round);
  if (!existing) return addRound(diag, { round, skipped: items });
  const rounds = diag.rounds.map((r) => (r.round === round ? { ...r, skipped: [...r.skipped, ...items] } : r));
  return { ...diag, rounds };
}

export function recordGroundedCount(diag: SearchDiagnostics, round: number, groundedCount: number): SearchDiagnostics {
  const count = Number.isFinite(groundedCount) ? Math.max(0, Math.floor(groundedCount)) : 0;
  const existing = diag.rounds.find((r) => r.round === round);
  if (!existing) return addRound(diag, { round, groundedCount: count });
  const rounds = diag.rounds.map((r) => (r.round === round ? { ...r, groundedCount: count } : r));
  return { ...diag, rounds };
}

export function recordCandidate(diag: SearchDiagnostics, candidate: SearchDiagnosticsCandidate): SearchDiagnostics {
  const candidates = [...diag.candidates, candidate];
  const next = { ...diag, candidates };
  return { ...next, totals: recomputeTotals(next) };
}

export function recordCandidates(diag: SearchDiagnostics, candidates: SearchDiagnosticsCandidate[]): SearchDiagnostics {
  if (candidates.length === 0) return diag;
  const next = { ...diag, candidates: [...diag.candidates, ...candidates] };
  return { ...next, totals: recomputeTotals(next) };
}

export function recordTotals(diag: SearchDiagnostics, patch: Partial<SearchDiagnosticsTotals>): SearchDiagnostics {
  return { ...diag, totals: { ...recomputeTotals(diag), ...patch } };
}

export function incrementTotals(
  diag: SearchDiagnostics,
  delta: Partial<Pick<SearchDiagnosticsTotals, "fetches" | "groundedItems" | "llmExpansionCalls">>,
): SearchDiagnostics {
  const base = recomputeTotals(diag);
  return {
    ...diag,
    totals: {
      ...base,
      fetches: base.fetches + (delta.fetches ?? 0),
      groundedItems: base.groundedItems + (delta.groundedItems ?? 0),
      llmExpansionCalls: base.llmExpansionCalls + (delta.llmExpansionCalls ?? 0),
    },
  };
}

export function setFailureCauses(diag: SearchDiagnostics, causes: string[]): SearchDiagnostics {
  const unique: string[] = [];
  for (const c of causes) {
    const t = c.trim();
    if (t && !unique.includes(t)) unique.push(t);
  }
  return { ...diag, failure_causes: unique };
}

// ── Helpers bridging web-research outputs into the diagnostics shape ──

export interface WebQueryProviderDiagLike {
  name: string;
  status: string;
  http?: number;
  circuitOpen?: boolean;
  resultCount?: number;
}

export interface WebQueryDiagLike {
  query: string;
  origin?: string;
  status?: string;
  resultCount?: number;
  providers?: WebQueryProviderDiagLike[];
}

export function providerDiagFromWebResearch(p: WebQueryProviderDiagLike): SearchDiagnosticsProvider {
  return {
    name: p.name,
    status: p.status,
    ...(p.http !== undefined ? { http: p.http } : {}),
    ...(p.circuitOpen !== undefined ? { circuitOpen: p.circuitOpen } : {}),
    ...(p.resultCount !== undefined ? { resultCount: p.resultCount } : {}),
  };
}

export function queryDiagFromWebResearch(
  q: WebQueryDiagLike,
  meta: { origin?: string; family?: string; resultCount?: number } = {},
): SearchDiagnosticsQuery {
  const providers = (q.providers ?? []).map(providerDiagFromWebResearch);
  const fallbackCount = providers.reduce((n, p) => n + (p.resultCount ?? 0), 0);
  return {
    query: q.query,
    origin: meta.origin ?? q.origin ?? "template",
    ...(meta.family ? { family: meta.family } : {}),
    providers,
    resultCount: meta.resultCount ?? q.resultCount ?? fallbackCount,
  };
}

export interface BuildRoundFromWebResearchInput {
  round: number;
  queryDiags: WebQueryDiagLike[];
  origins?: string[] | Record<string, string>;
  families?: string[] | Record<string, string>;
  groundedCount?: number;
  skipped?: SearchDiagnosticsSkipped[];
}

export function buildRoundFromWebResearch(input: BuildRoundFromWebResearchInput): SearchDiagnosticsRound {
  const queries = input.queryDiags.map((q, i) => {
    const origin = Array.isArray(input.origins) ? input.origins[i] : (input.origins?.[q.query] ?? q.origin);
    const family = Array.isArray(input.families) ? input.families[i] : input.families?.[q.query];
    return queryDiagFromWebResearch(q, {
      ...(origin ? { origin } : {}),
      ...(family ? { family } : {}),
    });
  });
  return {
    round: input.round,
    queries,
    groundedCount: input.groundedCount ?? 0,
    skipped: [...(input.skipped ?? [])],
  };
}

// ── Scrubbing ──

const MAX_QUERY_CHARS = 200;
const MAX_QUOTE_CHARS = 500;
const MAX_TITLE_CHARS = 300;
const MAX_REASON_CHARS = 200;
const MAX_URL_CHARS = 1000;
const MAX_TEXT_CHARS = 500;
// biome-ignore lint/suspicious/noControlCharactersInRegex: intentional control-character scrub in diagnostics
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/g;
const ZERO_WIDTH_CHARS = /[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const SENSITIVE_PARAM_RE =
  /(?:api[_-]?key|apikey|access[_-]?token|token|secret|password|passwd|pwd|authorization|auth|key|signature|sig)/i;

function redactSecrets(value: string): string {
  return value
    .replace(/\b(Bearer)\s+[A-Za-z0-9._~+/=-]{8,}/gi, "$1 [REDACTED]")
    .replace(/\b(?:tvly|sk|pk|ghp|github_pat|xox[baprs])-[A-Za-z0-9_-]{6,}/g, "[REDACTED]")
    .replace(
      /\b((?:api[_-]?key|apikey|access[_-]?token|token|secret|password|passwd|pwd|authorization|auth|key)\s*[=:]\s*)([^\s&"',;]+)/gi,
      "$1[REDACTED]",
    )
    .replace(EMAIL_RE, "[redacted-email]");
}

/** Strip control chars/zero-width, redact secrets/emails, collapse whitespace and cap length. */
export function scrubDiagnosticText(value: unknown, maxLen: number = MAX_TEXT_CHARS): string {
  if (typeof value !== "string") return "";
  let s = value.replace(CONTROL_CHARS, " ").replace(ZERO_WIDTH_CHARS, "").replace(/\s+/g, " ").trim();
  s = redactSecrets(s);
  if (s.length > maxLen) s = s.slice(0, maxLen);
  return s;
}

/** Scrub a URL for diagnostics: remove credentials and redact secret-looking query parameter values. */
export function scrubDiagnosticUrl(value: unknown): string {
  if (typeof value !== "string") return "";
  const raw = value.replace(CONTROL_CHARS, "").replace(ZERO_WIDTH_CHARS, "").trim();
  if (!raw) return "";
  let cleaned = raw;
  try {
    const u = new URL(raw);
    if (u.username || u.password) {
      u.username = "";
      u.password = "";
    }
    for (const key of new Set([...u.searchParams.keys()])) {
      if (SENSITIVE_PARAM_RE.test(key)) u.searchParams.set(key, "REDACTED");
    }
    cleaned = u.toString();
  } catch {
    // non-URL strings fall through to text redaction
  }
  cleaned = redactSecrets(cleaned);
  if (cleaned.length > MAX_URL_CHARS) cleaned = cleaned.slice(0, MAX_URL_CHARS);
  return cleaned;
}

function scrubUnknown(value: unknown, depth = 0): unknown {
  if (depth > 4) return undefined;
  if (typeof value === "string") return scrubDiagnosticText(value, MAX_TEXT_CHARS);
  if (typeof value === "number" || typeof value === "boolean" || value === null) return value;
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((v) => scrubUnknown(v, depth + 1));
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>).slice(0, 40)) {
      if (!/^[A-Za-z0-9_.-]{1,60}$/.test(k)) continue;
      const scrubbed = scrubUnknown(v, depth + 1);
      if (scrubbed !== undefined) out[k] = scrubbed;
    }
    return out;
  }
  return undefined;
}

function scrubProvider(p: SearchDiagnosticsProvider): SearchDiagnosticsProvider {
  return {
    name: scrubDiagnosticText(p.name, 40),
    status: scrubDiagnosticText(p.status, 40),
    ...(typeof p.http === "number" ? { http: p.http } : {}),
    ...(p.circuitOpen !== undefined ? { circuitOpen: p.circuitOpen } : {}),
    ...(typeof p.resultCount === "number" ? { resultCount: p.resultCount } : {}),
  };
}

function scrubQuery(q: SearchDiagnosticsQuery): SearchDiagnosticsQuery {
  return {
    query: scrubDiagnosticText(q.query, MAX_QUERY_CHARS),
    origin: scrubDiagnosticText(q.origin, 40) || "template",
    ...(q.family ? { family: scrubDiagnosticText(q.family, 80) } : {}),
    providers: (q.providers ?? []).map(scrubProvider),
    resultCount: typeof q.resultCount === "number" ? q.resultCount : 0,
  };
}

function scrubSkipped(s: SearchDiagnosticsSkipped): SearchDiagnosticsSkipped {
  return {
    ...(s.url ? { url: scrubDiagnosticUrl(s.url) } : {}),
    reason: scrubDiagnosticText(s.reason, MAX_REASON_CHARS),
    ...(s.detail ? { detail: scrubDiagnosticText(s.detail, MAX_REASON_CHARS) } : {}),
  };
}

function scrubCandidate(c: SearchDiagnosticsCandidate): SearchDiagnosticsCandidate {
  const lineage = c.lineage ? (scrubUnknown(c.lineage) as SourceLineage | undefined) : undefined;
  return {
    title: scrubDiagnosticText(c.title, MAX_TITLE_CHARS),
    url: scrubDiagnosticUrl(c.url),
    ...(c.publisher ? { publisher: scrubDiagnosticText(c.publisher, 120) } : {}),
    ...(typeof c.credibilityTier === "number" ? { credibilityTier: c.credibilityTier } : {}),
    ...(c.category ? { category: scrubDiagnosticText(c.category, 80) } : {}),
    status: scrubDiagnosticText(c.status, 40),
    ...(c.reason ? { reason: scrubDiagnosticText(c.reason, MAX_REASON_CHARS) } : {}),
    ...(lineage && Object.keys(lineage).length > 0 ? { lineage } : {}),
    ...(c.quote ? { quote: scrubDiagnosticText(c.quote, MAX_QUOTE_CHARS) } : {}),
  };
}

function scrubTotals(t: SearchDiagnosticsTotals): SearchDiagnosticsTotals {
  const n = (v: number) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
  return {
    queries: n(t.queries),
    candidates: n(t.candidates),
    fetches: n(t.fetches),
    groundedItems: n(t.groundedItems),
    llmExpansionCalls: n(t.llmExpansionCalls),
    durationMs: n(t.durationMs),
  };
}

/** Scrub the full diagnostics payload: query <=200 chars, quote <=500, no secrets/bodies/control chars. */
export function scrubSearchDiagnostics(diag: SearchDiagnostics): SearchDiagnostics {
  return {
    search_run_id: scrubDiagnosticText(diag.search_run_id, 64),
    ...(diag.analysis_id ? { analysis_id: scrubDiagnosticText(diag.analysis_id, 64) } : {}),
    ...(diag.stage ? { stage: scrubDiagnosticText(diag.stage, 40) } : {}),
    started_at: scrubDiagnosticText(diag.started_at, 40),
    ...(diag.finished_at ? { finished_at: scrubDiagnosticText(diag.finished_at, 40) } : {}),
    geography: diag.geography === "global" ? "global" : "domestic",
    locale: {
      gl: scrubDiagnosticText(diag.locale.gl, 16).toLowerCase(),
      hl: scrubDiagnosticText(diag.locale.hl, 16).toLowerCase(),
      locale_fallback: diag.locale.locale_fallback === true,
    },
    rounds: (diag.rounds ?? []).map((r) => ({
      round: Number.isFinite(r.round) ? Math.floor(r.round) : 0,
      queries: (r.queries ?? []).map(scrubQuery),
      groundedCount: Number.isFinite(r.groundedCount) ? Math.max(0, Math.floor(r.groundedCount)) : 0,
      skipped: (r.skipped ?? []).map(scrubSkipped),
    })),
    candidates: (diag.candidates ?? []).map(scrubCandidate),
    totals: scrubTotals(diag.totals),
    failure_causes: (diag.failure_causes ?? []).map((c) => scrubDiagnosticText(c, MAX_REASON_CHARS)).filter(Boolean),
  };
}

export interface FinalizeOptions {
  durationMs?: number;
}

/** Set finished_at/durationMs, recompute query/candidate totals, then scrub. */
export function finalizeSearchDiagnostics(
  diag: SearchDiagnostics,
  finishedAt?: string | number,
  opts: FinalizeOptions = {},
): SearchDiagnostics {
  const nowMs = typeof finishedAt === "number" ? finishedAt : finishedAt ? Date.parse(finishedAt) : Date.now();
  const finishedMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  const finished_at = typeof finishedAt === "string" ? finishedAt : new Date(finishedMs).toISOString();
  const startedMs = Date.parse(diag.started_at ?? "");
  const base = recomputeTotals(diag);
  const durationMs =
    opts.durationMs ??
    (Number.isFinite(startedMs) && Number.isFinite(finishedMs)
      ? Math.max(0, finishedMs - startedMs)
      : Math.max(0, base.durationMs));
  const finalized: SearchDiagnostics = {
    ...diag,
    finished_at,
    totals: { ...base, durationMs },
  };
  return scrubSearchDiagnostics(finalized);
}

export const finalize = finalizeSearchDiagnostics;
export const scrub = scrubSearchDiagnostics;
export const recordRound = addRound;
