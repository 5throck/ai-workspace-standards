// @version 1.0.0
/**
 * Citation snowballing / original-source resolver (design
 * 2026-12-15-s1-search-source-acquisition-design D-8, D-14).
 *
 * Resolves an extracted reference (explicit URL, DOI redirect, or metadata
 * search), fetches the ORIGINAL document through the SSRF-safe source fetcher,
 * verifies the citing claim quote/number against the original text, and judges
 * market geography / period window / unit from the original text evidence.
 *
 * Guard rails:
 *   - max depth 2 (depth 0 = search result document, 1 = its reference, 2 = ref of ref);
 *   - max references per document (default 5);
 *   - visited set keyed by normalized URL + DOI (cycle / duplicate blocking);
 *   - shared fetch/search budget (budget_exhausted on exhaustion);
 *   - the citing report's statement is NEVER promoted as verified original data —
 *     only a fetched original whose claim verified can produce a resolved item.
 */
import { isAllowedUrlShape } from "./safe-fetch-text.ts";
import { fetchSource, type SourceFetchResult, type SourceKind, type SourceLink } from "./source-fetch.ts";
import {
  authorityFromUrl,
  checkMarketGeography,
  checkPeriodWindow,
  evidenceQuoteInText,
  judgeMarketGeography,
  normalizeMarketSize,
  normalizeQuoteForComparison,
  textFingerprint,
  verifyQuoteInTextDetailed,
  type SourceCategory,
} from "./source-extract.ts";
import {
  extractReferences,
  MAX_REF_RAW_CHARS,
  type ExtractedReference,
  type SourceLineage,
} from "./s1-citation-extract.ts";
import { findDomainEntry, normalizeHost } from "./s1-source-domains.ts";
import type { MarketGeography } from "./market-pinning.ts";
import type { SearchLanguage } from "./s1-search-locale.ts";

export const MAX_REFERENCE_HOPS = 2;
export const MAX_REFERENCES_PER_DOCUMENT = 5;
export const DEFAULT_MAX_REFERENCE_FETCHES = 6;
export const DEFAULT_MAX_REFERENCE_SEARCHES = 4;
export const METADATA_TITLE_OVERLAP_MIN = 0.8;

export type ReferenceSkipReason =
  | "inaccessible"
  | "robots_disallowed"
  | "unresolved"
  | "quote_mismatch"
  | "scope_mismatch"
  | "budget_exhausted"
  | "duplicate_republished"
  | "already_visited"
  | "depth_limit";

export interface ReferenceSearchCandidate {
  title?: string;
  url: string;
  snippet?: string;
  publisher?: string;
  domain?: string;
  year?: number;
  publishedAt?: string;
}

export type ReferenceSearchFn = (
  query: string,
  opts: { locale: SearchLanguage; limit: number },
) => Promise<ReferenceSearchCandidate[]>;

export type ReferenceFetchFn = (url: string, opts?: { respectRobots?: boolean }) => Promise<SourceFetchResult>;

export interface CitingClaim {
  /** Short quote claimed by the citing document and expected in the original. */
  quote?: string;
  /** Numeric value claimed by the citing document and expected in the original. */
  number?: number | string;
  /** Quote from the original supporting market geography (optional). */
  geographyEvidence?: string;
  marketGeography?: MarketGeography;
  year?: number;
  /** Optional raw value fields to normalize against the original evidence. */
  value?: number;
  unit?: string;
  currency?: string;
  fxRate?: number;
  fxDate?: string;
}

export interface VerifiedOriginalItem {
  quote?: string;
  number?: number;
  sizeB?: number;
  originalUnit?: string;
  year?: number;
  marketGeography?: MarketGeography;
  verification: "quote_verified" | "text_only";
}

export interface ReferenceVerificationDecision {
  ok: boolean;
  skipReason?: ReferenceSkipReason;
  detail?: string;
  verification?: "quote_verified" | "text_only" | "unverified";
  verifiedItem?: VerifiedOriginalItem;
}

export type ReferenceVerifier = (ctx: {
  reference: ExtractedReference;
  original: SourceFetchResult;
  claim?: CitingClaim;
  marketGeography?: MarketGeography;
  baseYear?: number;
}) => Promise<ReferenceVerificationDecision> | ReferenceVerificationDecision;

export interface ReferenceResolverDeps {
  search?: ReferenceSearchFn;
  fetch?: ReferenceFetchFn;
  verify?: ReferenceVerifier;
}

export interface ReferenceResolverState {
  visited: Set<string>;
  textFingerprints: Set<string>;
  fetchesUsed: number;
  searchesUsed: number;
  maxFetches: number;
  maxSearches: number;
}

export function createReferenceResolverState(
  opts: {
    maxFetches?: number;
    maxSearches?: number;
    visitedUrls?: string[];
    visitedDois?: string[];
    seenFingerprints?: string[];
    documents?: Array<{ url?: string; doi?: string; text?: string }>;
  } = {},
): ReferenceResolverState {
  const state: ReferenceResolverState = {
    visited: new Set<string>(),
    textFingerprints: new Set<string>(opts.seenFingerprints ?? []),
    fetchesUsed: 0,
    searchesUsed: 0,
    maxFetches: opts.maxFetches ?? DEFAULT_MAX_REFERENCE_FETCHES,
    maxSearches: opts.maxSearches ?? DEFAULT_MAX_REFERENCE_SEARCHES,
  };
  for (const url of opts.visitedUrls ?? []) {
    const key = canonicalReferenceUrlKey(url);
    if (key) state.visited.add(key);
  }
  for (const doi of opts.visitedDois ?? []) {
    const norm = normalizeDoi(doi);
    if (norm) state.visited.add(`doi:${norm}`);
  }
  for (const doc of opts.documents ?? []) {
    if (doc.url) {
      const key = canonicalReferenceUrlKey(doc.url);
      if (key) state.visited.add(key);
    }
    if (doc.doi) {
      const norm = normalizeDoi(doc.doi);
      if (norm) state.visited.add(`doi:${norm}`);
    }
    if (doc.text) {
      const fp = textFingerprint(doc.text);
      if (fp) state.textFingerprints.add(fp);
    }
  }
  return state;
}

/** Normalized URL key for visited-set cycle detection (host lowercase, no www/fragment/tracking params). */
export function canonicalReferenceUrlKey(url: string): string {
  const raw = String(url ?? "").trim();
  if (!raw) return "";
  try {
    const u = new URL(raw);
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    const params = [...u.searchParams.entries()]
      .filter(([k]) => {
        const lower = k.toLowerCase();
        return !lower.startsWith("utm_") && !["gclid", "fbclid", "ref", "mc_cid", "mc_eid"].includes(lower);
      })
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    const query = params.length > 0 ? `?${params.map(([k, v]) => `${k}=${v}`).join("&")}` : "";
    const path = u.pathname.replace(/\/+$/, "") || "/";
    const port = u.port && u.port !== "80" && u.port !== "443" ? `:${u.port}` : "";
    return `${u.protocol}//${host}${port}${path}${query}`;
  } catch {
    return raw.toLowerCase();
  }
}

export function normalizeDoi(input: string | null | undefined): string | null {
  if (typeof input !== "string") return null;
  let s = input.trim().toLowerCase();
  if (!s) return null;
  s = s.replace(/^https?:\/\/(?:dx\.)?doi\.org\//, "").replace(/^doi:\s*/, "");
  const m = s.match(/^(10\.\d{4,9}\/[-._;()/:a-z0-9]+)$/);
  return m ? m[1] : null;
}

function collapse(s: string, max = MAX_REF_RAW_CHARS): string {
  return String(s ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

// ── Metadata matching (deterministic thresholds) ─────────────────────────────

export function titleTokens(title: string | null | undefined): string[] {
  if (typeof title !== "string") return [];
  const normalized = normalizeQuoteForComparison(title)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!normalized) return [];
  return normalized.split(" ").filter(Boolean);
}

/** Token overlap (Jaccard) of two titles; 1.0 = identical token sets. */
export function titleTokenOverlap(a: string | null | undefined, b: string | null | undefined): number {
  const ta = new Set(titleTokens(a));
  const tb = new Set(titleTokens(b));
  if (ta.size === 0 || tb.size === 0) return 0;
  let intersection = 0;
  for (const t of ta) if (tb.has(t)) intersection++;
  const union = ta.size + tb.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function candidateYear(candidate: ReferenceSearchCandidate): number | null {
  if (typeof candidate.year === "number" && Number.isInteger(candidate.year)) return candidate.year;
  if (typeof candidate.publishedAt === "string") {
    const m = candidate.publishedAt.match(/\b(19[5-9]\d|20\d{2}|2100)\b/);
    if (m) return Number(m[1]);
  }
  const hay = `${candidate.title ?? ""} ${candidate.snippet ?? ""} ${candidate.url ?? ""}`;
  const m = hay.match(/\b(19[5-9]\d|20\d{2}|2100)\b/);
  return m ? Number(m[1]) : null;
}

function normalizedComparable(s: string): string {
  return normalizeQuoteForComparison(s)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function publisherMatches(ref: ExtractedReference, candidate: ReferenceSearchCandidate): boolean {
  const refPub = normalizedComparable(ref.publisher ?? "");
  if (!refPub) return false;
  const candPublisher = normalizedComparable(candidate.publisher ?? "");
  if (candPublisher) {
    if (candPublisher.includes(refPub) || refPub.includes(candPublisher)) return true;
    const refTokens = new Set(refPub.split(" "));
    const candTokens = candPublisher.split(" ");
    if (candTokens.some((t) => t.length >= 2 && refTokens.has(t))) return true;
  }
  const candHost = normalizeHost(candidate.domain ?? candidate.url ?? "");
  const refHost = ref.url ? normalizeHost(ref.url) : "";
  if (
    refHost &&
    candHost &&
    (refHost === candHost || refHost.endsWith(`.${candHost}`) || candHost.endsWith(`.${refHost}`))
  ) {
    return true;
  }
  if (candHost) {
    const entry = findDomainEntry(candHost);
    if (entry) {
      const names = [entry.name.ko, entry.name.en, entry.id].map(normalizedComparable);
      if (names.some((n) => n && (n.includes(refPub) || refPub.includes(n)))) return true;
    }
    const hostLabels = candHost.split(".").filter((p) => p.length >= 3);
    const refTokens = refPub.split(" ");
    if (hostLabels.some((label) => refTokens.includes(label) || refPub.includes(label))) return true;
  }
  return false;
}

export function isMetadataMatch(
  ref: ExtractedReference,
  candidate: ReferenceSearchCandidate,
): { ok: boolean; detail?: string } {
  if (!ref.title) return { ok: false, detail: "title_missing" };
  if (!candidate.title) return { ok: false, detail: "candidate_title_missing" };
  const overlap = titleTokenOverlap(ref.title, candidate.title);
  if (overlap < METADATA_TITLE_OVERLAP_MIN) {
    return { ok: false, detail: `title_overlap:${overlap.toFixed(2)}` };
  }
  if (!ref.year) return { ok: false, detail: "year_missing" };
  const cy = candidateYear(candidate);
  if (cy !== ref.year) return { ok: false, detail: `year_mismatch:expected=${ref.year},got=${cy ?? "none"}` };
  if (ref.publisher) {
    if (!publisherMatches(ref, candidate)) return { ok: false, detail: "publisher_mismatch" };
  } else if (overlap < 0.9) {
    return { ok: false, detail: `title_overlap_insufficient_without_publisher:${overlap.toFixed(2)}` };
  }
  return { ok: true };
}

// ── Claim verification (deterministic default) ───────────────────────────────

function formatNumberPlain(n: number): string {
  if (Number.isInteger(n)) return String(n);
  const s = String(n);
  if (s.includes("e") || s.includes("E")) return n.toFixed(10).replace(/\.?0+$/, "");
  return s;
}

function withThousandsSeparators(plain: string): string {
  const [intPart, fracPart] = plain.split(".");
  const sign = intPart.startsWith("-") ? "-" : "";
  const digits = sign ? intPart.slice(1) : intPart;
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${sign}${grouped}${fracPart !== undefined ? `.${fracPart}` : ""}`;
}

function normalizeNumbersInText(text: string): string {
  return String(text ?? "")
    .normalize("NFKC")
    .replace(/(?<=\d),(?=\d{3}(?:\D|$))/g, "")
    .replace(/[\u00a0\u2000-\u200a\u202f\u205f\u3000]/g, " ");
}

function numberMatches(num: number, normalizedText: string): boolean {
  const plain = formatNumberPlain(num);
  const alts = new Set<string>([plain]);
  const comma = withThousandsSeparators(plain);
  if (comma !== plain) alts.add(comma);
  const escapedAlts = [...alts].map((a) => a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const re = new RegExp(`(?<![0-9.])(?:${escapedAlts.join("|")})(?![0-9.])`);
  return re.test(normalizedText);
}

/** Checks that a claimed number occurs in the source text (formatting-tolerant). */
export function verifyNumberInText(value: number | string, text: string): boolean {
  const normalizedText = normalizeNumbersInText(text);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return false;
    return numberMatches(value, normalizedText);
  }
  const cleaned = String(value ?? "")
    .normalize("NFKC")
    .trim();
  if (!cleaned) return false;
  const numeric = cleaned.replace(/,/g, "");
  if (/^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(numeric)) {
    const n = Number(numeric);
    if (Number.isFinite(n)) return numberMatches(n, normalizedText);
  }
  const token = normalizeQuoteForComparison(cleaned);
  return token.length > 0 && normalizeQuoteForComparison(text).includes(token);
}

/** Deterministic default verifier: quote/number present + geography/period/unit from original text. */
export function defaultVerifyReference(ctx: {
  reference: ExtractedReference;
  original: SourceFetchResult;
  claim?: CitingClaim;
  marketGeography?: MarketGeography;
  baseYear?: number;
}): ReferenceVerificationDecision {
  const { reference, original, claim } = ctx;
  const text = typeof original.text === "string" ? original.text : "";
  const normalizedText = normalizeQuoteForComparison(text);
  if (!normalizedText) return { ok: false, skipReason: "unresolved", detail: "empty_original_text" };

  let verification: "quote_verified" | "text_only" | "unverified" = "text_only";
  let quoteUsed: string | undefined;
  if (claim?.quote) {
    const quoteResult = verifyQuoteInTextDetailed(claim.quote, text);
    if (!quoteResult.ok) {
      return {
        ok: false,
        skipReason: "quote_mismatch",
        detail: `quote:${quoteResult.reason ?? "not_found"}`,
        verification: "unverified",
      };
    }
    quoteUsed = collapse(claim.quote, 500);
    verification = "quote_verified";
  }

  let numberUsed: number | undefined;
  if (claim?.number !== undefined && claim?.number !== null && claim?.number !== "") {
    if (!verifyNumberInText(claim.number, text)) {
      return { ok: false, skipReason: "quote_mismatch", detail: "number_not_found", verification: "unverified" };
    }
    const n = typeof claim.number === "number" ? claim.number : Number(String(claim.number).replace(/,/g, "").trim());
    if (Number.isFinite(n)) numberUsed = n;
  }

  // Geography — judged from the ORIGINAL text evidence, never the citing report's claim.
  const desiredGeography = ctx.marketGeography ?? claim?.marketGeography;
  let marketGeography: MarketGeography | undefined;
  if (desiredGeography) {
    let geoEvidence: string;
    if (claim?.geographyEvidence) {
      if (!evidenceQuoteInText(claim.geographyEvidence, text)) {
        return {
          ok: false,
          skipReason: "quote_mismatch",
          detail: "geography_evidence_not_found",
          verification: "unverified",
        };
      }
      geoEvidence = claim.geographyEvidence;
    } else if (claim?.quote) {
      geoEvidence = claim.quote;
    } else {
      geoEvidence = text.slice(0, 6000);
    }
    const judgment = judgeMarketGeography({ evidence: geoEvidence });
    const geoCheck = checkMarketGeography(desiredGeography, judgment.state);
    if (!geoCheck.ok) {
      return {
        ok: false,
        skipReason: "scope_mismatch",
        detail: `geography:${judgment.state}`,
        verification: "unverified",
      };
    }
    marketGeography = desiredGeography;
  }

  const yearToCheck = claim?.year ?? reference.year;
  if (yearToCheck !== undefined && yearToCheck !== null) {
    const period = checkPeriodWindow(yearToCheck);
    if (!period.inWindow) {
      return {
        ok: false,
        skipReason: "scope_mismatch",
        detail: `period_out_of_window:${period.detail ?? yearToCheck}`,
        verification: "unverified",
      };
    }
  }

  let sizeB: number | undefined;
  let originalUnit: string | undefined;
  if (claim?.value !== undefined && claim?.value !== null) {
    const normalized = normalizeMarketSize({
      value: claim.value,
      unit: claim.unit,
      currency: claim.currency,
      year: yearToCheck,
      fxRate: claim.fxRate,
      fxDate: claim.fxDate,
    });
    if (!normalized.ok) {
      return {
        ok: false,
        skipReason: "scope_mismatch",
        detail: `unit:${normalized.reason}`,
        verification: "unverified",
      };
    }
    sizeB = normalized.sizeB;
    originalUnit = normalized.originalUnit;
  }

  const verifiedItem: VerifiedOriginalItem = {
    ...(quoteUsed ? { quote: quoteUsed } : {}),
    ...(numberUsed !== undefined ? { number: numberUsed } : {}),
    ...(sizeB !== undefined ? { sizeB, ...(originalUnit ? { originalUnit } : {}) } : {}),
    ...(yearToCheck !== undefined && yearToCheck !== null ? { year: yearToCheck } : {}),
    ...(marketGeography ? { marketGeography } : {}),
    verification: verification === "quote_verified" ? "quote_verified" : "text_only",
  };
  return {
    ok: true,
    verification: verifiedItem.verification,
    verifiedItem,
  };
}

// ── Resolution ───────────────────────────────────────────────────────────────

export interface ResolvedOriginalSummary {
  url: string;
  finalUrl: string;
  title?: string;
  kind: SourceKind;
  fetchedAt: string;
  charCount: number;
  publisher?: string;
  sourceCategory?: SourceCategory;
  credibilityTier?: number;
}

export interface ResolvedReference {
  reference: ExtractedReference;
  status: "resolved" | "skipped";
  skipReason?: ReferenceSkipReason;
  detail?: string;
  /** Requested target URL (explicit URL, DOI redirect URL, or matched search result). */
  url?: string;
  finalUrl?: string;
  resolution: SourceLineage["resolution"];
  lineage: SourceLineage;
  original?: ResolvedOriginalSummary;
  verifiedItem?: VerifiedOriginalItem;
}

export interface CitingDocumentInput {
  url: string;
  label?: string;
  title?: string;
  text?: string;
  links?: SourceLink[];
  publishedAt?: string;
  publisherDomain?: string;
}

export interface ResolveReferenceInput {
  reference: ExtractedReference;
  citingDocument: CitingDocumentInput;
  /** Depth of the citing document (0 = direct search result). */
  depth: number;
  claim?: CitingClaim;
  marketGeography?: MarketGeography;
  baseYear?: number;
  locale?: SearchLanguage;
  searchLimit?: number;
}

export interface ResolveReferencesInput {
  citingDocument: CitingDocumentInput & { depth: number; text: string };
  /** Pre-extracted references; when omitted extractReferences is called. */
  references?: ExtractedReference[];
  claim?: CitingClaim;
  marketGeography?: MarketGeography;
  baseYear?: number;
  locale?: SearchLanguage;
  maxRefs?: number;
  keywords?: string[];
  searchLimit?: number;
}

export interface ResolveReferencesResult {
  references: ExtractedReference[];
  resolved: ResolvedReference[];
  skipped: ResolvedReference[];
  /** Only resolved (original-source verified) items — unresolved never enters this pool. */
  verifiedItems: Array<{
    reference: ExtractedReference;
    lineage: SourceLineage;
    original: ResolvedOriginalSummary;
    verifiedItem: VerifiedOriginalItem;
  }>;
}

function failReasonFromFetch(original: SourceFetchResult): ReferenceSkipReason {
  if (original.reason === "robots_disallowed") return "robots_disallowed";
  return "inaccessible";
}

function buildLineage(
  input: ResolveReferenceInput,
  resolution: SourceLineage["resolution"],
  verification: SourceLineage["verification"],
  depth: 1 | 2,
): SourceLineage {
  const quote = input.claim?.quote ?? input.reference.evidenceQuote;
  const label = input.citingDocument.label ?? input.citingDocument.title;
  return {
    kind: "cited_reference",
    depth,
    ...(input.citingDocument.url ? { citedFromUrl: input.citingDocument.url } : {}),
    ...(label ? { citedFromLabel: collapse(label, 300) } : {}),
    ...(quote ? { citedFromQuote: collapse(quote, 500) } : {}),
    ...(input.reference.raw ? { referenceRaw: collapse(input.reference.raw, MAX_REF_RAW_CHARS) } : {}),
    resolution,
    verification,
  };
}

function defaultResolveFetch(): ReferenceFetchFn {
  return (url, opts) => fetchSource(url, { respectRobots: opts?.respectRobots ?? true });
}

const DEFAULT_SEARCH_LIMIT = 5;

/**
 * Resolves a single reference against its original source. Never throws —
 * failures come back as status "skipped" with a short skipReason and lineage.
 */
export async function resolveReference(
  input: ResolveReferenceInput,
  deps: ReferenceResolverDeps = {},
  state: ReferenceResolverState = createReferenceResolverState(),
): Promise<ResolvedReference> {
  const ref = input.reference;
  const citingDepth = Number.isFinite(input.depth)
    ? Math.max(0, Math.min(MAX_REFERENCE_HOPS, Math.floor(input.depth)))
    : 0;
  const depth = Math.min(MAX_REFERENCE_HOPS, citingDepth + 1) as 1 | 2;

  const skipped = (
    reason: ReferenceSkipReason,
    detail: string | undefined,
    resolution: SourceLineage["resolution"],
    verification: SourceLineage["verification"] = "unverified",
    extra: { url?: string; finalUrl?: string } = {},
  ): ResolvedReference => ({
    reference: ref,
    status: "skipped",
    skipReason: reason,
    ...(detail ? { detail } : {}),
    ...(extra.url ? { url: extra.url } : {}),
    ...(extra.finalUrl ? { finalUrl: extra.finalUrl } : {}),
    resolution,
    lineage: buildLineage(input, resolution, verification, depth),
  });

  if (citingDepth >= MAX_REFERENCE_HOPS) {
    return skipped("depth_limit", `max reference depth ${MAX_REFERENCE_HOPS}`, "unresolved");
  }

  // 1. Determine URL/DOI target or metadata search.
  let resolution: SourceLineage["resolution"] = "unresolved";
  let targetUrl: string | null = null;
  let doi: string | null = null;
  let attemptedDetail: string | undefined;

  if (ref.url && isAllowedUrlShape(ref.url)) {
    const doiFromUrl = ref.url.match(/(?:doi\.org\/)(10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+)/i);
    if (doiFromUrl) {
      doi = normalizeDoi(doiFromUrl[1]);
      resolution = "doi";
      targetUrl = doi ? `https://doi.org/${doi}` : null;
      if (!doi) attemptedDetail = "invalid_doi";
    } else {
      resolution = "explicit_url";
      targetUrl = ref.url;
    }
  } else if (ref.doi) {
    const normDoi = normalizeDoi(ref.doi);
    if (normDoi) {
      doi = normDoi;
      resolution = "doi";
      targetUrl = `https://doi.org/${doi}`;
    } else {
      attemptedDetail = "invalid_doi";
    }
  }

  if (!targetUrl) {
    const searchFn = deps.search;
    if (!searchFn) {
      return skipped("unresolved", attemptedDetail ?? "no_url_or_doi", resolution, "unverified");
    }
    if (state.searchesUsed >= state.maxSearches) {
      return skipped("budget_exhausted", "search_budget", "unresolved");
    }
    const queryParts = [
      ref.title,
      ...(ref.authors ?? []),
      ref.publisher,
      ref.year ? String(ref.year) : undefined,
    ].filter((x): x is string => typeof x === "string" && x.trim() !== "");
    const query = collapse(queryParts.join(" "), 200) || collapse(ref.raw, 200);
    if (!query) return skipped("unresolved", attemptedDetail ?? "empty_search_query", "unresolved");
    const locale: SearchLanguage =
      input.locale ??
      (input.citingDocument.publisherDomain?.toLowerCase().endsWith(".kr") || /[\uAC00-\uD7A3]/.test(ref.raw)
        ? "ko"
        : "en");
    state.searchesUsed += 1;
    let candidates: ReferenceSearchCandidate[] = [];
    try {
      candidates = await searchFn(query, { locale, limit: input.searchLimit ?? DEFAULT_SEARCH_LIMIT });
    } catch {
      return skipped("unresolved", "search_failed", "unresolved");
    }
    let matched: ReferenceSearchCandidate | null = null;
    for (const candidate of Array.isArray(candidates) ? candidates : []) {
      if (!candidate || typeof candidate.url !== "string" || !isAllowedUrlShape(candidate.url)) continue;
      const check = isMetadataMatch(ref, candidate);
      if (check.ok) {
        matched = candidate;
        break;
      }
    }
    if (!matched) return skipped("unresolved", "metadata_no_match", "unresolved");
    resolution = "metadata_search";
    targetUrl = matched.url;
  }

  // 2. Cycle / duplicate check (visited normalized URL + DOI).
  const targetUrlKey = canonicalReferenceUrlKey(targetUrl);
  const doiKey = doi ? `doi:${doi}` : null;
  const citingUrlKey = input.citingDocument.url ? canonicalReferenceUrlKey(input.citingDocument.url) : "";
  if (
    (targetUrlKey && targetUrlKey === citingUrlKey) ||
    state.visited.has(targetUrlKey) ||
    (doiKey !== null && state.visited.has(doiKey))
  ) {
    return skipped("already_visited", "already visited / cycle", resolution, "unverified", { url: targetUrl });
  }

  // 3. Fetch budget + fetch the original through the guarded fetcher.
  if (state.fetchesUsed >= state.maxFetches) {
    return skipped("budget_exhausted", "fetch_budget", resolution, "unverified", { url: targetUrl });
  }
  state.fetchesUsed += 1;
  state.visited.add(targetUrlKey);
  if (doiKey) state.visited.add(doiKey);

  const fetchFn = deps.fetch ?? defaultResolveFetch();
  let original: SourceFetchResult;
  try {
    original = await fetchFn(targetUrl, { respectRobots: true });
  } catch {
    return skipped("inaccessible", "fetch_failed", resolution, "unverified", { url: targetUrl });
  }
  if (!original || typeof original !== "object") {
    return skipped("inaccessible", "fetch_failed", resolution, "unverified", { url: targetUrl });
  }
  const finalUrl = typeof original.finalUrl === "string" && original.finalUrl ? original.finalUrl : targetUrl;
  if (original.status !== "ok") {
    const reason = failReasonFromFetch(original);
    return skipped(reason, original.reason ?? "fetch_failed", resolution, "unverified", { url: targetUrl, finalUrl });
  }
  const finalKey = canonicalReferenceUrlKey(finalUrl);
  if (finalKey) state.visited.add(finalKey);
  if (doi && finalKey.startsWith("https://doi.org/")) state.visited.add(doiKey as string);

  // Duplicate-republished check on original text fingerprint.
  const fp = textFingerprint(original.text);
  if (fp && state.textFingerprints.has(fp)) {
    return skipped(
      "duplicate_republished",
      "same text fingerprint as an already-visited document",
      resolution,
      "unverified",
      {
        url: targetUrl,
        finalUrl,
      },
    );
  }
  const citingFp = input.citingDocument.text ? textFingerprint(input.citingDocument.text) : null;
  if (fp && citingFp && fp === citingFp) {
    return skipped("duplicate_republished", "same text fingerprint as citing document", resolution, "unverified", {
      url: targetUrl,
      finalUrl,
    });
  }
  if (fp) state.textFingerprints.add(fp);

  // Identity sanity check: when both titles exist, reject a clearly different document.
  if (ref.title && original.title) {
    const overlap = titleTokenOverlap(ref.title, original.title);
    if (overlap < 0.25) {
      return skipped("unresolved", `identity_mismatch:${overlap.toFixed(2)}`, resolution, "unverified", {
        url: targetUrl,
        finalUrl,
      });
    }
  }

  // 4. Verify citing claim against the ORIGINAL text + judge scope/period/unit.
  let decision: ReferenceVerificationDecision;
  try {
    decision = deps.verify
      ? await deps.verify({
          reference: ref,
          original,
          claim: input.claim,
          marketGeography: input.marketGeography,
          baseYear: input.baseYear,
        })
      : defaultVerifyReference({
          reference: ref,
          original,
          claim: input.claim,
          marketGeography: input.marketGeography,
          baseYear: input.baseYear,
        });
  } catch {
    return skipped("unresolved", "verify_failed", resolution, "unverified", { url: targetUrl, finalUrl });
  }
  if (!decision.ok) {
    return skipped(
      decision.skipReason ?? "quote_mismatch",
      decision.detail,
      resolution,
      decision.verification ?? "unverified",
      { url: targetUrl, finalUrl },
    );
  }
  const verification: SourceLineage["verification"] = decision.verification ?? "quote_verified";
  const lineage = buildLineage(input, resolution, verification, depth);

  const authority = authorityFromUrl(original.finalUrl || finalUrl);
  const originalSummary: ResolvedOriginalSummary = {
    url: original.url || targetUrl,
    finalUrl: original.finalUrl || finalUrl,
    ...(original.title ? { title: original.title } : {}),
    kind: original.kind,
    fetchedAt: original.fetchedAt,
    charCount: original.charCount,
    ...(authority.publisher ? { publisher: authority.publisher } : {}),
    sourceCategory: authority.sourceCategory,
    credibilityTier: authority.credibilityTier,
  };

  return {
    reference: ref,
    status: "resolved",
    url: targetUrl,
    finalUrl: original.finalUrl || finalUrl,
    resolution,
    lineage,
    original: originalSummary,
    ...(decision.verifiedItem ? { verifiedItem: decision.verifiedItem } : {}),
  };
}

/**
 * Resolves all references extracted from one fetched document (max 5 by
 * default, depth < 2). Shares visited set, fingerprints and fetch/search budget
 * through `state`.
 */
export async function resolveReferencesForDocument(
  input: ResolveReferencesInput,
  deps: ReferenceResolverDeps = {},
  state: ReferenceResolverState = createReferenceResolverState(),
): Promise<ResolveReferencesResult> {
  const citing = input.citingDocument;
  const depth = Number.isFinite(citing.depth) ? Math.max(0, Math.min(MAX_REFERENCE_HOPS, Math.floor(citing.depth))) : 0;
  const maxRefs = Math.max(0, input.maxRefs ?? MAX_REFERENCES_PER_DOCUMENT);
  if (depth >= MAX_REFERENCE_HOPS || maxRefs === 0) {
    return { references: [], resolved: [], skipped: [], verifiedItems: [] };
  }
  if (citing.url) {
    const key = canonicalReferenceUrlKey(citing.url);
    if (key) state.visited.add(key);
  }
  if (citing.text) {
    const fp = textFingerprint(citing.text);
    if (fp) state.textFingerprints.add(fp);
  }
  const references = (
    input.references ??
    extractReferences({
      text: citing.text,
      links: citing.links ?? [],
      publisherDomain: citing.publisherDomain,
      maxRefs,
      keywords: input.keywords,
      baseYear: input.baseYear,
    })
  ).slice(0, maxRefs);

  const resolved: ResolvedReference[] = [];
  const skipped: ResolvedReference[] = [];
  const verifiedItems: ResolveReferencesResult["verifiedItems"] = [];
  for (const reference of references) {
    const result = await resolveReference(
      {
        reference,
        citingDocument: citing,
        depth,
        claim: input.claim,
        marketGeography: input.marketGeography,
        baseYear: input.baseYear,
        locale: input.locale,
        searchLimit: input.searchLimit,
      },
      deps,
      state,
    );
    if (result.status === "resolved") {
      resolved.push(result);
      if (result.original && result.verifiedItem) {
        verifiedItems.push({
          reference,
          lineage: result.lineage,
          original: result.original,
          verifiedItem: result.verifiedItem,
        });
      }
    } else {
      skipped.push(result);
    }
  }
  return { references, resolved, skipped, verifiedItems };
}
