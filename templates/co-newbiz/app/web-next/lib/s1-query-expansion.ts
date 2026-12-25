// S1 deterministic query templates, LLM query-expansion guards, search budget, URL canonicalization
// and retry triggers (design 2026-12-15-s1-search-source-acquisition, D-2 / D-3).
// Pure module: no IO, no DB, no LLM imports. Domain registry data is injected structurally so the
// Phase 2 registry module (WP3) can pass its SourceDomainRegistry without a circular dependency.
import { stripDisplayTags } from "./industry-name-en.ts";
import { catalogText } from "./localization/prose.ts";
import { renderPrompt } from "./prompts.ts";
import { defaultLocale } from "../i18n/config.ts";
import queryExpansionData from "./s1-query-expansion.data.json";
import {
  localeForMarket,
  normalizeCountryIso,
  type MarketGeography,
  type SearchLanguage,
  type SearchMarketContext,
} from "./s1-search-locale.ts";

export interface QuerySeed {
  query: string;
  origin: "template" | "llm_expansion" | "domain_target" | "extra_query" | "citation";
  family: string;
}

export type QueryStep =
  "anchor" | "allocation" | "growth" | "forecast" | "consensus" | "qualitative" | "pipeline" | "regulatory";

export interface QueryFeedback {
  missingFields: string[];
  zeroGrounded: boolean;
  skipReasons: string[];
}

export interface QueryExpansionInput {
  ctx: SearchMarketContext;
  step: QueryStep;
  round: 1 | 2 | 3;
  /** Verified-excerpt / missing-field feedback from an earlier round. */
  feedback?: QueryFeedback;
  /** Explicit domain hints (injected; never hardcoded publisher/domain names). */
  domainHints?: string[];
  /** Explicit publisher/institution names (injected; never hardcoded). */
  publisherHints?: string[];
}

/** Structural subset of the Phase 2 SourceDomainRegistry (s1-source-domains.ts). */
export interface SourceDomainEntryLike {
  id?: string;
  name?: { ko?: string; en?: string } | string;
  domains?: string[];
  markets?: string[];
  category?: string;
  priority?: number;
}

export interface SourceDomainRegistryLike {
  version?: string;
  categories?: Record<string, unknown>;
  entries?: SourceDomainEntryLike[];
}

export type SourceDomainRegistryInput = SourceDomainRegistryLike | SourceDomainEntryLike[] | null | undefined;

export const S1_SEARCH_BUDGET = {
  maxRounds: 3,
  maxQueriesPerRound: 4,
  maxQueriesPerStage: 8,
  maxQueriesPerRun: 24,
  maxCandidatesPerStage: 24,
  maxFetchesPerStage: 6,
  maxFetchesPerRun: 12,
  maxLlmExpansionCallsPerStage: 1,
  maxReferenceHops: 2,
  maxReferencesPerDocument: 5,
  stageDeadlineMs: 45_000,
} as const;

export type SearchBudget = typeof S1_SEARCH_BUDGET;

const DEFAULT_BASE_YEAR = 2026;
const FORECAST_OFFSET_YEARS = 4;
const HANGUL = /[\uAC00-\uD7A3]/;

const collapse = (s: string): string => s.replace(/\s+/g, " ").trim();

function baseYearOf(ctx: SearchMarketContext): number {
  const raw = ctx.baseYear;
  return typeof raw === "number" && Number.isInteger(raw) && raw >= 2000 && raw <= 2100 ? raw : DEFAULT_BASE_YEAR;
}

function normalizeDomain(domain: string): string {
  return domain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/^www\./, "");
}

// Display tags such as "[demo]" or "(demo)" label a row in the UI; they are not part of the
// industry and must never reach a search query (design 2026-12-15-industry-name-en-auto).
const clean = (s: string | null | undefined): string => stripDisplayTags(s ?? "");

function chooseIndustryTerm(ctx: SearchMarketContext, lang: SearchLanguage): string {
  const aliases = (ctx.aliases ?? []).map(clean).filter(Boolean);
  const candidates =
    lang === "ko"
      ? [ctx.industryName, ...aliases, ctx.industryNameEn]
      : [ctx.industryNameEn, ...aliases, ctx.industryName];
  for (const c of candidates) {
    const t = clean(c);
    if (!t) continue;
    if (lang === "en" && HANGUL.test(t)) continue;
    return t;
  }
  if (lang === "en") {
    // Korean-only industry names have no Latin candidate. Never fall back to the
    // generic word "market" — it turns templates into "market market size 2026".
    // Fall back to the original industry name so mixed queries stay anchored.
    return clean(ctx.industryName) || clean(ctx.industryNameEn) || aliases[0] || "industry";
  }
  return queryExpansionData.industryFallback;
}

function selectAliases(ctx: SearchMarketContext, lang: SearchLanguage, limit = 2): string[] {
  const name = chooseIndustryTerm(ctx, lang).toLowerCase();
  const out: string[] = [];
  for (const raw of ctx.aliases ?? []) {
    const t = clean(raw);
    if (!t) continue;
    if (lang === "en" && HANGUL.test(t)) continue;
    const lower = t.toLowerCase();
    if (lower === name || out.some((x) => x.toLowerCase() === lower)) continue;
    out.push(t);
    if (out.length >= limit) break;
  }
  return out;
}

const STEP_LABEL_KO: Record<QueryStep, string> = {
  anchor: catalogText("ko", "components.s1QueryExpansion.family.anchor"),
  allocation: catalogText("ko", "components.s1QueryExpansion.family.allocation"),
  growth: catalogText("ko", "components.s1QueryExpansion.family.growth"),
  forecast: catalogText("ko", "components.s1QueryExpansion.family.forecast"),
  consensus: catalogText("ko", "components.s1QueryExpansion.family.consensus"),
  qualitative: catalogText("ko", "components.s1QueryExpansion.family.qualitative"),
  pipeline: catalogText("ko", "components.s1QueryExpansion.family.pipeline"),
  regulatory: catalogText("ko", "components.s1QueryExpansion.family.regulatory"),
};

const STEP_LABEL_EN: Record<QueryStep, string> = {
  anchor: "market size",
  allocation: "regional market share",
  growth: "market growth rate",
  forecast: "market size forecast",
  consensus: "market forecast consensus",
  qualitative: "industry trends",
  pipeline: "supply chain",
  regulatory: "regulatory policy",
};

const CATEGORY_ORDER: Record<MarketGeography, string[]> = {
  domestic: ["research_institute", "government_official", "broker_research"],
  global: ["government_official", "research_institute", "market_research"],
};

const PUBLISHER_CATEGORIES: Record<MarketGeography, string[]> = {
  domestic: ["broker_research"],
  global: ["broker_research", "market_research"],
};

function registryEntries(registry: SourceDomainRegistryInput): SourceDomainEntryLike[] {
  if (!registry) return [];
  if (Array.isArray(registry)) return registry;
  return Array.isArray(registry.entries) ? registry.entries : [];
}

function entriesForMarket(registry: SourceDomainRegistryInput, market: MarketGeography): SourceDomainEntryLike[] {
  return registryEntries(registry)
    .filter((e) => Array.isArray(e.domains) && e.domains.length > 0)
    .filter((e) => !Array.isArray(e.markets) || e.markets.includes(market))
    .map((e, i) => ({ e, i }))
    .sort((a, b) => {
      const pa = typeof a.e.priority === "number" ? a.e.priority : 3;
      const pb = typeof b.e.priority === "number" ? b.e.priority : 3;
      if (pa !== pb) return pa - pb;
      const ca = CATEGORY_ORDER[market].indexOf(a.e.category ?? "");
      const cb = CATEGORY_ORDER[market].indexOf(b.e.category ?? "");
      if (ca !== cb) return (ca < 0 ? 99 : ca) - (cb < 0 ? 99 : cb);
      return a.i - b.i;
    })
    .map((x) => x.e);
}

/** Registry domains for the market, priority ordered, unique, max `limit` (default 8 for Tavily include_domains). */
export function domainHintsForMarket(
  registry: SourceDomainRegistryInput,
  ctx: Pick<SearchMarketContext, "marketGeography">,
  limit = 8,
): string[] {
  const allowed = CATEGORY_ORDER[ctx.marketGeography];
  const out: string[] = [];
  for (const e of entriesForMarket(registry, ctx.marketGeography)) {
    if (e.category && !allowed.includes(e.category)) continue;
    for (const raw of e.domains ?? []) {
      const d = normalizeDomain(raw);
      if (!d || out.includes(d)) continue;
      out.push(d);
      if (out.length >= limit) return out;
    }
  }
  return out;
}

function publisherNamesForMarket(
  registry: SourceDomainRegistryInput,
  input: QueryExpansionInput,
  lang: SearchLanguage,
): string[] {
  const out: string[] = [];
  const add = (value: string | undefined | null) => {
    const t = collapse(value ?? "");
    if (!t) return;
    if (lang === "en" && HANGUL.test(t)) return;
    if (out.some((x) => x.toLowerCase() === t.toLowerCase())) return;
    out.push(t);
  };
  for (const p of input.publisherHints ?? []) add(p);
  const allowed = PUBLISHER_CATEGORIES[input.ctx.marketGeography];
  for (const e of entriesForMarket(registry, input.ctx.marketGeography)) {
    if (!e.category || !allowed.includes(e.category)) continue;
    const name =
      typeof e.name === "string" ? e.name : lang === "ko" ? (e.name?.ko ?? e.name?.en) : (e.name?.en ?? e.name?.ko);
    add(name);
  }
  return out;
}

/** Format a registry domain target. `site:` for engines that support it; `{domain} {query}` fallback for DDG/Playwright. */
export function domainTargetQuery(domain: string, baseQuery: string, supportsSiteOperator = true): string {
  const d = normalizeDomain(domain);
  const q = collapse(baseQuery);
  if (!d) return q;
  return supportsSiteOperator ? `site:${d} ${q}` : `${d} ${q}`;
}

function fillTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_m, key: string) => vars[key] ?? `{${key}}`);
}

function buildStepTemplates(
  step: QueryStep,
  lang: SearchLanguage,
  n: string,
  y: number,
  f: number,
): Array<{ query: string; family: string }> {
  if (lang === "ko") {
    const templates = (queryExpansionData.koTemplates as unknown as Record<string, Array<[string, string]>>)[step];
    return templates.map(([query, family]) => ({
      query: fillTemplate(query, { n, y: String(y), f: String(f) }),
      family,
    }));
  }
  switch (step) {
    case "anchor":
      return [
        { query: `${n} market size ${y}`, family: "anchor_size" },
        { query: `${n} global market size billion USD ${y}`, family: "anchor_global_size" },
        { query: `${n} market research report PDF CAGR`, family: "report_pdf" },
      ];
    case "allocation":
      return [
        { query: `${n} market share by region ${y}`, family: "allocation_region_share" },
        { query: `${n} regional market split revenue share`, family: "allocation_region_revenue" },
        { query: `${n} market segmentation by region report`, family: "allocation_region_report" },
      ];
    case "growth":
      return [
        { query: `${n} market growth rate forecast ${y}`, family: "growth_rate" },
        { query: `${n} market CAGR forecast report`, family: "growth_cagr" },
        { query: `${n} industry growth outlook ${y}`, family: "growth_report" },
      ];
    case "forecast":
      return [
        { query: `${n} market size forecast ${f}`, family: "forecast_size" },
        { query: `${n} market size projection ${y} ${f}`, family: "forecast_range" },
        { query: `${n} market forecast report ${y}`, family: "forecast_report" },
      ];
    case "consensus":
      return [
        { query: `${n} market forecast consensus ${y}`, family: "consensus_outlook" },
        { query: `${n} analyst market outlook report`, family: "consensus_analyst" },
        { query: `${n} industry consensus forecast`, family: "consensus_summary" },
      ];
    case "qualitative":
      return [
        { query: `${n} industry trends outlook ${y}`, family: "qualitative_trend" },
        { query: `${n} market competitive landscape report`, family: "qualitative_competition" },
        { query: `${n} industry analysis report`, family: "qualitative_report" },
      ];
    case "pipeline":
      return [
        { query: `${n} value chain supply chain analysis`, family: "pipeline_value_chain" },
        { query: `${n} industry supply chain report`, family: "pipeline_supply_chain" },
        { query: `${n} value chain analysis market`, family: "pipeline_value_chain_players" },
      ];
    case "regulatory":
      return [
        { query: `${n} industry regulation policy overview`, family: "regulatory_policy" },
        { query: `${n} market regulatory framework report`, family: "regulatory_permit" },
        { query: `${n} industry standards compliance`, family: "regulatory_law" },
      ];
  }
}

function reportCandidates(step: QueryStep, lang: SearchLanguage, n: string, y: number): QuerySeed[] {
  if (lang === "ko") {
    if (step === "anchor") {
      return (queryExpansionData.koReportAnchor as unknown as Array<[string, string]>).map(([query, family]) => ({
        query: fillTemplate(query, { n }),
        origin: "template",
        family,
      }));
    }
    const label = STEP_LABEL_KO[step];
    return (queryExpansionData.koReport as unknown as Array<[string, string]>).map(([query, family]) => ({
      query: fillTemplate(query, { n, label }),
      origin: "template",
      family,
    }));
  }
  if (step === "anchor") {
    return [
      { query: `${n} industry outlook report ${y}`, origin: "template", family: "industry_outlook" },
      { query: `${n} sell-side industry report market size`, origin: "template", family: "broker_report" },
      { query: `${n} market share by region ${y}`, origin: "template", family: "region_share" },
      { query: `${n} market research report PDF CAGR`, origin: "template", family: "report_pdf" },
    ];
  }
  const label = STEP_LABEL_EN[step];
  return [
    { query: `${n} ${label} report PDF`, origin: "template", family: "report_pdf" },
    { query: `${n} ${label} sell-side industry report`, origin: "template", family: "broker_report" },
    { query: `${n} ${label} market research report`, origin: "template", family: "market_research" },
  ];
}

function buildRound2(input: QueryExpansionInput, registry: SourceDomainRegistryInput): QuerySeed[] {
  const lang = localeForMarket(input.ctx).queryLanguage;
  const y = baseYearOf(input.ctx);
  const n = chooseIndustryTerm(input.ctx, lang);
  const labels = lang === "ko" ? STEP_LABEL_KO[input.step] : STEP_LABEL_EN[input.step];
  const reports = reportCandidates(input.step, lang, n, y);
  const publishers = publisherNamesForMarket(registry, input, lang);
  const domains = [
    ...(input.domainHints ?? []),
    ...domainHintsForMarket(registry, input.ctx, S1_SEARCH_BUDGET.maxQueriesPerRound),
  ]
    .map(normalizeDomain)
    .filter(Boolean);
  const uniqueDomains = [...new Set(domains)];
  const aliases = selectAliases(input.ctx, lang, 2);

  const publisherQueries: QuerySeed[] = [];
  for (const pub of publishers.slice(0, 2)) {
    publisherQueries.push({
      query:
        lang === "ko"
          ? fillTemplate(
              input.step === "anchor" ? queryExpansionData.koPublisherAnchor : queryExpansionData.koPublisher,
              {
                pub,
                n,
                label: labels,
              },
            )
          : `${n} ${pub} industry report PDF`,
      origin: "template",
      family: "publisher_report",
    });
  }

  const baseTarget = lang === "ko" ? fillTemplate(queryExpansionData.koBaseTarget, { n }) : `${n} market size`;
  const domainQueries: QuerySeed[] = uniqueDomains.slice(0, 2).map((d) => ({
    query: domainTargetQuery(d, baseTarget, true),
    origin: "domain_target",
    family: "domain_target",
  }));

  const aliasQueries: QuerySeed[] = aliases.map((a) => ({
    query: lang === "ko" ? fillTemplate(queryExpansionData.koAlias, { a, y: String(y) }) : `${a} market size ${y}`,
    origin: "template",
    family: "alias_variant",
  }));

  // Interleave categories so every kind is represented under the round cap:
  // report → publisher → domain target → alias → remaining report/domain/alias.
  const ordered: QuerySeed[] = [];
  const take = (list: QuerySeed[], i: number) => {
    if (list[i]) ordered.push(list[i]);
  };
  take(reports, 0);
  take(publisherQueries, 0);
  take(domainQueries, 0);
  take(aliasQueries, 0);
  take(reports, 1);
  take(publisherQueries, 1);
  take(domainQueries, 1);
  take(aliasQueries, 1);
  take(reports, 2);
  take(reports, 3);

  return dedupeQueries(ordered, S1_SEARCH_BUDGET.maxQueriesPerRound);
}

const COUNTRY_EN: Record<string, string> = {
  us: "United States",
  jp: "Japan",
  de: "Germany",
  cn: "China",
  gb: "United Kingdom",
  fr: "France",
  es: "Spain",
  it: "Italy",
  ca: "Canada",
  au: "Australia",
  in: "India",
  br: "Brazil",
  mx: "Mexico",
  sg: "Singapore",
  tw: "Taiwan",
  hk: "Hong Kong",
  nl: "Netherlands",
  se: "Sweden",
  ch: "Switzerland",
  kr: "South Korea",
};

function countryDisplayName(ctx: SearchMarketContext): string {
  const iso = normalizeCountryIso(ctx.countryIso);
  if (!iso) return "United States";
  return COUNTRY_EN[iso] ?? iso.toUpperCase();
}

function buildRound3(input: QueryExpansionInput): QuerySeed[] {
  const lang = localeForMarket(input.ctx).queryLanguage;
  const y = baseYearOf(input.ctx);
  const n = chooseIndustryTerm(input.ctx, lang);
  const fb = input.feedback;
  const missing = (fb?.missingFields ?? []).map((m) => m.toLowerCase());
  const skipReasons = (fb?.skipReasons ?? []).map((s) => s.toLowerCase());
  const out: QuerySeed[] = [];

  const missingSize = missing.some((m) => m === "size_b" || m === "size" || m === "sizeb" || m.includes("size"));
  const missingYear = missing.some((m) => m === "year" || m.includes("year"));
  const scopeFailed = skipReasons.some(
    (r) => r.includes("scope") || r.includes("geography") || r.includes("out_of_window") || r.includes("period"),
  );

  const feedback = queryExpansionData.koFeedback;
  if (missingSize) {
    if (lang === "ko") {
      for (const query of feedback.missingSize) {
        out.push({
          query: fillTemplate(query, { n, y: String(y) }),
          origin: "template",
          family: "feedback_missing_size",
        });
      }
    } else {
      out.push({ query: `${n} market size USD billion`, origin: "template", family: "feedback_missing_size" });
      out.push({
        query: `${n} market size billion USD ${y}`,
        origin: "template",
        family: "feedback_missing_size",
      });
    }
  }
  if (missingYear) {
    out.push(
      lang === "ko"
        ? {
            query: fillTemplate(feedback.missingYear, { n }),
            origin: "template",
            family: "feedback_missing_year",
          }
        : { query: `${n} market size by year`, origin: "template", family: "feedback_missing_year" },
    );
    out.push({
      query: lang === "ko" ? fillTemplate(feedback.missingYearBase, { n, y: String(y) }) : `${n} market size ${y}`,
      origin: "template",
      family: "feedback_missing_year",
    });
  }
  if (scopeFailed) {
    if (lang === "ko") {
      for (const query of feedback.scopeFallback) {
        out.push({
          query: fillTemplate(query, { n, y: String(y) }),
          origin: "template",
          family: "feedback_scope_fallback",
        });
      }
    } else {
      const c = countryDisplayName(input.ctx);
      out.push({
        query: `${n} ${c} market size ${y}`,
        origin: "template",
        family: "feedback_scope_fallback",
      });
      out.push({ query: `${n} ${c} market size`, origin: "template", family: "feedback_scope_fallback" });
    }
  }

  // Always keep broad-web candidates in the mix (round 3 never uses domain targets).
  const broad: QuerySeed[] =
    lang === "ko"
      ? feedback.broad.map((query) => ({
          query: fillTemplate(query, { n }),
          origin: "template" as const,
          family: "feedback_broad",
        }))
      : [
          { query: `${n} market size`, origin: "template", family: "feedback_broad" },
          { query: `${n} industry outlook`, origin: "template", family: "feedback_broad" },
          { query: `${n} market report`, origin: "template", family: "feedback_broad" },
        ];
  out.push(...broad);

  return dedupeQueries(out, S1_SEARCH_BUDGET.maxQueriesPerRound);
}

function sanitizeExtraQueries(extra: string[] | undefined): string[] {
  const out: string[] = [];
  for (const raw of extra ?? []) {
    if (typeof raw !== "string") continue;
    // biome-ignore lint/suspicious/noControlCharactersInRegex: strip control/zero-width characters from user keywords
    const cleaned = collapse(raw.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2060\ufeff]/g, " "));
    if (!cleaned || cleaned.length > 120) continue;
    if (out.some((x) => x.toLowerCase() === cleaned.toLowerCase())) continue;
    out.push(cleaned);
    if (out.length >= 3) break;
  }
  return out;
}

/**
 * Deterministic query seeds for a step/round. Round 1 returns max 3 (extra queries included first),
 * round 2 report/publisher/domain-target/alias variants (max 4), round 3 feedback/broad fallback (max 4).
 * Registry entries and hints are injected — no publisher or domain names are hardcoded here.
 */
export function buildDeterministicQueries(
  input: QueryExpansionInput,
  registry: SourceDomainRegistryInput = null,
): QuerySeed[] {
  const lang = localeForMarket(input.ctx).queryLanguage;
  const y = baseYearOf(input.ctx);
  const f = y + FORECAST_OFFSET_YEARS;
  const n = chooseIndustryTerm(input.ctx, lang);

  if (input.round === 1) {
    const extras: QuerySeed[] = sanitizeExtraQueries(input.ctx.extraQueries).map((query) => ({
      query,
      origin: "extra_query",
      family: "extra_query",
    }));
    const templates = buildStepTemplates(input.step, lang, n, y, f).map(
      (t): QuerySeed => ({ query: t.query, origin: "template", family: t.family }),
    );
    const combined = dedupeQueries([...extras, ...templates]);
    return combined.slice(0, 3);
  }
  if (input.round === 2) return buildRound2(input, registry);
  return buildRound3(input);
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: reject control characters in LLM-expanded queries
const CONTROL_OR_DELIMITER = /[\u0000-\u001f\u007f-\u009f]|<<<|>>>/;
const ZERO_WIDTH = /[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g;
const ANY_DIGIT = /\p{Nd}/u;

function queryKey(query: string): string {
  return collapse(query.replace(ZERO_WIDTH, "")).toLowerCase();
}

/**
 * Validate LLM-expanded queries: strings only, <=120 chars, no digits (including years),
 * no control characters/delimiters, de-duplicated (also against existing deterministic queries), max `limit` (default 4).
 */
export function validateExpandedQueries(raw: unknown, limit = 4, existingQueries: string[] = []): string[] {
  let list: unknown[] = [];
  if (Array.isArray(raw)) list = raw;
  else if (raw && typeof raw === "object" && Array.isArray((raw as { queries?: unknown }).queries)) {
    list = (raw as { queries: unknown[] }).queries;
  }
  const max = Number.isFinite(limit) ? Math.max(1, Math.floor(limit)) : 4;
  const seen = new Set<string>(existingQueries.map(queryKey));
  const out: string[] = [];
  for (const item of list) {
    if (typeof item !== "string") continue;
    if (CONTROL_OR_DELIMITER.test(item)) continue;
    const cleaned = collapse(item.replace(ZERO_WIDTH, ""));
    if (!cleaned || cleaned.length > 120) continue;
    if (ANY_DIGIT.test(cleaned)) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= max) break;
  }
  return out;
}

/** Data/flags for the query-expansion user template (`s1.search_query_expand`). */
export function buildExpansionPromptParams(input: QueryExpansionInput): Record<string, string | number | boolean> {
  const { ctx } = input;
  const locale = localeForMarket(ctx);
  const n = chooseIndustryTerm(ctx, locale.queryLanguage);
  const aliases = (ctx.aliases ?? []).map(clean).filter(Boolean).slice(0, 6);
  const y = baseYearOf(ctx);
  const fb = input.feedback;
  return {
    marketGeography: ctx.marketGeography,
    countryCode: ctx.countryIso ?? (ctx.marketGeography === "domestic" ? "KR" : "US"),
    step: input.step,
    round: input.round,
    industry: n,
    hasAliases: aliases.length > 0,
    aliases: aliases.join(", "),
    hasKsic: typeof ctx.ksicCode === "string" && ctx.ksicCode.trim() !== "",
    ksicCode: ctx.ksicCode ?? "",
    baseYear: y,
    queryLanguageKo: locale.queryLanguage === "ko",
    queryLanguageEn: locale.queryLanguage === "en",
    hasFeedback: fb !== undefined,
    groundedSummary: fb ? (fb.zeroGrounded ? "none" : "yes") : "",
    missingFields: fb ? (fb.missingFields.length ? fb.missingFields.join(", ") : "none") : "",
    skipReasons: fb ? (fb.skipReasons.length ? fb.skipReasons.join(", ") : "none") : "",
  };
}

/** Prompt for the single LLM query-expansion call (round >= 2). Query strings only; no numbers/years. */
export function buildExpansionPrompt(input: QueryExpansionInput, outputLocale: string = defaultLocale): string {
  const rendered = renderPrompt("s1.search_query_expand", {
    params: buildExpansionPromptParams(input),
    outputLocale,
  });
  return rendered.messages.find((m) => m.role === "user")?.content ?? "";
}

const TRACKING_PARAMS = new Set(["gclid", "fbclid", "ref", "igshid", "yclid", "msclkid", "mc_cid", "mc_eid", "_gl"]);

function isTrackingParam(key: string): boolean {
  const lower = key.toLowerCase();
  return lower.startsWith("utm_") || TRACKING_PARAMS.has(lower);
}

/**
 * Canonical URL key for duplicate detection: lowercase host, strip leading www., drop fragment and
 * tracking parameters (utm_*, gclid, fbclid, ref, ...), sort remaining query params. Callers keep the
 * original URL separately for citation/storage.
 */
export function canonicalUrlKey(url: string): string {
  const raw = (url ?? "").trim();
  if (!raw) return "";
  try {
    const u = new URL(raw);
    const protocol = u.protocol.toLowerCase();
    let host = u.hostname.toLowerCase();
    if (host.startsWith("www.")) host = host.slice(4);
    let port = u.port;
    if ((protocol === "http:" && port === "80") || (protocol === "https:" && port === "443")) port = "";
    const pathname = u.pathname || "/";
    const entries = [...u.searchParams.entries()].filter(([k]) => !isTrackingParam(k));
    entries.sort(([ak, av], [bk, bv]) => (ak === bk ? (av < bv ? -1 : av > bv ? 1 : 0) : ak < bk ? -1 : 1));
    const params = new URLSearchParams();
    for (const [k, v] of entries) params.append(k, v);
    const qs = params.toString();
    return `${protocol}//${host}${port ? `:${port}` : ""}${pathname}${qs ? `?${qs}` : ""}`;
  } catch {
    return raw;
  }
}

export function dedupeQueries(queries: string[], limit?: number): string[];
export function dedupeQueries(queries: QuerySeed[], limit?: number): QuerySeed[];
export function dedupeQueries(queries: Array<string | QuerySeed>, limit?: number): Array<string | QuerySeed> {
  const out: Array<string | QuerySeed> = [];
  const seen = new Set<string>();
  const max = limit !== undefined && Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : Number.POSITIVE_INFINITY;
  for (const q of queries) {
    const raw = typeof q === "string" ? q : q.query;
    const cleaned = collapse(raw ?? "");
    const key = cleaned.toLowerCase();
    if (!key || seen.has(key)) continue;
    if (out.length >= max) break;
    seen.add(key);
    if (typeof q === "string") out.push(cleaned);
    else out.push({ ...q, query: cleaned });
  }
  return out;
}

// ── Retry predicate + budget helpers (D-3) ──

export interface RetryCandidate {
  url?: string;
  grounded?: boolean;
  verified?: boolean;
  scopePass?: boolean;
  hasSizeB?: boolean;
  hasYear?: boolean;
  sizeB?: number | null;
  size_b?: number | null;
  year?: number | null;
  missingFields?: string[];
  skipReasons?: string[];
}

export interface RetryProviderStatus {
  name?: string;
  status?: string;
  circuitOpen?: boolean;
  http?: number;
}

export interface RetryResultInput {
  candidates?: RetryCandidate[];
  verifiedCount?: number;
  scopePassCount?: number;
  providers?: RetryProviderStatus[];
  allProvidersUnavailable?: boolean;
  round?: number;
  stageQueriesUsed?: number;
  runQueriesUsed?: number;
  deadlineAt?: number;
  now?: number;
  stop?: boolean;
}

export interface RetryContext {
  round?: number;
  maxRounds?: number;
  stageQueriesUsed?: number;
  runQueriesUsed?: number;
  deadlineAt?: number;
  now?: number;
  budget?: SearchBudget;
  allProvidersUnavailable?: boolean;
}

export interface RetryDecision {
  needsAnotherRound: boolean;
  reasons: string[];
  blockers: string[];
  nextRound: number | null;
}

const FAILURE_STATUSES = new Set(["quota_exceeded", "blocked", "http_error", "unavailable"]);

function providersUnavailable(result: RetryResultInput, ctx: RetryContext): boolean {
  if (ctx.allProvidersUnavailable === true || result.allProvidersUnavailable === true) return true;
  const ps = result.providers ?? [];
  return (
    ps.length > 0 &&
    ps.some((p) => FAILURE_STATUSES.has(p.status ?? "")) &&
    !ps.some((p) => p.status === "ok" || p.status === "empty")
  );
}

function candidateHasSize(c: RetryCandidate): boolean {
  if (c.hasSizeB === true) return true;
  if (c.hasSizeB === false) return false;
  const v = c.sizeB ?? c.size_b;
  return typeof v === "number" && Number.isFinite(v);
}

function candidateHasYear(c: RetryCandidate): boolean {
  if (c.hasYear === true) return true;
  if (c.hasYear === false) return false;
  return typeof c.year === "number" && Number.isFinite(c.year);
}

export interface BudgetState {
  round?: number;
  stageQueriesUsed?: number;
  runQueriesUsed?: number;
  fetchesUsed?: number;
  fetchesRunUsed?: number;
  llmExpansionCalls?: number;
  deadlineAt?: number;
  now?: number;
}

/** Remaining budget counters (never negative). */
export function remainingBudget(state: BudgetState, budget: SearchBudget = S1_SEARCH_BUDGET) {
  return {
    rounds: Math.max(0, budget.maxRounds - (state.round ?? 1)),
    queriesStage: Math.max(0, budget.maxQueriesPerStage - (state.stageQueriesUsed ?? 0)),
    queriesRun: Math.max(0, budget.maxQueriesPerRun - (state.runQueriesUsed ?? 0)),
    fetchesStage: Math.max(0, budget.maxFetchesPerStage - (state.fetchesUsed ?? 0)),
    fetchesRun: Math.max(0, budget.maxFetchesPerRun - (state.fetchesRunUsed ?? 0)),
    llmExpansionCalls: Math.max(0, budget.maxLlmExpansionCallsPerStage - (state.llmExpansionCalls ?? 0)),
  };
}

export function deadlineFromStageStart(startedAtMs: number, budget: SearchBudget = S1_SEARCH_BUDGET): number {
  return startedAtMs + budget.stageDeadlineMs;
}

export function isWithinDeadline(deadlineAt?: number, now: number = Date.now()): boolean {
  return deadlineAt === undefined || now < deadlineAt;
}

export function budgetAllowsNextRound(
  state: BudgetState,
  budget: SearchBudget = S1_SEARCH_BUDGET,
): { allowed: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const round = state.round ?? 1;
  if (round >= budget.maxRounds) reasons.push("max_rounds_reached");
  if (!isWithinDeadline(state.deadlineAt, state.now ?? Date.now())) reasons.push("deadline_exceeded");
  if ((state.stageQueriesUsed ?? 0) >= budget.maxQueriesPerStage) reasons.push("stage_query_budget_exhausted");
  if ((state.runQueriesUsed ?? 0) >= budget.maxQueriesPerRun) reasons.push("run_query_budget_exhausted");
  return { allowed: reasons.length === 0, reasons };
}

export function canUseLlmExpansion(
  state: Pick<BudgetState, "llmExpansionCalls">,
  budget: SearchBudget = S1_SEARCH_BUDGET,
): boolean {
  return (state.llmExpansionCalls ?? 0) < budget.maxLlmExpansionCallsPerStage;
}

/** Clamp a query list to the remaining stage+run query budget. */
export function clampQueriesToBudget<T>(
  queries: T[],
  state: BudgetState,
  budget: SearchBudget = S1_SEARCH_BUDGET,
): T[] {
  const remaining = remainingBudget(state, budget);
  const max = Math.min(remaining.queriesStage, remaining.queriesRun);
  return max <= 0 ? [] : queries.slice(0, max);
}

/**
 * Pure retry evaluation per D-3: another round is needed when verified count is 0,
 * scope-passing count is 0, or every candidate lacks size_b/year. Stops on
 * allProvidersUnavailable, max rounds, deadline or query budget exhaustion.
 */
export function evaluateRetry(result: RetryResultInput, ctx: RetryContext = {}): RetryDecision {
  const round = ctx.round ?? result.round ?? 1;
  const budget = ctx.budget ?? S1_SEARCH_BUDGET;
  const budgetCheck = budgetAllowsNextRound(
    {
      round,
      stageQueriesUsed: ctx.stageQueriesUsed ?? result.stageQueriesUsed,
      runQueriesUsed: ctx.runQueriesUsed ?? result.runQueriesUsed,
      deadlineAt: ctx.deadlineAt ?? result.deadlineAt,
      now: ctx.now ?? result.now,
    },
    budget,
  );
  const blockers = [...budgetCheck.reasons];
  if (result.stop === true) blockers.push("stop_requested");
  if (providersUnavailable(result, ctx)) blockers.push("all_providers_unavailable");
  if (blockers.length > 0) {
    return { needsAnotherRound: false, reasons: [], blockers, nextRound: null };
  }

  const candidates = result.candidates ?? [];
  const reasons: string[] = [];
  const verified = result.verifiedCount ?? candidates.filter((c) => c.grounded === true || c.verified === true).length;
  const scopePass = result.scopePassCount ?? candidates.filter((c) => c.scopePass === true).length;
  if (verified === 0) reasons.push("zero_verified");
  if (scopePass === 0) reasons.push("zero_scope_pass");
  const allMissingRequired = candidates.every((c) => !(candidateHasSize(c) && candidateHasYear(c)));
  if (allMissingRequired) reasons.push("missing_required_fields");

  if (reasons.length === 0) {
    return { needsAnotherRound: false, reasons: [], blockers: [], nextRound: null };
  }
  return { needsAnotherRound: true, reasons, blockers: [], nextRound: round + 1 };
}

export function needsAnotherRound(result: RetryResultInput, ctx: RetryContext = {}): boolean {
  return evaluateRetry(result, ctx).needsAnotherRound;
}
