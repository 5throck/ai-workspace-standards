import { useTranslations } from "next-intl";

import type { SizingMatrix } from "../../../lib/market-sizing.ts";
import { AnchorChart } from "./SizingCharts.tsx";
import { renderMarkers } from "../../../lib/markers.ts";

type SourceDecision = NonNullable<SizingMatrix["anchor"]["sourceDecisions"]>[number];

export function SourceDecisionTable({ decisions }: { decisions: SourceDecision[] }) {
  const t = useTranslations("stages.s1.sizingMarketTabs");
  const tc = useTranslations("common");
  const tr = useTranslations();
  return (
    <>
      {/* biome-ignore lint/a11y/useSemanticElements: the div is the styled keyboard-scroll container every table-scroll region uses (ADR-0088) */}
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a horizontally scrollable region must be keyboard-focusable */}
      <div className="table-scroll" role="region" aria-label={t("baseMarketSizingWithSources")} tabIndex={0}>
        <table className="w-full text-left text-[length:var(--fs-body)]">
          <caption className="sr-only">{t("baseMarketSizingWithSources")}</caption>
          <thead>
            <tr>
              <th scope="col" className="p-2">
                {tc("source")}
              </th>
              <th scope="col" className="p-2">
                {t("anchorEvidenceRole")}
              </th>
              <th scope="col" className="p-2">
                {t("anchorEvidenceScopeAndReason")}
              </th>
            </tr>
          </thead>
          <tbody>
            {decisions.map((source) => (
              <tr key={source.key} className="align-top">
                <th scope="row" className="p-2 font-medium">
                  <a href={source.url} target="_blank" rel="noreferrer" className="underline">
                    {source.label}
                  </a>
                  {source.estimate_usd_b !== undefined && (
                    <span className="block text-[length:var(--fs-caption)]">
                      ${source.estimate_usd_b.toFixed(2)}B ({source.estimate_year})
                    </span>
                  )}
                </th>
                <td className="p-2">{t(`anchorSourceDecision.${source.disposition}`)}</td>
                <td className="p-2">
                  <span className="block">{renderMarkers(source.scope, tr)}</span>
                  <span className="block text-[color:var(--muted-fg)]">{renderMarkers(source.reason, tr)}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function SizingSourceDecisions({
  matrix,
  decisions = matrix.anchor.sourceDecisions,
  showChart = true,
}: {
  matrix: SizingMatrix;
  decisions?: SourceDecision[];
  showChart?: boolean;
}) {
  const t = useTranslations("stages.s1.sizingMarketTabs");
  if (!decisions?.length) return null;
  return (
    <>
      <SourceDecisionTable decisions={decisions} />
      {showChart && (
        <>
          <h4 className="mt-4 font-medium">{t("adoptedAnchorChart")}</h4>
          <AnchorChart matrix={matrix} />
        </>
      )}
    </>
  );
}
