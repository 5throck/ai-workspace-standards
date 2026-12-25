"use client";

// Split from components/stages/MarketAnalysisStage.tsx (Wave U-3 decomposition); behavior unchanged.
import { type SizingMatrix, regionTotal } from "../../../lib/market-sizing.ts";
import { useChartTheme } from "../../../lib/echarts-theme.ts";
import { EChart } from "../../EChart.tsx";
import { r3 } from "./marketFormat.ts";
import { useTranslations } from "next-intl";
import { cagrLegsText, storedCagrView } from "../../../lib/sizing-cagr-display.ts";
// Project percentage standard (lib/format.ts PCT_DECIMALS, 2026-12-14) — the share
// axes, the share table and the consistency chart all read the same rule.
import { formatPct } from "../../../lib/format.ts";

// 라벨은 카탈로그 키 — 렌더 시 TranslatorFn으로 푼다.
export const SCENARIOS_META = [
  { key: "down" as const, label: "stages.s1.sizingScenarioCharts.pessimistic" },
  { key: "base" as const, label: "common.defaultLabel" },
  { key: "up" as const, label: "stages.s1.sizingScenarioCharts.optimistic" },
];

export function RegionScenarioChart({ matrix }: { matrix: SizingMatrix }) {
  const tr = useTranslations();
  const t = useTranslations("stages.s1.sizingScenarioCharts");
  const ct = useChartTheme();
  const option = {
    grid: { left: 110, right: 40, top: 30, bottom: 32 },
    legend: { top: 0, textStyle: { color: ct.muted, fontSize: 10 } },
    xAxis: {
      type: "value" as const,
      axisLabel: { formatter: (v: unknown) => `$${Number(v)}`, color: ct.muted },
      splitLine: { lineStyle: { color: ct.split } },
    },
    yAxis: {
      type: "category" as const,
      data: [...matrix.regions].reverse().map((r) => r.label),
      axisLabel: { color: ct.muted, fontSize: 10 },
    },
    series: SCENARIOS_META.map((s) => ({
      name: tr(s.label),
      type: "bar" as const,
      data: [...matrix.regions].reverse().map((r) => r3(regionTotal(matrix, r.code, 4, s.key))),
      itemStyle: {
        color: s.key === "base" ? ct.color[0] : s.key === "up" ? ct.color[3] : ct.color[1],
        opacity: s.key === "base" ? 1 : 0.6,
        borderRadius: [0, 3, 3, 0],
      },
      barMaxWidth: 12,
    })),
    tooltip: { trigger: "axis" as const, axisPointer: { type: "shadow" as const } },
  };
  return <EChart option={option} ariaLabel={t("scenarioCagrByRegionAnd")} height={280} />;
}

export function RegionScenarioTable({ matrix }: { matrix: SizingMatrix }) {
  const t = useTranslations("stages.s1.sizingScenarioCharts");
  const tc = useTranslations("common");
  const globals = SCENARIOS_META.map((s) =>
    matrix.regions.reduce((a, r) => a + regionTotal(matrix, r.code, 4, s.key), 0),
  );
  return (
    // biome-ignore lint/a11y/useSemanticElements: keyboard-scroll affordance shared by every table-scroll region
    // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable region must be keyboard-focusable
    <div className="table-scroll" role="region" aria-label={tc("dataTableHorizontalScroll")} tabIndex={0}>
      <table className="data-table" aria-label={t("n2030OutlookByScenarioAnd")}>
        <caption className="sr-only">{t("n2030OutlookByScenarioAnd2")}</caption>
        <thead>
          <tr>
            <th scope="col">{tc("region")}</th>
            <th scope="col">{t("pessimistic2")}</th>
            <th scope="col">{tc("defaultLabel")}</th>
            <th scope="col">{t("optimistic2")}</th>
          </tr>
        </thead>
        <tbody>
          {matrix.regions.map((r) => (
            <tr key={r.code}>
              <td className="font-semibold">{r.label}</td>
              {SCENARIOS_META.map((s) => (
                <td key={s.key} className="tabular-nums">
                  {r3(regionTotal(matrix, r.code, 4, s.key)).toFixed(3)}
                </td>
              ))}
            </tr>
          ))}
          <tr className="row-selected">
            <td className="font-semibold">{t("total")}</td>
            {SCENARIOS_META.map((s, i) => (
              <td key={s.key} className="tabular-nums font-semibold">
                {r3(globals[i]).toFixed(2)}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
}

/* ── 4-A 연도별 시장점유율 (기본 시나리오, 셀 CAGR 연간 복리) ── */
export const YEARS = [2026, 2027, 2028, 2029, 2030];

export function yearlyShareMatrix(matrix: SizingMatrix): {
  years: number[];
  shares: Record<string, number[]>;
  totals: number[];
} {
  const shares: Record<string, number[]> = {};
  const totals = YEARS.map(() => 0);
  for (const r of matrix.regions) {
    shares[r.code] = YEARS.map((_, y) => regionTotal(matrix, r.code, y));
    totals.forEach((_, y) => {
      totals[y] += shares[r.code][y];
    });
  }
  for (const r of matrix.regions) {
    // Shares are rounded to TWO decimals before they reach the chart and the table:
    // rounding to fewer here would cap the display rule at lib/format.ts PCT_DECIMALS.
    shares[r.code] = shares[r.code].map((v, y) => Math.round((v / totals[y]) * 10000) / 100);
  }
  return { years: YEARS, shares, totals: totals.map((t) => Math.round(t * 100) / 100) };
}

export function YearlyShareAreaChart({ matrix }: { matrix: SizingMatrix }) {
  const t = useTranslations("stages.s1.sizingScenarioCharts");
  const ct = useChartTheme();
  const { shares } = yearlyShareMatrix(matrix);
  // 동일 값 퇴화 표식 (design 2026-12-11-region-degeneracy-detection) — 적층 영역
  // 차트는 범례가 계열 이름에서 자동 생성되어 칩을 얹으면 혼잡해지므로, 차트 아래
  // 뮤트 캡션으로 퇴화 권역을 나열한다(표는 라벨 기준 — 차트 범례와 대응; 코드는
  // 저장된 4단계 요약이 이미 갖고 있다). 필드가 없는 기존 매트릭스는 캡션 없음.
  const degenerate = matrix.regions.filter((r) => r.degenerateWith?.length);
  const option = {
    grid: { left: 48, right: 24, top: 30, bottom: 32 },
    legend: { top: 0, textStyle: { color: ct.muted, fontSize: 10 } },
    xAxis: { type: "category" as const, data: YEARS.map(String), boundaryGap: false, axisLabel: { color: ct.muted } },
    yAxis: {
      type: "value" as const,
      max: 100,
      axisLabel: { formatter: (v: unknown) => formatPct(Number(v), { unit: "percent" }), color: ct.muted },
      splitLine: { lineStyle: { color: ct.split } },
    },
    series: matrix.regions.map((r, i) => ({
      name: r.label,
      type: "line" as const,
      stack: "share",
      data: shares[r.code],
      areaStyle: { opacity: 0.75 },
      lineStyle: { width: 1 },
      itemStyle: { color: ct.color[i % ct.color.length] },
      symbol: "none" as const,
    })),
    tooltip: {
      trigger: "axis" as const,
      valueFormatter: (v: unknown) => formatPct(Number(v), { unit: "percent" }),
    },
  };
  return (
    <div>
      <EChart option={option} ariaLabel={t("regionalShareTrendByYear")} height={300} />
      {degenerate.length > 0 && (
        <p className="mt-1 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
          {t("degenerateRegionsCaption", { regions: degenerate.map((r) => r.label).join(", ") })}
        </p>
      )}
    </div>
  );
}

export function YearlySizeStackedBar({ matrix }: { matrix: SizingMatrix }) {
  const t = useTranslations("stages.s1.sizingScenarioCharts");
  const ct = useChartTheme();
  const option = {
    grid: { left: 48, right: 24, top: 30, bottom: 32 },
    legend: { top: 0, textStyle: { color: ct.muted, fontSize: 10 } },
    xAxis: { type: "category" as const, data: YEARS.map(String), axisLabel: { color: ct.muted } },
    yAxis: {
      type: "value" as const,
      name: "$B",
      nameTextStyle: { color: ct.muted },
      axisLabel: { color: ct.muted },
      splitLine: { lineStyle: { color: ct.split } },
    },
    series: matrix.regions.map((r, i) => ({
      name: r.label,
      type: "bar" as const,
      stack: "size",
      data: YEARS.map((_, y) => Math.round(regionTotal(matrix, r.code, y) * 100) / 100),
      itemStyle: { color: ct.color[i % ct.color.length] },
      barMaxWidth: 42,
    })),
    tooltip: { trigger: "axis" as const, axisPointer: { type: "shadow" as const } },
  };
  return <EChart option={option} ariaLabel={t("regionalMarketSizeByYear")} height={300} />;
}

export function YearlyShareTable({ matrix }: { matrix: SizingMatrix }) {
  const t = useTranslations("stages.s1.sizingScenarioCharts");
  const tc = useTranslations("common");
  const { years, shares, totals } = yearlyShareMatrix(matrix);
  return (
    // biome-ignore lint/a11y/useSemanticElements: keyboard-scroll affordance shared by every table-scroll region
    // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable region must be keyboard-focusable
    <div className="table-scroll" role="region" aria-label={tc("dataTableHorizontalScroll")} tabIndex={0}>
      <table className="data-table mt-3" aria-label={t("regionalShareByYear")}>
        <caption className="sr-only">{t("regionalShareByYearAnd")}</caption>
        <thead>
          <tr>
            <th scope="col">{tc("region")}</th>
            {years.map((y) => (
              <th key={y} scope="col">
                {y} {t("marketShare")}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {matrix.regions.map((r) => (
            <tr key={r.code}>
              <td className="font-semibold">{r.label}</td>
              {years.map((year, y) => (
                <td key={year} className="tabular-nums">
                  {formatPct(shares[r.code][y], { unit: "percent" })}
                </td>
              ))}
            </tr>
          ))}
          <tr className="row-selected">
            <td className="font-semibold">{t("totalMarket")}</td>
            {years.map((year, y) => (
              <td key={year} className="tabular-nums font-semibold">
                {totals[y].toFixed(2)}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
}

export function ConsistencyChart({ matrix }: { matrix: SizingMatrix }) {
  const t = useTranslations("stages.s1.sizingScenarioCharts");
  const ct = useChartTheme();
  // 축 상한은 데이터에서 뽑는다 — 8 고정이면 CAGR이 8%를 넘는 딜에서 막대가 축을
  // 넘어 잘려 꽉 찬 형태로 렌더링됐다(2026-09-15 사용자 리포트). 유효 CAGR 최댓값의
  // 1.1배를 5% 단위로 올림해 라벨 여유를 확보하고, 작은 값에서는 기존처럼 8을 하한으로.
  // A reversed composite has no whole-period rate: the bar keeps the last-leg value but
  // its label carries every leg and year, and a non-finite value is drawn as 0 with a
  // "not measured" label instead of "NaN%" (design 2026-12-13-cagr-leg-segmentation §3.4.2).
  const bottomUpView = storedCagrView(matrix.consistency);
  const bottomUpValue = bottomUpView.value ?? 0;
  const bottomUpLabel = bottomUpView.legOnly
    ? `${formatPct(bottomUpValue, { unit: "percent" })} (${cagrLegsText(bottomUpView.legs)})`
    : bottomUpView.value == null
      ? t("notMeasured")
      : `${formatPct(bottomUpView.value, { unit: "percent" })}`;
  const cagrs = [bottomUpValue, matrix.consistency.topDownCagr].filter((v) => Number.isFinite(v) && v > 0);
  const axisMax = cagrs.length > 0 ? Math.max(8, Math.ceil((Math.max(...cagrs) * 1.1) / 5) * 5) : 8;
  const option = {
    grid: { left: 130, right: 60, top: 16, bottom: 32 },
    xAxis: {
      type: "value" as const,
      min: 0,
      max: axisMax,
      axisLabel: { formatter: (v: unknown) => formatPct(Number(v), { unit: "percent" }), color: ct.muted },
      splitLine: { lineStyle: { color: ct.split } },
    },
    yAxis: {
      type: "category" as const,
      data: [t("matrix"), matrix.consistency.topDownCagr > 0 ? t("consensus") : t("consensusNotEntered")],
      axisLabel: { color: ct.muted, fontSize: 10 },
    },
    series: [
      {
        type: "bar" as const,
        data: [
          {
            value: bottomUpValue,
            label: { show: true, position: "right" as const, formatter: bottomUpLabel, color: ct.muted, fontSize: 11 },
            itemStyle: { color: ct.color[0], borderRadius: [0, 4, 4, 0] },
          },
          {
            value: matrix.consistency.topDownCagr,
            itemStyle: { color: ct.color[2], opacity: 0.6, borderRadius: [0, 4, 4, 0] },
          },
        ],
        barMaxWidth: 26,
        label: {
          show: true,
          position: "right" as const,
          formatter: (p: { value?: unknown }) => formatPct(Number(p.value), { unit: "percent" }),
          color: ct.muted,
          fontSize: 11,
        },
      },
    ],
    tooltip: { trigger: "axis" as const, axisPointer: { type: "shadow" as const } },
  };
  return <EChart option={option} ariaLabel={t("assumptionConsistencyDiagnostics")} height={140} />;
}
