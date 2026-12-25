"use client";

// /agents — full-domain agent workspace (design 2026-12-21-agents-full-domain-
// workspace-design, ADR-0239; extends ADR-0128/0183). One query surface with
// explicit scope (global / opportunity / project), S1–S12 stage guide,
// knowledge hub links, flow console view, roster, and the caller's own history.
// Project content is resolved server-side through the shared visibility gate.
import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { promptPurposeText } from "../../lib/prompt-purpose-i18n.ts";
import { api, ApiError } from "../../lib/api.ts";
import { renderMarkers } from "../../lib/markers.ts";
import { SectionToolbar } from "../../components/layout.tsx";
import { ColGroup, PageState, Tabs } from "../../components/ui.tsx";

const AGENT_ROSTER_COL_PCT = [18, 18, 48, 16] as const;
const AGENT_STEPS_COL_PCT = [8, 16, 18, 44, 14] as const;

const ALL_DOMAINS = ["stage", "library", "wiki", "glossary", "strategy", "flows"] as const;
type Domain = (typeof ALL_DOMAINS)[number];
type ScopeKind = "global" | "opportunity" | "project";
type TabKey = "ask" | "stages" | "knowledge" | "flows" | "roster" | "history";

const STAGE_WIKI: Record<string, string> = {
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

interface AgentEntry {
  key: string;
  name: string;
  role: string;
  domain: string | null;
}
interface StepResult {
  step: number;
  agentKey: string;
  purpose: string;
  summary: string;
  source: string;
}
interface Citation {
  kind: string;
  ref: string;
  title: string;
  href: string;
}
interface QueryResult {
  mode: "single" | "chain";
  agentKey?: string;
  task?: string;
  answer: string;
  source?: string;
  classifiedBy?: string;
  steps?: StepResult[];
  proposalOnly: boolean;
  citations?: Citation[];
  scopeEcho?: { kind: string; id?: string; stageId?: string };
}
interface StageInfo {
  id: string;
  name: string;
  objective: string;
  applicableTracks: string[];
  agents: string[];
}
interface ContextProject {
  id: string;
  name: string;
  project_no: string;
  track: string | null;
  stage: string | null;
  mnpi: boolean;
}
interface ContextOpportunity {
  id: string;
  name: string;
  status: string;
  stage: string | null;
  project_id: string | null;
}
interface AgentContexts {
  role: string;
  canQuery: boolean;
  global: { stages: StageInfo[]; knowledge: string[] };
  opportunities: ContextOpportunity[];
  projects: ContextProject[];
}
interface FlowsStage {
  id: string;
  name: string;
  activities: Array<{
    id: string;
    agent: string;
    prompts: Array<{ key: string; agentKey: string | null; purpose: string | null }>;
  }>;
}
interface FlowsBlueprint {
  stages: FlowsStage[];
  specVersion?: string;
}
interface HistoryEntry {
  action: "agent_query" | "agent_chain_run";
  agentKey: string;
  kind: "global" | "opportunity" | "project" | "restricted";
  ref?: string;
  label?: string;
  restricted?: true;
  createdAt: string;
}

function citationKindKey(kind: string): string {
  const map: Record<string, string> = {
    library: "citationKindLibrary",
    wiki: "citationKindWiki",
    glossary: "citationKindGlossary",
    strategy: "citationKindStrategy",
    flow: "citationKindFlow",
    stage: "citationKindStage",
    project: "citationKindProject",
    opportunity: "citationKindOpportunity",
  };
  return map[kind] ?? "citationKindStage";
}

export function AgentsView() {
  const locale = useLocale();
  const tr = useTranslations();
  const t = useTranslations("pages.agents");
  const tc = useTranslations("common");
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawTab = searchParams.get("tab");
  const tab: TabKey =
    rawTab === "stages" || rawTab === "knowledge" || rawTab === "flows" || rawTab === "roster" || rawTab === "history"
      ? rawTab
      : "ask";

  const [query, setQuery] = useState("");
  const [scopeKind, setScopeKind] = useState<ScopeKind>("global");
  const [contextId, setContextId] = useState("");
  const [stageId, setStageId] = useState("");
  const [domains, setDomains] = useState<Domain[]>([...ALL_DOMAINS]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<QueryResult | null>(null);
  const [roster, setRoster] = useState<AgentEntry[] | null>(null);
  const [contexts, setContexts] = useState<AgentContexts | null>(null);
  const [contextsError, setContextsError] = useState<string | null>(null);
  const [flows, setFlows] = useState<FlowsBlueprint | null>(null);
  const [flowsError, setFlowsError] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryEntry[] | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const loadContexts = useCallback(() => {
    setContextsError(null);
    api
      .get<AgentContexts>("/api/agents/contexts")
      .then((r) => setContexts(r.data))
      .catch((err: unknown) => {
        setContexts(null);
        setContextsError(err instanceof Error ? err.message : t("ctxLoadFailed"));
      });
  }, [t]);

  const loadRoster = useCallback(() => {
    api
      .get<{ agents: AgentEntry[] }>("/api/agents/registry")
      .then((r) => setRoster(r.data.agents))
      .catch(() => setRoster([]));
  }, []);

  const loadFlows = useCallback(() => {
    setFlowsError(null);
    api
      .get<FlowsBlueprint>("/api/flows")
      .then((r) => setFlows(r.data))
      .catch((err: unknown) => {
        setFlows(null);
        setFlowsError(err instanceof Error ? err.message : t("flowsLoadFailed"));
      });
  }, [t]);

  const loadHistory = useCallback(() => {
    setHistoryError(null);
    api
      .get<HistoryEntry[]>("/api/agents/history?limit=50")
      .then((r) => setHistory(r.data))
      .catch((err: unknown) => {
        setHistory(null);
        setHistoryError(err instanceof Error ? err.message : tc("errors.loadFailedData"));
      });
  }, [tc]);

  useEffect(() => {
    loadContexts();
    loadRoster();
  }, [loadContexts, loadRoster]);

  useEffect(() => {
    if (tab === "flows") loadFlows();
    if (tab === "history") loadHistory();
  }, [tab, loadFlows, loadHistory]);

  function selectTab(key: string) {
    const sp = new URLSearchParams(searchParams.toString());
    if (key === "ask") sp.delete("tab");
    else sp.set("tab", key);
    const qs = sp.toString();
    router.replace(qs ? `/agents?${qs}` : "/agents", { scroll: false });
  }

  function toggleDomain(domain: Domain) {
    setDomains((prev) => (prev.includes(domain) ? prev.filter((d) => d !== domain) : [...prev, domain]));
  }

  async function ask(overrides?: {
    query?: string;
    scopeKind?: ScopeKind;
    contextId?: string;
    stageId?: string;
    domains?: Domain[];
  }) {
    const q = (overrides?.query ?? query).trim();
    if (!q || busy) return;
    const useScope = overrides?.scopeKind ?? scopeKind;
    const useContext = overrides?.contextId ?? contextId;
    const useStage = overrides?.stageId ?? stageId;
    const useDomains = overrides?.domains ?? domains;
    setBusy(true);
    setError(null);
    setResult(null);
    const scope =
      useScope === "project"
        ? { kind: "project" as const, projectId: useContext }
        : useScope === "opportunity"
          ? { kind: "opportunity" as const, opportunityId: useContext }
          : { kind: "global" as const };
    try {
      const r = await api.post<QueryResult>("/api/agents/query", {
        query: q,
        scope,
        ...(useStage ? { stageId: useStage } : {}),
        ...(useDomains.length > 0 && useDomains.length < ALL_DOMAINS.length ? { domains: useDomains } : {}),
      });
      setResult(r.data);
    } catch (err) {
      if (err instanceof ApiError && err.code === "context_not_found") {
        setError(t("contextUnavailable"));
        setContextId("");
        loadContexts();
      } else if (err instanceof ApiError && err.status === 429) {
        const seconds = Number(err.details?.retryAfterSeconds ?? 0);
        setError(t("rateLimited", { seconds: Number.isFinite(seconds) ? seconds : 0 }));
      } else {
        setError(err instanceof Error ? err.message : t("queryFailed"));
      }
    } finally {
      setBusy(false);
    }
  }

  function askStage(stage: StageInfo) {
    setStageId(stage.id);
    setQuery(`${stage.id} ${stage.name}`);
    selectTab("ask");
    void ask({ query: `${stage.id} ${stage.name}`, stageId: stage.id, scopeKind: "global", contextId: "" });
  }

  function askDomain(domain: Domain, queryText: string) {
    setScopeKind("global");
    setContextId("");
    setQuery(queryText);
    setDomains([domain]);
    selectTab("ask");
    void ask({ query: queryText, scopeKind: "global", contextId: "", domains: [domain] });
  }

  const selectedProject = scopeKind === "project" ? (contexts?.projects.find((p) => p.id === contextId) ?? null) : null;
  const stages = contexts?.global.stages ?? [];
  const tabs = [
    { key: "ask", label: t("tabAsk") },
    { key: "stages", label: t("tabStages") },
    { key: "knowledge", label: t("tabKnowledge") },
    { key: "flows", label: t("tabFlows") },
    { key: "roster", label: t("tabRoster") },
    { key: "history", label: t("tabHistory") },
  ];

  return (
    <main>
      <h1>{t("heading")}</h1>
      <p className="mt-[0.15rem] mb-3 text-[color:var(--muted-fg)] text-[length:var(--fs-body)]">{t("intro")}</p>

      <Tabs tabs={tabs} active={tab} onSelect={selectTab} label={t("tabsLabel")} />

      {tab === "ask" && (
        <>
          {error && (
            <p role="alert" className="text-[color:var(--red-fg)]">
              {error}
            </p>
          )}
          <section aria-label={t("sectionAria")} className="market-section">
            <SectionToolbar title={t("toolbarTitle")} icon="" />
            <div className="sizing-new-form">
              <div className="flex flex-wrap items-end gap-2">
                <label className="text-[length:var(--fs-caption)]" style={{ flex: "1 1 10rem" }}>
                  <span className="block mb-1">{t("scopeLabel")}</span>
                  <select
                    value={scopeKind}
                    onChange={(e) => {
                      setScopeKind(e.target.value as ScopeKind);
                      setContextId("");
                    }}
                    className="sizing-new-input w-full"
                  >
                    <option value="global">{t("scopeGlobal")}</option>
                    <option value="opportunity">{t("scopeOpportunity")}</option>
                    <option value="project">{t("scopeProject")}</option>
                  </select>
                </label>
                {scopeKind !== "global" && (
                  <div className="text-[length:var(--fs-caption)]" style={{ flex: "2 1 16rem" }}>
                    <span className="block mb-1">{t("lblContext")}</span>
                    {contexts === null ? (
                      <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                        {contextsError ?? t("ctxLoading")}
                      </p>
                    ) : scopeKind === "project" ? (
                      contexts.projects.length === 0 ? (
                        <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                          {t("ctxNoProjects")}
                        </p>
                      ) : (
                        <select
                          value={contextId}
                          onChange={(e) => setContextId(e.target.value)}
                          className="sizing-new-input w-full"
                          aria-label={t("ctxProjectPlaceholder")}
                        >
                          <option value="">{t("ctxProjectPlaceholder")}</option>
                          {contexts.projects.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                              {p.mnpi ? " (MNPI)" : ""}
                            </option>
                          ))}
                        </select>
                      )
                    ) : contexts.opportunities.length === 0 ? (
                      <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                        {t("ctxNoOpportunities")}
                      </p>
                    ) : (
                      <select
                        value={contextId}
                        onChange={(e) => setContextId(e.target.value)}
                        className="sizing-new-input w-full"
                        aria-label={t("ctxOpportunityPlaceholder")}
                      >
                        <option value="">{t("ctxOpportunityPlaceholder")}</option>
                        {contexts.opportunities.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}
                <label className="text-[length:var(--fs-caption)]" style={{ flex: "1 1 9rem" }}>
                  <span className="block mb-1">{t("lblStage")}</span>
                  <select
                    value={stageId}
                    onChange={(e) => setStageId(e.target.value)}
                    className="sizing-new-input w-full"
                  >
                    <option value="">{t("stageAll")}</option>
                    {stages.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.id} {s.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {selectedProject?.mnpi && (
                <p className="mt-2 text-[length:var(--fs-caption)] text-[color:var(--amber-fg)]" role="note">
                  {t("mnpiNotice")}
                </p>
              )}

              <fieldset className="mt-2">
                <legend className="text-[length:var(--fs-caption)] mb-1">{t("domainsLabel")}</legend>
                <div className="flex flex-wrap gap-2">
                  {ALL_DOMAINS.map((d) => (
                    <label key={d} className="inline-flex items-center gap-1 text-[length:var(--fs-caption)]">
                      <input type="checkbox" checked={domains.includes(d)} onChange={() => toggleDomain(d)} />
                      {t(`domain${d[0].toUpperCase()}${d.slice(1)}` as "domainStage")}
                    </label>
                  ))}
                </div>
              </fieldset>

              <div className="flex flex-wrap items-end gap-2 mt-2">
                <label className="text-[length:var(--fs-caption)]" style={{ flex: "3 1 20rem" }}>
                  <span className="block mb-1">{t("lblQuery")}</span>
                  <textarea
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void ask();
                    }}
                    placeholder={t("phQuery")}
                    className="sizing-new-input w-full"
                    rows={2}
                  />
                </label>
                <button
                  type="button"
                  className="btn-primary"
                  disabled={busy || !query.trim()}
                  onClick={() => void ask()}
                >
                  {busy ? t("busyBtn") : t("askBtn")}
                </button>
              </div>
            </div>

            {busy && (
              <p role="status" className="text-[length:var(--fs-body)] mt-2">
                {t("busyStatus")}
              </p>
            )}

            {result && (
              <section className="sizing-grade-card mt-3" aria-live="polite" aria-label={t("resultsAria")}>
                <div className="flex flex-wrap items-center gap-1 mb-2">
                  <span className={`status-chip ${result.mode === "chain" ? "status-in-progress" : "status-green"}`}>
                    {result.mode === "chain" ? t("chipChain") : t("chipAssigned", { agent: result.agentKey ?? "" })}
                  </span>
                  {result.task && (
                    <span className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">{result.task}</span>
                  )}
                  {result.classifiedBy && (
                    <span className="status-chip status-not-started">
                      {result.classifiedBy === "llm" ? t("chipLlmClassified") : t("chipRuleClassified")}
                    </span>
                  )}
                  <span className="status-chip status-amber">{t("chipProposalOnly")}</span>
                </div>
                {result.steps && result.steps.length > 0 && (
                  // biome-ignore lint/a11y/noNoninteractiveTabindex: horizontally scrollable region must be keyboard-focusable
                  // biome-ignore lint/a11y/useSemanticElements: styled keyboard-scroll container used by every table-scroll region (ADR-0088)
                  <div className="table-scroll" role="region" aria-label={tc("dataTableHorizontalScroll")} tabIndex={0}>
                    <table className="data-table mb-2 table-fixed-pct tmin-48" aria-label={t("stepsTableAria")}>
                      <caption className="sr-only">{t("stepsTableAria")}</caption>
                      <ColGroup widths={AGENT_STEPS_COL_PCT} />
                      <thead>
                        <tr>
                          <th scope="col">{tc("stage")}</th>
                          <th scope="col">{t("thAgent")}</th>
                          <th scope="col">{t("thPurpose")}</th>
                          <th scope="col">{t("thSummary")}</th>
                          <th scope="col">{tc("source")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {result.steps.map((s) => (
                          <tr key={s.step}>
                            <td className="tabular-nums">{s.step}</td>
                            <td>{s.agentKey}</td>
                            <td>{s.purpose ? promptPurposeText(s.purpose, locale) : "—"}</td>
                            <td className="cell-truncate text-[length:var(--fs-caption)]">
                              {renderMarkers(s.summary, tr)}
                            </td>
                            <td>{s.source === "llm" ? t("srcLlm") : t("srcDeterministic")}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <p className="text-[length:var(--fs-body)] mb-0" style={{ whiteSpace: "pre-line" }}>
                  {renderMarkers(result.answer, tr)}
                </p>
                {result.citations && result.citations.length > 0 && (
                  <div className="mt-3">
                    <h3 className="text-[length:var(--fs-caption)] font-semibold mb-1">{t("citationsTitle")}</h3>
                    <ul className="space-y-1">
                      {result.citations.map((c) => (
                        <li key={`${c.kind}:${c.ref}`} className="text-[length:var(--fs-caption)]">
                          <span className="status-chip status-not-started mr-1">
                            {t(citationKindKey(c.kind) as "citationKindStage")}
                          </span>
                          <Link href={c.href} className="underline">
                            {c.title}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>
            )}
          </section>
        </>
      )}

      {tab === "stages" && (
        <section aria-label={t("stagesTitle")} className="market-section">
          <SectionToolbar title={t("stagesTitle")} icon="" count={stages.length} />
          <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">{t("stagesIntro")}</p>
          <div className="grid gap-3 md:grid-cols-2 mt-2">
            {stages.map((s) => (
              <article key={s.id} className="sizing-grade-card">
                <h3 className="font-semibold">
                  {s.id} {s.name}
                </h3>
                <p className="text-[length:var(--fs-caption)] mb-1">{s.objective}</p>
                {s.agents.length > 0 && (
                  <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-1">
                    {t("stageAgentsLabel")}: {s.agents.join(", ")}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn-primary btn-sm" onClick={() => askStage(s)}>
                    {t("stageAskBtn")}
                  </button>
                  <Link href={`/wiki/${STAGE_WIKI[s.id] ?? ""}`} className="btn-ghost btn-sm">
                    {t("stageOpenBtn")}
                  </Link>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {tab === "knowledge" && (
        <section aria-label={t("knowledgeTitle")} className="market-section">
          <SectionToolbar title={t("knowledgeTitle")} icon="" />
          <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">{t("knowledgeIntro")}</p>
          <div className="grid gap-3 md:grid-cols-2 mt-2">
            {(
              [
                { key: "library", href: "/library", desc: "knowledgeLibraryDesc", query: "WACC" },
                { key: "wiki", href: "/wiki", desc: "knowledgeWikiDesc", query: "S9 due diligence checklist" },
                { key: "glossary", href: "/glossary", desc: "knowledgeGlossaryDesc", query: "glossary WACC" },
                { key: "strategy", href: "/strategy", desc: "knowledgeStrategyDesc", query: "R&BD strategy" },
                { key: "flows", href: "/flows?tab=blueprint", desc: "knowledgeFlowsDesc", query: "S9 activity agent" },
              ] as const
            ).map((card) => (
              <article key={card.key} className="sizing-grade-card">
                <h3 className="font-semibold">
                  {t(`domain${card.key[0].toUpperCase()}${card.key.slice(1)}` as "domainLibrary")}
                </h3>
                <p className="text-[length:var(--fs-caption)] mb-2">{t(card.desc)}</p>
                <div className="flex flex-wrap gap-2">
                  <Link href={card.href} className="btn-primary btn-sm">
                    {t("knowledgeOpen")}
                  </Link>
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    onClick={() => askDomain(card.key as Domain, card.query)}
                  >
                    {t("knowledgeAsk")}
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {tab === "flows" && (
        <section aria-label={t("flowsTitle")} className="market-section">
          <SectionToolbar title={t("flowsTitle")} icon="" />
          <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">{t("flowsIntro")}</p>
          <div className="flex flex-wrap gap-2 my-2">
            <Link href="/flows?tab=blueprint" className="btn-primary btn-sm">
              {t("flowsBlueprintLink")}
            </Link>
            <Link href="/flows?tab=ledger" className="btn-ghost btn-sm">
              {t("flowsLedgerLink")}
            </Link>
          </div>
          {flowsError ? (
            <PageState state="error" errorText={flowsError} onRetry={loadFlows} />
          ) : flows === null ? (
            <PageState state="loading" rows={4} />
          ) : (
            flows.stages.map((stage) => (
              <article key={stage.id} className="sizing-grade-card mt-2">
                <h3 className="font-semibold">
                  {stage.id} {stage.name}
                </h3>
                <ul className="text-[length:var(--fs-caption)] mt-1 space-y-1">
                  {stage.activities.map((activity) => (
                    <li key={`${stage.id}.${activity.id}`}>
                      <code>{activity.id}</code> — {activity.agent}
                      {activity.prompts.length > 0 ? ` · ${activity.prompts.map((p) => p.key).join(", ")}` : ""}
                    </li>
                  ))}
                </ul>
              </article>
            ))
          )}
        </section>
      )}

      {tab === "roster" && (
        <section aria-label={t("rosterTitle")} className="market-section">
          <SectionToolbar title={t("rosterTitle")} icon="" count={roster?.length ?? 0} />
          {roster === null ? (
            <p>{tc("loading")}</p>
          ) : roster.length === 0 ? (
            <p className="text-[color:var(--muted-fg)] italic">{t("rosterLoadFailed")}</p>
          ) : (
            // biome-ignore lint/a11y/noNoninteractiveTabindex: horizontally scrollable region must be keyboard-focusable
            // biome-ignore lint/a11y/useSemanticElements: styled keyboard-scroll container used by every table-scroll region (ADR-0088)
            <div className="table-scroll" role="region" aria-label={tc("dataTableHorizontalScroll")} tabIndex={0}>
              <table className="data-table mt-2 table-fixed-pct tmin-40" aria-label={t("rosterTitle")}>
                <caption className="sr-only">{t("rosterTitle")}</caption>
                <ColGroup widths={AGENT_ROSTER_COL_PCT} />
                <thead>
                  <tr>
                    <th scope="col">{t("thKey")}</th>
                    <th scope="col">{t("thName")}</th>
                    <th scope="col">{t("thRole")}</th>
                    <th scope="col">{t("thDomain")}</th>
                  </tr>
                </thead>
                <tbody>
                  {roster.map((a) => (
                    <tr key={a.key}>
                      <td>
                        <code className="dd-item-id">{a.key}</code>
                      </td>
                      <td className="font-semibold">{a.name}</td>
                      <td className="cell-truncate text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                        {a.role}
                      </td>
                      <td>{a.domain ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {tab === "history" && (
        <section aria-label={t("historyTitle")} className="market-section">
          <SectionToolbar title={t("historyTitle")} icon="" count={history?.length ?? 0} />
          <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">{t("historyIntro")}</p>
          {historyError ? (
            <PageState state="error" errorText={historyError} onRetry={loadHistory} />
          ) : history === null ? (
            <PageState state="loading" rows={4} />
          ) : history.length === 0 ? (
            <p className="text-[color:var(--muted-fg)] italic">{t("historyEmpty")}</p>
          ) : (
            // biome-ignore lint/a11y/noNoninteractiveTabindex: horizontally scrollable region must be keyboard-focusable
            // biome-ignore lint/a11y/useSemanticElements: styled keyboard-scroll container used by every table-scroll region (ADR-0088)
            <div className="table-scroll" role="region" aria-label={tc("dataTableHorizontalScroll")} tabIndex={0}>
              <table className="data-table mt-2" aria-label={t("historyTitle")}>
                <caption className="sr-only">{t("historyTitle")}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t("historyWhen")}</th>
                    <th scope="col">{t("thAgent")}</th>
                    <th scope="col">{t("lblContext")}</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((h) => (
                    <tr key={`${h.createdAt}:${h.action}:${h.agentKey}:${h.ref ?? "global"}`}>
                      <td className="tabular-nums text-[length:var(--fs-caption)]">{h.createdAt}</td>
                      <td>
                        {h.action === "agent_chain_run" ? t("historyActionChain") : t("historyActionQuery")} ·{" "}
                        <code>{h.agentKey}</code>
                      </td>
                      <td>
                        {h.restricted ? (
                          t("historyRestricted")
                        ) : h.kind === "project" && h.ref ? (
                          <Link href={`/projects/${encodeURIComponent(h.ref)}`} className="underline">
                            {h.label ?? h.ref}
                          </Link>
                        ) : h.kind === "opportunity" && h.ref ? (
                          <Link href={`/opportunities/${encodeURIComponent(h.ref)}`} className="underline">
                            {h.label ?? h.ref}
                          </Link>
                        ) : (
                          t("scopeGlobal")
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </main>
  );
}

export default function AgentsPage() {
  return (
    <Suspense fallback={null}>
      <AgentsView />
    </Suspense>
  );
}
