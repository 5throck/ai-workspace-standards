"use client";

// Split from SizingCharts.tsx (region-degeneracy QA gate, PR 1116 CI: 400-line
// tripwire); behavior unchanged. Growth·전망 차트 — SizingGrowthTabs.tsx가 소비하는
// CagrGroupedBar·ProjectionChart·ScenarioBandChart를 함께 옮겼다(경계 = 소비자 단위).
import { useChartTheme } from "../../../lib/echarts-theme.ts";
import { EChart } from "../../EChart.tsx";
import { type SizingMatrix, segmentsOf, regionTotal, projection2030, bandFor } from "../../../lib/market-sizing.ts";
import { formatPct } from "../../../lib/format.ts";
import { SEGMENT_COLORS, r3 } from "./marketFormat.ts";
import { useTranslations } from "next-intl";

/**
 * The growth charts' percentage formatters. Axis labels and tooltips are the SAME
 * function on purpose: the reported defect was this axis at 0 decimals beside a
 * more precise tooltip. Precision comes from lib/format.ts PCT_DECIMALS (2026-12-14).
 */
export const growthAxisPct = (v: unknown): string => formatPct(Number(v));
export const growthTooltipPct = growthAxisPct;

export function CagrGroupedBar({ matrix }: { matrix: SizingMatrix }) {
  const t = useTranslations("stages.s1.sizingCharts");
  const ct = useChartTheme();
  const segs = segmentsOf(matrix);
  const option = {
    grid: { left: 110, right: 24, top: 30, bottom: 32 },
    legend: { top: 0, textStyle: { color: ct.muted, fontSize: 10 } },
    xAxis: {
      type: "value" as const,
      axisLabel: { formatter: growthAxisPct, color: ct.muted },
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
      data: [...matrix.regions].reverse().map((r) => matrix.cagrBase[r.code]?.[seg.code] ?? 0),
      itemStyle: { color: ct.color[SEGMENT_COLORS[i]], borderRadius: [0, 3, 3, 0] },
      barMaxWidth: 12,
    })),
    tooltip: {
      trigger: "axis" as const,
      axisPointer: { type: "shadow" as const },
      valueFormatter: growthTooltipPct,
    },
  };
  return <EChart option={option} ariaLabel={t("cagrComparisonBySegment")} height={280} />;
}

export function ProjectionChart({ matrix }: { matrix: SizingMatrix }) {
  const t = useTranslations("stages.s1.sizingCharts");
  const ct = useChartTheme();
  const proj = projection2030(matrix);
  const totals2026 = matrix.regions.map((r) => r3(regionTotal(matrix, r.code, 0)));
  const totals2030 = matrix.regions.map((r) => {
    const m = proj[r.code];
    return r3(segmentsOf(matrix).reduce((sum, seg) => sum + (m[seg.code] ?? 0), 0));
  });
  const option = {
    grid: { left: 110, right: 24, top: 30, bottom: 32 },
    legend: { top: 0, textStyle: { color: ct.muted, fontSize: 10 } },
    xAxis: {
      type: "value" as const,
      name: "$B",
      nameTextStyle: { color: ct.muted },
      axisLabel: { color: ct.muted },
      splitLine: { lineStyle: { color: ct.split } },
    },
    yAxis: {
      type: "category" as const,
      data: [...matrix.regions].reverse().map((r) => r.label),
      axisLabel: { color: ct.muted, fontSize: 10 },
    },
    series: [
      {
        name: "2026",
        type: "bar" as const,
        data: [...totals2026].reverse(),
        itemStyle: { color: ct.color[0], opacity: 0.55, borderRadius: [0, 3, 3, 0] },
        barMaxWidth: 12,
      },
      {
        name: t("n2030Base"),
        type: "bar" as const,
        data: [...totals2030].reverse(),
        itemStyle: { color: ct.color[3], borderRadius: [0, 3, 3, 0] },
        barMaxWidth: 12,
      },
    ],
    tooltip: { trigger: "axis" as const, axisPointer: { type: "shadow" as const } },
  };
  return <EChart option={option} ariaLabel={t("marketSizeOutlookByYear")} height={280} />;
}

export function ScenarioBandChart({ matrix }: { matrix: SizingMatrix }) {
  const t = useTranslations("stages.s1.sizingCharts");
  const ct = useChartTheme();
  const rows = matrix.regions.flatMap((r) =>
    segmentsOf(matrix).map((seg) => {
      const b = bandFor(matrix, r.code, seg.code);
      const isOverride = !!matrix.bandOverrides?.[`${r.code}|${seg.code}`];
      return { label: `${r.label} · ${seg.label}`, down: b.down, up: b.up, isOverride };
    }),
  );
  const option = {
    grid: { left: 150, right: 60, top: 16, bottom: 32 },
    xAxis: {
      type: "value" as const,
      axisLabel: { formatter: growthAxisPct, color: ct.muted },
      splitLine: { lineStyle: { color: ct.split } },
    },
    yAxis: { type: "category" as const, data: rows.map((r) => r.label), axisLabel: { color: ct.muted, fontSize: 9.5 } },
    series: [
      {
        type: "bar" as const,
        stack: "band",
        data: rows.map((r) => r.down),
        itemStyle: { color: "transparent" },
        barMaxWidth: 12,
        silent: true,
        tooltip: { show: false },
      },
      {
        type: "bar" as const,
        stack: "band",
        data: rows.map((r) => ({
          value: Math.round((r.up - r.down) * 10000) / 10000,
          itemStyle: {
            color: r.isOverride ? ct.color[3] : ct.color[1],
            opacity: r.isOverride ? 1 : 0.65,
            borderRadius: 3,
          },
        })),
        barMaxWidth: 12,
        tooltip: { show: true },
      },
    ],
    tooltip: {
      trigger: "item" as const,
      formatter: (p: unknown) => {
        const r = rows[(p as { dataIndex: number }).dataIndex];
        // Emphasis lives in code, not the catalog (next-intl parses catalog
        // markup as ICU rich-text and plain t() throws FORMATTING_ERROR on it —
        // i18n/request.ts swallows the error and the tooltip degrades). The
        // line break rides on p1 so the catalog stays plain text and the
        // rendered output stays byte-identical to the pre-fix markup.
        return t("p1P2ToOptimisticP3", {
          region: `${r.label}<br/>`,
          // The catalog owns the "%" — the numbers stay bare so the sentence reads once.
          down: formatPct(r.down, { suffix: "" }),
          up: formatPct(r.up, { suffix: "" }),
          override: r.isOverride ? `<br/><strong>${t("sourceMismatchWide")}</strong>` : "",
        });
      },
    },
  };
  return (
    <EChart option={option} ariaLabel={t("growthRateBandByScenario")} height={Math.max(280, rows.length * 17 + 48)} />
  );
}
