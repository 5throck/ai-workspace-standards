"use client";

// Shared S1 search diagnostics display (design 2026-12-15-s1-search-source-acquisition
// D-9 / D-12 / D-18). Consumed by DataSourceRequiredNotice (analysis detail
// search_diagnostics) and the /flows Ledger search-run rows (scrubbed summary).
// Structural/read-only: no fetching, no state, no new color tokens.
import { useTranslations } from "next-intl";
import type {
  SearchDiagnosticsCandidate,
  SearchDiagnosticsLocale,
  SearchDiagnosticsRound,
  SearchDiagnosticsTotals,
} from "../../../lib/s1-search-diagnostics.ts";

/** Structural subset both the analysis view and the flows searchRuns summary satisfy. */
export interface SearchDiagnosticsData {
  failed_at?: string;
  geography?: string;
  locale?: SearchDiagnosticsLocale;
  search_run_id?: string;
  rounds?: SearchDiagnosticsRound[];
  candidates?: SearchDiagnosticsCandidate[];
  totals?: Partial<SearchDiagnosticsTotals>;
  failure_causes?: string[];
}

const PROVIDER_STATUS_KEY: Record<string, string> = {
  ok: "providerStatus.ok",
  empty: "providerStatus.empty",
  quota_exceeded: "providerStatus.quotaExceeded",
  blocked: "providerStatus.blocked",
  http_error: "providerStatus.httpError",
  no_key: "providerStatus.noKey",
  disabled: "providerStatus.disabled",
  unavailable: "providerStatus.unavailable",
};

const REASON_KEY: Record<string, string> = {
  robots_disallowed: "reason.robotsDisallowed",
  inaccessible: "reason.inaccessible",
  quote_not_found: "reason.quoteNotFound",
  quote_mismatch: "reason.quoteMismatch",
  scope_mismatch: "reason.scopeMismatch",
  period_out_of_window: "reason.periodOutOfWindow",
  fx_rate_missing: "reason.fxRateMissing",
  fx_date_missing: "reason.fxDateMissing",
  duplicate_republished: "reason.duplicateRepublished",
  pdf_text_empty: "reason.pdfTextEmpty",
  pdf_extractor_unavailable: "reason.pdfExtractorUnavailable",
  unresolved: "reason.unresolved",
  budget_exhausted: "reason.budgetExhausted",
  candidate_cap: "reason.candidateCap",
  extraction_unavailable: "reason.extractionUnavailable",
  excerpt_index_invalid: "reason.excerptIndexInvalid",
  url_mismatch: "reason.urlMismatch",
  value_out_of_bounds: "reason.valueOutOfBounds",
};

const CATEGORY_KEY: Record<string, string> = {
  research_institute: "categories.researchInstitute",
  broker_research: "categories.brokerResearch",
  government_official: "categories.governmentOfficial",
  financial_disclosure: "categories.financialDisclosure",
  industry_association: "categories.industryAssociation",
  market_research: "categories.marketResearch",
  trade_press: "categories.tradePress",
  generic_web: "categories.genericWeb",
};

const ORIGIN_KEY: Record<string, string> = {
  template: "origin.template",
  llm_expansion: "origin.llmExpansion",
  domain_target: "origin.domainTarget",
  registry_fallback: "origin.registryFallback",
  extra_query: "origin.extraQuery",
  citation: "origin.citation",
};

export function reasonLabelKey(code: string): string | null {
  return REASON_KEY[code] ?? null;
}

export function categoryLabelKey(code: string): string | null {
  return CATEGORY_KEY[code] ?? null;
}

export function providerStatusLabelKey(status: string): string | null {
  return PROVIDER_STATUS_KEY[status] ?? null;
}

export function originLabelKey(origin: string): string | null {
  return ORIGIN_KEY[origin] ?? null;
}

function safeHttpUrl(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

function LineageBlock({ candidate }: { candidate: SearchDiagnosticsCandidate }) {
  const t = useTranslations("stages.s1.dataSourceRequired");
  const lineage = candidate.lineage;
  if (!lineage) return null;
  const citedFrom =
    (typeof lineage.citedFromLabel === "string" && lineage.citedFromLabel) ||
    (typeof lineage.citedFromUrl === "string" && lineage.citedFromUrl) ||
    (typeof lineage.referenceRaw === "string" && lineage.referenceRaw) ||
    "—";
  const verified =
    lineage.verification === "verified" ||
    lineage.verification === "original_verified" ||
    lineage.resolution === "verified";
  const citedUrl = safeHttpUrl(typeof lineage.citedFromUrl === "string" ? lineage.citedFromUrl : undefined);
  return (
    <div
      className="mt-1 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]"
      data-testid="diagnostics-lineage"
      style={{ overflowWrap: "anywhere" }}
    >
      <span className="font-semibold">{t("lineageLabel")}: </span>
      <span>{t("lineageCitedFrom")} </span>
      {citedUrl ? (
        <a href={citedUrl} target="_blank" rel="noopener noreferrer" className="text-[color:var(--accent)] underline">
          {citedFrom}
        </a>
      ) : (
        <span>{citedFrom}</span>
      )}
      <span aria-hidden="true"> → </span>
      <span className={verified ? "text-[color:var(--green-fg)]" : "text-[color:var(--amber-fg)]"}>
        {verified ? t("lineageOriginalVerified") : t("lineageUnresolved")}
      </span>
    </div>
  );
}

export function SearchDiagnosticsPanel({
  diagnostics,
  onExtractUrl,
  extractingUrl = null,
  assistBusy = false,
}: {
  diagnostics: SearchDiagnosticsData | null | undefined;
  /** Write-only assist hook: shows "extract from this source" on candidate URLs. */
  onExtractUrl?: (url: string) => void;
  extractingUrl?: string | null;
  assistBusy?: boolean;
}) {
  const t = useTranslations("stages.s1.dataSourceRequired");
  const ta = useTranslations("stages.s1.searchAssist");
  const tr = useTranslations();

  if (!diagnostics) {
    return (
      <p
        className="m-0 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]"
        data-testid="search-diagnostics-empty"
      >
        {t("diagnosticsEmpty")}
      </p>
    );
  }

  const labelFor = (mapKey: string | null, fallback: string): string =>
    mapKey ? tr(`stages.s1.searchAssist.${mapKey}`) : fallback;

  const rounds = diagnostics.rounds ?? [];
  const candidates = diagnostics.candidates ?? [];
  const totals = diagnostics.totals ?? {};
  const failureCauses = diagnostics.failure_causes ?? [];

  return (
    <div
      className="flex flex-col gap-2 text-[length:var(--fs-caption)]"
      data-testid="search-diagnostics-panel"
      style={{ overflowWrap: "anywhere" }}
    >
      {failureCauses.length > 0 && (
        <div>
          <h4 className="m-0 mb-1 text-[length:var(--fs-caption)] font-semibold">{ta("failureCausesLabel")}</h4>
          <ul className="sizing-note-list m-0" aria-label={ta("failureCausesLabel")}>
            {failureCauses.map((cause, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: server-provided string list without ids; static per render
              <li key={`${cause}-${i}`}>{cause}</li>
            ))}
          </ul>
        </div>
      )}

      {diagnostics.locale && (
        <p className="m-0 text-[color:var(--muted-fg)]">
          {ta("localeLabel", {
            gl: diagnostics.locale.gl || "—",
            hl: diagnostics.locale.hl || "—",
            fallback: diagnostics.locale.locale_fallback ? ` · ${ta("localeFallback")}` : "",
          })}
        </p>
      )}

      <div>
        <h4 className="m-0 mb-1 text-[length:var(--fs-caption)] font-semibold">{t("diagnosticsRounds")}</h4>
        {rounds.length === 0 ? (
          <p className="m-0 text-[color:var(--muted-fg)]">{ta("roundsEmpty")}</p>
        ) : (
          <ol className="m-0 pl-4 flex flex-col gap-2">
            {rounds.map((round) => (
              <li key={round.round}>
                <p className="m-0 mb-0.5 font-semibold">
                  {ta("roundLabel", { round: round.round })} · {ta("groundedCount", { count: round.groundedCount })}
                </p>
                {round.queries.length > 0 && (
                  <>
                    <span className="block text-[color:var(--muted-fg)]">{t("diagnosticsQueries")}</span>
                    <ul className="sizing-note-list m-0" aria-label={t("diagnosticsQueries")}>
                      {round.queries.map((q, qi) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: query strings may repeat across providers; static per render
                        <li key={`${round.round}-${qi}`}>
                          <span>{q.query}</span>
                          <span className="text-[color:var(--muted-fg)]">
                            {" "}
                            · {labelFor(originLabelKey(q.origin), q.origin || "—")} ·{" "}
                            {ta("resultCount", { count: q.resultCount })}
                          </span>
                          {q.providers.length > 0 && (
                            <ul className="m-0 mt-0.5 pl-3" aria-label={t("diagnosticsProviders")}>
                              {q.providers.map((p, pi) => (
                                // biome-ignore lint/suspicious/noArrayIndexKey: provider entries are positional and have no id
                                <li key={`${p.name}-${pi}`}>
                                  <span>{p.name}: </span>
                                  <span>
                                    {labelFor(providerStatusLabelKey(p.status), p.status || "—")}
                                    {typeof p.http === "number" ? ` (HTTP ${p.http})` : ""}
                                    {p.circuitOpen ? ` · ${ta("circuitOpen")}` : ""}
                                    {typeof p.resultCount === "number"
                                      ? ` · ${ta("resultCount", { count: p.resultCount })}`
                                      : ""}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {round.skipped.length > 0 && (
                  <>
                    <span className="block mt-1 text-[color:var(--muted-fg)]">{t("diagnosticsSkipped")}</span>
                    <ul className="sizing-note-list m-0" aria-label={t("diagnosticsSkipped")}>
                      {round.skipped.map((s, si) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: skipped entries are positional and may share a URL/reason
                        <li key={`${round.round}-skip-${si}`}>
                          <span>{labelFor(reasonLabelKey(s.reason), s.reason || "—")}</span>
                          {s.url ? <span> · {s.url}</span> : null}
                          {s.detail ? <span className="text-[color:var(--muted-fg)]"> · {s.detail}</span> : null}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </li>
            ))}
          </ol>
        )}
      </div>

      <div>
        <h4 className="m-0 mb-1 text-[length:var(--fs-caption)] font-semibold">{t("candidateUrls")}</h4>
        {candidates.length === 0 ? (
          <p className="m-0 text-[color:var(--muted-fg)]">{ta("candidatesEmpty")}</p>
        ) : (
          <ul className="sizing-note-list m-0" aria-label={t("candidateUrls")}>
            {candidates.map((c, ci) => {
              const url = safeHttpUrl(c.url);
              const label = c.title || c.url || "—";
              return (
                // biome-ignore lint/suspicious/noArrayIndexKey: candidate entries are positional and URLs may repeat
                <li key={`${c.url}-${ci}`} className="mb-1">
                  <div className="flex flex-wrap items-baseline gap-1">
                    {url ? (
                      <a
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[color:var(--accent)] underline"
                        aria-label={`${label} (${ta("opensNewWindow")})`}
                      >
                        {label}
                      </a>
                    ) : (
                      <span>{label}</span>
                    )}
                    <span className="status-chip status-not-started">{c.status || "—"}</span>
                    {c.reason && (
                      <span className="status-chip status-amber">{labelFor(reasonLabelKey(c.reason), c.reason)}</span>
                    )}
                  </div>
                  {c.url && (
                    <div className="text-[color:var(--muted-fg)]" style={{ overflowWrap: "anywhere" }}>
                      {c.url}
                    </div>
                  )}
                  {(c.publisher || c.category || typeof c.credibilityTier === "number") && (
                    <div className="text-[color:var(--muted-fg)]">
                      {[
                        c.publisher,
                        c.category ? labelFor(categoryLabelKey(c.category), c.category) : null,
                        typeof c.credibilityTier === "number"
                          ? ta("credibilityTier", { tier: c.credibilityTier })
                          : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  )}
                  {c.quote && (
                    <p className="m-0 mt-0.5">
                      <span className="text-[color:var(--muted-fg)]">{ta("quoteLabel")}: </span>
                      <q>{c.quote}</q>
                    </p>
                  )}
                  <LineageBlock candidate={c} />
                  {onExtractUrl && url && (
                    <button
                      type="button"
                      className="btn-ghost btn-sm mt-1"
                      disabled={assistBusy}
                      aria-label={`${ta("extractUrl")}: ${label}`}
                      onClick={() => onExtractUrl(url)}
                    >
                      {extractingUrl === url ? ta("extracting") : ta("extractUrl")}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div>
        <h4 className="m-0 mb-1 text-[length:var(--fs-caption)] font-semibold">{ta("totals.label")}</h4>
        <ul className="sizing-note-list m-0" aria-label={ta("totals.label")}>
          <li>
            {ta("totals.queries")}: {totals.queries ?? 0}
          </li>
          <li>
            {ta("totals.candidates")}: {totals.candidates ?? 0}
          </li>
          <li>
            {ta("totals.fetches")}: {totals.fetches ?? 0}
          </li>
          <li>
            {ta("totals.groundedItems")}: {totals.groundedItems ?? 0}
          </li>
          <li>
            {ta("totals.llmExpansionCalls")}: {totals.llmExpansionCalls ?? 0}
          </li>
          <li>
            {ta("totals.durationMs")}: {totals.durationMs ?? 0}
          </li>
        </ul>
      </div>
    </div>
  );
}
