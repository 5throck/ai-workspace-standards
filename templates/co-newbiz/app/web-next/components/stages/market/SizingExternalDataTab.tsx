import { useTranslations } from "next-intl";
import { useState } from "react";

import type { SizingMatrix } from "../../../lib/market-sizing.ts";
import type { SizingReportState } from "./useSizingReport.ts";
import { GeographicEvidenceTable } from "./SizingGeographicEvidence.tsx";
import { renderMarkers } from "../../../lib/markers.ts";

type SourceFilter = "all" | "adopted" | "comparison" | "excluded";
type ObservationFilter = "all" | "conflict" | "reported" | "calculated";
type SourceDecision = NonNullable<NonNullable<SizingMatrix["anchor"]["sourceDecisions"]>>[number];
type ModelSource = NonNullable<SizingMatrix["sourcedRegionalModel"]>["sources"][number];
type GeographicObservation = NonNullable<
  NonNullable<SizingMatrix["sourcedRegionalModel"]>["geographic_observations"]
>[number];
type SourceDisposition = NonNullable<SourceDecision["disposition"]>;

interface ExternalSourceEntry {
  key: string;
  label: string;
  url?: string;
  disposition?: SourceDisposition;
  scope?: string;
  reason?: string;
  estimate_usd_b?: number;
  estimate_year?: number;
  observations: GeographicObservation[];
}

const SOURCE_ROLE_CHIP: Record<SourceDisposition, string> = {
  adopted: "status-green",
  comparison: "status-in-progress",
  excluded: "status-not-started",
};

/** Merge the reviewed source ledger and the regional-model sources by key, then
 *  attach each geographic observation to its source. A source is listed once
 *  even when it appears in both the decision ledger and the regional model. */
function buildSourceEntries(matrix: SizingMatrix): ExternalSourceEntry[] {
  const entries = new Map<string, ExternalSourceEntry>();
  const addSource = (source: SourceDecision | ModelSource) => {
    if (entries.has(source.key)) return;
    entries.set(source.key, {
      key: source.key,
      label: source.label,
      url: source.url,
      disposition: source.disposition,
      scope: source.scope,
      reason: source.reason,
      estimate_usd_b: source.estimate_usd_b,
      estimate_year: source.estimate_year,
      observations: [],
    });
  };
  for (const decision of matrix.anchor.sourceDecisions ?? []) addSource(decision);
  for (const source of matrix.sourcedRegionalModel?.sources ?? []) addSource(source);
  for (const observation of matrix.sourcedRegionalModel?.geographic_observations ?? []) {
    let entry = entries.get(observation.source_key);
    if (!entry) {
      entry = { key: observation.source_key, label: observation.source_key, observations: [] };
      entries.set(observation.source_key, entry);
    }
    entry.observations.push(observation);
  }
  return [...entries.values()];
}

export function SizingExternalDataTab({ ctx }: { ctx: SizingReportState }) {
  const t = useTranslations("stages.s1.sizingMarketTabs");
  const tr = useTranslations();
  const { tab, matrix } = ctx;
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");
  const [observationFilter, setObservationFilter] = useState<ObservationFilter>("all");
  if (tab !== "external") return null;
  const entries = buildSourceEntries(matrix);
  if (entries.length === 0) {
    return (
      <section aria-label={t("externalDataTitle")} className="market-section sizing-step">
        <h3 className="sizing-step-title text-[length:var(--fs-body)]">{t("externalDataTitle")}</h3>
        <p className="text-[color:var(--muted-fg)] italic text-[length:var(--fs-body)]">{t("externalDataEmpty")}</p>
      </section>
    );
  }
  const matchesObservation = (observation: GeographicObservation) => {
    if (observationFilter === "all") return true;
    if (observationFilter === "conflict") return Boolean(observation.conflict_group);
    return observation.basis === observationFilter;
  };
  const visibleEntries = entries
    .filter((entry) => sourceFilter === "all" || entry.disposition === sourceFilter)
    .map((entry) => ({ ...entry, visibleObservations: entry.observations.filter(matchesObservation) }))
    .filter((entry) => observationFilter === "all" || entry.visibleObservations.length > 0);
  const visibleObservationCount = visibleEntries.reduce((sum, entry) => sum + entry.visibleObservations.length, 0);
  const sourceFilters: SourceFilter[] = ["all", "adopted", "comparison", "excluded"];
  const observationFilters: ObservationFilter[] = ["all", "conflict", "reported", "calculated"];
  return (
    <section aria-label={t("externalDataTitle")} className="market-section sizing-step">
      <h3 className="sizing-step-title text-[length:var(--fs-body)]">{t("externalDataTitle")}</h3>
      <p className="mb-3 text-[color:var(--muted-fg)] text-[length:var(--fs-body)]">{t("externalDataIntro")}</p>
      <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex flex-wrap gap-1">
          {sourceFilters.map((filter) => (
            <button
              key={filter}
              type="button"
              className={`btn-ghost btn-sm ${sourceFilter === filter ? "font-semibold underline" : ""}`}
              aria-pressed={sourceFilter === filter}
              onClick={() => setSourceFilter(filter)}
            >
              {t(`externalDataFilter.${filter}`)}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1">
          {observationFilters.map((filter) => (
            <button
              key={filter}
              type="button"
              className={`btn-ghost btn-sm ${observationFilter === filter ? "font-semibold underline" : ""}`}
              aria-pressed={observationFilter === filter}
              onClick={() => setObservationFilter(filter)}
            >
              {t(`geographicFilter.${filter}`)}
            </button>
          ))}
        </div>
      </div>
      <p
        className="mb-2 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]"
        data-testid="external-data-counts"
      >
        {t("externalDataCounts", {
          sources: visibleEntries.length,
          totalSources: entries.length,
          observations: visibleObservationCount,
        })}
      </p>
      {visibleEntries.length === 0 ? (
        <p className="text-[color:var(--muted-fg)] italic text-[length:var(--fs-body)]">{t("externalDataNoMatch")}</p>
      ) : (
        <ul className="mt-2 flex list-none flex-col gap-2 p-0">
          {visibleEntries.map((entry) => (
            <li key={entry.key} className="rounded-lg border border-[color:var(--border)] p-3">
              <div className="flex flex-wrap items-center gap-2">
                {entry.url ? (
                  <a href={entry.url} target="_blank" rel="noreferrer" className="font-semibold underline">
                    {entry.label}
                  </a>
                ) : (
                  <span className="font-semibold">{entry.label}</span>
                )}
                {entry.disposition && (
                  <span className={`status-chip ${SOURCE_ROLE_CHIP[entry.disposition]}`}>
                    {t(`anchorSourceDecision.${entry.disposition}`)}
                  </span>
                )}
                {entry.estimate_usd_b !== undefined && (
                  <span className="status-chip status-not-started">
                    ${entry.estimate_usd_b.toFixed(2)}B
                    {entry.estimate_year !== undefined && ` (${entry.estimate_year})`}
                  </span>
                )}
                <span className="ml-auto text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                  {t("externalDataObservationCount", { count: entry.visibleObservations.length })}
                </span>
              </div>
              {(entry.scope || entry.reason) && (
                <p className="mt-1 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                  {entry.scope && (
                    <span className="block">
                      <strong className="font-semibold">{t("externalDataSourceScope")}</strong>{" "}
                      {renderMarkers(entry.scope, tr)}
                    </span>
                  )}
                  {entry.reason && (
                    <span className="block">
                      <strong className="font-semibold">{t("externalDataSourceReason")}</strong>{" "}
                      {renderMarkers(entry.reason, tr)}
                    </span>
                  )}
                </p>
              )}
              <div className="mt-2">
                {entry.visibleObservations.length > 0 ? (
                  <GeographicEvidenceTable
                    matrix={matrix}
                    observations={entry.visibleObservations}
                    showSource={false}
                  />
                ) : (
                  <p className="text-[color:var(--muted-fg)] italic text-[length:var(--fs-caption)]">
                    {t("externalDataNoObservations")}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
