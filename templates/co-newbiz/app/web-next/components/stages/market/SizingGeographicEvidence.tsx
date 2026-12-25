import { useFormatter, useTranslations } from "next-intl";

import { formatPct } from "../../../lib/format.ts";
import type { SizingMatrix } from "../../../lib/market-sizing.ts";
import { renderMarkers } from "../../../lib/markers.ts";

type ProcessedModel = NonNullable<SizingMatrix["sourcedRegionalModel"]>;
type GeographicObservation = NonNullable<ProcessedModel["geographic_observations"]>[number];

function modeledRegionTotals(matrix: SizingMatrix, code: string, forecastYear: number) {
  const cells = matrix.baseline2026[code];
  if (!cells) return null;
  const entries = Object.entries(cells);
  const base = entries.reduce((sum, [, value]) => sum + value, 0);
  if (base <= 0) return null;
  const forecast = entries.reduce(
    (sum, [segment, value]) => sum + value * (1 + matrix.cagrBase[code][segment]) ** (forecastYear - 2026),
    0,
  );
  return { base, forecast, cagr: (forecast / base) ** (1 / (forecastYear - 2026)) - 1 };
}

export function GeographicEvidenceTable({
  matrix,
  observations,
  showSource = true,
}: {
  matrix: SizingMatrix;
  observations: GeographicObservation[];
  /** When false, the source link stays in the parent source block instead of repeating on every row. */
  showSource?: boolean;
}) {
  const t = useTranslations("stages.s1.sizingMarketTabs");
  const tc = useTranslations("common");
  const tr = useTranslations();
  const format = useFormatter();
  const usdBillions = (value: number) => `$${format.number(value, { maximumFractionDigits: 6 })}B`;
  const model = matrix.sourcedRegionalModel;
  if (!model || observations.length === 0) return null;
  const modelForecastYear = model.normalization_year ?? 2030;
  const sourceByKey = new Map(model.sources.map((source) => [source.key, source]));
  const conflictGroups = new Map<string, number>();
  for (const { conflict_group: group } of model.geographic_observations ?? []) {
    if (group && !conflictGroups.has(group)) conflictGroups.set(group, conflictGroups.size + 1);
  }
  return (
    <>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a horizontally scrollable region must be keyboard-focusable */}
      {/* biome-ignore lint/a11y/useSemanticElements: the div is the styled keyboard-scroll container every table-scroll region uses (ADR-0088) */}
      <div className="table-scroll" role="region" aria-label={tc("dataTableHorizontalScroll")} tabIndex={0}>
        <table className="w-full text-left text-[length:var(--fs-body)]">
          <caption className="sr-only">{t("geographicSourceEvidence")}</caption>
          <thead>
            <tr>
              <th scope="col" className="p-2">
                {t("geographicSourceScope")}
              </th>
              <th scope="col" className="p-2">
                {t("geographicSourceValues")}
              </th>
              <th scope="col" className="p-2">
                {t("geographicModelValues", { year: modelForecastYear })}
              </th>
            </tr>
          </thead>
          <tbody>
            {observations.map((observation) => {
              const source = sourceByKey.get(observation.source_key);
              const forecastYear = observation.forecast_year;
              const forecastSize = observation.forecast_usd_b;
              const impliedCagr =
                forecastYear && forecastSize
                  ? (forecastSize / observation.base_usd_b) ** (1 / (forecastYear - observation.base_year)) - 1
                  : undefined;
              const modeled = observation.model_region_code
                ? modeledRegionTotals(matrix, observation.model_region_code, modelForecastYear)
                : null;
              return (
                <tr key={observation.id} className="align-top">
                  <th scope="row" className="p-2 font-medium">
                    {observation.geography}
                    <span className="block">{observation.market_scope}</span>
                    {observation.conflict_group && (
                      <span className="status-chip status-amber">
                        {t("geographicConflictGroup", { group: conflictGroups.get(observation.conflict_group) ?? 0 })}
                      </span>
                    )}
                    {showSource && source && (
                      <a href={source.url} target="_blank" rel="noreferrer" className="underline">
                        {source.label}
                      </a>
                    )}
                  </th>
                  <td className="p-2">
                    <strong>
                      {t(observation.basis === "reported" ? "geographicReported" : "geographicCalculated")}
                    </strong>
                    <span className="block">
                      {observation.base_year} · {usdBillions(observation.base_usd_b)}
                    </span>
                    {observation.reported_base_share_pct !== undefined && (
                      <span className="block">
                        {t("geographicReportedShare", {
                          share: formatPct(observation.reported_base_share_pct, { unit: "percent" }),
                        })}
                      </span>
                    )}
                    {forecastYear && forecastSize && (
                      <span className="block">
                        {forecastYear} · {usdBillions(forecastSize)}
                      </span>
                    )}
                    {observation.reported_cagr !== undefined && (
                      <span className="block">
                        {observation.cagr_period_start !== undefined && observation.cagr_period_end !== undefined
                          ? t("geographicReportedCagrPeriod", {
                              rate: formatPct(observation.reported_cagr, { unit: "ratio" }),
                              from: observation.cagr_period_start,
                              to: observation.cagr_period_end,
                            })
                          : t("geographicReportedCagr", {
                              rate: formatPct(observation.reported_cagr, { unit: "ratio" }),
                            })}
                      </span>
                    )}
                    {impliedCagr !== undefined && forecastYear !== undefined && (
                      <span className="block">
                        {t("geographicImpliedCagr", {
                          from: observation.base_year,
                          to: forecastYear,
                          rate: formatPct(impliedCagr, { unit: "ratio" }),
                        })}
                      </span>
                    )}
                    {observation.note && <span className="block">{renderMarkers(observation.note, tr)}</span>}
                  </td>
                  <td className="p-2">
                    {modeled ? (
                      <>
                        <span className="block">2026 · {usdBillions(modeled.base)}</span>
                        <span className="block">
                          {modelForecastYear} · {usdBillions(modeled.forecast)}
                        </span>
                        <span className="block">
                          {t("geographicModeledCagr", {
                            year: modelForecastYear,
                            rate: formatPct(modeled.cagr, { unit: "ratio" }),
                          })}
                        </span>
                      </>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
