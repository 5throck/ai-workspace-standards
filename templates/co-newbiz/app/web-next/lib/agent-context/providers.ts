// Server-side context assembly for the agent workspace (design 2026-12-21-
// agents-full-domain-workspace-design §2.3). Every provider takes a ResolvedScope
// (never a raw ID), so an unauthorized project/opportunity cannot reach a
// provider. Global providers never read project-scoped tables.
import type { Database } from "bun:sqlite";
import { STAGE_META, type StageMetaId } from "../stage-meta.ts";
import { STAGE_TAB_GROUPS } from "../stage-tabs.ts";
import { PM_CATALOG } from "../pm-catalog.generated.ts";
import { listLibrary, getLibraryDoc } from "../library.ts";
import { listWikiPages, resolveWikiPage, wikiHref } from "../wiki.ts";
import { loadGlossary, findTerm } from "../glossary.ts";
import { resolveLocalizedValue } from "../glossary-locale.ts";
import { catalogText } from "../localization/prose.ts";
import { evaluateProcess } from "../process-flow.ts";
import { localizedStageMeta, type ResolvedScope } from "./scope.ts";
import { masterLocale } from "../../i18n/config.ts";

export type AgentCitationKind =
  "library" | "wiki" | "glossary" | "strategy" | "flow" | "stage" | "project" | "opportunity";

export interface AgentCitation {
  kind: AgentCitationKind;
  ref: string;
  title: string;
  href: string;
}

export interface ProviderResult {
  lines: string[];
  citations: AgentCitation[];
}

export interface AgentContextBundle {
  lines: string[];
  citations: AgentCitation[];
}

const STAGE_ROUTES: Partial<Record<StageMetaId, string>> = {
  S1: "/market",
  S2: "/opportunities",
  S3: "/synergy",
  S4: "/route-decision",
  S5: "/greenfield",
  S6: "/brownfield",
  S7: "/brownfield",
};

const STAGE_WIKI: Record<StageMetaId, string> = {
  S1: "20-common-s1-market-analysis",
  S2: "21-common-s2-opportunity-discovery",
  S3: "22-common-s3-synergy-strategic-fit",
  S4: "23-common-s4-entry-route-decision",
  S5: "40-greenfield-s5-own-entry",
  S6: "50-brownfield-s6-target-sourcing",
  S7: "51-brownfield-s7-target-selection",
  S8: "30-common-s8-feasibility-analysis",
  S9: "31-common-s9-dd",
  S10: "32-common-s10-pre-ic",
  S11: "33-common-s11-ic-and-execution",
  S12: "34-common-s12-post-management",
};

function tokenize(query: string): string[] {
  const terms = (query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((t) => t.length >= 2);
  if (terms.length > 0) return terms;
  const trimmed = query.trim().toLowerCase();
  return trimmed ? [trimmed] : [];
}

function scoreText(text: string, terms: readonly string[], rawLower: string): number {
  const lower = text.toLowerCase();
  let score = 0;
  for (const term of terms) {
    const idx = lower.indexOf(term);
    if (idx >= 0) score += 1 + Math.min(3, Math.floor(lower.split(term).length - 2));
  }
  if (rawLower.length >= 4 && lower.includes(rawLower)) score += 4;
  return score;
}

function snippet(text: string, terms: readonly string[], maxLen = 220): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= maxLen) return flat;
  const lower = flat.toLowerCase();
  let idx = -1;
  for (const term of terms) {
    const found = lower.indexOf(term);
    if (found >= 0 && (idx < 0 || found < idx)) idx = found;
  }
  if (idx < 0) return `${flat.slice(0, maxLen - 1)}…`;
  const start = Math.max(0, idx - 80);
  const end = Math.min(flat.length, start + maxLen);
  return `${start > 0 ? "…" : ""}${flat.slice(start, end)}${end < flat.length ? "…" : ""}`;
}

function stageHref(scope: ResolvedScope, stageId: StageMetaId, locale: string): string {
  if (
    scope.projectId &&
    (stageId === "S8" || stageId === "S9" || stageId === "S10" || stageId === "S11" || stageId === "S12")
  ) {
    const group = STAGE_TAB_GROUPS.find((g) => g.stage === stageId);
    const seg = group?.tabs[0]?.seg ?? "";
    return `/projects/${encodeURIComponent(scope.projectId)}${seg}`;
  }
  if (STAGE_ROUTES[stageId]) return STAGE_ROUTES[stageId] as string;
  return wikiHref(STAGE_WIKI[stageId], locale);
}

function agentsForStage(stageId: string): string[] {
  const set = new Set<string>();
  for (const entry of Object.values(PM_CATALOG)) {
    if (entry.stageId === stageId && entry.agentKey) set.add(entry.agentKey);
  }
  return [...set].sort();
}

export function stageProvider(scope: ResolvedScope, query: string, locale: string): ProviderResult {
  const terms = tokenize(query);
  const rawLower = query.trim().toLowerCase();
  const scored: Array<{ id: StageMetaId; score: number; name: string; objective: string; agents: string[] }> = [];
  for (const stage of STAGE_META) {
    const meta = localizedStageMeta(locale, stage.id);
    const agents = agentsForStage(stage.id);
    let score = scoreText(`${stage.id} ${meta.name} ${meta.objective} ${agents.join(" ")}`, terms, rawLower);
    if (scope.stageId === stage.id) score += 6;
    if (score > 0) scored.push({ id: stage.id, score, name: meta.name, objective: meta.objective, agents });
  }
  scored.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  const top = scored.slice(0, 3);
  return {
    lines: top.map(
      (s) => `Stage ${s.id} (${s.name}): ${s.objective}${s.agents.length ? ` Agents: ${s.agents.join(", ")}` : ""}`,
    ),
    citations: top.map((s) => ({
      kind: "stage",
      ref: s.id,
      title: `${s.id} ${s.name}`,
      href: stageHref(scope, s.id, locale),
    })),
  };
}

const libraryHaystackCache = new Map<string, { content: string; haystack: string }>();

function libraryDocHaystack(doc: { id: string; title: string; category: string }): {
  content: string;
  haystack: string;
} {
  const cached = libraryHaystackCache.get(doc.id);
  if (cached) return cached;
  const content = getLibraryDoc(doc.id)?.content ?? "";
  const entry = {
    content,
    haystack: `${doc.title} ${doc.category} ${doc.id} ${content.slice(0, 20_000)}`,
  };
  libraryHaystackCache.set(doc.id, entry);
  return entry;
}

export function libraryProvider(query: string, locale: string): ProviderResult {
  const terms = tokenize(query);
  const rawLower = query.trim().toLowerCase();
  const scored: Array<{ id: string; title: string; category: string; score: number; snippet: string }> = [];
  for (const doc of listLibrary()) {
    if (locale !== masterLocale && doc.lang === masterLocale) continue;
    const { content, haystack } = libraryDocHaystack(doc);
    let score = scoreText(haystack, terms, rawLower);
    if (score <= 0) continue;
    if (doc.lang === locale) score += 0.5;
    scored.push({
      id: doc.id,
      title: doc.title,
      category: doc.category,
      score,
      snippet: snippet(content || doc.title, terms),
    });
  }
  scored.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  const top = scored.slice(0, 3);
  return {
    lines: top.map((d) => `Library [${d.category}] ${d.title} (${d.id}): ${d.snippet}`),
    citations: top.map((d) => ({
      kind: "library",
      ref: d.id,
      title: d.title,
      href: `/library?doc=${encodeURIComponent(d.id)}`,
    })),
  };
}

export function wikiProvider(query: string, locale: string): ProviderResult {
  const terms = tokenize(query);
  const rawLower = query.trim().toLowerCase();
  const scored: Array<{ slug: string; title: string; score: number; snippet: string }> = [];
  for (const page of listWikiPages(locale)) {
    const body = resolveWikiPage(page.slug, locale)?.page.body ?? "";
    const haystack = `${page.title} ${page.slug} ${body.slice(0, 20_000)}`;
    const score = scoreText(haystack, terms, rawLower);
    if (score <= 0) continue;
    scored.push({
      slug: page.slug,
      title: page.title,
      score,
      snippet: snippet(body || page.title, terms),
    });
  }
  scored.sort((a, b) => b.score - a.score || a.slug.localeCompare(b.slug));
  const top = scored.slice(0, 3);
  return {
    lines: top.map((p) => `User guide [${p.slug}] ${p.title}: ${p.snippet}`),
    citations: top.map((p) => ({
      kind: "wiki",
      ref: p.slug,
      title: p.title,
      href: wikiHref(p.slug, locale),
    })),
  };
}

export function glossaryProvider(query: string, locale: string): ProviderResult {
  const terms = tokenize(query);
  const rawLower = query.trim().toLowerCase();
  const all = loadGlossary();
  const scored: Array<{ key: string; ko: string; en: string; score: number; definition: string; why: string }> = [];
  const exact = findTerm(query);
  for (const term of all) {
    if (locale !== masterLocale && !term.en) continue;
    const names = `${term.key} ${term.ko} ${term.en} ${(term.aliases ?? []).join(" ")}`;
    let score = scoreText(names, terms, rawLower);
    if (exact && exact.key === term.key) score += 10;
    if (score <= 0) continue;
    const resolved = resolveLocalizedValue(term.definition, locale);
    const why = resolveLocalizedValue(term.why_it_matters, locale);
    scored.push({
      key: term.key,
      ko: term.ko,
      en: term.en,
      score,
      definition: resolved.value,
      why: why.value,
    });
  }
  scored.sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));
  const top = scored.slice(0, 3);
  return {
    lines: top.map(
      (t) =>
        `Glossary ${locale === masterLocale ? `${t.ko} (${t.en})` : t.en} [${t.key}]: ${snippet(t.definition, terms, 260)}${t.why ? ` Why it matters: ${snippet(t.why, terms, 160)}` : ""}`,
    ),
    citations: top.map((t) => ({
      kind: "glossary",
      ref: t.key,
      title: locale === masterLocale ? `${t.ko} / ${t.en}` : t.en,
      href: `/glossary?term=${encodeURIComponent(t.key)}`,
    })),
  };
}

const STRATEGY_PILLARS = [
  "pillarPlatform",
  "pillarMarketability",
  "pillarLicensing",
  "pillarPricing",
  "pillarSourcing",
  "pillarGovernance",
] as const;
const STRATEGY_MODULES = ["mod1", "mod2", "mod3", "mod4", "mod5", "mod6"] as const;

export function strategyProvider(query: string, locale: string): ProviderResult {
  const terms = tokenize(query);
  const rawLower = query.trim().toLowerCase();
  const h1 = catalogText(locale, "pages.strategy.h1");
  const intro = catalogText(locale, "pages.strategy.intro");
  const pillarLines: string[] = [];
  for (const pillar of STRATEGY_PILLARS) {
    const title = catalogText(locale, `pages.strategy.${pillar}`);
    const points = [1, 2, 3, 4]
      .map((n) => catalogText(locale, `pages.strategy.${pillar}Pt${n}`))
      .filter((p) => p && !p.startsWith("pages.strategy."));
    pillarLines.push(`${title}: ${points.join(" ")}`);
  }
  const moduleLines = STRATEGY_MODULES.map((m) => {
    const name = catalogText(locale, `pages.strategy.${m}Name`);
    const desc = catalogText(locale, `pages.strategy.${m}Desc`);
    return `${name}: ${desc}`;
  });
  const allText = `${h1} ${intro} ${pillarLines.join(" ")} ${moduleLines.join(" ")}`;
  const score = scoreText(allText, terms, rawLower);
  if (score <= 0) return { lines: [], citations: [] };
  const lines = [
    `R&BD strategy — ${h1}: ${intro}`,
    ...pillarLines.slice(0, 4).map((l) => `Strategy pillar — ${l}`),
    ...moduleLines.slice(0, 3).map((l) => `Strategy module — ${l}`),
  ];
  return {
    lines,
    citations: [{ kind: "strategy", ref: "strategy", title: h1, href: "/strategy" }],
  };
}

export function flowsProvider(query: string): ProviderResult {
  const terms = tokenize(query);
  const rawLower = query.trim().toLowerCase();
  const scored: Array<{
    stageId: string;
    activityId: string;
    agent: string;
    prompt: string;
    purpose: string;
    score: number;
  }> = [];
  for (const entry of Object.values(PM_CATALOG)) {
    if (!entry.stageId || !entry.activityId) continue;
    const haystack = `${entry.stageId} ${entry.activityId} ${entry.agentKey ?? ""} ${entry.promptKey} ${entry.purpose}`;
    const score = scoreText(haystack, terms, rawLower);
    if (score <= 0) continue;
    scored.push({
      stageId: entry.stageId,
      activityId: entry.activityId,
      agent: entry.agentKey ?? "dynamic",
      prompt: entry.promptKey,
      purpose: entry.purpose,
      score,
    });
  }
  scored.sort(
    (a, b) => b.score - a.score || `${a.stageId}.${a.activityId}`.localeCompare(`${b.stageId}.${b.activityId}`),
  );
  const seen = new Set<string>();
  const top: typeof scored = [];
  for (const row of scored) {
    const key = `${row.stageId}.${row.activityId}:${row.prompt}`;
    if (seen.has(key)) continue;
    seen.add(key);
    top.push(row);
    if (top.length >= 4) break;
  }
  return {
    lines: top.map((f) => `Flow ${f.stageId}.${f.activityId}: ${f.purpose} (agent ${f.agent}; prompt ${f.prompt})`),
    citations: top.map((f) => ({
      kind: "flow",
      ref: `${f.stageId}.${f.activityId}`,
      title: `${f.stageId} ${f.activityId}`,
      href: "/flows?tab=blueprint",
    })),
  };
}

export function opportunityProvider(scope: ResolvedScope): ProviderResult {
  const o = scope.opportunity;
  if (!o) return { lines: [], citations: [] };
  const lines = [
    `Opportunity: ${o.name} (status ${o.status}${o.market_scope ? `, market ${o.market_scope}` : ""})`,
    `Scores: attractiveness ${o.attractiveness_score ?? "—"}, synergy ${o.synergy_score ?? "—"}`,
    ...(o.rationale ? [`Rationale: ${o.rationale}`] : []),
  ];
  return {
    lines,
    citations: [
      {
        kind: "opportunity",
        ref: o.id,
        title: o.name,
        href: `/opportunities/${encodeURIComponent(o.id)}`,
      },
    ],
  };
}

export function projectProvider(scope: ResolvedScope, locale: string, db: Database): ProviderResult {
  const p = scope.project;
  if (!p) return { lines: [], citations: [] };
  const lines = [
    `Project: ${p.project_name ?? p.project_no} (${p.project_no}; track ${p.track ?? "unknown"}; status ${p.status}${p.mnpi ? "; MNPI project" : ""})`,
  ];
  let stageId: string | null = null;
  try {
    const ev = evaluateProcess({ type: "project", id: p.id });
    stageId = ev.currentStage ?? null;
    const gates = Object.entries(ev.gateStatus as Record<string, string>)
      .map(([k, v]) => `${k}=${v}`)
      .join(", ");
    lines.push(`Current stage: ${stageId ?? "—"}; gates: ${gates || "none"}`);
  } catch {
    // partial project fixture: keep the basic line
  }
  try {
    const openConditions = (
      db.query("SELECT COUNT(*) AS n FROM condition_precedent WHERE project_id = ? AND status = 'open'").get(p.id) as {
        n: number;
      }
    ).n;
    const activeWaivers = (
      db.query("SELECT COUNT(*) AS n FROM waiver WHERE project_id = ? AND status = 'active'").get(p.id) as { n: number }
    ).n;
    if (openConditions > 0 || activeWaivers > 0) {
      lines.push(`Open conditions: ${openConditions}; active waivers: ${activeWaivers}`);
    }
  } catch {
    // optional tables absent in minimal fixtures
  }
  const focusStage =
    scope.stageId ?? (stageId && STAGE_META.some((s) => s.id === stageId) ? (stageId as StageMetaId) : undefined);
  const citations: AgentCitation[] = [
    {
      kind: "project",
      ref: p.id,
      title: p.project_name ?? p.project_no,
      href: `/projects/${encodeURIComponent(p.id)}`,
    },
  ];
  if (focusStage) {
    const meta = localizedStageMeta(locale, focusStage);
    lines.push(`Stage focus ${focusStage} (${meta.name}): ${meta.objective}`);
    citations.push({
      kind: "stage",
      ref: focusStage,
      title: `${focusStage} ${meta.name}`,
      href: stageHref(scope, focusStage, locale),
    });
  }
  return { lines, citations };
}

function dedupeCitations(citations: readonly AgentCitation[]): AgentCitation[] {
  const seen = new Set<string>();
  const out: AgentCitation[] = [];
  for (const c of citations) {
    const key = `${c.kind}:${c.ref}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
  }
  return out.slice(0, 10);
}

export function buildAgentContext(
  scope: ResolvedScope,
  query: string,
  locale: string,
  db: Database,
  domains?: readonly string[],
): AgentContextBundle {
  const wanted = domains && domains.length > 0 ? new Set(domains) : null;
  const include = (domain: string): boolean => !wanted || wanted.has(domain);
  const parts: ProviderResult[] = [];
  if (scope.kind === "opportunity") parts.push(opportunityProvider(scope));
  if (scope.kind === "project") parts.push(projectProvider(scope, locale, db));
  if (include("stage")) parts.push(stageProvider(scope, query, locale));
  if (include("library")) parts.push(libraryProvider(query, locale));
  if (include("wiki")) parts.push(wikiProvider(query, locale));
  if (include("glossary")) parts.push(glossaryProvider(query, locale));
  if (include("strategy")) parts.push(strategyProvider(query, locale));
  if (include("flows")) parts.push(flowsProvider(query));
  const lines = parts.flatMap((p) => p.lines).slice(0, 24);
  const citations = dedupeCitations(parts.flatMap((p) => p.citations));
  return { lines, citations };
}
