// @version 1.0.0
/**
 * Trusted source-domain registry loader and lookup helpers (design
 * 2026-12-15-s1-search-source-acquisition-design D-4, §5.2).
 *
 * Pure module: no DB, no I/O, no network, no LLM. The registry is a ranking and
 * query-targeting HINT only — it never acts as an exclusion filter. Results
 * from unregistered domains stay valid candidates; when trusted-domain rounds
 * return nothing the pipeline falls back to broad web search.
 */
import rawRegistry from "./s1-source-domains.json";

export const SOURCE_DOMAIN_CATEGORIES = [
  "government_official",
  "financial_disclosure",
  "research_institute",
  "broker_research",
  "industry_association",
  "market_research",
  "trade_press",
  "generic_web",
] as const;

export type SourceDomainCategory = (typeof SOURCE_DOMAIN_CATEGORIES)[number];
export type SourceDomainMarket = "domestic" | "global";
export const SOURCE_DOMAIN_MARKETS: readonly SourceDomainMarket[] = ["domestic", "global"];

export interface SourceDomainCategoryMeta {
  labelKo: string;
  labelEn: string;
  credibilityTier: number;
}

export interface SourceDomainName {
  ko: string;
  en: string;
}

export interface SourceDomainEntry {
  id: string;
  name: SourceDomainName;
  domains: string[];
  markets: SourceDomainMarket[];
  category: SourceDomainCategory;
  priority: 1 | 2 | 3;
}

export interface SourceDomainRegistry {
  version: string;
  categories: Record<SourceDomainCategory, SourceDomainCategoryMeta>;
  entries: SourceDomainEntry[];
}

export interface RegistryValidationResult {
  valid: boolean;
  errors: string[];
}

const CATEGORY_SET = new Set<string>(SOURCE_DOMAIN_CATEGORIES);
const MARKET_SET = new Set<string>(SOURCE_DOMAIN_MARKETS);
// Lowercase host only: at least two labels, no scheme, no path, no port, no uppercase/space.
export const SOURCE_DOMAIN_HOST_PATTERN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;
const HOST_PATTERN = SOURCE_DOMAIN_HOST_PATTERN;

/** True for a normalized registry host (lowercase DNS name, not an IPv4 literal). */
export function isValidSourceDomainHost(value: unknown): value is string {
  if (typeof value !== "string" || !SOURCE_DOMAIN_HOST_PATTERN.test(value)) return false;
  return !/^\d+(?:\.\d+){3}$/.test(value);
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === "string" && v.trim() !== "";
}

/**
 * Validates the raw JSON shape against §5.2: non-empty version, unique entry
 * ids, non-empty normalized lowercase host domains with no global duplicates,
 * markets ⊆ {domestic, global}, category ∈ categories, priority integer 1..3.
 */
export function validateSourceDomainRegistry(raw: unknown): RegistryValidationResult {
  const errors: string[] = [];
  if (!isPlainObject(raw)) return { valid: false, errors: ["registry must be a JSON object"] };

  if (!isNonEmptyString(raw.version)) errors.push("version must be a non-empty string");

  const categoriesRaw = raw.categories;
  if (!isPlainObject(categoriesRaw)) {
    errors.push("categories must be an object");
  } else {
    const seenCats = new Set<string>();
    for (const [key, value] of Object.entries(categoriesRaw)) {
      if (!CATEGORY_SET.has(key)) {
        errors.push(`categories.${key}: unknown category`);
        continue;
      }
      seenCats.add(key);
      if (!isPlainObject(value)) {
        errors.push(`categories.${key}: must be an object`);
        continue;
      }
      if (!isNonEmptyString(value.labelKo)) errors.push(`categories.${key}.labelKo must be a non-empty string`);
      if (!isNonEmptyString(value.labelEn)) errors.push(`categories.${key}.labelEn must be a non-empty string`);
      const tier = value.credibilityTier;
      if (typeof tier !== "number" || !Number.isInteger(tier) || tier < 1 || tier > 5) {
        errors.push(`categories.${key}.credibilityTier must be an integer 1..5`);
      }
    }
    for (const required of SOURCE_DOMAIN_CATEGORIES) {
      if (!seenCats.has(required)) errors.push(`categories.${required}: missing category`);
    }
  }

  const entriesRaw = raw.entries;
  if (!Array.isArray(entriesRaw) || entriesRaw.length === 0) {
    errors.push("entries must be a non-empty array");
    return { valid: errors.length === 0, errors };
  }

  const seenIds = new Set<string>();
  const seenDomains = new Set<string>();
  entriesRaw.forEach((entry, index) => {
    const at = `entries[${index}]`;
    if (!isPlainObject(entry)) {
      errors.push(`${at}: must be an object`);
      return;
    }
    if (!isNonEmptyString(entry.id)) {
      errors.push(`${at}.id must be a non-empty string`);
    } else if (seenIds.has(entry.id)) {
      errors.push(`${at}.id: duplicate id "${entry.id}"`);
    } else {
      seenIds.add(entry.id);
    }
    if (!isPlainObject(entry.name) || !isNonEmptyString(entry.name.ko) || !isNonEmptyString(entry.name.en)) {
      errors.push(`${at}.name must have non-empty ko and en strings`);
    }
    if (!Array.isArray(entry.domains) || entry.domains.length === 0) {
      errors.push(`${at}.domains must be a non-empty array`);
    } else {
      entry.domains.forEach((domain, di) => {
        const dAt = `${at}.domains[${di}]`;
        if (typeof domain !== "string" || !HOST_PATTERN.test(domain)) {
          errors.push(`${dAt}: must be a lowercase host without scheme/path ("${String(domain)}")`);
          return;
        }
        if (seenDomains.has(domain)) errors.push(`${dAt}: duplicate domain "${domain}"`);
        else seenDomains.add(domain);
      });
    }
    const markets = entry.markets;
    if (!Array.isArray(markets) || markets.length === 0) {
      errors.push(`${at}.markets must be a non-empty array`);
    } else {
      const seenMarkets = new Set<string>();
      markets.forEach((m, mi) => {
        if (typeof m !== "string" || !MARKET_SET.has(m)) {
          errors.push(`${at}.markets[${mi}]: must be "domestic" or "global"`);
          return;
        }
        if (seenMarkets.has(m)) errors.push(`${at}.markets[${mi}]: duplicate market "${m}"`);
        seenMarkets.add(m);
      });
    }
    if (typeof entry.category !== "string" || !CATEGORY_SET.has(entry.category)) {
      errors.push(`${at}.category: must be a known category`);
    }
    const priority = entry.priority;
    if (typeof priority !== "number" || !Number.isInteger(priority) || priority < 1 || priority > 3) {
      errors.push(`${at}.priority must be an integer 1..3`);
    }
  });

  return { valid: errors.length === 0, errors };
}

/** Validates and returns a typed registry; throws when the schema is invalid. */
export function loadSourceDomainRegistry(raw: unknown): SourceDomainRegistry {
  const check = validateSourceDomainRegistry(raw);
  if (!check.valid) {
    throw new Error(`Invalid source domain registry: ${check.errors.join("; ")}`);
  }
  return raw as SourceDomainRegistry;
}

/** The shipped registry, validated at module load. */
export const SOURCE_DOMAIN_REGISTRY: SourceDomainRegistry = loadSourceDomainRegistry(rawRegistry);
export const SOURCE_DOMAIN_REGISTRY_VERSION = SOURCE_DOMAIN_REGISTRY.version;

/** Normalizes a host or URL to a lowercase lookup host (no scheme, path, port, trailing dot). */
export function normalizeHost(input: string | null | undefined): string {
  let h = typeof input === "string" ? input.trim().toLowerCase() : "";
  if (!h) return "";
  if (h.includes("://")) {
    try {
      h = new URL(h).hostname.toLowerCase();
    } catch {
      return "";
    }
  }
  h = h.replace(/\/.*$/, "");
  // Bracketed IPv6 or host:port — registry hosts are DNS names, strip port suffix.
  if (h.startsWith("[")) h = h.slice(1, h.indexOf("]") > 0 ? h.indexOf("]") : undefined);
  else if (h.includes(":")) h = h.split(":")[0];
  h = h.replace(/\.+$/, "");
  return h;
}

/** Exact host match or subdomain of a registered domain. */
export function hostMatchesDomain(host: string, domain: string): boolean {
  const h = normalizeHost(host);
  const d = normalizeHost(domain);
  if (!h || !d) return false;
  return h === d || h.endsWith(`.${d}`);
}

function entryMatchDomain(entry: SourceDomainEntry, host: string): string | null {
  let best: string | null = null;
  for (const d of entry.domains) {
    if (!hostMatchesDomain(host, d)) continue;
    if (best === null || d.length > best.length) best = d;
  }
  return best;
}

/**
 * Finds the registry entry for a host (exact or subdomain match). When several
 * entries match (e.g. nested domains), the most specific domain wins, then the
 * better priority, then id order for determinism.
 */
export function findDomainEntry(
  host: string | null | undefined,
  registry: SourceDomainRegistry = SOURCE_DOMAIN_REGISTRY,
): SourceDomainEntry | null {
  const normalized = normalizeHost(host ?? "");
  if (!normalized) return null;
  let winner: { entry: SourceDomainEntry; matchLen: number } | null = null;
  for (const entry of registry.entries) {
    const match = entryMatchDomain(entry, normalized);
    if (match === null) continue;
    if (
      !winner ||
      match.length > winner.matchLen ||
      (match.length === winner.matchLen &&
        (entry.priority < winner.entry.priority ||
          (entry.priority === winner.entry.priority && entry.id < winner.entry.id)))
    ) {
      winner = { entry, matchLen: match.length };
    }
  }
  return winner ? winner.entry : null;
}

/**
 * Registered base domain matching a host (exact or subdomain), or null when the
 * host is not registered. Most specific registered domain wins.
 */
export function registryDomainForHost(
  host: string | null | undefined,
  registry: SourceDomainRegistry = SOURCE_DOMAIN_REGISTRY,
): string | null {
  const normalized = normalizeHost(host ?? "");
  if (!normalized) return null;
  let winner: { domain: string; length: number } | null = null;
  for (const entry of registry.entries) {
    for (const d of entry.domains) {
      if (!hostMatchesDomain(normalized, d)) continue;
      if (!winner || d.length > winner.length) winner = { domain: d, length: d.length };
    }
  }
  return winner ? winner.domain : null;
}

/**
 * Derive domain hints from URLs (e.g. an active external reference source_url or
 * previously used sources). Registered domains are normalized to their registry
 * base domain and placed first; unregistered public hosts follow with a leading
 * `www.` stripped. Deduped, cap `limit` (default 8). Purely a hint list — never an
 * allowlist.
 */
export function domainsFromUrls(
  urls: ReadonlyArray<string | null | undefined> | null | undefined,
  limit = 8,
  registry: SourceDomainRegistry = SOURCE_DOMAIN_REGISTRY,
): string[] {
  const max = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 8;
  if (max === 0) return [];
  const registered: string[] = [];
  const unregistered: string[] = [];
  const seen = new Set<string>();
  for (const raw of urls ?? []) {
    if (typeof raw !== "string" || !raw.trim()) continue;
    const host = normalizeHost(raw);
    if (!host) continue;
    const regDomain = registryDomainForHost(host, registry);
    if (regDomain) {
      if (seen.has(regDomain)) continue;
      seen.add(regDomain);
      registered.push(regDomain);
      continue;
    }
    const clean = host.replace(/^www\./, "");
    if (!HOST_PATTERN.test(clean) || seen.has(clean)) continue;
    seen.add(clean);
    unregistered.push(clean);
  }
  return [...registered, ...unregistered].slice(0, max);
}

export function entriesForMarket(
  market: SourceDomainMarket,
  categories?: readonly SourceDomainCategory[],
  registry: SourceDomainRegistry = SOURCE_DOMAIN_REGISTRY,
): SourceDomainEntry[] {
  const categoryFilter =
    categories && categories.length > 0 ? new Set<string>(categories) : categories ? new Set<string>() : null;
  return registry.entries
    .filter((e) => e.markets.includes(market))
    .filter((e) => (categoryFilter === null ? true : categoryFilter.has(e.category)))
    .sort((a, b) => a.priority - b.priority || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * Domains to hint for a market, ordered by entry priority (1 = best) then id.
 * Optional category filter and limit. Purely a targeting hint; never an allowlist.
 */
export function domainsForMarket(
  market: SourceDomainMarket,
  categories?: readonly SourceDomainCategory[],
  limit?: number,
  registry: SourceDomainRegistry = SOURCE_DOMAIN_REGISTRY,
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const entry of entriesForMarket(market, categories, registry)) {
    for (const d of entry.domains) {
      if (seen.has(d)) continue;
      seen.add(d);
      out.push(d);
      if (typeof limit === "number" && out.length >= limit) return out;
    }
  }
  return out;
}

/** Registered category for a host; unregistered hosts map to `generic_web`. */
export function categoryForHost(
  host: string | null | undefined,
  registry: SourceDomainRegistry = SOURCE_DOMAIN_REGISTRY,
): SourceDomainCategory {
  return findDomainEntry(host, registry)?.category ?? "generic_web";
}

export function categoryMeta(
  category: SourceDomainCategory,
  registry: SourceDomainRegistry = SOURCE_DOMAIN_REGISTRY,
): SourceDomainCategoryMeta {
  return registry.categories[category] ?? registry.categories.generic_web;
}

/** Credibility tier (1 best .. 5 generic web) for a host. */
export function credibilityTierForHost(
  host: string | null | undefined,
  registry: SourceDomainRegistry = SOURCE_DOMAIN_REGISTRY,
): number {
  return categoryMeta(categoryForHost(host, registry), registry).credibilityTier;
}

export function credibilityTierForCategory(
  category: SourceDomainCategory,
  registry: SourceDomainRegistry = SOURCE_DOMAIN_REGISTRY,
): number {
  return categoryMeta(category, registry).credibilityTier;
}
