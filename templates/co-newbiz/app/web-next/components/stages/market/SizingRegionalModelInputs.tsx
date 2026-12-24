import { useTranslations } from "next-intl";

import { formatPct } from "../../../lib/format.ts";
import { segmentsOf, type SizingMatrix } from "../../../lib/market-sizing.ts";
import { renderMarkers } from "../../../lib/markers.ts";

export function SizingRegionalModelInputs({ matrix }: { matrix: SizingMatrix }) {
  const t = useTranslations("stages.s1.sizingMarketTabs");
  const tr = useTranslations();
  const regionalModel = matrix.sourcedRegionalModel;
  if (!regionalModel) return null;
  const segments = segmentsOf(matrix);
  const reconciliation = matrix.sourcedRegionalReconciliation;
  const hasMixPriors = regionalModel.regions.some((region) => region.mix_priors?.length);
  return (
    <details data-testid="sourced-regional-model" className="mt-2">
      <summary>{t("regionalModelInputs")}</summary>
      <p>{t(hasMixPriors ? "regionalMixPriorNormalization" : "regionalModelNormalization")}</p>
      {regionalModel.segment_forecast_basis && (
        <p className="mt-1">{renderMarkers(regionalModel.segment_forecast_basis.rationale, tr)}</p>
      )}
      <ul className="sizing-note-list">
        {regionalModel.regions.map((region) => (
          <li key={region.code}>
            <strong>{region.label}</strong> (
            {t(region.allocation === "fixed" ? "regionalModelFixed" : "regionalModelRelative")})
            <span className="block">{renderMarkers(region.rationale, tr)}</span>
            {[region.base_terms, region.forecast_terms].map((terms) =>
              terms?.length ? (
                <span className="block" key={`${terms[0].year}-${terms[0].source_key}-${terms[0].operation}`}>
                  {terms[0].year} ·{" "}
                  {terms
                    .map((term) => {
                      const source = regionalModel.sources.find((item) => item.key === term.source_key);
                      return `${term.operation === "add" ? "+" : "−"} $${term.usd_b}B (${source?.label ?? term.source_key})`;
                    })
                    .join(" ")}
                </span>
              ) : null,
            )}
            {hasMixPriors &&
              (region.mix_priors?.length ? (
                <ul className="ml-4">
                  {region.mix_priors.map((prior) => {
                    const source = regionalModel.sources.find((item) => item.key === prior.source_key);
                    const segment = segments.find((item) => item.code === prior.segment_code);
                    const balanced = matrix.regions.find((item) => item.code === region.code)?.mix[prior.segment_code];
                    return (
                      <li key={prior.segment_code}>
                        {segment?.label ?? prior.segment_code} ·{" "}
                        {t(prior.basis === "derived" ? "regionalMixDerivedPrior" : "regionalMixReportedPrior", {
                          share: formatPct(prior.share_pct, { unit: "percent" }),
                          source: source?.label ?? prior.source_key,
                        })}
                        {balanced !== undefined && (
                          <> · {t("regionalMixBalancedShare", { share: formatPct(balanced, { unit: "percent" }) })}</>
                        )}
                        <span className="block text-[color:var(--muted-fg)]">{renderMarkers(prior.rationale, tr)}</span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <span className="block">{t("regionalMixFallback")}</span>
              ))}
            {region.forecast_mix_priors?.length ? (
              <ul className="ml-4">
                {region.forecast_mix_priors.map((prior) => {
                  const source = regionalModel.sources.find((item) => item.key === prior.source_key);
                  const segment = segments.find((item) => item.code === prior.segment_code);
                  return (
                    <li key={prior.segment_code}>
                      {segment?.label ?? prior.segment_code} · {prior.year} ·
                      {formatPct(prior.share_pct, { unit: "percent" })} ({source?.label ?? prior.source_key})
                      <span className="block text-[color:var(--muted-fg)]">{renderMarkers(prior.rationale, tr)}</span>
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </li>
        ))}
      </ul>
      {reconciliation && (
        <div className="mt-3 border-t border-[color:var(--border)] pt-2" data-testid="sourced-regional-reconciliation">
          <h4 className="font-medium">{t("reconciliationTitle")}</h4>
          <p className="my-1 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
            {t("reconciliationSummary", {
              year: reconciliation.normalization_year,
              worldBase: reconciliation.world.base_usd_b.toFixed(2),
              worldForecast: reconciliation.world.forecast_usd_b.toFixed(2),
              regionBase: reconciliation.regions.base_sum_usd_b.toFixed(2),
              regionForecast: reconciliation.regions.forecast_sum_usd_b.toFixed(2),
              segmentBase: reconciliation.segments.base_sum_usd_b.toFixed(2),
              segmentForecast: reconciliation.segments.forecast_sum_usd_b.toFixed(2),
            })}
          </p>
          <ul className="sizing-note-list text-[length:var(--fs-caption)]">
            {reconciliation.regions.entries.map((entry) => (
              <li key={entry.code}>
                <strong>{entry.label}</strong> · {formatPct(entry.growth_cagr, { unit: "ratio" })} ·{" "}
                {t(`provenanceKind.${entry.base_provenance.kind}`)} /{" "}
                {t(`provenanceKind.${entry.growth_provenance.kind}`)}
              </li>
            ))}
          </ul>
          <p className="mt-1 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
            {t("reconciliationSegments")}
          </p>
          <ul className="sizing-note-list text-[length:var(--fs-caption)]">
            {reconciliation.segments.entries.map((entry) => (
              <li key={entry.code}>
                <strong>{entry.label}</strong> · {formatPct(entry.share_pct, { unit: "percent" })} ·{" "}
                {formatPct(entry.forecast_cagr, { unit: "ratio" })} ·{" "}
                {t(`provenanceKind.${entry.forecast_provenance.kind}`)}
              </li>
            ))}
          </ul>
          {reconciliation.cells.some((cell) => cell.fixed) && (
            <ul className="sizing-note-list text-[length:var(--fs-caption)]">
              {reconciliation.cells
                .filter((cell) => cell.fixed)
                .map((cell) => (
                  <li key={`${cell.region_code}|${cell.segment_code}`}>
                    {cell.region_code} / {cell.segment_code} · {formatPct(cell.cagr, { unit: "ratio" })} ·{" "}
                    {t(`provenanceKind.${cell.provenance.kind}`)}
                  </li>
                ))}
            </ul>
          )}
          {reconciliation.adjustments.length > 0 && (
            <>
              <p className="mt-1 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                {t("reconciliationAdjustments")}
              </p>
              <ul className="sizing-note-list text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                {reconciliation.adjustments.map((adjustment) => (
                  <li key={`${adjustment.kind}-${adjustment.detail}`}>{renderMarkers(adjustment.detail, tr)}</li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </details>
  );
}
