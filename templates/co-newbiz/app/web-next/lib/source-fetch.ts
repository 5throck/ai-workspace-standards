// @version 1.0.0
/**
 * SSRF-safe source fetcher for S1 search/source acquisition (design
 * 2026-12-15-s1-search-source-acquisition-design D-6, D-11).
 *
 * Reuses the guards proven in safe-fetch-text.ts and scripts/lib/ssrf.ts:
 *   - http/https only, ports 80/443 only, no embedded credentials;
 *   - DNS validated on EVERY hop and the socket pinned to the validated addresses;
 *   - at most 3 redirects, each hop re-validated; 10 s total timeout; 1.5 MB body cap;
 *   - content types: HTML/XHTML, plain text, JSON and PDF;
 *   - robots.txt checked per host for automatic acquisition (1 h in-memory cache,
 *     3 s timeout; 404/error allows, explicit Disallow -> robots_disallowed);
 *   - scripts/styles stripped, control characters removed, HTML tables extracted,
 *     PDF via optional dynamic `unpdf` import (missing module -> pdf_extractor_unavailable);
 *   - returned text is UNTRUSTED DATA and is never logged or persisted by this module.
 *
 * Network, DNS, robots and PDF extraction are injectable so unit tests run offline.
 */
import { validateUrl, type SSRFValidationResult } from "../../../scripts/lib/ssrf.ts";
import {
  defaultTransport,
  FETCH_TIMEOUT_MS,
  htmlToReadableText,
  isAllowedUrlShape,
  MAX_BODY_BYTES,
  MAX_REDIRECTS,
  sanitizeUntrusted,
  stripControlChars,
  type Transport,
} from "./safe-fetch-text.ts";
import { isTrainingProfile } from "./training/profile.ts";

export const SOURCE_FETCH_USER_AGENT =
  "co-newbiz-source-fetcher/1.0 (+S1 source research; public pages only; respects robots.txt)";
export const ROBOTS_TIMEOUT_MS = 3_000;
export const ROBOTS_CACHE_TTL_MS = 60 * 60 * 1_000;
export const ROBOTS_MAX_BYTES = 64_000;
export const MAX_SOURCE_TEXT_CHARS = 24_000;
export const THIN_SOURCE_TEXT_CHARS = 400;

export const SOURCE_ALLOWED_CONTENT_TYPES = [
  "text/html",
  "application/xhtml+xml",
  "text/plain",
  "application/json",
  "application/pdf",
] as const;

export type SourceKind = "html" | "pdf" | "text";

export type SourceFetchFailureReason =
  | "invalid_url"
  | "ssrf_blocked"
  | "robots_disallowed"
  | "timeout"
  | "too_large"
  | "http_error"
  | "inaccessible"
  | "redirect_limit"
  | "unsupported_type"
  | "pdf_extractor_unavailable"
  | "pdf_text_empty"
  | "pdf_extract_failed"
  | "connection_failed"
  | "training_blocked";

export interface SourceLink {
  href: string;
  text: string;
}

export interface SourceFetchResult {
  url: string;
  finalUrl: string;
  status: "ok" | "failed";
  httpStatus?: number;
  kind: SourceKind;
  title?: string;
  /** Extracted text, capped and sanitized. Untrusted data — wrap with delimiters, never log. */
  text: string;
  /** Pipe-delimited table rows from HTML tables (empty when none / non-HTML). */
  tablesText: string;
  links: SourceLink[];
  fetchedAt: string;
  charCount: number;
  /** Failure reason code; absent when status is "ok". */
  reason?: SourceFetchFailureReason;
  /** Always true: the text/tables/links are untrusted external data. */
  untrusted: true;
}

export interface RobotsCheckResult {
  allowed: boolean;
  reason?: "robots_disallowed";
  detail?: string;
}
export type RobotsChecker = (targetUrl: string) => Promise<RobotsCheckResult>;

export interface RobotsGroup {
  agents: string[];
  rules: Array<{ allow: boolean; path: string }>;
}

export interface RobotsCacheEntry {
  /** Raw robots.txt text, or null when unavailable (treated as allow). */
  robotsTxt: string | null;
  expiresAt: number;
}

export interface SourceFetchDeps {
  validate?: (url: string) => Promise<SSRFValidationResult>;
  transport?: Transport;
  timeoutMs?: number;
  robotsTimeoutMs?: number;
  maxRedirects?: number;
  maxTextChars?: number;
  /** Injectable robots decision for tests; when omitted, robots.txt is fetched and parsed. */
  robots?: RobotsChecker;
  respectRobots?: boolean;
  robotsCache?: Map<string, RobotsCacheEntry>;
  now?: () => number;
  nowIso?: () => string;
  /** Injectable PDF text extractor (for tests / alternate backend). */
  pdfExtractor?: (bytes: Uint8Array) => Promise<string>;
  /** Injectable unpdf module loader (tests simulate the missing-module fallback). */
  pdfModuleLoader?: () => Promise<Record<string, unknown>>;
}

const defaultRobotsCache = new Map<string, RobotsCacheEntry>();

export function clearRobotsCache(): void {
  defaultRobotsCache.clear();
}

// ── HTML helpers (pure) ──────────────────────────────────────────────────────

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n: string) => {
      const c = Number(n);
      return c > 31 && c < 0x10ffff ? String.fromCodePoint(c) : " ";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => {
      const c = Number.parseInt(h, 16);
      return c > 31 && c < 0x10ffff ? String.fromCodePoint(c) : " ";
    })
    .replace(/&([a-z]+);/gi, (m, n: string) => ENTITIES[n.toLowerCase()] ?? m);
}

/**
 * Best-effort HTML table extraction: every <table> becomes newline-separated
 * rows with pipe-separated cell text. Nested tables / complex spans are
 * best-effort; a broken table block is skipped without failing the page.
 */
export function extractHtmlTables(html: string): string {
  if (typeof html !== "string" || !html.trim()) return "";
  const cleaned = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1\s*>/gi, " ");
  const tableRe = /<table\b[^>]*>[\s\S]*?<\/table\s*>/gi;
  const tables: string[] = [];
  for (let tableMatch = tableRe.exec(cleaned); tableMatch !== null; tableMatch = tableRe.exec(cleaned)) {
    try {
      const block = tableMatch[0];
      const rows: string[] = [];
      const rowRe = /<tr\b[^>]*>([\s\S]*?)<\/tr\s*>/gi;
      for (let rowMatch = rowRe.exec(block); rowMatch !== null; rowMatch = rowRe.exec(block)) {
        const cells: string[] = [];
        const cellRe = /<(th|td)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi;
        for (let cellMatch = cellRe.exec(rowMatch[1]); cellMatch !== null; cellMatch = cellRe.exec(rowMatch[1])) {
          const cellText = stripControlChars(
            decodeEntities(cellMatch[2].replace(/<br\s*\/?>/gi, " ").replace(/<[^>]*>/g, " ")),
          )
            .replace(/\s+/g, " ")
            .trim();
          cells.push(cellText);
        }
        if (cells.length > 0) rows.push(cells.join(" | "));
      }
      if (rows.length > 0) tables.push(rows.join("\n"));
    } catch {
      // Best-effort: skip only the malformed table block.
    }
  }
  return tables.join("\n\n").slice(0, MAX_SOURCE_TEXT_CHARS);
}

/** Extracts absolute http(s) links with their anchor text (order preserved, deduped by href). */
export function extractHtmlLinks(html: string, baseUrl?: string): SourceLink[] {
  if (typeof html !== "string" || !html.trim()) return [];
  const cleaned = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1\s*>/gi, " ");
  const out: SourceLink[] = [];
  const seen = new Set<string>();
  const anchorRe = /<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi;
  for (let m = anchorRe.exec(cleaned); m !== null && out.length < 300; m = anchorRe.exec(cleaned)) {
    const attrs = m[1];
    const hrefMatch = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const rawHref = hrefMatch ? (hrefMatch[1] ?? hrefMatch[2] ?? hrefMatch[3] ?? "").trim() : "";
    if (!rawHref) continue;
    const decoded = decodeEntities(rawHref);
    if (/^(#|mailto:|tel:|javascript:|data:)/i.test(decoded)) continue;
    let absolute: string;
    try {
      absolute = baseUrl ? new URL(decoded, baseUrl).toString() : new URL(decoded).toString();
    } catch {
      continue;
    }
    let parsed: URL;
    try {
      parsed = new URL(absolute);
    } catch {
      continue;
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") continue;
    if (seen.has(absolute)) continue;
    seen.add(absolute);
    const text = stripControlChars(decodeEntities(m[2].replace(/<[^>]*>/g, " ")))
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 300);
    out.push({ href: absolute, text });
  }
  return out;
}

// ── robots.txt (pure parser + cached fetch) ──────────────────────────────────

export function parseRobotsTxt(robotsTxt: string): RobotsGroup[] {
  const groups: RobotsGroup[] = [];
  let current: RobotsGroup | null = null;
  let lastWasAgent = false;
  for (const rawLine of String(robotsTxt ?? "").split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;
    const idx = line.indexOf(":");
    if (idx < 0) continue;
    const field = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    if (field === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else if (field === "allow" || field === "disallow") {
      if (current) current.rules.push({ allow: field === "allow", path: value });
      lastWasAgent = false;
    } else {
      lastWasAgent = false;
    }
  }
  return groups;
}

function robotsPatternMatches(pattern: string, path: string): boolean {
  if (!pattern) return false;
  let p = pattern;
  const anchoredEnd = p.endsWith("$");
  if (anchoredEnd) p = p.slice(0, -1);
  const escaped = p
    .split("*")
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  const re = new RegExp(`^${escaped}${anchoredEnd ? "$" : ""}`);
  return re.test(path);
}

export function isPathAllowedByRobots(robotsTxt: string, userAgent: string, path: string): boolean {
  const groups = parseRobotsTxt(robotsTxt);
  const agentLower = userAgent.toLowerCase();
  const rules: Array<{ allow: boolean; path: string }> = [];
  for (const group of groups) {
    const applies = group.agents.some((a) => a === "*" || (a !== "" && agentLower.includes(a)));
    if (!applies) continue;
    rules.push(...group.rules);
  }
  let best: { allow: boolean; length: number } | null = null;
  for (const rule of rules) {
    if (!rule.path || !robotsPatternMatches(rule.path, path)) continue;
    const length = rule.path.length;
    if (!best || length > best.length || (length === best.length && rule.allow && !best.allow)) {
      best = { allow: rule.allow, length };
    }
  }
  return best ? best.allow : true;
}

class GuardedFetchError extends Error {
  constructor(
    public readonly code: SourceFetchFailureReason,
    public readonly httpStatus?: number,
  ) {
    super(code);
  }
}

type GuardedFetchOutcome =
  | {
      ok: true;
      finalUrl: string;
      status: number;
      headers: Record<string, string>;
      body: Uint8Array;
    }
  | { ok: false; reason: SourceFetchFailureReason; httpStatus?: number };

function lowerHeaders(headers: Record<string, string> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headers) return out;
  for (const [k, v] of Object.entries(headers)) out[k.toLowerCase()] = String(v);
  return out;
}

function raceAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error("timeout"));
      return;
    }
    const onAbort = () => reject(new Error("timeout"));
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (v) => {
        signal.removeEventListener("abort", onAbort);
        resolve(v);
      },
      (e) => {
        signal.removeEventListener("abort", onAbort);
        reject(e);
      },
    );
  });
}

/**
 * Shared guarded fetch loop: shape check → SSRF validate → optional hop hook
 * (robots) → pinned transport → redirect re-validation. Never logs bodies.
 */
async function guardedFetch(
  startUrl: string,
  opts: {
    validate: (url: string) => Promise<SSRFValidationResult>;
    transport: Transport;
    signal: AbortSignal;
    headers: Record<string, string>;
    maxBytes: number;
    maxRedirects: number;
    beforeHop?: (url: string) => Promise<RobotsCheckResult>;
  },
): Promise<GuardedFetchOutcome> {
  try {
    let current = startUrl;
    for (let hop = 0; hop <= opts.maxRedirects; hop++) {
      if (!isAllowedUrlShape(current)) throw new GuardedFetchError("invalid_url");
      const check = await opts.validate(current);
      if (!check.allowed || !check.resolvedAddresses || check.resolvedAddresses.length === 0) {
        throw new GuardedFetchError("ssrf_blocked");
      }
      if (opts.beforeHop) {
        const decision = await opts.beforeHop(current);
        if (!decision.allowed) throw new GuardedFetchError("robots_disallowed");
      }
      const res = await raceAbort(
        opts.transport(current, check.resolvedAddresses, {
          signal: opts.signal,
          headers: opts.headers,
          maxBytes: opts.maxBytes,
        }),
        opts.signal,
      );
      const headers = lowerHeaders(res.headers);
      if (res.status >= 300 && res.status < 400) {
        const loc = headers.location;
        if (!loc) throw new GuardedFetchError("http_error", res.status);
        if (hop === opts.maxRedirects) throw new GuardedFetchError("redirect_limit");
        current = new URL(loc, current).toString();
        continue;
      }
      if (res.status < 200 || res.status >= 300) {
        if (res.status === 401 || res.status === 403 || res.status === 404 || res.status === 451) {
          throw new GuardedFetchError("inaccessible", res.status);
        }
        throw new GuardedFetchError("http_error", res.status);
      }
      const declared = Number(headers["content-length"] ?? 0);
      if (Number.isFinite(declared) && declared > opts.maxBytes) {
        throw new GuardedFetchError("too_large", res.status);
      }
      if (res.body.length > opts.maxBytes) throw new GuardedFetchError("too_large", res.status);
      return { ok: true, finalUrl: current, status: res.status, headers, body: res.body };
    }
    throw new GuardedFetchError("redirect_limit");
  } catch (err) {
    if (err instanceof GuardedFetchError) {
      return { ok: false, reason: err.code, ...(err.httpStatus !== undefined ? { httpStatus: err.httpStatus } : {}) };
    }
    const msg = err instanceof Error ? err.message : "";
    if (msg === "timeout" || opts.signal.aborted) return { ok: false, reason: "timeout" };
    if (msg === "too_large") return { ok: false, reason: "too_large" };
    return { ok: false, reason: "connection_failed" };
  }
}

async function checkRobots(targetUrl: string, deps: SourceFetchDeps): Promise<RobotsCheckResult> {
  if (deps.respectRobots === false) return { allowed: true };
  if (deps.robots) return deps.robots(targetUrl);
  let parsed: URL;
  try {
    parsed = new URL(targetUrl);
  } catch {
    return { allowed: true };
  }
  const host = parsed.hostname.toLowerCase();
  if (!host) return { allowed: true };
  const cache = deps.robotsCache ?? defaultRobotsCache;
  const now = deps.now ?? Date.now;
  const cached = cache.get(host);
  if (cached && cached.expiresAt > now()) {
    return evaluateRobots(cached.robotsTxt, targetUrl);
  }
  const validate = deps.validate ?? validateUrl;
  const transport = deps.transport ?? defaultTransport;
  const robotsUrl = `${parsed.protocol}//${parsed.host}/robots.txt`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deps.robotsTimeoutMs ?? ROBOTS_TIMEOUT_MS);
  let robotsTxt: string | null = null;
  try {
    const result = await guardedFetch(robotsUrl, {
      validate,
      transport,
      signal: controller.signal,
      headers: {
        "user-agent": SOURCE_FETCH_USER_AGENT,
        accept: "text/plain,*/*;q=0.1",
      },
      maxBytes: ROBOTS_MAX_BYTES,
      maxRedirects: MAX_REDIRECTS,
    });
    if (result.ok) {
      robotsTxt = stripControlChars(new TextDecoder("utf-8", { fatal: false }).decode(result.body)).slice(
        0,
        ROBOTS_MAX_BYTES,
      );
    }
  } catch {
    robotsTxt = null;
  } finally {
    clearTimeout(timer);
  }
  if (cache.size > 200) cache.clear();
  cache.set(host, { robotsTxt, expiresAt: now() + ROBOTS_CACHE_TTL_MS });
  return evaluateRobots(robotsTxt, targetUrl);
}

function evaluateRobots(robotsTxt: string | null, targetUrl: string): RobotsCheckResult {
  if (robotsTxt === null) return { allowed: true };
  try {
    const u = new URL(targetUrl);
    const path = `${u.pathname}${u.search}`;
    return isPathAllowedByRobots(robotsTxt, SOURCE_FETCH_USER_AGENT, path)
      ? { allowed: true }
      : { allowed: false, reason: "robots_disallowed" };
  } catch {
    return { allowed: true };
  }
}

// ── PDF extraction (optional dynamic unpdf) ──────────────────────────────────

class PdfExtractionError extends Error {
  constructor(public readonly code: "pdf_extractor_unavailable" | "pdf_text_empty" | "pdf_extract_failed") {
    super(code);
    this.name = "PdfExtractionError";
  }
}

async function defaultPdfExtractor(
  bytes: Uint8Array,
  loader?: () => Promise<Record<string, unknown>>,
): Promise<string> {
  let mod: Record<string, unknown>;
  try {
    // Computed dynamic import keeps unpdf out of Next/Turbopack's static module
    // graph; absence is a normal fallback (pdf_extractor_unavailable).
    const dynamicImport = new Function("s", "return import(s)") as (s: string) => Promise<Record<string, unknown>>;
    mod = await (loader ? loader() : dynamicImport("unpdf"));
  } catch {
    throw new PdfExtractionError("pdf_extractor_unavailable");
  }
  try {
    const maybeDefault = (mod.default ?? {}) as Record<string, unknown>;
    const getDocumentProxy = (mod.getDocumentProxy ?? maybeDefault.getDocumentProxy) as
      | ((data: Uint8Array) => Promise<unknown>)
      | undefined;
    const extractText = (mod.extractText ?? maybeDefault.extractText) as
      | ((pdf: unknown, opts?: { mergePages?: boolean }) => Promise<unknown>)
      | undefined;
    if (typeof getDocumentProxy !== "function" || typeof extractText !== "function") {
      throw new PdfExtractionError("pdf_extractor_unavailable");
    }
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    const result = await extractText(pdf, { mergePages: true });
    if (typeof result === "string") return result;
    const rec = result as { text?: unknown } | null;
    if (typeof rec?.text === "string") return rec.text;
    if (Array.isArray(rec?.text)) return rec.text.map((x) => String(x)).join("\n");
    return "";
  } catch (err) {
    if (err instanceof PdfExtractionError) throw err;
    throw new PdfExtractionError("pdf_extract_failed");
  }
}

function pdfFailureReason(err: unknown): SourceFetchFailureReason {
  const code = (err as { code?: unknown } | null)?.code;
  if (code === "pdf_extractor_unavailable" || code === "pdf_text_empty" || code === "pdf_extract_failed") return code;
  const msg = err instanceof Error ? err.message : "";
  if (/unavailable|cannot find (module|package)|not installed/i.test(msg)) return "pdf_extractor_unavailable";
  return "pdf_extract_failed";
}

// ── fetcher ──────────────────────────────────────────────────────────────────

function kindFromUrl(url: string): SourceKind {
  try {
    const path = new URL(url).pathname.toLowerCase();
    if (path.endsWith(".pdf")) return "pdf";
    if (path.endsWith(".txt")) return "text";
  } catch {
    // ignore
  }
  return "html";
}

function kindFromType(type: string): SourceKind {
  if (type === "application/pdf") return "pdf";
  if (type === "text/plain" || type === "application/json") return "text";
  return "html";
}

function failedResult(
  url: string,
  fetchedAt: string,
  reason: SourceFetchFailureReason,
  opts: { finalUrl?: string; kind?: SourceKind; httpStatus?: number } = {},
): SourceFetchResult {
  return {
    url,
    finalUrl: opts.finalUrl ?? url,
    status: "failed",
    ...(opts.httpStatus !== undefined ? { httpStatus: opts.httpStatus } : {}),
    kind: opts.kind ?? kindFromUrl(url),
    text: "",
    tablesText: "",
    links: [],
    fetchedAt,
    charCount: 0,
    reason,
    untrusted: true,
  };
}

/**
 * Fetches one source URL (HTML/text/JSON/PDF). Never throws: failures come
 * back as status "failed" with a short reason code. Fetched text is transient.
 */
export async function fetchSource(url: string, deps: SourceFetchDeps = {}): Promise<SourceFetchResult> {
  const fetchedAt = (deps.nowIso ?? (() => new Date().toISOString()))();
  const maxTextChars = deps.maxTextChars ?? MAX_SOURCE_TEXT_CHARS;
  if (typeof url !== "string" || !isAllowedUrlShape(url)) {
    return failedResult(url, fetchedAt, "invalid_url");
  }
  // Design §9.2: fail closed with training_blocked before DNS/network activity.
  if (isTrainingProfile()) return failedResult(url, fetchedAt, "training_blocked");
  const validate = deps.validate ?? validateUrl;
  const transport = deps.transport ?? defaultTransport;
  const maxRedirects = deps.maxRedirects ?? MAX_REDIRECTS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deps.timeoutMs ?? FETCH_TIMEOUT_MS);
  let outcome: GuardedFetchOutcome;
  try {
    outcome = await guardedFetch(url, {
      validate,
      transport,
      signal: controller.signal,
      headers: {
        "user-agent": SOURCE_FETCH_USER_AGENT,
        accept: "text/html,application/xhtml+xml,text/plain,application/json,application/pdf;q=0.9",
      },
      maxBytes: MAX_BODY_BYTES,
      maxRedirects,
      beforeHop: async (hopUrl) => checkRobots(hopUrl, deps),
    });
  } finally {
    clearTimeout(timer);
  }

  if (!outcome.ok) {
    return failedResult(url, fetchedAt, outcome.reason, {
      ...(outcome.httpStatus !== undefined ? { httpStatus: outcome.httpStatus } : {}),
    });
  }

  const { finalUrl, status: httpStatus, headers, body } = outcome;
  const contentType = (headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
  if (!(SOURCE_ALLOWED_CONTENT_TYPES as readonly string[]).includes(contentType)) {
    return failedResult(url, fetchedAt, "unsupported_type", { finalUrl, httpStatus });
  }
  const kind = kindFromType(contentType);
  const raw = new TextDecoder("utf-8", { fatal: false }).decode(body);

  if (kind === "pdf") {
    const extractor = deps.pdfExtractor ?? ((bytes: Uint8Array) => defaultPdfExtractor(bytes, deps.pdfModuleLoader));
    let pdfText: string;
    try {
      pdfText = await extractor(body);
    } catch (err) {
      return failedResult(url, fetchedAt, pdfFailureReason(err), { finalUrl, kind: "pdf", httpStatus });
    }
    const text = sanitizeUntrusted(stripControlChars(pdfText).replace(/\r\n?/g, "\n"))
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
      .slice(0, maxTextChars);
    if (!text) {
      return failedResult(url, fetchedAt, "pdf_text_empty", { finalUrl, kind: "pdf", httpStatus });
    }
    return {
      url,
      finalUrl,
      status: "ok",
      httpStatus,
      kind: "pdf",
      text,
      tablesText: "",
      links: [],
      fetchedAt,
      charCount: text.length,
      untrusted: true,
    };
  }

  if (kind === "text") {
    const text = sanitizeUntrusted(
      stripControlChars(raw)
        .replace(/\r\n?/g, "\n")
        .replace(/[ \t]+/g, " ")
        .trim(),
    ).slice(0, maxTextChars);
    return {
      url,
      finalUrl,
      status: "ok",
      httpStatus,
      kind: "text",
      text,
      tablesText: "",
      links: [],
      fetchedAt,
      charCount: text.length,
      untrusted: true,
    };
  }

  const { title, text: extracted } = htmlToReadableText(raw);
  const text = sanitizeUntrusted(extracted).slice(0, maxTextChars);
  const tablesText = sanitizeUntrusted(extractHtmlTables(raw)).slice(0, maxTextChars);
  const links = extractHtmlLinks(raw, finalUrl);
  return {
    url,
    finalUrl,
    status: "ok",
    httpStatus,
    kind: "html",
    ...(title ? { title: stripControlChars(title).slice(0, 200) } : {}),
    text,
    tablesText,
    links,
    fetchedAt,
    charCount: text.length,
    untrusted: true,
  };
}

/** Wraps fetched text in untrusted-data delimiters (D-11 prompt-injection guard). */
export function wrapUntrustedSourceText(source: Pick<SourceFetchResult, "finalUrl" | "fetchedAt" | "text">): string {
  const safeUrl = sanitizeUntrusted(String(source.finalUrl)).replace(/"/g, "%22").slice(0, 500);
  const safeFetchedAt = sanitizeUntrusted(String(source.fetchedAt)).replace(/"/g, "%22").slice(0, 64);
  return `<<<FETCHED_SOURCE url="${safeUrl}" fetched_at="${safeFetchedAt}">>>\n${sanitizeUntrusted(source.text)}\n<<<END_FETCHED_SOURCE>>>`;
}
