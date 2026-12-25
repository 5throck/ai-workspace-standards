// @version 1.0.0
/**
 * DB-backed S1 trusted source-domain registry (design
 * 2026-12-15-s1-search-source-acquisition-design D-4, §5.2 follow-up).
 *
 * Admin-managed `s1_source_domain` table (migration 0223) with a JSON seed
 * mirroring `s1-source-domains.json`. The pure validation / lookup helpers stay
 * in `s1-source-domains.ts`; this module owns persistence, candidate
 * suggestions from `market_external_reference`, and the runtime registry
 * loader used by the pipeline and search-assist.
 *
 * The runtime loader falls back to the shipped JSON registry when the table is
 * missing or completely empty (e.g. unit tests on a bare SQLite database), and
 * otherwise reads active rows so admin edits take effect on the next call. The
 * process-local cache is keyed by the Database handle and a cheap signature of
 * the table contents (count / active count / max updated_at); writes through
 * this store also explicitly invalidate it.
 */
import type { Database } from "bun:sqlite";
import { getDb } from "../../../db/client.ts";
import {
  SOURCE_DOMAIN_CATEGORIES,
  SOURCE_DOMAIN_MARKETS,
  SOURCE_DOMAIN_REGISTRY,
  hostMatchesDomain,
  isValidSourceDomainHost,
  normalizeHost,
  type SourceDomainCategory,
  type SourceDomainEntry,
  type SourceDomainMarket,
  type SourceDomainRegistry,
} from "./s1-source-domains.ts";

export const SOURCE_DOMAIN_SOURCES = ["seed", "admin", "learned"] as const;
export type SourceDomainSource = (typeof SOURCE_DOMAIN_SOURCES)[number];
export type SourceDomainPriority = 1 | 2 | 3;

const CATEGORY_SET = new Set<string>(SOURCE_DOMAIN_CATEGORIES);
const MARKET_SET = new Set<string>(SOURCE_DOMAIN_MARKETS);
const SOURCE_SET = new Set<string>(SOURCE_DOMAIN_SOURCES);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const MAX_TEXT_LEN = 200;
const MAX_NOTES_LEN = 2000;
const MAX_DOMAINS_PER_ENTRY = 20;
const MAX_SITE_URL_LEN = 500;

export interface SourceDomainAdminItem {
  id: string;
  name_ko: string;
  name_en: string;
  site_url: string | null;
  domains: string[];
  category: SourceDomainCategory;
  markets: SourceDomainMarket[];
  priority: SourceDomainPriority;
  active: boolean;
  source: SourceDomainSource;
  notes: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface SourceDomainCandidateItem {
  domain: string;
  sample_url: string;
  source_label: string | null;
  count: number;
  last_seen_at: string | null;
  suggested_id: string;
  suggested_name_ko: string;
  suggested_name_en: string;
  suggested_category: SourceDomainCategory;
  suggested_markets: SourceDomainMarket[];
  suggested_priority: SourceDomainPriority;
}

export interface CreateSourceDomainInput {
  id?: string;
  name_ko: string;
  name_en: string;
  site_url?: string | null;
  domains: string[];
  category: SourceDomainCategory;
  markets?: SourceDomainMarket[];
  priority?: SourceDomainPriority;
  active?: boolean;
  source?: SourceDomainSource;
  notes?: string | null;
}

export type UpdateSourceDomainPatch = Partial<Omit<CreateSourceDomainInput, "id">>;

export interface ListSourceDomainsOptions {
  q?: string;
  category?: string;
  market?: string;
  active?: boolean;
  limit?: number;
  offset?: number;
}

export type SourceDomainErrorStatus = 400 | 404 | 409 | 422;

export class SourceDomainStoreError extends Error {
  readonly status: SourceDomainErrorStatus;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(status: SourceDomainErrorStatus, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "SourceDomainStoreError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

interface SourceDomainRow {
  id: string;
  name_ko: string;
  name_en: string;
  site_url: string | null;
  domains_json: string;
  category: string;
  markets_json: string;
  priority: number;
  active: number;
  source: string;
  notes: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

function resolveDb(db?: Database): Database {
  return (db ?? (getDb() as Database)) as Database;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function hasOwn(obj: Record<string, unknown>, key: string): boolean {
  return Object.hasOwn(obj, key);
}

function parseStringArray(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((v): v is string => typeof v === "string");
  } catch {
    return [];
  }
}

function rowToItem(row: SourceDomainRow): SourceDomainAdminItem {
  const priority: SourceDomainPriority = row.priority === 1 || row.priority === 2 ? row.priority : 3;
  const category = (CATEGORY_SET.has(row.category) ? row.category : "generic_web") as SourceDomainCategory;
  const source = (SOURCE_SET.has(row.source) ? row.source : "seed") as SourceDomainSource;
  return {
    id: row.id,
    name_ko: row.name_ko,
    name_en: row.name_en,
    site_url: row.site_url ?? null,
    domains: parseStringArray(row.domains_json),
    category,
    markets: parseStringArray(row.markets_json).filter((m): m is SourceDomainMarket => MARKET_SET.has(m)),
    priority,
    active: row.active === 1,
    source,
    notes: row.notes ?? null,
    created_by: row.created_by ?? null,
    updated_by: row.updated_by ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

interface NormalizedFields {
  id: string;
  name_ko: string;
  name_en: string;
  site_url: string | null;
  domains: string[];
  category: SourceDomainCategory;
  markets: SourceDomainMarket[];
  priority: SourceDomainPriority;
  active: boolean;
  source: SourceDomainSource;
  notes: string | null;
}

function validateName(raw: unknown, field: string, errors: string[]): string {
  if (typeof raw !== "string" || raw.trim() === "") {
    errors.push(`${field} must be a non-empty string`);
    return "";
  }
  const trimmed = raw.trim();
  if (trimmed.length > MAX_TEXT_LEN) errors.push(`${field} must be ${MAX_TEXT_LEN} characters or fewer`);
  return trimmed;
}

function validateDomains(raw: unknown, errors: string[]): string[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    errors.push("domains must be a non-empty array");
    return [];
  }
  if (raw.length > MAX_DOMAINS_PER_ENTRY) {
    errors.push(`domains must contain at most ${MAX_DOMAINS_PER_ENTRY} entries`);
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (const [index, entry] of raw.entries()) {
    if (typeof entry !== "string") {
      errors.push(`domains[${index}] must be a string`);
      continue;
    }
    const normalized = normalizeHost(entry);
    if (!isValidSourceDomainHost(normalized)) {
      errors.push(`domains[${index}] must be a lowercase host without scheme/path ("${entry}")`);
      continue;
    }
    if (seen.has(normalized)) {
      errors.push(`domains[${index}] duplicates "${normalized}"`);
      continue;
    }
    seen.add(normalized);
    out.push(normalized);
  }
  return out;
}

function validateMarkets(raw: unknown, errors: string[]): SourceDomainMarket[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    errors.push("markets must be a non-empty array");
    return [];
  }
  const out: SourceDomainMarket[] = [];
  const seen = new Set<string>();
  for (const [index, entry] of raw.entries()) {
    if (typeof entry !== "string" || !MARKET_SET.has(entry)) {
      errors.push(`markets[${index}] must be "domestic" or "global"`);
      continue;
    }
    if (seen.has(entry)) {
      errors.push(`markets[${index}] duplicates "${entry}"`);
      continue;
    }
    seen.add(entry);
    out.push(entry as SourceDomainMarket);
  }
  return out;
}

function validateCategory(raw: unknown, errors: string[]): SourceDomainCategory {
  if (typeof raw !== "string" || !CATEGORY_SET.has(raw)) {
    errors.push("category must be a known category");
    return "generic_web";
  }
  return raw as SourceDomainCategory;
}

function validatePriority(raw: unknown, errors: string[]): SourceDomainPriority {
  if (raw === undefined) return 3;
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 1 || raw > 3) {
    errors.push("priority must be an integer 1..3");
    return 3;
  }
  return raw as SourceDomainPriority;
}

function validateActive(raw: unknown, errors: string[]): boolean {
  if (raw === undefined) return true;
  if (typeof raw === "boolean") return raw;
  if (raw === 0 || raw === 1) return raw === 1;
  errors.push("active must be a boolean");
  return true;
}

function validateSource(raw: unknown, errors: string[], fallback: SourceDomainSource): SourceDomainSource {
  if (raw === undefined) return fallback;
  if (typeof raw !== "string" || !SOURCE_SET.has(raw)) {
    errors.push(`source must be one of ${SOURCE_DOMAIN_SOURCES.join(", ")}`);
    return fallback;
  }
  return raw as SourceDomainSource;
}

function validateSiteUrl(raw: unknown, errors: string[]): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "string") {
    errors.push("site_url must be a string or null");
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  if (trimmed.length > MAX_SITE_URL_LEN) {
    errors.push(`site_url must be ${MAX_SITE_URL_LEN} characters or fewer`);
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      errors.push("site_url must be an http(s) URL");
      return null;
    }
  } catch {
    errors.push("site_url must be an http(s) URL");
    return null;
  }
  return trimmed;
}

function validateNotes(raw: unknown, errors: string[]): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "string") {
    errors.push("notes must be a string or null");
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  if (trimmed.length > MAX_NOTES_LEN) {
    errors.push(`notes must be ${MAX_NOTES_LEN} characters or fewer`);
    return null;
  }
  return trimmed;
}

function validateId(raw: unknown, errors: string[]): string | null {
  if (raw === undefined || raw === null || raw === "") return null;
  if (typeof raw !== "string") {
    errors.push("id must be a string");
    return null;
  }
  const trimmed = raw.trim();
  if (!ID_PATTERN.test(trimmed)) {
    errors.push("id must be 1-64 letters, digits, hyphens or underscores (starting alphanumeric)");
    return null;
  }
  return trimmed;
}

function slugify(input: string): string {
  const slug = input
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");
  return slug || "source";
}

function deriveUniqueId(preferred: string, usedIds: Set<string>): string {
  const base = slugify(preferred);
  let candidate = base;
  let suffix = 2;
  while (usedIds.has(candidate)) {
    const tail = `-${suffix++}`;
    candidate = `${base.slice(0, 64 - tail.length).replace(/-+$/g, "")}${tail}`;
  }
  return candidate;
}

function allRows(db: Database): SourceDomainRow[] {
  return db
    .query("SELECT * FROM s1_source_domain ORDER BY category ASC, priority ASC, id ASC")
    .all() as SourceDomainRow[];
}

function tryAllRows(db: Database): SourceDomainRow[] | null {
  try {
    return allRows(db);
  } catch (err) {
    if (/no such table/i.test(err instanceof Error ? err.message : String(err))) return null;
    throw err;
  }
}

function parseStoredDomains(rows: SourceDomainRow[], selfId?: string): Array<{ id: string; domains: string[] }> {
  return rows
    .filter((row) => row.id !== selfId)
    .map((row) => ({ id: row.id, domains: parseStringArray(row.domains_json) }));
}

function assertUniqueDomains(db: Database, domains: string[], selfId?: string): void {
  const rows = allRows(db);
  for (const other of parseStoredDomains(rows, selfId)) {
    for (const domain of domains) {
      if (other.domains.includes(domain)) {
        throw new SourceDomainStoreError(
          409,
          "source_domain_duplicate_domain",
          `domain "${domain}" is already registered by source domain "${other.id}"`,
          { domain, existing_id: other.id },
        );
      }
    }
  }
}

function normalizeCreateInput(
  db: Database,
  input: Record<string, unknown>,
): { fields: NormalizedFields; errors: string[] } {
  const errors: string[] = [];
  const nameKo = validateName(input.name_ko, "name_ko", errors);
  const nameEn = validateName(input.name_en, "name_en", errors);
  const domains = validateDomains(input.domains, errors);
  const category = validateCategory(input.category, errors);
  const markets =
    input.markets === undefined ? (["global"] as SourceDomainMarket[]) : validateMarkets(input.markets, errors);
  const priority = validatePriority(input.priority, errors);
  const active = validateActive(input.active, errors);
  const source = validateSource(input.source, errors, "admin");
  const siteUrl = validateSiteUrl(input.site_url, errors);
  const notes = validateNotes(input.notes, errors);

  let id = validateId(input.id, errors);
  if (id === null && errors.length === 0) {
    const usedIds = new Set(allRows(db).map((row) => row.id));
    const preferred = nameEn !== "" ? nameEn : domains[0] ? domains[0].split(".")[0] : nameKo;
    id = deriveUniqueId(preferred, usedIds);
  }

  return {
    errors,
    fields: {
      id: id ?? "",
      name_ko: nameKo,
      name_en: nameEn,
      site_url: siteUrl,
      domains,
      category,
      markets,
      priority,
      active,
      source,
      notes,
    },
  };
}

/** List registry entries with optional text/category/market/active filters and paging. */
export function listSourceDomains(
  db?: Database,
  opts: ListSourceDomainsOptions = {},
): { items: SourceDomainAdminItem[]; total: number } {
  const d = resolveDb(db);
  if (opts.category !== undefined && opts.category !== "" && !CATEGORY_SET.has(opts.category)) {
    throw new SourceDomainStoreError(
      400,
      "invalid_filter",
      `category must be one of ${SOURCE_DOMAIN_CATEGORIES.join(", ")}`,
    );
  }
  if (opts.market !== undefined && opts.market !== "" && !MARKET_SET.has(opts.market)) {
    throw new SourceDomainStoreError(400, "invalid_filter", 'market must be "domestic" or "global"');
  }
  if (opts.active !== undefined && typeof opts.active !== "boolean") {
    throw new SourceDomainStoreError(400, "invalid_filter", "active must be a boolean");
  }
  const rows = tryAllRows(d);
  if (rows === null) return { items: [], total: 0 };

  let items = rows.map(rowToItem);
  if (opts.category) items = items.filter((item) => item.category === opts.category);
  if (opts.market) items = items.filter((item) => item.markets.includes(opts.market as SourceDomainMarket));
  if (opts.active !== undefined) items = items.filter((item) => item.active === opts.active);
  const q = opts.q?.trim().toLowerCase();
  if (q) {
    items = items.filter((item) => {
      const haystack = [
        item.id,
        item.name_ko,
        item.name_en,
        item.site_url ?? "",
        item.category,
        item.notes ?? "",
        ...item.domains,
      ]
        .join("\n")
        .toLowerCase();
      return haystack.includes(q);
    });
  }

  const total = items.length;
  const rawLimit = opts.limit;
  const limit =
    rawLimit === undefined || !Number.isFinite(rawLimit) ? 200 : Math.min(500, Math.max(0, Math.floor(rawLimit)));
  const rawOffset = opts.offset;
  const offset = rawOffset === undefined || !Number.isFinite(rawOffset) ? 0 : Math.max(0, Math.floor(rawOffset));
  return { items: items.slice(offset, offset + limit), total };
}

/** Fetch one registry entry by id, or null when unknown. */
export function getSourceDomain(db: Database | undefined, id: string): SourceDomainAdminItem | null {
  const d = resolveDb(db);
  const row = d.query("SELECT * FROM s1_source_domain WHERE id = ?").get(id) as SourceDomainRow | null | undefined;
  return row ? rowToItem(row) : null;
}

/** Create an admin-managed registry entry. Throws SourceDomainStoreError on validation/duplicate errors. */
export function createSourceDomain(
  db: Database | undefined,
  input: unknown,
  actor: string,
  opts: { now?: string } = {},
): SourceDomainAdminItem {
  const d = resolveDb(db);
  if (!isPlainObject(input)) {
    throw new SourceDomainStoreError(400, "invalid_source_domain", "source domain input must be an object");
  }
  const { fields, errors } = normalizeCreateInput(d, input);
  if (errors.length > 0) {
    throw new SourceDomainStoreError(422, "invalid_source_domain", errors.join("; "), { errors });
  }
  if (getSourceDomain(d, fields.id)) {
    throw new SourceDomainStoreError(409, "source_domain_id_exists", `source domain id "${fields.id}" already exists`, {
      id: fields.id,
    });
  }
  assertUniqueDomains(d, fields.domains);

  const now = opts.now ?? new Date().toISOString();
  try {
    d.run(
      `INSERT INTO s1_source_domain
        (id, name_ko, name_en, site_url, domains_json, category, markets_json, priority, active, source, notes,
         created_by, updated_by, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        fields.id,
        fields.name_ko,
        fields.name_en,
        fields.site_url,
        JSON.stringify(fields.domains),
        fields.category,
        JSON.stringify(fields.markets),
        fields.priority,
        fields.active ? 1 : 0,
        fields.source,
        fields.notes,
        actor,
        actor,
        now,
        now,
      ],
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (/no such table/i.test(message)) throw err;
    if (/UNIQUE|PRIMARY KEY/i.test(message)) {
      throw new SourceDomainStoreError(
        409,
        "source_domain_id_exists",
        `source domain id "${fields.id}" already exists`,
        {
          id: fields.id,
        },
      );
    }
    throw err;
  }
  invalidateSourceDomainRegistryCache();
  return getSourceDomain(d, fields.id) as SourceDomainAdminItem;
}

/** Partially update one registry entry (active=false is the soft-deactivate path). */
export function updateSourceDomain(
  db: Database | undefined,
  id: string,
  patch: unknown,
  actor: string,
  opts: { now?: string } = {},
): SourceDomainAdminItem {
  const d = resolveDb(db);
  if (!isPlainObject(patch)) {
    throw new SourceDomainStoreError(400, "invalid_source_domain", "source domain patch must be an object");
  }
  const existing = getSourceDomain(d, id);
  if (!existing) {
    throw new SourceDomainStoreError(404, "not_found", `source domain "${id}" does not exist`);
  }

  const errors: string[] = [];
  let nextPriority: SourceDomainPriority = existing.priority;
  if (hasOwn(patch, "priority")) {
    if (patch.priority === undefined) errors.push("priority must be an integer 1..3");
    else nextPriority = validatePriority(patch.priority, errors);
  }
  const next: NormalizedFields = {
    id: existing.id,
    name_ko: hasOwn(patch, "name_ko") ? validateName(patch.name_ko, "name_ko", errors) : existing.name_ko,
    name_en: hasOwn(patch, "name_en") ? validateName(patch.name_en, "name_en", errors) : existing.name_en,
    site_url: hasOwn(patch, "site_url") ? validateSiteUrl(patch.site_url, errors) : existing.site_url,
    domains: hasOwn(patch, "domains") ? validateDomains(patch.domains, errors) : existing.domains,
    category: hasOwn(patch, "category") ? validateCategory(patch.category, errors) : existing.category,
    markets: hasOwn(patch, "markets") ? validateMarkets(patch.markets, errors) : existing.markets,
    priority: nextPriority,
    active: hasOwn(patch, "active") ? validateActive(patch.active, errors) : existing.active,
    source: hasOwn(patch, "source") ? validateSource(patch.source, errors, existing.source) : existing.source,
    notes: hasOwn(patch, "notes") ? validateNotes(patch.notes, errors) : existing.notes,
  };
  if (errors.length > 0) {
    throw new SourceDomainStoreError(422, "invalid_source_domain", errors.join("; "), { errors });
  }
  if (hasOwn(patch, "domains")) assertUniqueDomains(d, next.domains, id);

  const now = opts.now ?? new Date().toISOString();
  d.run(
    `UPDATE s1_source_domain
        SET name_ko = ?, name_en = ?, site_url = ?, domains_json = ?, category = ?, markets_json = ?,
            priority = ?, active = ?, source = ?, notes = ?, updated_by = ?, updated_at = ?
      WHERE id = ?`,
    [
      next.name_ko,
      next.name_en,
      next.site_url,
      JSON.stringify(next.domains),
      next.category,
      JSON.stringify(next.markets),
      next.priority,
      next.active ? 1 : 0,
      next.source,
      next.notes,
      actor,
      now,
      id,
    ],
  );
  invalidateSourceDomainRegistryCache();
  return getSourceDomain(d, id) as SourceDomainAdminItem;
}

const GENERIC_CANDIDATE_HOSTS = new Set([
  "google.com",
  "bing.com",
  "duckduckgo.com",
  "wikipedia.org",
  "youtube.com",
  "facebook.com",
  "linkedin.com",
  "twitter.com",
  "x.com",
  "instagram.com",
  "reddit.com",
  "example.com",
  "example.org",
  "example.net",
  "localhost.com",
]);

function candidateHostFromRaw(raw: string): string {
  const host = normalizeHost(raw);
  if (!host) return "";
  const stripped = host.replace(/^www\./, "");
  if (!isValidSourceDomainHost(stripped)) return "";
  if (GENERIC_CANDIDATE_HOSTS.has(stripped)) return "";
  return stripped;
}

function looksLikeUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (/^https?:\/\//i.test(trimmed)) return true;
  return /^[a-z0-9.-]+\.[a-z]{2,}(?:\/|$)/i.test(trimmed) && !/\s/.test(trimmed);
}

function prettyHostLabel(domain: string): string {
  const label = domain.split(".")[0] ?? domain;
  const words = label.replace(/[-_]+/g, " ").trim();
  if (!words) return domain;
  return words
    .split(/\s+/)
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join(" ");
}

/** Suggested registry entries from external-reference domains not yet registered. */
export function sourceDomainCandidates(db?: Database, opts: { limit?: number } = {}): SourceDomainCandidateItem[] {
  const d = resolveDb(db);

  // Registered domains (active and inactive) — fall back to the shipped JSON
  // registry when the table is absent or empty on a bare test database.
  let registered: Array<{ id: string; domains: string[] }>;
  const tableRows = tryAllRows(d);
  if (tableRows === null || tableRows.length === 0) {
    registered = SOURCE_DOMAIN_REGISTRY.entries.map((entry) => ({ id: entry.id, domains: entry.domains }));
  } else {
    registered = parseStoredDomains(tableRows);
  }
  const existingIds = new Set(registered.map((entry) => entry.id));
  const isRegistered = (host: string): boolean =>
    registered.some((entry) => entry.domains.some((domain) => hostMatchesDomain(host, domain)));

  let rows: Array<{
    source_url: string | null;
    source_label: string | null;
    created_at: string | null;
    superseded_at: string | null;
  }> = [];
  try {
    rows = d
      .query(
        `SELECT source_url, source_label, created_at, superseded_at
           FROM market_external_reference
          ORDER BY created_at ASC`,
      )
      .all() as typeof rows;
  } catch (err) {
    if (/no such table/i.test(err instanceof Error ? err.message : String(err))) return [];
    throw err;
  }

  interface Agg {
    domain: string;
    count: number;
    lastSeenAt: string | null;
    latestUrl: string;
    latestLabel: string | null;
    latestAt: string;
    activeUrl: string;
    activeLabel: string | null;
    activeAt: string;
  }
  const byDomain = new Map<string, Agg>();
  for (const row of rows) {
    const rawUrl = typeof row.source_url === "string" ? row.source_url.trim() : "";
    const label = typeof row.source_label === "string" ? row.source_label.trim() : "";
    const urlCandidate = rawUrl || (looksLikeUrl(label) ? label : "");
    if (!urlCandidate) continue;
    const host = candidateHostFromRaw(urlCandidate);
    if (!host || isRegistered(host)) continue;
    const createdAt = typeof row.created_at === "string" ? row.created_at : "";
    let agg = byDomain.get(host);
    if (!agg) {
      agg = {
        domain: host,
        count: 0,
        lastSeenAt: null,
        latestUrl: urlCandidate,
        latestLabel: label || null,
        latestAt: createdAt,
        activeUrl: urlCandidate,
        activeLabel: label || null,
        activeAt: row.superseded_at == null ? createdAt : "",
      };
      byDomain.set(host, agg);
    }
    agg.count += 1;
    if (!agg.lastSeenAt || createdAt > agg.lastSeenAt) agg.lastSeenAt = createdAt || agg.lastSeenAt;
    if (createdAt >= agg.latestAt) {
      agg.latestAt = createdAt;
      agg.latestUrl = urlCandidate;
      if (label) agg.latestLabel = label;
    }
    if (row.superseded_at == null && createdAt >= agg.activeAt) {
      agg.activeAt = createdAt;
      agg.activeUrl = urlCandidate;
      if (label) agg.activeLabel = label;
    }
  }

  const sorted = [...byDomain.values()].sort((a, b) => b.count - a.count || (a.domain < b.domain ? -1 : 1));
  const rawLimit = opts.limit;
  const limit = rawLimit === undefined || !Number.isFinite(rawLimit) ? 100 : Math.max(0, Math.floor(rawLimit));
  return sorted.slice(0, limit).map((agg) => {
    const hasActiveSample = agg.activeAt !== "";
    const sampleUrl = hasActiveSample ? agg.activeUrl : agg.latestUrl;
    const sourceLabel = hasActiveSample ? agg.activeLabel : agg.latestLabel;
    const name = sourceLabel && sourceLabel.length > 0 ? sourceLabel : prettyHostLabel(agg.domain);
    const suggestedId = deriveUniqueId(agg.domain.split(".")[0] ?? agg.domain, existingIds);
    existingIds.add(suggestedId);
    return {
      domain: agg.domain,
      sample_url: sampleUrl,
      source_label: sourceLabel,
      count: agg.count,
      last_seen_at: agg.lastSeenAt,
      suggested_id: suggestedId,
      suggested_name_ko: name.slice(0, MAX_TEXT_LEN),
      suggested_name_en: name.slice(0, MAX_TEXT_LEN),
      suggested_category: "market_research",
      suggested_markets: ["global"],
      suggested_priority: 3,
    };
  });
}

// ── Runtime registry loader ──────────────────────────────────────────────────

let registryCache = new WeakMap<object, { signature: string; registry: SourceDomainRegistry }>();

/** Drop every cached DB registry view (called by CRUD writes and tests). */
export function invalidateSourceDomainRegistryCache(): void {
  registryCache = new WeakMap<object, { signature: string; registry: SourceDomainRegistry }>();
}

/**
 * Active registry for runtime hints. Reads active `s1_source_domain` rows and
 * excludes soft-deactivated entries; falls back to the shipped JSON registry
 * when the table is missing or holds no rows. An existing table with all rows
 * deactivated yields an empty entry list (no silent resurrection of seeds).
 */
export function getActiveSourceDomainRegistry(
  db?: Database,
  opts: { bypassCache?: boolean } = {},
): SourceDomainRegistry {
  let d: Database;
  try {
    d = resolveDb(db);
  } catch {
    return SOURCE_DOMAIN_REGISTRY;
  }
  try {
    const meta = d
      .query(
        `SELECT COUNT(*) AS total,
                COALESCE(SUM(active), 0) AS active_count,
                COALESCE(MAX(updated_at), '') AS max_updated_at
           FROM s1_source_domain`,
      )
      .get() as { total: number; active_count: number; max_updated_at: string } | null;
    if (!meta || Number(meta.total) === 0) return SOURCE_DOMAIN_REGISTRY;

    const signature = `${Number(meta.total)}:${Number(meta.active_count)}:${meta.max_updated_at ?? ""}`;
    if (!opts.bypassCache) {
      const hit = registryCache.get(d);
      if (hit && hit.signature === signature) return hit.registry;
    }

    const rows = d
      .query(
        `SELECT id, name_ko, name_en, domains_json, markets_json, category, priority
           FROM s1_source_domain
          WHERE active = 1
          ORDER BY priority ASC, id ASC`,
      )
      .all() as Array<{
      id: string;
      name_ko: string;
      name_en: string;
      domains_json: string;
      markets_json: string;
      category: string;
      priority: number;
    }>;

    const entries: SourceDomainEntry[] = [];
    for (const row of rows) {
      const domains = parseStringArray(row.domains_json).filter(isValidSourceDomainHost);
      const markets = parseStringArray(row.markets_json).filter((m): m is SourceDomainMarket => MARKET_SET.has(m));
      if (domains.length === 0 || markets.length === 0) continue;
      if (!CATEGORY_SET.has(row.category)) continue;
      const priority: SourceDomainPriority =
        row.priority === 1 || row.priority === 2 || row.priority === 3 ? row.priority : 3;
      entries.push({
        id: row.id,
        name: { ko: row.name_ko, en: row.name_en },
        domains,
        markets,
        category: row.category as SourceDomainCategory,
        priority,
      });
    }

    const registry: SourceDomainRegistry = {
      version: `db:${Number(meta.active_count)}:${meta.max_updated_at || "seed"}`,
      categories: SOURCE_DOMAIN_REGISTRY.categories,
      entries,
    };
    registryCache.set(d, { signature, registry });
    return registry;
  } catch {
    return SOURCE_DOMAIN_REGISTRY;
  }
}
