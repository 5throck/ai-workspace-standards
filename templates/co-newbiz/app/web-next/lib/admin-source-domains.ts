// Pure view helpers for the admin S1 source-domain registry screen
// (design 2026-12-15-s1-search-source-acquisition W3). Client-safe: no DB or I/O.

export const SOURCE_DOMAIN_CATEGORY_ORDER = [
  "government_official",
  "financial_disclosure",
  "research_institute",
  "broker_research",
  "industry_association",
  "market_research",
  "trade_press",
  "generic_web",
] as const;

/** Catalog keys under `stages.s1.searchAssist` (the shared category label block). */
export const SOURCE_DOMAIN_CATEGORY_KEYS: Record<string, string> = {
  government_official: "categories.governmentOfficial",
  financial_disclosure: "categories.financialDisclosure",
  research_institute: "categories.researchInstitute",
  broker_research: "categories.brokerResearch",
  industry_association: "categories.industryAssociation",
  market_research: "categories.marketResearch",
  trade_press: "categories.tradePress",
  generic_web: "categories.genericWeb",
};

export type SourceDomainMarket = "domestic" | "global";
export type SourceDomainPriority = 1 | 2 | 3;
export type SourceDomainOrigin = "seed" | "admin" | "learned";

export interface SourceDomainCategoryMeta {
  labelKo: string;
  labelEn: string;
  credibilityTier: number;
}

interface SourceDomainCategoryMetaWire {
  labelKo?: string;
  labelEn?: string;
  credibilityTier?: number;
  label_ko?: string;
  label_en?: string;
  credibility_tier?: number;
}

export interface SourceDomainAdminItem {
  id: string;
  name_ko: string;
  name_en: string;
  site_url: string | null;
  domains: string[];
  category: string;
  markets: SourceDomainMarket[];
  priority: SourceDomainPriority;
  active: boolean;
  source: SourceDomainOrigin | string;
  notes: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * GET /api/admin/source-domains carries category labels either as a
 * code→meta record (fixed contract) or as a key array plus snake_case
 * `category_meta` (current route implementation). Normalize both to one shape.
 */
export interface SourceDomainListData {
  items: SourceDomainAdminItem[];
  total: number;
  categories?: Record<string, SourceDomainCategoryMetaWire> | string[];
  category_meta?: Record<string, SourceDomainCategoryMetaWire>;
}

function normalizeCategoryMeta(
  entries: Record<string, SourceDomainCategoryMetaWire>,
): Record<string, SourceDomainCategoryMeta> {
  const out: Record<string, SourceDomainCategoryMeta> = {};
  for (const [code, raw] of Object.entries(entries)) {
    out[code] = {
      labelKo: raw.labelKo ?? raw.label_ko ?? code,
      labelEn: raw.labelEn ?? raw.label_en ?? code,
      credibilityTier: raw.credibilityTier ?? raw.credibility_tier ?? 0,
    };
  }
  return out;
}

export function normalizeSourceDomainCategories(
  data: Pick<SourceDomainListData, "categories" | "category_meta">,
): Record<string, SourceDomainCategoryMeta> {
  if (data.category_meta && typeof data.category_meta === "object" && !Array.isArray(data.category_meta)) {
    return normalizeCategoryMeta(data.category_meta);
  }
  if (data.categories && typeof data.categories === "object" && !Array.isArray(data.categories)) {
    return normalizeCategoryMeta(data.categories);
  }
  return {};
}

export interface SourceDomainCandidate {
  domain: string;
  sample_url: string | null;
  source_label: string | null;
  count: number;
  last_seen_at: string | null;
}

export interface SourceDomainFormValues {
  id: string;
  name_ko: string;
  name_en: string;
  site_url: string;
  domains: string;
  category: string;
  markets: SourceDomainMarket[];
  priority: "1" | "2" | "3";
  active: boolean;
  notes: string;
}

export interface SourceDomainPayload {
  id?: string;
  name_ko: string;
  name_en: string;
  site_url?: string | null;
  domains: string[];
  category: string;
  markets: SourceDomainMarket[];
  priority: SourceDomainPriority;
  active: boolean;
  notes?: string | null;
}

export type SourceDomainValidation =
  | { ok: true; payload: SourceDomainPayload }
  | { ok: false; errorKey: string; errorParam?: string };

// Lowercase host only: at least two labels, no scheme, no path, no port, no uppercase/space.
// Mirrors the registry validator in lib/s1-source-domains.ts.
const HOST_PATTERN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;

export function normalizeDomainToken(raw: string): string {
  let value = raw.trim().toLowerCase();
  if (!value) return "";
  value = value.replace(/^[a-z][a-z0-9+.-]*:\/\//, "");
  value = value.split(/[/?#]/)[0] ?? "";
  value = value.replace(/:\d+$/, "");
  return value;
}

export function splitDomainTokens(raw: string): string[] {
  return raw
    .split(/[\n,;]+/)
    .map(normalizeDomainToken)
    .filter((token) => token.length > 0);
}

/** Comma/newline separated domains → normalized, de-duplicated hostnames (order preserved). */
export function parseDomainList(raw: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const token of splitDomainTokens(raw)) {
    if (seen.has(token)) continue;
    seen.add(token);
    out.push(token);
  }
  return out;
}

export function isValidDomainHost(host: string): boolean {
  return HOST_PATTERN.test(host);
}

export function blankSourceDomainForm(): SourceDomainFormValues {
  return {
    id: "",
    name_ko: "",
    name_en: "",
    site_url: "",
    domains: "",
    category: "generic_web",
    markets: ["domestic"],
    priority: "3",
    active: true,
    notes: "",
  };
}

export function itemToSourceDomainForm(item: SourceDomainAdminItem): SourceDomainFormValues {
  return {
    id: item.id,
    name_ko: item.name_ko,
    name_en: item.name_en,
    site_url: item.site_url ?? "",
    domains: item.domains.join(", "),
    category: item.category,
    markets: [...item.markets],
    priority: String(item.priority) as "1" | "2" | "3",
    active: item.active,
    notes: item.notes ?? "",
  };
}

/** Prefill a create form from an observed candidate. Nothing is saved until a human submits. */
export function candidateToSourceDomainForm(candidate: SourceDomainCandidate): SourceDomainFormValues {
  const name = (candidate.source_label ?? "").trim() || candidate.domain;
  return {
    id: "",
    name_ko: name,
    name_en: name,
    site_url: candidate.sample_url ?? "",
    domains: candidate.domain,
    category: "market_research",
    markets: ["global"],
    priority: "3",
    active: true,
    notes: "",
  };
}

/**
 * Validate the light client-side requirements and build the API body.
 * Editing never sends `id` (the id is immutable once created).
 * Empty optional text fields are sent as null so an edit can clear them.
 */
export function buildSourceDomainPayload(
  values: SourceDomainFormValues,
  editingId: string | null,
): SourceDomainValidation {
  const nameKo = values.name_ko.trim();
  if (!nameKo) return { ok: false, errorKey: "errNameKoRequired" };
  const nameEn = values.name_en.trim();
  if (!nameEn) return { ok: false, errorKey: "errNameEnRequired" };

  const domains = parseDomainList(values.domains);
  if (domains.length === 0) return { ok: false, errorKey: "errDomainsRequired" };
  const invalidDomain = domains.find((domain) => !isValidDomainHost(domain));
  if (invalidDomain) return { ok: false, errorKey: "errDomainInvalid", errorParam: invalidDomain };

  const category = values.category.trim();
  if (!category) return { ok: false, errorKey: "errCategoryRequired" };

  const markets = values.markets.filter((m): m is SourceDomainMarket => m === "domestic" || m === "global");
  if (markets.length === 0) return { ok: false, errorKey: "errMarketsRequired" };

  const priorityNumber = Number(values.priority);
  if (priorityNumber !== 1 && priorityNumber !== 2 && priorityNumber !== 3) {
    return { ok: false, errorKey: "errPriorityInvalid" };
  }
  const priority = priorityNumber as SourceDomainPriority;

  const siteUrl = values.site_url.trim();
  if (siteUrl) {
    try {
      const parsed = new URL(siteUrl);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        return { ok: false, errorKey: "errSiteUrlInvalid" };
      }
    } catch {
      return { ok: false, errorKey: "errSiteUrlInvalid" };
    }
  }

  const payload: SourceDomainPayload = {
    name_ko: nameKo,
    name_en: nameEn,
    domains,
    category,
    markets,
    priority,
    active: values.active,
    // null lets an edit clear an optional field; the API accepts string | null.
    site_url: siteUrl || null,
    notes: values.notes.trim() || null,
  };
  if (!editingId) {
    const id = values.id.trim();
    if (id) payload.id = id;
  }
  return { ok: true, payload };
}
