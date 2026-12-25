"use client";

// 지리 그룹 렌더 — design 2026-12-14-s1-geographic-splits.
//
// 4-B(수요 파이프라인)·5-B(규제 환경)은 같은 방식으로 나뉜다: 국내 → 해외(항목이
// 있는 권역만, 카탈로그 순서) → 미분류(마지막, 비어 있지 않을 때만). 표의 열은
// 그룹 안에서 오늘과 같다 — 이 파일은 제목과 경계를 놓고, 각 섹션의 표를 그린다.
//
// 제목은 장식이 아니라 목차다: 문서 개요는 h2(단계) → h3(섹션) → h4(국내/해외/
// 미분류) → h5(권역)이고, 각 그룹은 aria-label을 가진 region landmark이라 스크린
// 리더가 "국내", "해외", "북미"를 따라 이동할 수 있다. 표마다 aria-label도 그룹별로
// 다르다 — 같은 이름의 표가 여럿이면 어느 표인지 알 수 없다.
//
// 지리 표식이 하나도 없는 목록(규칙 이전에 저장된 버전)은 그룹을 **만들지
// 않는다**: 한 줄로 그 사실을 말하고 오늘과 같은 평면 표를 그대로 보인다.
//
// 열 폭은 섹션 안의 모든 그룹 표가 공유한다(design 2026-12-15-s1-geography-table-
// column-alignment): 표마다 table-layout:auto로 제 내용에 맞추면 권역마다 같은 열이
// 다른 x에 놓여 행이 가로로 맞지 않는다. 그래서 아래 두 표는 같은 ColGroup 프리셋 +
// table-fixed-pct를 쓰고, 긴 문장은 잘리지 않고 줄바꿈한다. 열·셀의 내용은 그대로다.

import { useTranslations } from "next-intl";
import { proseT } from "../../../lib/localization/prose.ts";
import { renderProseMarkers } from "../../../lib/localization/prose-ui.ts";
import type { ReactNode } from "react";
import type { DemandPipelineEntry, RegulatoryComparisonEntry } from "../../../lib/market-sizing.ts";
import type { MarketGeography } from "../../../lib/market-pinning.ts";
import type { PriorRegionCode } from "../../../lib/region-prior.ts";
import {
  normalizeSectionGeography,
  type SizingGeographyEntry,
  type SizingSectionKind,
} from "../../../lib/s1-section-geography-display.ts";
import { groupByGeography, REGION_LABEL_KEYS } from "../../../lib/sizing-geography.ts";
import { ColGroup } from "../../ui.tsx";
import { DEMAND_PIPELINE_COL_PCT, REGULATORY_COMPARISON_COL_PCT } from "./constants.ts";

export function GeographyTables<T extends SizingGeographyEntry>({
  entries,
  renderTable,
  flatTableAriaLabel,
  section,
  marketGeography,
}: {
  entries: readonly T[];
  /** 그룹(또는 레거시 평면 표)의 행을 그린다. `ariaLabel`은 그룹마다 다르다. */
  renderTable: (rows: readonly T[], ariaLabel: string) => ReactNode;
  /** 레거시(지리 표식 없음) 평면 표의 aria-label. */
  flatTableAriaLabel: string;
  /** 전역 정규화(한국 전용 필터·레거시 권역 추론)를 적용할 섹션. */
  section: SizingSectionKind;
  /** 분석의 시장 지리. 전역일 때만 읽기 시점 표시 정규화를 적용한다. */
  marketGeography?: MarketGeography | null;
}) {
  const t = useTranslations("stages.s1.sizingAnalysisTabs");
  // 표시 정규화는 복사본에만 적용한다 — 저장된 페이로드/입력 배열은 변이하지 않는다.
  const normalized = normalizeSectionGeography(entries, { section, marketGeography });
  const displayEntries = normalized.entries;
  const groups = groupByGeography(displayEntries);
  const isGlobal = normalized.marketGeography === "global";
  const showGroups = groups.hasGeography || normalized.forceGrouped;
  if (!showGroups) {
    return (
      <>
        <p className="mb-2 text-[color:var(--muted-fg)] italic text-[length:var(--fs-caption)]">
          {t("geographyUnknownForThisVersion")}
        </p>
        {renderTable(displayEntries, flatTableAriaLabel)}
      </>
    );
  }
  const regionLabel = (code: PriorRegionCode) => t(REGION_LABEL_KEYS[code]);
  const heading = (group: string, count: number) => t("geographyGroupHeading", { group, count });
  const groupAria = (group: string, count: number) => t("geographyGroupAria", { group, count });
  const tableAria = (group: string) => t("geographyTableAria", { group });
  const domesticLabel = t("geographyDomestic");
  const overseasLabel = t("geographyOverseas");
  const unclassifiedLabel = t("geographyUnclassified");
  return (
    <div data-testid="geography-groups">
      {!isGlobal && groups.domestic.length > 0 && (
        <section
          aria-label={groupAria(domesticLabel, groups.domestic.length)}
          className="mt-3"
          data-testid="geography-domestic"
        >
          <h4 className="text-[length:var(--fs-body)] font-semibold mb-2">
            {heading(domesticLabel, groups.domestic.length)}
          </h4>
          {renderTable(groups.domestic, tableAria(domesticLabel))}
        </section>
      )}
      {groups.overseas.length > 0 && (
        <section
          aria-label={groupAria(overseasLabel, groups.overseasCount)}
          className="mt-4"
          data-testid="geography-overseas"
        >
          <h4 className="text-[length:var(--fs-body)] font-semibold mb-2">
            {heading(overseasLabel, groups.overseasCount)}
          </h4>
          {groups.overseas.map((g) => (
            <div key={g.region} className="mt-3" data-testid={`geography-region-${g.region}`}>
              <h5 className="text-[length:var(--fs-body)] mb-2 text-[color:var(--muted-fg)]">
                {heading(regionLabel(g.region), g.entries.length)}
              </h5>
              {renderTable(g.entries, tableAria(regionLabel(g.region)))}
            </div>
          ))}
        </section>
      )}
      {groups.unclassified.length > 0 && (
        <section
          aria-label={groupAria(unclassifiedLabel, groups.unclassified.length)}
          className="mt-4"
          data-testid="geography-unclassified"
        >
          <h4 className="text-[length:var(--fs-body)] font-semibold mb-2">
            {heading(unclassifiedLabel, groups.unclassified.length)}
          </h4>
          <p className="mb-2 text-[color:var(--muted-fg)] text-[length:var(--fs-caption)]">
            {t("geographyUnclassifiedNote")}
          </p>
          {renderTable(groups.unclassified, tableAria(unclassifiedLabel))}
        </section>
      )}
    </div>
  );
}

/** 4-B 수요 파이프라인 — 프로젝트별 신뢰도 티어 표(열·셀은 분해 이전과 같다). */
export function PipelineGeographyTables({
  entries,
  marketGeography,
}: {
  entries: readonly DemandPipelineEntry[];
  marketGeography?: MarketGeography | null;
}) {
  const t = useTranslations("stages.s1.sizingAnalysisTabs");
  const tc = useTranslations("common");
  const tp = useTranslations();
  const table = (rows: readonly DemandPipelineEntry[], ariaLabel: string) => (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a horizontally scrollable region must be keyboard-focusable
    // biome-ignore lint/a11y/useSemanticElements: the div is the styled keyboard-scroll container every table-scroll region uses (ADR-0088)
    <div className="table-scroll" role="region" aria-label={tc("dataTableHorizontalScroll")} tabIndex={0}>
      <table className="data-table report-table table-fixed-pct tmin-48" aria-label={ariaLabel}>
        <caption className="sr-only">{t("demandPipelineProjectList")}</caption>
        <ColGroup widths={DEMAND_PIPELINE_COL_PCT} />
        <thead>
          <tr>
            <th scope="col">{t("tier")}</th>
            <th scope="col">{t("project")}</th>
            <th scope="col">{tc("status")}</th>
            <th scope="col">{t("codTarget")}</th>
            <th scope="col">{tc("source")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the same text can repeat (project / jurisdiction / claim), so a non-index key would collide; the list is render-only and never reordered in place
            <tr key={`${p.project}-${i}`} className={p.tier === 1 ? "row-selected" : undefined}>
              <td>
                <span
                  className={`status-chip ${p.tier === 1 ? "status-green" : p.tier === 2 ? "status-amber" : "status-not-started"}`}
                >
                  Tier {p.tier}
                </span>
              </td>
              <td className="font-semibold" data-i18n-exempt="user-data">
                {p.project}
                {p.relatedDemandIndustry ? (
                  <span className="block font-normal text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                    {p.relatedDemandIndustry}
                  </span>
                ) : null}
              </td>
              <td className="text-[length:var(--fs-caption)]">{renderProseMarkers(p.status, proseT(tp), tp)}</td>
              <td className="tabular-nums">{p.codTarget ?? "—"}</td>
              <td className="text-[length:var(--fs-caption)]">
                {p.sourceUrl ? (
                  <a
                    href={p.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[color:var(--accent)] underline"
                  >
                    {t("originalText")}
                  </a>
                ) : (
                  "—"
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  return (
    <GeographyTables
      entries={entries}
      flatTableAriaLabel={t("demandPipelineProject")}
      section="demandPipeline"
      marketGeography={marketGeography}
      renderTable={(rows, ariaLabel) => table(rows, ariaLabel)}
    />
  );
}

/** 5-B 규제 환경 — 관할권×항목 표(열·셀은 분해 이전과 같다). */
export function RegulationGeographyTables({
  entries,
  marketGeography,
}: {
  entries: readonly RegulatoryComparisonEntry[];
  marketGeography?: MarketGeography | null;
}) {
  const t = useTranslations("stages.s1.sizingAnalysisTabs");
  const tc = useTranslations("common");
  const tp = useTranslations();
  const table = (rows: readonly RegulatoryComparisonEntry[], ariaLabel: string) => (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a horizontally scrollable region must be keyboard-focusable
    // biome-ignore lint/a11y/useSemanticElements: the div is the styled keyboard-scroll container every table-scroll region uses (ADR-0088)
    <div className="table-scroll" role="region" aria-label={tc("dataTableHorizontalScroll")} tabIndex={0}>
      <table className="data-table report-table table-fixed-pct tmin-48" aria-label={ariaLabel}>
        <caption className="sr-only">{t("regulationComparisonByJurisdiction")}</caption>
        <ColGroup widths={REGULATORY_COMPARISON_COL_PCT} />
        <thead>
          <tr>
            <th scope="col">{t("jurisdiction")}</th>
            <th scope="col">{tc("items")}</th>
            <th scope="col">{tc("status")}</th>
            <th scope="col">{t("primarySourceCheck")}</th>
            <th scope="col">{t("sourceAndDate")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the same text can repeat (project / jurisdiction / claim), so a non-index key would collide; the list is render-only and never reordered in place
            <tr key={`${r.jurisdiction}-${r.item}-${i}`}>
              <td className="font-semibold" data-i18n-exempt="user-data">
                {r.jurisdiction}
              </td>
              <td className="whitespace-normal" data-i18n-exempt="user-data">
                {r.item}
              </td>
              <td className="whitespace-normal text-[length:var(--fs-caption)]">
                {renderProseMarkers(r.status, proseT(tp), tp)}
              </td>
              <td>
                <span className={`status-chip ${r.confirmedDirectly ? "status-green" : "status-not-started"}`}>
                  {r.confirmedDirectly ? t("directCheck") : t("indirectOrEstimated")}
                </span>
              </td>
              <td className="whitespace-normal text-[length:var(--fs-caption)]">
                {r.sourceUrl ? (
                  <a
                    href={r.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[color:var(--accent)] underline"
                  >
                    {t("originalText2")}
                  </a>
                ) : (
                  "—"
                )}
                {r.asOf ? ` · ${r.asOf}` : ""}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  return (
    <GeographyTables
      entries={entries}
      flatTableAriaLabel={t("regulatoryEnvironmentComparison")}
      section="regulatoryComparison"
      marketGeography={marketGeography}
      renderTable={(rows, ariaLabel) => table(rows, ariaLabel)}
    />
  );
}
