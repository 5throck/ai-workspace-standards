// @version 1.0.0
/**
 * Deterministic reference extraction + optional verified LLM extraction for S1
 * citation snowballing (design 2026-12-15-s1-search-source-acquisition-design
 * D-8). Pure module: no DB, no I/O, no network.
 *
 * Every reference must carry an `evidenceQuote` that literally occurs in the
 * fetched document text (normalized substring check) — invented references or
 * metadata whose supporting quote is absent are discarded.
 */
import { authorityFromUrl, evidenceQuoteInText, normalizeQuoteForComparison } from "./source-extract.ts";
import citationExtractData from "./s1-citation-extract.data.json";

export const DEFAULT_MAX_REFS = 5;
export const MAX_REF_RAW_CHARS = 500;

export interface ExtractedReference {
  /** Original reference / footnote string (<= 500 chars). */
  raw: string;
  title?: string;
  authors?: string[];
  publisher?: string;
  year?: number;
  /** URL stated in the document text / link. */
  url?: string;
  /** DOI stated in the document text / link. */
  doi?: string;
  /** Short quote from the fetched document where this reference appears. */
  evidenceQuote: string;
}

export interface SourceLineage {
  kind: "direct" | "cited_reference";
  depth: 0 | 1 | 2;
  citedFromUrl?: string;
  citedFromLabel?: string;
  citedFromQuote?: string;
  referenceRaw?: string;
  resolution: "explicit_url" | "doi" | "metadata_search" | "unresolved";
  verification: "quote_verified" | "text_only" | "unverified";
}

export interface ExtractReferencesInput {
  text: string;
  links: Array<{ href: string; text: string }>;
  publisherDomain?: string;
  maxRefs?: number;
  /** Additive relevance keywords (industry / market terms). */
  keywords?: string[];
  baseYear?: number;
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: strip control/zero-width chars from untrusted text
const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;

function collapseWhitespace(s: string): string {
  return s.normalize("NFKC").replace(CONTROL_CHARS_RE, " ").replace(/\s+/g, " ").trim();
}

function clampRaw(s: string): string {
  return collapseWhitespace(s).slice(0, MAX_REF_RAW_CHARS);
}

function stripTrailingPunct(s: string): string {
  return s.replace(/[.,;:)\]\u300d\u300f"']+$/g, "").trim();
}

function isHttpUrl(s: string): boolean {
  try {
    const u = new URL(s);
    return (u.protocol === "http:" || u.protocol === "https:") && u.hostname.length > 0;
  } catch {
    return false;
  }
}

const DOI_RE = /10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+/i;
const URL_RE = /https?:\/\/[^\s<>"')\]]+/i;

function extractDoi(block: string): string | undefined {
  const m = block.match(DOI_RE);
  if (!m) return undefined;
  return stripTrailingPunct(m[0]);
}

function extractUrl(block: string): string | undefined {
  const m = block.match(URL_RE);
  if (!m) return undefined;
  const url = stripTrailingPunct(m[0]);
  return isHttpUrl(url) ? url : undefined;
}

function extractYear(block: string): number | undefined {
  const re = /\b(19[5-9]\d|20\d{2}|2100)\b/g;
  for (let m = re.exec(block); m !== null; m = re.exec(block)) {
    const y = Number(m[1]);
    if (y >= 1950 && y <= 2100) return y;
  }
  return undefined;
}

function splitAuthors(raw: string): string[] {
  const cleaned = raw
    .replace(/^[[(]?\d{1,3}[\])]?[.)]?\s*/, "")
    .replace(/^[-•*]\s*/, "")
    .replace(/^[\s,;]+|[\s,;]+$/g, "")
    .trim();
  if (!cleaned || cleaned.length > 160) return [];
  let parts = cleaned
    .split(/\s*(?:;|&|\band\b|、)\s*/i)
    .map((p) => p.trim().replace(/^[\s,]+|[\s,]+$/g, ""))
    .filter(Boolean);
  // Korean/plain author lists such as "Hong, Kim" have no periods; split comma-lists that are not APA initials.
  if (parts.length === 1 && cleaned.includes(",") && !/[A-Z]\./.test(cleaned)) {
    parts = cleaned
      .split(/\s*,\s*/)
      .map((p) => p.trim())
      .filter(Boolean);
  }
  const out = parts.filter((p) => p.length >= 2 && p.length <= 80 && !/https?:\/\//i.test(p)).slice(0, 6);
  return out;
}

function extractAuthors(block: string): string[] | undefined {
  const cleanBlock = block.replace(DOI_RE, " ").replace(URL_RE, " ");
  // (Author, Year)
  const paren = cleanBlock.match(/\(([^()]{1,100}?),\s*(?:19[5-9]\d|20\d{2})[a-z]?\)/);
  if (paren) {
    const authors = splitAuthors(paren[1]);
    if (authors.length > 0) return authors;
  }
  // Author (Year) / Author, Year
  const beforeParen = cleanBlock.match(/^(.{1,140}?)\s*\(\s*(?:19[5-9]\d|20\d{2})[a-z]?\s*\)/);
  if (beforeParen) {
    const authors = splitAuthors(beforeParen[1]);
    if (authors.length > 0) return authors;
  }
  const beforeComma = cleanBlock.match(/^([^.\n]{2,100}?),\s*(?:19[5-9]\d|20\d{2})\b/);
  if (beforeComma) {
    const authors = splitAuthors(beforeComma[1]);
    if (authors.length > 0) return authors;
  }
  return undefined;
}

function cleanTitleCandidate(v: string | undefined): string | undefined {
  if (!v) return undefined;
  const cleaned = collapseWhitespace(v)
    .replace(DOI_RE, " ")
    .replace(URL_RE, " ")
    .replace(/^[\s"'\u201c\u201d.,:;-]+|[\s"'\u201c\u201d.,:;-]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length < 6 || cleaned.length > 250) return undefined;
  if (/^(https?|doi)\b/i.test(cleaned)) return undefined;
  return cleaned;
}

function extractTitle(block: string): string | undefined {
  const withoutIds = block.replace(DOI_RE, " ").replace(URL_RE, " ");
  const quoted = withoutIds.match(/["\u201c\u201d']([^"\u201c\u201d']{6,220})["\u201c\u201d']/);
  if (quoted) {
    const t = cleanTitleCandidate(quoted[1]);
    if (t) return t;
  }
  const afterParenDot = withoutIds.match(/\(\s*(?:19[5-9]\d|20\d{2})[a-z]?\s*\)\.\s*([^.]{6,220})/);
  if (afterParenDot) {
    const t = cleanTitleCandidate(afterParenDot[1]);
    if (t) return t;
  }
  const afterParenComma = withoutIds.match(/\(\s*(?:19[5-9]\d|20\d{2})[a-z]?\s*\)[,\s]+([^,]{6,220})/);
  if (afterParenComma) {
    const t = cleanTitleCandidate(afterParenComma[1]);
    if (t) return t;
  }
  return undefined;
}

const PUBLISHER_KO_RE = new RegExp(citationExtractData.publisherKoPattern, "u");
const PUBLISHER_EN_RE =
  /\b([A-Z][A-Za-z&.\- ]{2,60}?(?:Association|Institute|Agency|Organization|Bank|University|Press|Research|Publishing|Council|Commission|Ministry|Bureau|Administration))\b/;

function extractPublisher(block: string): string | undefined {
  const ko = block.match(PUBLISHER_KO_RE);
  if (ko) return collapseWhitespace(ko[1]).slice(0, 120);
  const en = block.match(PUBLISHER_EN_RE);
  if (en) return collapseWhitespace(en[1]).slice(0, 120);
  return undefined;
}

function parseReferenceBlock(block: string): ExtractedReference | null {
  const raw = clampRaw(block);
  if (!raw || raw.length < 8) return null;
  const doi = extractDoi(block);
  const url = extractUrl(block);
  const year = extractYear(block);
  const authors = extractAuthors(block);
  const title = extractTitle(block);
  const publisher = extractPublisher(block) ?? (url ? authorityFromUrl(url).publisher : undefined);
  if (!year && !doi && !url) return null;
  return {
    raw,
    ...(title ? { title } : {}),
    ...(authors ? { authors } : {}),
    ...(publisher ? { publisher } : {}),
    ...(year ? { year } : {}),
    ...(url ? { url } : {}),
    ...(doi ? { doi } : {}),
    evidenceQuote: raw,
  };
}

// ── Section parsing ──────────────────────────────────────────────────────────

const SECTION_HEADING_RE = new RegExp(citationExtractData.sectionHeadingPattern, "i");

const STOP_HEADING_RE = new RegExp(citationExtractData.stopHeadingPattern, "i");

const NUMBERED_START_RE = /^(?:\[\d{1,3}\]|\(\d{1,3}\)|\d{1,2}[.)]|[-•*])\s+/;

function isStopHeading(line: string): boolean {
  if (line.length > 90) return false;
  if (/\b(19[5-9]\d|20\d{2})\b/.test(line) || DOI_RE.test(line) || URL_RE.test(line)) return false;
  return STOP_HEADING_RE.test(line);
}

function collectReferenceSectionBlocks(text: string): string[] {
  const lines = text.split(/\r?\n/);
  let startIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    if (t.length <= 80 && SECTION_HEADING_RE.test(t)) {
      startIdx = i + 1;
      break;
    }
  }
  if (startIdx < 0) return [];
  const blocks: string[] = [];
  let buffer: string[] = [];
  const flush = () => {
    const b = buffer.join(" ").trim();
    if (b.length >= 8) blocks.push(b);
    buffer = [];
  };
  for (let i = startIdx; i < lines.length; i++) {
    const t = lines[i].trim();
    if (isStopHeading(t)) break;
    if (!t) {
      flush();
      continue;
    }
    if (NUMBERED_START_RE.test(t)) {
      flush();
      buffer.push(t);
      continue;
    }
    if (buffer.length > 0 && buffer.join(" ").length > 600) flush();
    buffer.push(t);
  }
  flush();
  return blocks;
}

function contextQuoteAt(text: string, start: number, end: number, window = 120): string {
  const s = Math.max(0, start - window);
  const e = Math.min(text.length, end + window);
  return clampRaw(text.slice(s, e));
}

function findContextQuote(text: string, needle: string, window = 120): string | null {
  const trimmed = needle.trim();
  if (!trimmed) return null;
  try {
    const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
    const re = new RegExp(escaped, "i");
    const m = re.exec(text);
    if (m) return contextQuoteAt(text, m.index, m.index + m[0].length, window);
  } catch {
    // fall through to plain search
  }
  const lowerText = text.toLowerCase();
  const lowerNeedle = trimmed.toLowerCase();
  const idx = lowerText.indexOf(lowerNeedle);
  if (idx >= 0) return contextQuoteAt(text, idx, idx + lowerNeedle.length, window);
  return null;
}

const SOCIAL_OR_NOISE_HOSTS = [
  "facebook.com",
  "twitter.com",
  "x.com",
  "linkedin.com",
  "instagram.com",
  "youtube.com",
  "youtu.be",
  "pinterest.com",
  "tiktok.com",
  "play.google.com",
  "apps.apple.com",
];
const NOISE_PATH_RE = /\/(?:privacy|terms|login|signin|sign-in|signup|sign-up|cookie|cookies|legal|contact)(?:\/|$)/i;
const NOISE_LINK_TEXT = new Set([
  "",
  "here",
  "link",
  "link here",
  "click here",
  "more",
  "read more",
  "learn more",
  "home",
  ...citationExtractData.noiseLinkTextKo,
]);

function isNoiseLink(href: string, text: string): boolean {
  let host = "";
  try {
    const u = new URL(href);
    host = u.hostname.toLowerCase();
    if (NOISE_PATH_RE.test(u.pathname)) return true;
  } catch {
    return true;
  }
  if (SOCIAL_OR_NOISE_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) return true;
  const normText = collapseWhitespace(text).toLowerCase();
  if (NOISE_LINK_TEXT.has(normText)) return true;
  if (/^(https?:\/\/|#)/i.test(normText)) return true;
  return false;
}

function parseLinkCandidate(link: { href: string; text: string }, text: string): ExtractedReference | null {
  const href = typeof link.href === "string" ? link.href.trim() : "";
  if (!href || !isHttpUrl(href)) return null;
  const linkText = collapseWhitespace(typeof link.text === "string" ? link.text : "");
  if (isNoiseLink(href, linkText)) return null;
  const needle = linkText.length >= 3 ? linkText : href;
  const evidenceQuote = findContextQuote(text, needle);
  if (!evidenceQuote || !evidenceQuoteInText(evidenceQuote, text)) return null;
  const doiMatch = href.match(/10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+/i);
  const doi = doiMatch ? stripTrailingPunct(doiMatch[0]) : undefined;
  const year = extractYear(linkText) ?? extractYear(href) ?? extractYear(evidenceQuote);
  const publisher = authorityFromUrl(href).publisher;
  const title =
    linkText.length >= 6 && !NOISE_LINK_TEXT.has(linkText.toLowerCase()) ? clampRaw(linkText).slice(0, 250) : undefined;
  const raw = clampRaw(linkText ? `${linkText} ${href}` : href);
  if (!raw) return null;
  const hasCue = Boolean(
    year || doi || /\.pdf(?:$|\?)/i.test(href) || new RegExp(citationExtractData.reportCuePattern, "i").test(linkText),
  );
  if (!hasCue && linkText.length < 12) return null;
  return {
    raw,
    ...(title ? { title } : {}),
    ...(publisher ? { publisher } : {}),
    ...(year ? { year } : {}),
    url: href,
    ...(doi ? { doi } : {}),
    evidenceQuote,
  };
}

function extractNumberedBlocks(text: string): Array<{ block: string; quote: string }> {
  const out: Array<{ block: string; quote: string }> = [];
  const re = /(?:^|\n)\s*(\[\d{1,3}\]|\(\d{1,3}\)|\d{1,2}[.)])\s+([^\n]{20,500})/g;
  for (let m = re.exec(text); m !== null; m = re.exec(text)) {
    const start = m.index + (m[0].startsWith("\n") ? 1 : 0);
    const end = m.index + m[0].length;
    const block = `${m[1]} ${m[2]}`.trim();
    // Keep the evidence quote scoped to this reference line itself (not a wide
    // context window that would bleed neighboring references into ranking).
    out.push({ block, quote: clampRaw(text.slice(start, end)) });
  }
  return out;
}

function extractInlineAuthorYear(
  text: string,
): Array<{ block: string; quote: string; authors: string[]; year: number }> {
  const out: Array<{ block: string; quote: string; authors: string[]; year: number }> = [];
  const re = /\(([^()\n]{1,80}),\s*((?:19|20)\d{2})[a-z]?\)/g;
  for (let m = re.exec(text); m !== null; m = re.exec(text)) {
    const authors = splitAuthors(m[1]);
    const year = Number(m[2]);
    if (authors.length === 0 || year < 1950 || year > 2100) continue;
    out.push({
      block: m[0],
      quote: contextQuoteAt(text, m.index, m.index + m[0].length),
      authors,
      year,
    });
  }
  return out;
}

// ── Ranking / dedupe ─────────────────────────────────────────────────────────

function canonicalRefKey(ref: ExtractedReference): string {
  if (ref.doi) return `doi:${ref.doi.toLowerCase()}`;
  if (ref.url) {
    try {
      const u = new URL(ref.url);
      return `url:${u.hostname.toLowerCase().replace(/^www\./, "")}${u.pathname.replace(/\/+$/, "")}${u.search}`;
    } catch {
      return `url:${ref.url.toLowerCase()}`;
    }
  }
  return `raw:${normalizeQuoteForComparison(ref.raw)}`;
}

function mergeReference(existing: ExtractedReference, incoming: ExtractedReference): ExtractedReference {
  return {
    ...existing,
    ...(existing.title ? {} : incoming.title ? { title: incoming.title } : {}),
    ...(existing.authors?.length ? {} : incoming.authors?.length ? { authors: incoming.authors } : {}),
    ...(existing.publisher ? {} : incoming.publisher ? { publisher: incoming.publisher } : {}),
    ...(existing.year ? {} : incoming.year ? { year: incoming.year } : {}),
    ...(existing.url ? {} : incoming.url ? { url: incoming.url } : {}),
    ...(existing.doi ? {} : incoming.doi ? { doi: incoming.doi } : {}),
    evidenceQuote:
      incoming.evidenceQuote.length > existing.evidenceQuote.length ? incoming.evidenceQuote : existing.evidenceQuote,
  };
}

const RELEVANCE_UNIT_KEYWORDS = [
  "billion",
  "million",
  "usd",
  "krw",
  "percent",
  "cagr",
  "market",
  "outlook",
  "forecast",
  "share",
  ...citationExtractData.relevanceUnitKeywordsKo,
  "%",
];

function relevanceScore(ref: ExtractedReference, keywords: string[], baseYear: number): number {
  const haystack = normalizeQuoteForComparison(
    `${ref.raw} ${ref.title ?? ""} ${ref.publisher ?? ""} ${ref.evidenceQuote}`,
  );
  let score = 0;
  for (const kw of keywords) {
    const k = normalizeQuoteForComparison(kw);
    if (k && haystack.includes(k)) score += 3;
  }
  if (ref.year) {
    if (ref.year === baseYear) score += 2;
    else if (Math.abs(ref.year - baseYear) <= 1) score += 1;
  }
  let unitHits = 0;
  for (const kw of RELEVANCE_UNIT_KEYWORDS) {
    if (haystack.includes(kw.toLowerCase())) unitHits++;
  }
  score += Math.min(unitHits, 4);
  if (ref.doi) score += 2;
  if (ref.url) score += 1;
  return score;
}

/** Ranks references by industry/keyword/unit/year relevance, stable on input order, capped at maxRefs. */
export function rankReferences(
  refs: readonly ExtractedReference[],
  options: { keywords?: string[]; baseYear?: number; maxRefs?: number } = {},
): ExtractedReference[] {
  const keywords = (options.keywords ?? []).map((k) => String(k).trim()).filter(Boolean);
  const baseYear = options.baseYear ?? 2026;
  const maxRefs = Math.max(0, options.maxRefs ?? DEFAULT_MAX_REFS);
  if (maxRefs === 0) return [];
  const scored = refs.map((ref, index) => ({ ref, index, score: relevanceScore(ref, keywords, baseYear) }));
  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return scored.slice(0, maxRefs).map((s) => s.ref);
}

// ── Public extraction ────────────────────────────────────────────────────────

/**
 * Deterministically extracts references from numbered lists, author-year
 * citations, reference sections (References/Bibliography/Sources and Korean equivalents)
 * and in-document links. Only candidates whose evidenceQuote occurs in `text`
 * survive; maxRefs defaults to 5.
 */
export function extractReferences(input: ExtractReferencesInput): ExtractedReference[] {
  const text = typeof input?.text === "string" ? input.text : "";
  if (!text.trim()) return [];
  const links = Array.isArray(input.links) ? input.links : [];
  const maxRefs = Math.max(0, input.maxRefs ?? DEFAULT_MAX_REFS);
  const keywords = input.keywords ?? [];
  const baseYear = input.baseYear ?? 2026;

  const byKey = new Map<string, ExtractedReference>();
  const order: string[] = [];
  const add = (ref: ExtractedReference | null) => {
    if (!ref) return;
    if (!ref.evidenceQuote || !evidenceQuoteInText(ref.evidenceQuote, text)) return;
    const key = canonicalRefKey(ref);
    const existing = byKey.get(key);
    if (existing) {
      byKey.set(key, mergeReference(existing, ref));
    } else {
      byKey.set(key, ref);
      order.push(key);
    }
  };

  // 1. Reference section blocks.
  for (const block of collectReferenceSectionBlocks(text)) {
    const parsed = parseReferenceBlock(block);
    if (parsed) add(parsed);
  }

  // 2. Numbered list items anywhere in the document.
  for (const item of extractNumberedBlocks(text)) {
    const parsed = parseReferenceBlock(item.block);
    if (parsed) {
      parsed.evidenceQuote = item.quote || parsed.evidenceQuote;
      add(parsed);
    }
  }

  // 3. Inline author-year citations.
  for (const item of extractInlineAuthorYear(text)) {
    add({
      raw: clampRaw(item.block),
      authors: item.authors,
      year: item.year,
      evidenceQuote: item.quote,
    });
  }

  // 4. Links (reference-section and inline citation links).
  for (const link of links) {
    const parsed = parseLinkCandidate(link, text);
    if (parsed) add(parsed);
  }

  const candidates = order.map((k) => byKey.get(k) as ExtractedReference);
  return rankReferences(candidates, { keywords, baseYear, maxRefs });
}

// ── Optional LLM verification helper ─────────────────────────────────────────

function rawString(v: unknown, maxLen: number): string | undefined {
  if (typeof v !== "string") return undefined;
  const cleaned = collapseWhitespace(v);
  if (!cleaned) return undefined;
  return cleaned.slice(0, maxLen);
}

function stringAppearsInText(value: string, normalizedText: string): boolean {
  const norm = normalizeQuoteForComparison(value);
  return norm.length > 0 && normalizedText.includes(norm);
}

function normalizeLlmCandidate(v: unknown, text: string, normalizedText: string): ExtractedReference | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const rec = v as Record<string, unknown>;
  const evidenceQuote = rawString(rec.evidenceQuote, MAX_REF_RAW_CHARS);
  if (!evidenceQuote) return null;
  if (!evidenceQuoteInText(evidenceQuote, text)) return null;
  const raw = rawString(rec.raw, MAX_REF_RAW_CHARS) ?? evidenceQuote;
  if (!raw) return null;

  // LLM-proposed title / URL / DOI are kept only when they literally occur in the source text.
  let title = rawString(rec.title, 300);
  if (title && !stringAppearsInText(title, normalizedText)) title = undefined;
  let url = rawString(rec.url, 1000);
  if (url && !isHttpUrl(url)) url = undefined;
  if (url && !stringAppearsInText(url, normalizedText)) url = undefined;
  let doi = rawString(rec.doi, 200);
  if (doi) {
    const m = doi.match(DOI_RE);
    doi = m ? stripTrailingPunct(m[0]) : undefined;
    if (doi && !stringAppearsInText(doi, normalizedText)) doi = undefined;
  }
  let year: number | undefined;
  if (typeof rec.year === "number" && Number.isInteger(rec.year) && rec.year >= 1950 && rec.year <= 2100) {
    if (stringAppearsInText(String(rec.year), normalizedText)) year = rec.year;
  }
  let publisher = rawString(rec.publisher, 200);
  if (publisher && !stringAppearsInText(publisher, normalizedText)) publisher = undefined;
  let authors: string[] | undefined;
  if (Array.isArray(rec.authors)) {
    const list = rec.authors
      .filter((a): a is string => typeof a === "string")
      .map((a) => collapseWhitespace(a))
      .filter((a) => a.length >= 2 && a.length <= 100);
    if (list.length > 0) authors = list.slice(0, 6);
  } else if (typeof rec.authors === "string") {
    const list = splitAuthors(rec.authors);
    if (list.length > 0) authors = list;
  }

  if (!title && !url && !doi && !year && !publisher && !authors) return null;
  return {
    raw,
    ...(title ? { title } : {}),
    ...(authors ? { authors } : {}),
    ...(publisher ? { publisher } : {}),
    ...(year ? { year } : {}),
    ...(url ? { url } : {}),
    ...(doi ? { doi } : {}),
    evidenceQuote,
  };
}

/**
 * Verifies LLM-extracted references against the fetched text: only candidates
 * whose evidenceQuote occurs in the text survive, and any proposed title/URL/
 * DOI not found in the text is discarded. Accepts an array, `{references:[]}`
 * or `{items:[]}`. Returns ranked, deduped references capped at maxRefs.
 */
export function verifyLlmReferences(
  raw: unknown,
  input: { text: string; maxRefs?: number; keywords?: string[]; baseYear?: number },
): ExtractedReference[] {
  const text = typeof input?.text === "string" ? input.text : "";
  if (!text.trim()) return [];
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object" && Array.isArray((raw as { references?: unknown }).references)
      ? ((raw as { references: unknown[] }).references as unknown[])
      : raw && typeof raw === "object" && Array.isArray((raw as { items?: unknown }).items)
        ? ((raw as { items: unknown[] }).items as unknown[])
        : [];
  const normalizedText = normalizeQuoteForComparison(text);
  const byKey = new Map<string, ExtractedReference>();
  for (const item of list) {
    const ref = normalizeLlmCandidate(item, text, normalizedText);
    if (!ref) continue;
    const key = canonicalRefKey(ref);
    const existing = byKey.get(key);
    if (existing) byKey.set(key, mergeReference(existing, ref));
    else byKey.set(key, ref);
  }
  return rankReferences([...byKey.values()], {
    keywords: input.keywords,
    baseYear: input.baseYear,
    maxRefs: input.maxRefs ?? DEFAULT_MAX_REFS,
  });
}

export function verifyLlmReferenceCandidate(raw: unknown, text: string): ExtractedReference | null {
  if (typeof text !== "string" || !text.trim()) return null;
  return normalizeLlmCandidate(raw, text, normalizeQuoteForComparison(text));
}
