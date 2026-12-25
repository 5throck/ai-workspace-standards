"use client";

// Split from components/stages/MarketAnalysisStage.tsx (Wave U-3 decomposition); behavior unchanged.
import { useChartTheme } from "../../../lib/echarts-theme.ts";
import { EChart } from "../../EChart.tsx";
import { type SizingMatrix, segmentsOf, regionTotal, global2026 } from "../../../lib/market-sizing.ts";
// Every percentage on this surface prints the project standard precision
// (lib/format.ts PCT_DECIMALS, 2026-12-14) — the allocation table, the donut and the
// mix axis are the same numbers a reader compares across tabs, so they never diverge.
import { formatPct, pctPoints } from "../../../lib/format.ts";
import { consolidateRegionAdjustments } from "../../../lib/region-adjustment-display.ts";
import { proseT, renderProseValue } from "../../../lib/localization/prose.ts";
import { renderMarkers } from "../../../lib/markers.ts";
import {
  isSyntheticExternalReferenceSource,
  visibleAnchorSources,
  visibleExternalReferenceMatch,
} from "../../../lib/anchor-source-evidence.ts";
import { SEGMENT_COLORS, fmtBillions } from "./marketFormat.ts";

// Growth·전망 차트(CagrGroupedBar·ProjectionChart·ScenarioBandChart)는
// SizingCharts.growth.tsx로 옮겨졌다 — 기존 임포트 경로 유지용 재노출.
export { CagrGroupedBar, ProjectionChart, ScenarioBandChart } from "./SizingCharts.growth.tsx";
import type { DriverSensitivity } from "./types.ts";
import { UnmeasuredSensitivityNote, sensitivityBars } from "./SensitivityViews.tsx";
import { ColGroup } from "../../ui.tsx";
import { regionAllocationColPct } from "./constants.ts";
import { useLocale, useTranslations } from "next-intl";

/* ── 단계별 차트 ── */

export function StepSensitivityChart({
  stepNumber,
  sensitivities,
}: {
  stepNumber?: number;
  sensitivities: DriverSensitivity[];
}) {
  const t = useTranslations("stages.s1.sizingCharts");
  const ct = useChartTheme();
  // null(미측정) 행은 막대에서 빠지고 문구로만 알려진다 — Math.abs(null)은 0이라
  // 예전 집계는 미측정을 0% 막대로 그렸다(design 2026-12-13-forward-demand-growth-weighted-mean §10).
  const { labels, values, unmeasuredLabels } = sensitivityBars(sensitivities);
  if (labels.length === 0)
    return unmeasuredLabels.length > 0 ? (
      <UnmeasuredSensitivityNote labels={unmeasuredLabels} />
    ) : (
      <p className="text-[color:var(--muted-fg)] italic text-[length:var(--fs-caption)]">
        {t("noRecordedDriverSensitivities")}
      </p>
    );
  const option = {
    grid: { left: 140, right: 40, top: 16, bottom: 32 },
    xAxis: { type: "value" as const, axisLabel: { color: ct.muted }, splitLine: { lineStyle: { color: ct.split } } },
    yAxis: {
      type: "category" as const,
      data: labels,
      axisLabel: { color: ct.muted, width: 120, overflow: "truncate" as const },
    },
    series: [
      {
        type: "bar" as const,
        data: values,
        itemStyle: { color: ct.color[0], borderRadius: [0, 4, 4, 0] },
        barMaxWidth: 22,
      },
    ],
    tooltip: { trigger: "axis" as const, axisPointer: { type: "shadow" as const } },
  };
  return (
    <div className="mt-4">
      {stepNumber !== undefined && (
        <h4 className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-1">
          {t("keyDriverSensitivityAbsoluteSensitivity")}
        </h4>
      )}
      <EChart option={option} ariaLabel={t("keyDriverSensitivity")} height={Math.max(140, labels.length * 40 + 48)} />
      <UnmeasuredSensitivityNote labels={unmeasuredLabels} />
    </div>
  );
}

export function AnchorChart({ matrix }: { matrix: SizingMatrix }) {
  const t = useTranslations("stages.s1.sizingCharts");
  const locale = useLocale();
  const ct = useChartTheme();
  // 외부 참조 규모 일치 배지 (amendment 2026-11-12) — 파이프라인이 참조 규모를
  // 앵커 인용으로 기록한 경우(±20% 일치) 출처와 함께 표시한다.
  // 읽기 시점 중복 제거(2026-12-15): 같은 URL 문서를 가리키는 synthetic
  // external_reference 항목과 배지는 숨긴다(저장 페이로드는 변경하지 않는다).
  const sources = visibleAnchorSources(matrix.anchor.sources);
  const match = visibleExternalReferenceMatch(matrix.anchor.externalReferenceMatch, matrix.anchor.sources);
  const matchLabel = match && sources.find((s) => isSyntheticExternalReferenceSource(s))?.label;
  const option = {
    grid: { left: 170, right: 60, top: 16, bottom: 32 },
    xAxis: {
      type: "value" as const,
      name: "$B",
      nameTextStyle: { color: ct.muted },
      axisLabel: { color: ct.muted },
      splitLine: { lineStyle: { color: ct.split } },
    },
    yAxis: {
      type: "category" as const,
      data: sources.map((s) => s.label),
      axisLabel: { color: ct.muted, width: 150, overflow: "truncate" as const },
    },
    series: [
      {
        type: "bar" as const,
        data: sources.map((s) => {
          // 개정 2026-12-14 §2 — 모델 기억은 앵커 수치를 받치지 않으므로 제외
          // 항목과 같은 흐린 표시로 그린다(막대가 근거처럼 보이지 않게).
          const notCounted = s.status === "excluded" || s.evidenceClass === "recollection";
          return {
            value: s.estimate,
            itemStyle: {
              color: notCounted ? ct.muted : ct.color[0],
              opacity: notCounted ? 0.4 : 1,
              borderRadius: [0, 4, 4, 0],
            },
          };
        }),
        barMaxWidth: 24,
        markLine: {
          symbol: "none",
          data: [
            {
              xAxis: matrix.anchor.total,
              label: {
                formatter: t("anchorP1B", { anchor: fmtBillions(matrix.anchor.total, locale) }),
                color: ct.muted,
              },
              lineStyle: { color: ct.color[3], type: "dashed" as const, width: 2 },
            },
          ],
        },
      },
    ],
    tooltip: { trigger: "axis" as const, axisPointer: { type: "shadow" as const } },
  };
  return (
    <div>
      <EChart option={option} ariaLabel={t("tamSamSomAnchorSize")} height={170} />
      {match && (
        <span
          className="status-chip status-green mt-1"
          title={t("externalReferenceMatchSource", {
            source: matchLabel ?? match.referenceId,
            url: match.sourceUrl ?? "—",
          })}
        >
          {t("externalReferenceMatch", {
            deviation: formatPct(Math.abs(match.deviationPct), { unit: "percent", suffix: "" }),
          })}
        </span>
      )}
    </div>
  );
}

export function RegionWeightDonut({ matrix }: { matrix: SizingMatrix }) {
  const t = useTranslations("stages.s1.sizingCharts");
  const ct = useChartTheme();
  const option: Record<string, unknown> = {
    tooltip: {
      trigger: "item",
      formatter: (p: { name?: string; percent?: number }) =>
        `${p.name ?? ""}: ${formatPct(p.percent, { unit: "percent" })}`,
    },
    legend: { bottom: 0, textStyle: { color: ct.muted, fontSize: 10 } },
    series: [
      {
        type: "pie" as const,
        radius: ["42%", "70%"],
        center: ["50%", "44%"],
        // percentPrecision is echarts' own rounding of `percent` (and of {d});
        // it must match lib/format.ts PCT_DECIMALS or the formatter receives an
        // already-rounded number and prints a misleading trailing zero.
        percentPrecision: 2,
        label: {
          color: ct.muted,
          formatter: (p: { percent?: number }) => formatPct(p.percent, { unit: "percent" }),
          fontSize: 10,
        },
        data: matrix.regions.map((r, i) => ({
          name: r.label,
          value: r.weight,
          itemStyle: { color: ct.color[i % ct.color.length] },
        })),
      },
    ],
  };
  return <EChart option={option as never} ariaLabel={t("weightShareByRegion")} height={280} />;
}

export function SegmentMixStack({ matrix }: { matrix: SizingMatrix }) {
  const t = useTranslations("stages.s1.sizingCharts");
  const ct = useChartTheme();
  const segs = segmentsOf(matrix);
  const option = {
    grid: { left: 110, right: 24, top: 30, bottom: 32 },
    legend: { top: 0, textStyle: { color: ct.muted, fontSize: 10 } },
    xAxis: {
      type: "value" as const,
      max: 100,
      axisLabel: { formatter: (v: unknown) => formatPct(Number(v), { unit: "percent" }), color: ct.muted },
      splitLine: { lineStyle: { color: ct.split } },
    },
    yAxis: {
      type: "category" as const,
      data: [...matrix.regions].reverse().map((r) => r.label),
      axisLabel: { color: ct.muted, fontSize: 10 },
    },
    series: segs.map((seg, i) => ({
      name: seg.label,
      type: "bar" as const,
      stack: "mix",
      data: [...matrix.regions].reverse().map((r) => r.mix[seg.code]),
      itemStyle: { color: ct.color[SEGMENT_COLORS[i]] },
      barMaxWidth: 22,
    })),
    tooltip: {
      trigger: "axis" as const,
      axisPointer: { type: "shadow" as const },
      valueFormatter: (v: unknown) => formatPct(Number(v), { unit: "percent" }),
    },
  };
  return <EChart option={option} ariaLabel={t("marketCompositionBySegment")} height={280} />;
}

export function RegionTable({ matrix }: { matrix: SizingMatrix }) {
  const t = useTranslations("stages.s1.sizingCharts");
  const locale = useLocale();
  const ts = useTranslations("market.sizing");
  const tc = useTranslations("common");
  const tp = useTranslations();
  const segs = segmentsOf(matrix);
  // 권역 prior (design 2026-12-14-region-share-benchmark-prior §6). 필드 **부재**는
  // 규칙 이전 버전이므로 prior 열·라벨을 아예 렌더하지 않는다(D13/R8) — 부재를
  // `none`으로 읽으면 과거 매트릭스에 거짓 라벨이 붙는다. `state: "none"`은 규칙
  // 이후 근거 없음이고, 그때는 prior 열 대신 상태 문장이 선다.
  const prior = matrix.anchor?.regionPrior;
  const hasPriorColumn = prior?.state === "selected" || prior?.state === "conflict";
  const priorLabel = prior?.selected?.label ?? "";
  const priorYear = prior?.selected?.year ?? null;
  const conflict = prior?.conflictWith?.[0];
  const headLabel =
    prior?.state === "selected"
      ? t("regionPriorSelectedHead", { prior: priorLabel, year: priorYear ?? "" })
      : prior?.state === "conflict"
        ? t("regionPriorConflictHead", {
            prior: priorLabel,
            conflict: conflict?.label ?? "",
            gap: formatPct(conflict?.maxGapPp ?? 0, { unit: "percent", suffix: "" }),
          })
        : prior?.state === "none"
          ? t("regionPriorNoneHead")
          : null;
  // 권역 편차(%p) — signed percentage points, same precision as every other percentage here.
  const fmtPp = (v: number): string => pctPoints(v, { unit: "percent", signed: true });
  // 주요 조정 열: 행마다 반복되는 공통 조항은 표 하단 비고(tfoot) 한 곳으로 모으고,
  // 각 행에는 그 권역 고유 조항만 남긴다(design 2026-12-15-s1-region-adjustment-notes-display).
  const adjustmentDisplay = consolidateRegionAdjustments(
    matrix.regions.map((r) => ({ ...r, adjustment: renderProseValue(r.adjustment, proseT(tp)) })),
  );
  const noteColSpan = segs.length + 3 + (hasPriorColumn ? 2 : 0);
  return (
    <>
      {matrix.marketGeography === "domestic" && (
        <p
          className="mt-2 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]"
          data-testid="domestic-single-axis-note"
        >
          {ts("scope.domesticSingleAxis")}
        </p>
      )}
      {headLabel && (
        <p
          className="mt-3 text-[length:var(--fs-caption)]"
          data-testid="region-prior-head"
          role={prior?.state === "none" ? "status" : undefined}
        >
          {headLabel}
          {prior?.state === "none" && (
            <span className="block text-[color:var(--muted-fg)]">
              {t("regionPriorNoneBody", {
                sources: prior.pool.evidenceSources,
                withSplit: prior.pool.withSplit,
              })}
            </span>
          )}
        </p>
      )}
      {hasPriorColumn && (
        <p className="mt-1 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
          {t("regionPriorCitationNotice", { prior: priorLabel })}
        </p>
      )}
      {/* biome-ignore lint/a11y/useSemanticElements: keyboard-scroll affordance shared by every table-scroll region */}
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable region must be keyboard-focusable */}
      <div className="table-scroll" role="region" aria-label={tc("dataTableHorizontalScroll")} tabIndex={0}>
        <table className="data-table table-fixed-pct tmin-64 mt-3" aria-label={t("regionSegmentAllocationTable")}>
          <caption className="sr-only">{t("regionSegmentAllocationAnd2026")}</caption>
          <ColGroup widths={regionAllocationColPct(noteColSpan + 1)} />
          <thead>
            <tr>
              <th scope="col">{tc("region")}</th>
              {/* 열 순서: 권역 · 외부 prior · 모델 추정 · 차이 · 세그먼트… (design §6.1).
                  prior가 없으면 칸 자체를 렌더하지 않는다 — 빈 열은 0으로 읽힌다. */}
              {hasPriorColumn && (
                <th scope="col" className="!text-right">
                  {t("regionPriorColumn", { prior: priorLabel })}
                </th>
              )}
              <th scope="col" className="!text-right">
                {t("modelEstimateColumn")}
              </th>
              {hasPriorColumn && (
                <th scope="col" className="!text-right">
                  {t("differenceColumn")}
                </th>
              )}
              {segs.map((seg) => (
                <th key={seg.code} scope="col" className="!text-right">
                  {seg.label}
                </th>
              ))}
              <th scope="col" className="!text-right">
                2026 ($B)
              </th>
              <th scope="col">{t("keyAdjustments")}</th>
            </tr>
          </thead>
          <tbody>
            {matrix.regions.map((r, rowIndex) => (
              <tr key={r.code}>
                <td className="font-semibold">
                  {r.label}
                  {/* 퇴화·폴백 표식 (design 2026-12-11-region-degeneracy-detection) —
                      라벨 옆 작은 뮤트 칩; 숫자 셀은 건드리지 않는다. 필드가 없는
                      기존 저장 매트릭스는 칩 없이 그대로 렌더링된다. 퇴화 그룹과
                      폴백이 겹치면 퇴화 라벨 하나만 표시한다(치프 2개 혼잡 방지). */}
                  {(r.degenerateWith?.length || r.valueOrigin === "fallback") && (
                    <span className="status-chip status-not-started ml-1">
                      {r.degenerateWith?.length ? t("degenerateTieFlag") : t("fallbackValueFlag")}
                    </span>
                  )}
                  {/* 근거 미제시 칩 (design 2026-12-14-region-share-benchmark-prior §6.1)
                      — prior 대비 임계를 넘게 벗어났는데 근거가 없는 권역. 숫자 셀은
                      건드리지 않고 기존 폴백·퇴화 칩과 같은 자리·같은 규율을 따른다. */}
                  {r.weightBasis === "model_unexplained" && (
                    <span className="status-chip status-not-started ml-1">{t("unexplainedDeviationFlag")}</span>
                  )}
                  {r.weightBasis === "ungrounded" && (
                    <span className="status-chip status-not-started ml-1">{t("ungroundedWeightFlag")}</span>
                  )}
                </td>
                {hasPriorColumn && (
                  <td className="col-num tabular-nums">
                    {r.priorWeight !== undefined ? formatPct(r.priorWeight, { unit: "percent" }) : "—"}
                  </td>
                )}
                <td className="col-num tabular-nums">{formatPct(r.weight, { unit: "percent" })}</td>
                {hasPriorColumn && (
                  <td className="col-num tabular-nums">
                    {r.weightDeviationPp !== undefined ? fmtPp(r.weightDeviationPp) : "—"}
                  </td>
                )}
                {segs.map((seg) => (
                  <td key={seg.code} className="col-num tabular-nums">
                    {formatPct(r.mix[seg.code] ?? 0, { unit: "percent" })}
                  </td>
                ))}
                <td className="col-num tabular-nums">{regionTotal(matrix, r.code, 0).toFixed(3)}</td>
                <td className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] [overflow-wrap:anywhere]">
                  {renderMarkers(adjustmentDisplay.rows[rowIndex]?.specific || "—", tp)}
                </td>
              </tr>
            ))}
            <tr className="row-selected">
              <td className="font-semibold">{t("total")}</td>
              {hasPriorColumn && <td className="col-num tabular-nums">{formatPct(100, { unit: "percent" })}</td>}
              <td className="col-num tabular-nums">{formatPct(100, { unit: "percent" })}</td>
              {hasPriorColumn && <td />}
              {(() => {
                const g = global2026(matrix);
                return (
                  <>
                    {segs.map((seg) => (
                      <td key={seg.code} className="col-num tabular-nums">
                        {formatPct(((g[seg.code] ?? 0) / g.total) * 100, { unit: "percent" })}
                      </td>
                    ))}
                    <td className="col-num tabular-nums font-semibold">
                      {g.total.toFixed(2)} {t("anchor")}
                      {fmtBillions(matrix.anchor.total, locale)})
                    </td>
                  </>
                );
              })()}
              <td />
            </tr>
          </tbody>
          {adjustmentDisplay.sharedNotes && (
            <tfoot>
              <tr data-testid="region-adjustment-shared-notes">
                <th scope="row">{t("regionNotes")}</th>
                <td
                  colSpan={noteColSpan}
                  className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] [overflow-wrap:anywhere]"
                >
                  {renderMarkers(adjustmentDisplay.sharedNotes, tp)}
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </>
  );
}
