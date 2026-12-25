// @version 1.0.0
/**
 * SEC EDGAR adapter (design §4.5, OV-F-11).
 *
 * - Allowed hosts only: data.sec.gov, www.sec.gov, sec.gov (every redirect is
 *   re-validated). Requests go through safeFetch (FR-DATA-06) by default.
 * - Global token bucket 10 req/s (burst 10) + concurrency 2; 429/503 honour
 *   Retry-After (seconds or HTTP-date) with exponential backoff capped at 60s,
 *   up to 3 retries, then FETCH_RATE_LIMITED.
 * - User-Agent comes from CO_NEWBIZ_SEC_USER_AGENT and must carry a contact
 *   email or URL; missing/invalid blocks the fetch with FETCH_FAILED
 *   ("UA config missing/invalid"). The UA value is never logged/returned.
 * - Endpoints: submissions (with files[] pagination), companyfacts,
 *   companyconcept; accession URL builder.
 * - Cache TTLs: index 24h, filing/companyfacts/companyconcept 30d.
 * - Taxonomy whitelist: only us-gaap / ifrs-full fact values; standard derived.
 */
import { createHash } from "node:crypto";
import { normalizeCik } from "./overseas-entity-resolution.ts";
import type { FinancialSourceReasonCode } from "./financial-source-reason-codes.ts";
import { SEC_EDGAR_ALLOWED_HOSTS } from "./financial-source-manifest.ts";
import { getRegistryRecord } from "./financial-source-registry.ts";
import { deriveAccountingStandard, isAllowedFactTaxonomy } from "./financial-xbrl-mapping.ts";
import type { SafeFetchInit } from "../../../scripts/lib/ssrf.ts";

export const SEC_DEFAULT_UA_CONFIG_KEY = "CO_NEWBIZ_SEC_USER_AGENT";
export const SEC_ALLOWED_HOSTS = SEC_EDGAR_ALLOWED_HOSTS;
export const SEC_RATE_LIMIT_PER_SECOND = 10;
export const SEC_RATE_LIMIT_BURST = 10;
export const SEC_MAX_CONCURRENCY = 2;
export const SEC_MAX_RETRIES = 3;
export const SEC_MAX_BACKOFF_MS = 60_000;
export const SEC_CACHE_TTL_INDEX_SECONDS = 24 * 60 * 60;
export const SEC_CACHE_TTL_FILING_SECONDS = 30 * 24 * 60 * 60;
export const SEC_REQUEST_BUDGET_PER_RUN = 20;

export class SecEdgarError extends Error {
  readonly reasonCode: FinancialSourceReasonCode;
  readonly detail: string;
  readonly httpStatus: number | null;
  constructor(reasonCode: FinancialSourceReasonCode, detail: string, httpStatus: number | null = null) {
    super(`${reasonCode}: ${detail}`);
    this.name = "SecEdgarError";
    this.reasonCode = reasonCode;
    this.detail = detail;
    this.httpStatus = httpStatus;
  }
}

// ── Host allowlist / URL builders ───────────────────────────────────────────

export function isAllowedSecHost(hostname: string): boolean {
  return (SEC_ALLOWED_HOSTS as readonly string[]).includes(hostname.toLowerCase());
}

export function assertAllowedSecUrl(rawUrl: string): URL {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new SecEdgarError("FETCH_FAILED", "invalid URL");
  }
  if (url.protocol !== "https:") {
    throw new SecEdgarError("FETCH_FAILED", "only https is allowed for SEC endpoints");
  }
  if (!isAllowedSecHost(url.hostname)) {
    throw new SecEdgarError("FETCH_FAILED", `host not in SEC allowlist: ${url.hostname}`);
  }
  return url;
}

export function cikPathSegment(cik: string): string {
  const digits = normalizeCik(cik);
  if (!digits) throw new SecEdgarError("FETCH_FAILED", "invalid CIK");
  return digits;
}

export function cikIntString(cik: string): string {
  const padded = cikPathSegment(cik);
  return String(BigInt(padded));
}

export function submissionsUrl(cik: string): string {
  return `https://data.sec.gov/submissions/CIK${cikPathSegment(cik)}.json`;
}

export function submissionsFileUrl(name: string): string {
  if (!/^CIK\d{10}-submissions-\d+\.json$/.test(name)) {
    throw new SecEdgarError("FETCH_FAILED", "invalid submissions pagination file name");
  }
  return `https://data.sec.gov/submissions/${name}`;
}

export function companyFactsUrl(cik: string): string {
  return `https://data.sec.gov/api/xbrl/companyfacts/CIK${cikPathSegment(cik)}.json`;
}

export function companyConceptUrl(cik: string, taxonomy: string, tag: string): string {
  if (!/^[a-z0-9-]+$/.test(taxonomy) || !/^[A-Za-z0-9]+$/.test(tag)) {
    throw new SecEdgarError("FETCH_FAILED", "invalid concept path segment");
  }
  return `https://data.sec.gov/api/xbrl/companyconcept/CIK${cikPathSegment(cik)}/${taxonomy}/${tag}.json`;
}

/** Normalize accession to XXXXXXXX-YY-ZZZZZZ (uppercase). */
export function normalizeAccession(value: string): string {
  const raw = String(value ?? "")
    .trim()
    .toUpperCase();
  const digits = raw.replace(/[^0-9]/g, "");
  if (digits.length !== 18) {
    throw new SecEdgarError("UNPARSEABLE_FILING", "invalid accession number");
  }
  return `${digits.slice(0, 10)}-${digits.slice(10, 12)}-${digits.slice(12, 18)}`;
}

export function accessionNoDashes(accession: string): string {
  return normalizeAccession(accession).replace(/-/g, "");
}

/** Human filing index URL (§4.5). */
export function buildFilingIndexUrl(cik: string, accession: string): string {
  const acc = normalizeAccession(accession);
  const nodash = acc.replace(/-/g, "");
  return `https://www.sec.gov/Archives/edgar/data/${cikIntString(cik)}/${nodash}/${acc}-index.htm`;
}

// ── User-Agent validation ───────────────────────────────────────────────────

const EMAIL_RE = /[^\s@]+@[^\s@]+\.[A-Za-z]{2,}/;
const URL_RE = /https?:\/\/[^\s]+/;

export interface UaConfigResult {
  ok: boolean;
  /** Only present when ok; never log or persist this value. */
  userAgent?: string;
  configKey: string;
  reason?: string;
}

export function isValidSecUserAgent(value: string | null | undefined): boolean {
  if (typeof value !== "string") return false;
  const v = value.trim();
  if (v.length < 8 || v.length > 256) return false;
  if (/[\r\n]/.test(v)) return false;
  // Template: "{app_name} {app_version} ({contact_email})" (or a contact URL).
  const hasContact = EMAIL_RE.test(v) || URL_RE.test(v);
  const tokens = v.split(/\s+/).filter(Boolean);
  return hasContact && tokens.length >= 2;
}

export function resolveSecUserAgent(
  env: Record<string, string | undefined> = process.env,
  configKey: string = SEC_DEFAULT_UA_CONFIG_KEY,
): UaConfigResult {
  const raw = env[configKey];
  if (typeof raw !== "string" || !isValidSecUserAgent(raw)) {
    return { ok: false, configKey, reason: "UA config missing/invalid" };
  }
  return { ok: true, userAgent: raw.trim(), configKey };
}

/** Removes UA-like contact strings from arbitrary text before logging/error surfaces. */
export function redactContactText(text: string, userAgent?: string | null): string {
  let out = text;
  if (userAgent) out = out.split(userAgent).join("[redacted-user-agent]");
  out = out.replace(EMAIL_RE, "[redacted-contact]");
  return out;
}

// ── Rate limiter / concurrency ──────────────────────────────────────────────

export interface LimiterClock {
  now: () => number;
  sleep: (ms: number) => Promise<void>;
}

const realClock: LimiterClock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

export class TokenBucketRateLimiter {
  private tokens: number;
  private lastRefill: number;
  readonly ratePerSecond: number;
  readonly burst: number;
  private readonly clock: LimiterClock;

  constructor(opts: { ratePerSecond?: number; burst?: number; clock?: Partial<LimiterClock> } = {}) {
    const rate = opts.ratePerSecond ?? SEC_RATE_LIMIT_PER_SECOND;
    this.ratePerSecond = Math.min(rate, SEC_RATE_LIMIT_PER_SECOND);
    this.burst = Math.min(opts.burst ?? SEC_RATE_LIMIT_BURST, SEC_RATE_LIMIT_BURST);
    this.clock = { ...realClock, ...opts.clock };
    this.tokens = this.burst;
    this.lastRefill = this.clock.now();
  }

  private refill(): void {
    const now = this.clock.now();
    const elapsed = Math.max(0, now - this.lastRefill);
    this.tokens = Math.min(this.burst, this.tokens + (elapsed / 1000) * this.ratePerSecond);
    this.lastRefill = now;
  }

  async acquire(): Promise<void> {
    for (;;) {
      this.refill();
      if (this.tokens >= 1) {
        this.tokens -= 1;
        return;
      }
      const waitMs = Math.max(1, Math.ceil(((1 - this.tokens) / this.ratePerSecond) * 1000));
      await this.clock.sleep(waitMs);
    }
  }
}

class Semaphore {
  private active = 0;
  private queue: Array<() => void> = [];
  constructor(private readonly max: number) {}
  async acquire(): Promise<() => void> {
    if (this.active < this.max) {
      this.active += 1;
      return () => this.release();
    }
    await new Promise<void>((resolve) => this.queue.push(resolve));
    this.active += 1;
    return () => this.release();
  }
  private release(): void {
    this.active -= 1;
    const next = this.queue.shift();
    if (next) next();
  }
}

export const secGlobalRateLimiter = new TokenBucketRateLimiter();

// ── Cache ───────────────────────────────────────────────────────────────────

export type SecCacheResourceType = "index" | "companyfacts" | "companyconcept" | "filing";

export interface FinancialSourceCacheRow {
  source_id: string;
  resource_key: string;
  resource_type: SecCacheResourceType;
  http_status: number;
  etag: string | null;
  last_modified: string | null;
  fetched_at: string;
  expires_at: string;
  payload_json: string;
  content_hash: string;
}

export interface FinancialSourceCacheStore {
  get(sourceId: string, resourceKey: string): FinancialSourceCacheRow | null;
  put(row: FinancialSourceCacheRow): void;
  touch(sourceId: string, resourceKey: string, fetchedAt: string, expiresAt: string): void;
}

export class MemoryCacheStore implements FinancialSourceCacheStore {
  readonly rows = new Map<string, FinancialSourceCacheRow>();
  get(sourceId: string, resourceKey: string): FinancialSourceCacheRow | null {
    return this.rows.get(`${sourceId}\u0000${resourceKey}`) ?? null;
  }
  put(row: FinancialSourceCacheRow): void {
    this.rows.set(`${row.source_id}\u0000${row.resource_key}`, row);
  }
  touch(sourceId: string, resourceKey: string, fetchedAt: string, expiresAt: string): void {
    const key = `${sourceId}\u0000${resourceKey}`;
    const row = this.rows.get(key);
    if (row) this.rows.set(key, { ...row, fetched_at: fetchedAt, expires_at: expiresAt });
  }
}

export function resolveCacheTtlSeconds(resourceType: SecCacheResourceType): number {
  return resourceType === "index" ? SEC_CACHE_TTL_INDEX_SECONDS : SEC_CACHE_TTL_FILING_SECONDS;
}

// ── Client ───────────────────────────────────────────────────────────────────

export type SecFetcher = (url: string, init: SafeFetchInit) => Promise<Response>;

export interface SecEdgarClientOptions {
  userAgent?: string;
  env?: Record<string, string | undefined>;
  uaConfigKey?: string;
  fetcher?: SecFetcher;
  rateLimiter?: TokenBucketRateLimiter;
  clock?: Partial<LimiterClock>;
  maxConcurrent?: number;
  maxRetries?: number;
  maxRequestsPerRun?: number;
  sourceId?: string;
  cache?: FinancialSourceCacheStore;
}

export interface SecResponse<T = unknown> {
  status: number;
  data: T;
  etag: string | null;
  lastModified: string | null;
  requestCost: number;
}

const defaultFetcher: SecFetcher = async (url, init) => {
  const { safeFetch } = await import("../../../db/lib/guarded-fetch.ts");
  return safeFetch(url, init);
};

export class SecEdgarClient {
  private readonly userAgent: string;
  private readonly fetcher: SecFetcher;
  private readonly limiter: TokenBucketRateLimiter;
  private readonly clock: LimiterClock;
  private readonly semaphore: Semaphore;
  private readonly maxRetries: number;
  private readonly maxRequestsPerRun: number;
  private requestsUsed = 0;
  private readonly sourceId: string;
  private readonly cache: FinancialSourceCacheStore | null;

  constructor(opts: SecEdgarClientOptions = {}) {
    let ua = opts.userAgent;
    if (!ua) {
      const resolved = resolveSecUserAgent(opts.env ?? process.env, opts.uaConfigKey ?? SEC_DEFAULT_UA_CONFIG_KEY);
      if (!resolved.ok || !resolved.userAgent) {
        // Detail names only the config key, never the missing/invalid value.
        throw new SecEdgarError("FETCH_FAILED", `UA config missing/invalid (${resolved.configKey})`);
      }
      ua = resolved.userAgent;
    } else if (!isValidSecUserAgent(ua)) {
      throw new SecEdgarError(
        "FETCH_FAILED",
        `UA config missing/invalid (${opts.uaConfigKey ?? SEC_DEFAULT_UA_CONFIG_KEY})`,
      );
    }
    this.userAgent = ua.trim();
    this.fetcher = opts.fetcher ?? defaultFetcher;
    this.limiter = opts.rateLimiter ?? new TokenBucketRateLimiter({ clock: opts.clock });
    this.clock = { ...realClock, ...opts.clock };
    this.semaphore = new Semaphore(Math.min(opts.maxConcurrent ?? SEC_MAX_CONCURRENCY, SEC_MAX_CONCURRENCY));
    this.maxRetries = opts.maxRetries ?? SEC_MAX_RETRIES;
    this.maxRequestsPerRun = opts.maxRequestsPerRun ?? SEC_REQUEST_BUDGET_PER_RUN;
    this.sourceId = opts.sourceId ?? "seed_src_sec_edgar";
    this.cache = opts.cache ?? null;
  }

  get requestCost(): number {
    return this.requestsUsed;
  }

  remainingBudget(): number {
    return Math.max(0, this.maxRequestsPerRun - this.requestsUsed);
  }

  private parseRetryAfterMs(value: string | null): number | null {
    if (!value) return null;
    const trimmed = value.trim();
    if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000;
    const at = Date.parse(trimmed);
    if (!Number.isNaN(at)) return Math.max(0, at - this.clock.now());
    return null;
  }

  /** Low-level guarded GET with redirects re-validated, rate limit, retry/backoff, budget. */
  async request(url: string, extraHeaders: Record<string, string> = {}): Promise<Response> {
    let current = assertAllowedSecUrl(url).toString();
    let redirects = 0;
    for (;;) {
      if (this.requestsUsed >= this.maxRequestsPerRun) {
        throw new SecEdgarError("REQUEST_BUDGET_EXHAUSTED", `request budget ${this.maxRequestsPerRun} exhausted`);
      }
      const release = await this.semaphore.acquire();
      try {
        await this.limiter.acquire();
        this.requestsUsed += 1;
        const res = await this.fetchWithRetry(current, extraHeaders);
        if (res.status === 304) return res;
        if (res.status >= 300 && res.status < 400) {
          const location = res.headers.get("location");
          if (!location || redirects >= 3) {
            throw new SecEdgarError("FETCH_FAILED", "redirect not allowed or too many redirects", res.status);
          }
          const nextUrl = new URL(location, current).toString();
          current = assertAllowedSecUrl(nextUrl).toString();
          redirects += 1;
          continue;
        }
        if (res.status === 304) return res;
        if (!res.ok) {
          throw new SecEdgarError("FETCH_FAILED", `HTTP ${res.status}`, res.status);
        }
        return res;
      } finally {
        release();
      }
    }
  }

  private async fetchWithRetry(url: string, extraHeaders: Record<string, string>): Promise<Response> {
    let lastStatus = 0;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      const headers: Record<string, string> = {
        "User-Agent": this.userAgent,
        Accept: "application/json",
        ...extraHeaders,
      };
      let res: Response;
      try {
        res = await this.fetcher(url, { headers });
      } catch (err) {
        const message = redactContactText(err instanceof Error ? err.message : String(err), this.userAgent);
        if (attempt >= this.maxRetries) {
          throw new SecEdgarError("FETCH_FAILED", `network error: ${message}`);
        }
        await this.backoff(attempt, null);
        continue;
      }
      lastStatus = res.status;
      if (res.status === 304) return res;
      if (res.status === 429 || res.status === 503) {
        if (attempt >= this.maxRetries) {
          throw new SecEdgarError("FETCH_RATE_LIMITED", `HTTP ${res.status} after retries`, res.status);
        }
        const retryAfter = this.parseRetryAfterMs(res.headers.get("retry-after"));
        await this.backoff(attempt, retryAfter);
        continue;
      }
      if (res.status >= 500) {
        if (attempt >= this.maxRetries) {
          throw new SecEdgarError("FETCH_FAILED", `HTTP ${res.status} after retries`, res.status);
        }
        await this.backoff(attempt, null);
        continue;
      }
      return res;
    }
    throw new SecEdgarError("FETCH_RATE_LIMITED", `HTTP ${lastStatus}`, lastStatus || null);
  }

  private async backoff(attempt: number, retryAfterMs: number | null): Promise<void> {
    const exp = Math.min(SEC_MAX_BACKOFF_MS, 1000 * 2 ** attempt);
    const waitMs = Math.min(SEC_MAX_BACKOFF_MS, Math.max(retryAfterMs ?? 0, exp));
    await this.clock.sleep(waitMs);
  }

  /** Cached JSON GET: cache hit before expiry, conditional revalidation on 304, TTL by resource type. */
  async getJsonCached<T = unknown>(
    url: string,
    resourceType: SecCacheResourceType,
    resourceKey: string = url,
  ): Promise<{ data: T; fromCache: boolean; status: number; fetchedAt: string }> {
    const nowMs = this.clock.now();
    const existing = this.cache?.get(this.sourceId, resourceKey) ?? null;
    if (existing && Date.parse(existing.expires_at) > nowMs) {
      return {
        data: JSON.parse(existing.payload_json) as T,
        fromCache: true,
        status: existing.http_status,
        fetchedAt: existing.fetched_at,
      };
    }
    const conditional: Record<string, string> = {};
    if (existing?.etag) conditional["If-None-Match"] = existing.etag;
    if (existing?.last_modified) conditional["If-Modified-Since"] = existing.last_modified;

    const res = await this.request(url, conditional);
    const fetchedAt = new Date(this.clock.now()).toISOString();
    const expiresAt = new Date(this.clock.now() + resolveCacheTtlSeconds(resourceType) * 1000).toISOString();

    if (res.status === 304 && existing) {
      this.cache?.touch(this.sourceId, resourceKey, fetchedAt, expiresAt);
      return {
        data: JSON.parse(existing.payload_json) as T,
        fromCache: true,
        status: 304,
        fetchedAt,
      };
    }
    const body = (await res.json()) as T;
    const payload = JSON.stringify(body);
    if (this.cache) {
      this.cache.put({
        source_id: this.sourceId,
        resource_key: resourceKey,
        resource_type: resourceType,
        http_status: res.status,
        etag: res.headers.get("etag"),
        last_modified: res.headers.get("last-modified"),
        fetched_at: fetchedAt,
        expires_at: expiresAt,
        payload_json: payload,
        content_hash: createHash("sha256").update(payload).digest("hex"),
      });
    }
    return { data: body, fromCache: false, status: res.status, fetchedAt };
  }

  async fetchCompanyFacts(cik: string): Promise<{ data: Record<string, unknown>; fromCache: boolean }> {
    const url = companyFactsUrl(cik);
    const r = await this.getJsonCached<Record<string, unknown>>(
      url,
      "companyfacts",
      `companyfacts:${cikPathSegment(cik)}`,
    );
    return { data: r.data, fromCache: r.fromCache };
  }

  async fetchCompanyConcept(
    cik: string,
    taxonomy: string,
    tag: string,
  ): Promise<{ data: Record<string, unknown>; fromCache: boolean }> {
    const url = companyConceptUrl(cik, taxonomy, tag);
    const r = await this.getJsonCached<Record<string, unknown>>(
      url,
      "companyconcept",
      `companyconcept:${cikPathSegment(cik)}:${taxonomy}:${tag}`,
    );
    return { data: r.data, fromCache: r.fromCache };
  }

  /** Submissions index with files[] pagination (each additional file host-validated). */
  async fetchSubmissions(cik: string): Promise<{
    primary: Record<string, unknown>;
    additionalFiles: Array<{ name: string; data: Record<string, unknown> }>;
  }> {
    const key = `submissions:${cikPathSegment(cik)}`;
    const primary = await this.getJsonCached<Record<string, unknown>>(submissionsUrl(cik), "index", key);
    const primaryData = primary.data;
    const files = (primaryData.filings as { files?: Array<{ name?: string }> } | undefined)?.files ?? [];
    const additionalFiles: Array<{ name: string; data: Record<string, unknown> }> = [];
    for (const f of files) {
      if (!f || typeof f.name !== "string") continue;
      if (!/^CIK\d{10}-submissions-\d+\.json$/.test(f.name)) {
        throw new SecEdgarError("UNPARSEABLE_FILING", "invalid submissions pagination file name");
      }
      const url = submissionsFileUrl(f.name);
      const page = await this.getJsonCached<Record<string, unknown>>(url, "index", `submissions-file:${f.name}`);
      additionalFiles.push({ name: f.name, data: page.data });
    }
    return { primary: primaryData, additionalFiles };
  }
}

export function secEdgarUaConfigKey(): string {
  return getRegistryRecord("sec_edgar")?.uaConfigKey ?? SEC_DEFAULT_UA_CONFIG_KEY;
}

export { deriveAccountingStandard, isAllowedFactTaxonomy };

// ── Fact selection precedence (design §4.5) ─────────────────────────────────

export interface FactSelectionCandidate {
  form?: string | null;
  filed?: string | null;
  accepted?: string | null;
  acceptanceDateTime?: string | null;
  frame?: string | null;
  dimensions?: unknown[] | null;
  isAmendment?: boolean;
}

/** Regular-report form priority: 10-K/20-F/40-F > 10-Q/6-K > other. */
export function filingFormPriority(form: string | null | undefined): number {
  const base = (form ?? "").trim().toUpperCase().replace(/\/A$/, "");
  if (base === "10-K" || base === "20-F" || base === "40-F") return 3;
  if (base === "10-Q" || base === "6-K") return 2;
  return 1;
}

export function acceptedTimestamp(c: FactSelectionCandidate): number {
  for (const raw of [c.accepted, c.acceptanceDateTime, c.filed]) {
    if (typeof raw === "string" && raw.trim()) {
      const t = Date.parse(raw);
      if (!Number.isNaN(t)) return t;
    }
  }
  return 0;
}

function compareFactPreference(
  a: FactSelectionCandidate,
  b: FactSelectionCandidate,
  expectedFrame: string | null,
): number {
  const ta = acceptedTimestamp(a);
  const tb = acceptedTimestamp(b);
  if (ta !== tb) return ta - tb;
  const fa = filingFormPriority(a.form);
  const fb = filingFormPriority(b.form);
  if (fa !== fb) return fa - fb;
  if (expectedFrame) {
    const ma = a.frame === expectedFrame ? 1 : 0;
    const mb = b.frame === expectedFrame ? 1 : 0;
    if (ma !== mb) return ma - mb;
  }
  const da = !a.dimensions || a.dimensions.length === 0 ? 1 : 0;
  const db = !b.dimensions || b.dimensions.length === 0 ? 1 : 0;
  if (da !== db) return da - db;
  return 0;
}

/**
 * Select the preferred fact among candidates for the same concept/period/unit:
 * ① latest filed/acceptance ② form priority ③ frame match ④ dimensionless
 * ⑤ amendment handling happens in revision normalization (original retained,
 * latest amendment active). Returns null for an empty list.
 */
export function selectPreferredFact<T extends FactSelectionCandidate>(
  facts: readonly T[],
  opts: { expectedFrame?: string | null } = {},
): T | null {
  if (facts.length === 0) return null;
  let best = facts[0];
  for (let i = 1; i < facts.length; i++) {
    if (compareFactPreference(facts[i], best, opts.expectedFrame ?? null) > 0) best = facts[i];
  }
  return best;
}
