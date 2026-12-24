// @version 1.0.0
/**
 * Pure extraction helpers for S1 source acquisition (design
 * 2026-12-15-s1-search-source-acquisition-design D-5, D-6, D-7).
 *
 * No DB, no I/O, no network, no LLM imports. All quote / unit / metadata
 * validation is deterministic so the pipeline and tests answer to one rule.
 */
import sourceExtractData from "./source-extract.data.json";
import {
  geographyMatches,
  judgeCandidateGeography,
  periodHorizonBreach,
  periodTooFarDetail,
  type CandidateGeographyInput,
  type GeographyJudgement,
  type GeographyState,
  type MarketGeography,
} from "./market-pinning.ts";
import {
  categoryForHost,
  credibilityTierForHost,
  findDomainEntry,
  normalizeHost,
  type SourceDomainCategory,
} from "./s1-source-domains.ts";

// ── Quote normalization & verification ───────────────────────────────────────

export const QUOTE_MIN_CHARS = 20;
export const QUOTE_MIN_WORDS = 4;
export const QUOTE_MAX_CHARS = 500;

export type QuoteVerificationReason = "empty" | "too_short" | "too_long" | "trivial_phrase" | "not_found";

export interface QuoteVerificationResult {
  ok: boolean;
  reason?: QuoteVerificationReason;
}

/** Normalization shared by quote verification and citation evidence checks. */
export function normalizeQuoteForComparison(input: string): string {
  if (typeof input !== "string") return "";
  return input
    .normalize("NFKC")
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, "")
    .replace(/[\u2018\u2019\u201a\u201b\u2032`\u00b4]/g, "'")
    .replace(/[\u201c\u201d\u201e\u201f\u2033\u00ab\u00bb\u300c\u300d\u300e\u300f]/g, '"')
    .replace(/[\u2010\u2011\u2012\u2013\u2014\u2015\u2212]/g, "-")
    .replace(/[\s\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]+/g, " ")
    .trim()
    .toLowerCase();
}

const TRIVIAL_QUOTES: ReadonlySet<string> = new Set(sourceExtractData.trivialQuotes);

function nonSpaceLength(s: string): number {
  return [...s.replace(/\s+/g, "")].length;
}

function wordCount(s: string): number {
  return s.trim() ? s.trim().split(/\s+/).length : 0;
}

/** Detailed quote verification: length limits, trivial-phrase rejection, normalized substring containment. */
export function verifyQuoteInTextDetailed(quote: string, text: string): QuoteVerificationResult {
  if (typeof quote !== "string" || typeof text !== "string") return { ok: false, reason: "empty" };
  const rawTrimmed = quote.trim();
  if (!rawTrimmed) return { ok: false, reason: "empty" };
  if (rawTrimmed.length > QUOTE_MAX_CHARS) return { ok: false, reason: "too_long" };
  const normalizedQuote = normalizeQuoteForComparison(rawTrimmed);
  if (!normalizedQuote) return { ok: false, reason: "empty" };
  if (normalizedQuote.length > QUOTE_MAX_CHARS) return { ok: false, reason: "too_long" };
  const lettersOnly = normalizedQuote
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  if (TRIVIAL_QUOTES.has(lettersOnly) || TRIVIAL_QUOTES.has(normalizedQuote)) {
    return { ok: false, reason: "trivial_phrase" };
  }
  if (nonSpaceLength(normalizedQuote) < QUOTE_MIN_CHARS && wordCount(normalizedQuote) < QUOTE_MIN_WORDS) {
    return { ok: false, reason: "too_short" };
  }
  const normalizedText = normalizeQuoteForComparison(text);
  if (!normalizedText) return { ok: false, reason: "not_found" };
  if (!normalizedText.includes(normalizedQuote)) return { ok: false, reason: "not_found" };
  return { ok: true };
}

/**
 * Verifies a short quote against source text after whitespace/quote/dash/unicode
 * normalization. Enforces minimum length (20 non-space chars or 4 words), max
 * 500 chars, and rejects trivial phrases such as "market size".
 */
export function verifyQuoteInText(quote: string, text: string): boolean {
  return verifyQuoteInTextDetailed(quote, text).ok;
}

/**
 * Relaxed normalized substring check for evidenceQuote fields (which are often
 * shorter than a claim quote, e.g. "IEA (2025)" or a heading). Still requires
 * a real occurrence in the source text — no length heuristic beyond non-empty.
 */
export function evidenceQuoteInText(evidenceQuote: string, text: string): boolean {
  if (typeof evidenceQuote !== "string" || typeof text !== "string") return false;
  const q = normalizeQuoteForComparison(evidenceQuote);
  if (nonSpaceLength(q) < 4) return false;
  const t = normalizeQuoteForComparison(text);
  if (!t) return false;
  return t.includes(q);
}

// ── Market size / unit / currency normalization (D-7) ────────────────────────

export const MARKET_SIZE_UNITS = [
  "usd_b",
  "usd_m",
  "usd_k",
  "krw_b",
  "krw_m",
  "krw_eok",
  "eur_b",
  "eur_m",
  "eur_k",
  "jpy_b",
  "jpy_m",
  "jpy_k",
  "cny_b",
  "cny_m",
  "cny_k",
  "gbp_b",
  "gbp_m",
  "gbp_k",
] as const;
export type MarketSizeUnit = (typeof MARKET_SIZE_UNITS)[number];

export type MarketSizeFailureReason =
  | "value_invalid"
  | "year_invalid"
  | "unit_unsupported"
  | "currency_mismatch"
  | "fx_rate_missing"
  | "fx_date_missing"
  | "fx_rate_invalid"
  | "fx_date_invalid";

export interface MarketSizeInput {
  value: unknown;
  unit?: unknown;
  currency?: unknown;
  year?: unknown;
  /** KRW units: KRW per 1 USD. Other non-USD units: USD per 1 unit of the currency. */
  fxRate?: unknown;
  /** YYYY-MM or YYYY-MM-DD (date the fxRate was quoted). */
  fxDate?: unknown;
}

export interface NormalizedMarketSize {
  ok: true;
  /** Size converted to USD billions. */
  sizeB: number;
  originalValue: number;
  originalUnit: MarketSizeUnit;
  currency: "USD";
  year?: number;
  fxRate?: number;
  fxDate?: string;
}

export interface NormalizedMarketSizeFailure {
  ok: false;
  reason: MarketSizeFailureReason;
}

export type NormalizeMarketSizeResult = NormalizedMarketSize | NormalizedMarketSizeFailure;

const CURRENCY_TOKEN_ALIASES: ReadonlyArray<[string, string]> =
  sourceExtractData.currencyTokenAliases as unknown as ReadonlyArray<[string, string]>;

const MAGNITUDE_TOKENS: ReadonlyArray<[string, "b" | "m" | "k" | "eok"]> =
  sourceExtractData.magnitudeTokens as unknown as ReadonlyArray<[string, "b" | "m" | "k" | "eok"]>;

const CANONICAL_UNIT_RE = /^(usd|krw|eur|jpy|cny|gbp)_(b|m|k|eok)$/;

interface ResolvedUnit {
  ok: true;
  unit: MarketSizeUnit;
  currency: string;
}
interface ResolvedUnitFailure {
  ok: false;
  reason: MarketSizeFailureReason;
}

function compactUnitString(v: string): string {
  return v
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s(),[\]{}"']/g, "");
}

function lookupCurrencyToken(token: string): string | null {
  const compact = compactUnitString(token);
  if (!compact) return null;
  for (const [alias, code] of CURRENCY_TOKEN_ALIASES) {
    if (compact === alias) return code;
  }
  return null;
}

function resolveUnit(unitRaw: unknown, currencyRaw: unknown): ResolvedUnit | ResolvedUnitFailure {
  const unitStr = typeof unitRaw === "string" ? unitRaw.trim() : "";
  const curStr = typeof currencyRaw === "string" ? currencyRaw.trim() : "";
  let declaredCurrency: string | null = null;
  if (curStr) {
    declaredCurrency = lookupCurrencyToken(curStr);
    if (!declaredCurrency) return { ok: false, reason: "unit_unsupported" };
  }
  if (!unitStr) {
    // Legacy schema compatibility: unitless / USD means USD billions.
    if (!declaredCurrency || declaredCurrency === "USD") {
      return { ok: true, unit: "usd_b", currency: "USD" };
    }
    return { ok: false, reason: "unit_unsupported" };
  }
  const compact = compactUnitString(unitStr);
  if (!compact) {
    if (!declaredCurrency || declaredCurrency === "USD") return { ok: true, unit: "usd_b", currency: "USD" };
    return { ok: false, reason: "unit_unsupported" };
  }

  const direct = compact.match(CANONICAL_UNIT_RE);
  if (direct) {
    const currency = direct[1].toUpperCase();
    const magnitude = direct[2];
    if (magnitude === "eok" && currency !== "KRW") return { ok: false, reason: "unit_unsupported" };
    if (declaredCurrency && declaredCurrency !== currency) return { ok: false, reason: "currency_mismatch" };
    return { ok: true, unit: compact as MarketSizeUnit, currency };
  }

  let rest = compact;
  let magnitude: "b" | "m" | "k" | "eok" | null = null;
  for (const [token, mag] of MAGNITUDE_TOKENS) {
    if (rest.includes(token)) {
      magnitude = mag;
      rest = rest.replace(token, "");
      break;
    }
  }
  let tokenCurrency: string | null = null;
  for (const [token, code] of CURRENCY_TOKEN_ALIASES) {
    if (rest.includes(token)) {
      tokenCurrency = code;
      rest = rest.replace(token, "");
      break;
    }
  }
  if (rest !== "") return { ok: false, reason: "unit_unsupported" };

  if (!magnitude) {
    if (tokenCurrency === "USD" || (!tokenCurrency && declaredCurrency === "USD")) {
      if (declaredCurrency && tokenCurrency && declaredCurrency !== tokenCurrency) {
        return { ok: false, reason: "currency_mismatch" };
      }
      return { ok: true, unit: "usd_b", currency: "USD" };
    }
    return { ok: false, reason: "unit_unsupported" };
  }
  if (declaredCurrency && tokenCurrency && declaredCurrency !== tokenCurrency) {
    return { ok: false, reason: "currency_mismatch" };
  }
  let currency = declaredCurrency ?? tokenCurrency;
  if (!currency) currency = magnitude === "eok" ? "KRW" : "USD";
  if (magnitude === "eok" && currency !== "KRW") return { ok: false, reason: "unit_unsupported" };
  const canonical = `${currency.toLowerCase()}_${magnitude}`;
  if (!CANONICAL_UNIT_RE.test(canonical)) return { ok: false, reason: "unit_unsupported" };
  return { ok: true, unit: canonical as MarketSizeUnit, currency };
}

function parseNumberLike(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string") {
    const cleaned = v.normalize("NFKC").replace(/,/g, "").replace(/[\s_]/g, "").trim();
    if (!cleaned || !/^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(cleaned)) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

const FX_DATE_RE = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/;

function isValidFxDate(v: string): boolean {
  const m = v.match(FX_DATE_RE);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (year < 1900 || year > 2100 || month < 1 || month > 12) return false;
  if (m[3] !== undefined) {
    const day = Number(m[3]);
    if (day < 1 || day > 31) return false;
    const d = new Date(Date.UTC(year, month - 1, day));
    if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return false;
  }
  return true;
}

/**
 * Normalizes a market-size value into USD billions with explicit unit/currency
 * and fx metadata. Non-USD conversions require BOTH fxRate and fxDate —
 * arbitrary or remembered rates are rejected (fx_rate_missing / fx_date_missing).
 */
export function normalizeMarketSize(input: MarketSizeInput): NormalizeMarketSizeResult {
  if (!input || typeof input !== "object") return { ok: false, reason: "value_invalid" };
  const value = parseNumberLike(input.value);
  if (value === null || value <= 0) return { ok: false, reason: "value_invalid" };

  let year: number | undefined;
  if (input.year !== undefined && input.year !== null && input.year !== "") {
    const y = parseNumberLike(input.year);
    if (y === null || !Number.isInteger(y) || y < 1900 || y > 2100) {
      return { ok: false, reason: "year_invalid" };
    }
    year = y;
  }

  const unitRes = resolveUnit(input.unit, input.currency);
  if (!unitRes.ok) return unitRes;
  const { unit, currency } = unitRes;
  const [curLower, magnitude] = unit.split("_") as [string, "b" | "m" | "k" | "eok"];

  let sourceAmount: number;
  if (magnitude === "b") sourceAmount = value * 1e9;
  else if (magnitude === "m") sourceAmount = value * 1e6;
  else if (magnitude === "k") sourceAmount = value * 1e3;
  else sourceAmount = value * 1e8; // eok (억 = 10^8)

  if (curLower === "usd") {
    const sizeB = sourceAmount / 1e9;
    if (!Number.isFinite(sizeB)) return { ok: false, reason: "value_invalid" };
    return {
      ok: true,
      sizeB,
      originalValue: value,
      originalUnit: unit,
      currency: "USD",
      ...(year !== undefined ? { year } : {}),
    };
  }

  // Non-USD: require both fxRate and fxDate (no implicit exchange rate).
  const rateRaw = input.fxRate;
  const dateRaw = input.fxDate;
  if (rateRaw === undefined || rateRaw === null || (typeof rateRaw === "string" && rateRaw.trim() === "")) {
    return { ok: false, reason: "fx_rate_missing" };
  }
  if (dateRaw === undefined || dateRaw === null || (typeof dateRaw === "string" && dateRaw.trim() === "")) {
    return { ok: false, reason: "fx_date_missing" };
  }
  const fxRate = parseNumberLike(rateRaw);
  if (fxRate === null || !(fxRate > 0)) return { ok: false, reason: "fx_rate_invalid" };
  const fxDate = typeof dateRaw === "string" ? dateRaw.trim() : "";
  if (!fxDate || !isValidFxDate(fxDate)) return { ok: false, reason: "fx_date_invalid" };

  let sizeB: number;
  if (currency === "KRW") {
    // fxRate is KRW per 1 USD.
    sizeB = sourceAmount / fxRate / 1e9;
  } else {
    // fxRate is USD per 1 unit of the source currency.
    sizeB = (sourceAmount * fxRate) / 1e9;
  }
  if (!Number.isFinite(sizeB)) return { ok: false, reason: "value_invalid" };
  return {
    ok: true,
    sizeB,
    originalValue: value,
    originalUnit: unit,
    currency: "USD",
    ...(year !== undefined ? { year } : {}),
    fxRate,
    fxDate,
  };
}

// ── Source metadata normalization / validation (D-5) ─────────────────────────

export const EXTRACTION_SOURCES = ["snippet", "full_text", "pdf", "table"] as const;
export type ExtractionSource = (typeof EXTRACTION_SOURCES)[number];

export interface RawSourceMetadata {
  publisher?: unknown;
  reportTitle?: unknown;
  title?: unknown;
  author?: unknown;
  authors?: unknown;
  publishedAt?: unknown;
  reportUrl?: unknown;
  url?: unknown;
  extractionSource?: unknown;
  credibilityTier?: unknown;
  sourceCategory?: unknown;
}

export interface NormalizedSourceMetadata {
  publisher?: string;
  reportTitle?: string;
  author?: string;
  publishedAt?: string;
  reportUrl?: string;
  extractionSource: ExtractionSource;
  credibilityTier?: number;
  sourceCategory?: SourceCategory;
}

export type SourceCategory = SourceDomainCategory;

export interface MetadataNormalizationResult {
  metadata: NormalizedSourceMetadata;
  valid: boolean;
  issues: string[];
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: strip control/zero-width chars from untrusted text
const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;

function cleanMetaString(v: unknown, maxLen: number): string | undefined {
  if (typeof v !== "string") return undefined;
  const cleaned = v.normalize("NFKC").replace(CONTROL_CHARS_RE, " ").replace(/\s+/g, " ").trim().slice(0, maxLen);
  return cleaned || undefined;
}

function normalizePublishedAt(raw: unknown): string | undefined {
  const s = cleanMetaString(raw, 64);
  if (!s) return undefined;
  let m = s.match(/^(\d{4})[-./](\d{1,2})(?:[-./](\d{1,2}))?$/);
  if (!m) m = s.match(/^(\d{4})년\s*(\d{1,2})월(?:\s*(\d{1,2})일)?$/);
  if (!m) {
    const ym = s.match(/^(\d{4})$/);
    if (ym) {
      const y = Number(ym[1]);
      return y >= 1900 && y <= 2100 ? ym[1] : undefined;
    }
    return undefined;
  }
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (year < 1900 || year > 2100 || month < 1 || month > 12) return undefined;
  if (m[3] !== undefined) {
    const day = Number(m[3]);
    if (day < 1 || day > 31) return undefined;
    const d = new Date(Date.UTC(year, month - 1, day));
    if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return undefined;
    return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
}

function isValidHttpUrl(u: string): boolean {
  try {
    const parsed = new URL(u);
    return (parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

/**
 * Deterministic metadata normalization. Unverifiable or malformed fields are
 * left empty (never guessed) and reported in `issues`.
 */
export function normalizeSourceMetadata(raw: RawSourceMetadata | null | undefined): MetadataNormalizationResult {
  const issues: string[] = [];
  const source = raw && typeof raw === "object" ? raw : {};
  const metadata: NormalizedSourceMetadata = { extractionSource: "snippet" };

  const publisher = cleanMetaString(source.publisher, 200);
  if (publisher) metadata.publisher = publisher;

  const reportTitle = cleanMetaString(source.reportTitle ?? source.title, 300);
  if (reportTitle) metadata.reportTitle = reportTitle;

  let authorRaw = source.author ?? source.authors;
  if (Array.isArray(authorRaw)) {
    authorRaw = authorRaw.filter((x): x is string => typeof x === "string").join(", ");
  }
  const author = cleanMetaString(
    typeof authorRaw === "string"
      ? authorRaw.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, " ").replace(/https?:\/\/\S+/gi, " ")
      : authorRaw,
    200,
  );
  if (author) metadata.author = author;

  const publishedRaw = source.publishedAt;
  if (publishedRaw !== undefined && publishedRaw !== null && publishedRaw !== "") {
    const publishedAt = normalizePublishedAt(publishedRaw);
    if (publishedAt) metadata.publishedAt = publishedAt;
    else issues.push("published_at_invalid");
  }

  const urlRaw = source.reportUrl ?? source.url;
  if (urlRaw !== undefined && urlRaw !== null && urlRaw !== "") {
    const url = cleanMetaString(urlRaw, 1000);
    if (url && isValidHttpUrl(url)) metadata.reportUrl = url;
    else issues.push("url_invalid");
  }

  if (source.extractionSource !== undefined && source.extractionSource !== null && source.extractionSource !== "") {
    const es = typeof source.extractionSource === "string" ? source.extractionSource.trim() : "";
    if ((EXTRACTION_SOURCES as readonly string[]).includes(es)) {
      metadata.extractionSource = es as ExtractionSource;
    } else {
      issues.push("extraction_source_invalid");
    }
  }

  if (source.credibilityTier !== undefined && source.credibilityTier !== null && source.credibilityTier !== "") {
    const tier = source.credibilityTier;
    if (typeof tier === "number" && Number.isInteger(tier) && tier >= 1 && tier <= 5) {
      metadata.credibilityTier = tier;
    } else {
      issues.push("credibility_tier_invalid");
    }
  }

  if (source.sourceCategory !== undefined && source.sourceCategory !== null && source.sourceCategory !== "") {
    const cat = typeof source.sourceCategory === "string" ? source.sourceCategory.trim() : "";
    if (
      [
        "government_official",
        "financial_disclosure",
        "research_institute",
        "broker_research",
        "industry_association",
        "market_research",
        "trade_press",
        "generic_web",
      ].includes(cat)
    ) {
      metadata.sourceCategory = cat as SourceCategory;
    } else {
      issues.push("source_category_invalid");
    }
  }

  return { metadata, valid: issues.length === 0, issues };
}

/** Deterministic publisher / category / tier resolution from a URL's host. */
export function authorityFromUrl(url: string | null | undefined): {
  host: string;
  publisher?: string;
  sourceCategory: SourceCategory;
  credibilityTier: number;
} {
  const host = normalizeHost(url ?? "");
  const entry = findDomainEntry(host);
  return {
    host,
    ...(entry ? { publisher: entry.name.ko } : {}),
    sourceCategory: categoryForHost(host),
    credibilityTier: credibilityTierForHost(host),
  };
}

// ── Republished-document dedupe (D-5) ────────────────────────────────────────

export interface DedupeDocumentLike {
  id?: string;
  url?: string;
  title?: string;
  reportTitle?: string;
  publisher?: string;
  publisherDomain?: string;
  publishedAt?: string;
  text?: string;
  credibilityTier?: number;
  sourceCategory?: string;
  category?: string;
}

export interface DedupeSkip<T> {
  document: T;
  reason: "duplicate_republished";
  duplicateOf: string;
  detail: string;
}

export interface DedupeResult<T> {
  kept: T[];
  skipped: Array<DedupeSkip<T>>;
}

function stripForFingerprint(s: string): string {
  return s
    .normalize("NFKC")
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, "")
    .replace(CONTROL_CHARS_RE, " ")
    .toLowerCase();
}

/** Removes whitespace and thousands separators so formatting-only edits collapse. */
export function normalizeTextForFingerprint(text: string): string {
  return stripForFingerprint(text)
    .replace(/\s+/g, "")
    .replace(/(?<=\d),(?=\d{3}\b)/g, "");
}

function fnv1aHex(s: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    hash ^= s.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/** Normalized body fingerprint: first 2,000 normalized chars hash + length bucket. */
export function textFingerprint(text: string | undefined | null): string | null {
  if (typeof text !== "string") return null;
  const normalized = normalizeTextForFingerprint(text);
  if (!normalized) return null;
  const lengthBucket = Math.floor(normalized.length / 500);
  return `${fnv1aHex(normalized.slice(0, 2000))}:${lengthBucket}`;
}

export function normalizeTitleForSignature(title: string | undefined | null): string {
  if (typeof title !== "string") return "";
  return stripForFingerprint(title)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function yearMonthOf(publishedAt: string | undefined | null): string | null {
  if (typeof publishedAt !== "string") return null;
  const m = publishedAt.trim().match(/^(\d{4})[-./](\d{1,2})/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (year < 1900 || year > 2100 || month < 1 || month > 12) return null;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
}

function hostOfDoc(doc: DedupeDocumentLike): string {
  if (doc.publisherDomain) return normalizeHost(doc.publisherDomain);
  return normalizeHost(doc.url ?? "");
}

/** (sorted publisher domain, normalized title, publishedAt year-month, baseYear). */
export function metadataSignature(doc: DedupeDocumentLike, baseYear = 2026): string | null {
  const host = hostOfDoc(doc);
  const title = normalizeTitleForSignature(doc.reportTitle ?? doc.title ?? "");
  const ym = yearMonthOf(doc.publishedAt);
  if (!host || !title || !ym) return null;
  return `${[host].sort().join(",")}|${title}|${ym}|${baseYear}`;
}

const CATEGORY_TIER: Record<string, number> = {
  government_official: 1,
  financial_disclosure: 1,
  research_institute: 2,
  industry_association: 2,
  broker_research: 3,
  market_research: 3,
  trade_press: 4,
  generic_web: 5,
};

function docTier(doc: DedupeDocumentLike): number {
  if (typeof doc.credibilityTier === "number" && Number.isFinite(doc.credibilityTier)) return doc.credibilityTier;
  const host = hostOfDoc(doc);
  if (host) {
    const tier = credibilityTierForHost(host);
    if (tier) return tier;
  }
  const cat = doc.sourceCategory ?? doc.category ?? "";
  return CATEGORY_TIER[cat] ?? 9;
}

function publishedSortKey(publishedAt: string | undefined): string {
  if (!publishedAt) return "9999-99-99";
  const m = publishedAt.match(/^(\d{4})(?:[-./](\d{1,2}))?(?:[-./](\d{1,2}))?/);
  if (!m) return "9999-99-99";
  const mm = m[2] ? m[2].padStart(2, "0") : "00";
  const dd = m[3] ? m[3].padStart(2, "0") : "00";
  return `${m[1]}-${mm}-${dd}`;
}

/**
 * Deduplicates republished documents by normalized text fingerprint or by
 * (publisher domain, title, published year-month, baseYear). The winner is the
 * higher credibility tier / earlier publication / original registered domain;
 * losers are returned with reason `duplicate_republished`.
 */
export function dedupeDocuments<T extends DedupeDocumentLike>(
  documents: readonly T[],
  options: { baseYear?: number } = {},
): DedupeResult<T> {
  const baseYear = options.baseYear ?? 2026;
  const n = documents.length;
  if (n === 0) return { kept: [], skipped: [] };
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number => {
    let r = x;
    while (parent[r] !== r) r = parent[r];
    let cur = x;
    while (parent[cur] !== cur) {
      const next = parent[cur];
      parent[cur] = r;
      cur = next;
    }
    return r;
  };
  const union = (a: number, b: number): void => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
  };

  const textSeen = new Map<string, number>();
  const metaSeen = new Map<string, number>();
  documents.forEach((doc, i) => {
    const tf = textFingerprint(doc.text);
    if (tf) {
      const prev = textSeen.get(tf);
      if (prev !== undefined) union(prev, i);
      else textSeen.set(tf, i);
    }
    const ms = metadataSignature(doc, baseYear);
    if (ms) {
      const prev = metaSeen.get(ms);
      if (prev !== undefined) union(prev, i);
      else metaSeen.set(ms, i);
    }
  });

  const groups = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    const arr = groups.get(root);
    if (arr) arr.push(i);
    else groups.set(root, [i]);
  }

  const priority = (i: number): [number, string, number, number, number] => {
    const doc = documents[i];
    const tier = docTier(doc);
    const published = publishedSortKey(doc.publishedAt);
    const host = hostOfDoc(doc);
    const registered = host && findDomainEntry(host) ? 0 : 1;
    return [tier, published, registered, host.length, i];
  };
  const better = (a: number, b: number): boolean => {
    const pa = priority(a);
    const pb = priority(b);
    for (let k = 0; k < pa.length; k++) {
      if (pa[k] !== pb[k]) return pa[k] < pb[k];
    }
    return false;
  };

  const skippedIdx = new Map<number, number>();
  for (const members of groups.values()) {
    if (members.length === 1) continue;
    let winner = members[0];
    for (const m of members.slice(1)) if (better(m, winner)) winner = m;
    for (const m of members) if (m !== winner) skippedIdx.set(m, winner);
  }

  const kept: T[] = [];
  for (let i = 0; i < n; i++) {
    if (skippedIdx.has(i)) continue;
    kept.push(documents[i]);
  }
  const skipped: Array<DedupeSkip<T>> = [];
  for (let i = 0; i < n; i++) {
    const winnerIdx = skippedIdx.get(i);
    if (winnerIdx === undefined) continue;
    const winner = documents[winnerIdx];
    skipped.push({
      document: documents[i],
      reason: "duplicate_republished",
      duplicateOf: winner.id ?? winner.url ?? String(winnerIdx),
      detail: `same fingerprint as ${winner.id ?? winner.url ?? `document ${winnerIdx}`}`,
    });
  }
  return { kept, skipped };
}

// ── Geography / period helpers (reuse market-pinning rules unchanged) ────────

/** Wrapper around judgeCandidateGeography (unchanged logic). */
export function judgeMarketGeography(
  input: CandidateGeographyInput,
): GeographyJudgement & { derivedFromTotalShare: boolean } {
  return judgeCandidateGeography(input);
}

/** Wrapper around geographyMatches (unchanged logic). */
export function checkMarketGeography(
  analysisGeography: MarketGeography,
  state: GeographyState,
): { ok: boolean; reason?: "geography_ambiguous" | "scope_mismatch" | "not_stated_domestic" } {
  return geographyMatches(analysisGeography, state);
}

export interface PeriodWindowResult {
  inWindow: boolean;
  breach: "forward" | "backward" | null;
  reason?: "period_out_of_window";
  detail?: string;
}

/** Checks the existing +5/-4 period window without changing the rule. */
export function checkPeriodWindow(year: number): PeriodWindowResult {
  const breach = periodHorizonBreach(year);
  if (breach !== null) {
    return { inWindow: false, breach, reason: "period_out_of_window", detail: periodTooFarDetail(year) };
  }
  return { inWindow: true, breach: null };
}

export { geographyMatches, judgeCandidateGeography, periodHorizonBreach, periodTooFarDetail };
