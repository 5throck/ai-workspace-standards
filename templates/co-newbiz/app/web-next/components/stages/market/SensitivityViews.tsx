"use client";

// 성장률 파생 민감도의 표시 뷰 — 순수 함수 + 순수 뷰로 분리한 이유는
// `GrowthBannerViews.tsx`와 같다: 컴포넌트 테스트가 ECharts를 마운트하지 않고도
// "미측정" 문구와 "0 막대를 그리지 않는다"는 사실을 고정할 수 있어야 한다
// (design 2026-12-13-forward-demand-growth-weighted-mean §10).
//
// 서버는 가중할 2026년 셀이 없을 때 `sensitivity: null`을 보낸다. `Math.abs(null)`은
// 0이므로 예전 집계는 미측정을 **0% 막대**로 그렸다 — 화면이 "성장률 0%"라는 측정된
// 주장을 만들어 내던 자리다. 여기서는 null 행을 막대에서 빼고 문구로만 알린다.
import { useTranslations } from "next-intl";
import type { DriverSensitivity } from "./types.ts";

export interface SensitivityBars {
  /** 막대 라벨 — 측정된 드라이버만, 입력 순서대로. */
  labels: string[];
  /** 막대 값(민감도 척도 그대로, 소수 둘째 자리) — `labels`와 같은 순서·길이. */
  values: number[];
  /** 어느 행도 측정되지 않은 드라이버 — 막대를 그리지 않고 문구로 알린다. */
  unmeasuredLabels: string[];
}

/**
 * 드라이버별 막대 값 집계 — 종전 규칙(같은 라벨의 |민감도| 최댓값)을 그대로 두고,
 * 미측정(null·비유한) 행만 항에서 뺀다. 한 드라이버에 측정된 행이 하나라도 있으면
 * 그 드라이버는 측정된 것이고, 전부 null일 때만 `unmeasuredLabels`에 들어간다.
 */
export function sensitivityBars(sensitivities: readonly DriverSensitivity[]): SensitivityBars {
  const order: string[] = [];
  const measured = new Map<string, number>();
  const unmeasured = new Set<string>();
  for (const ds of sensitivities) {
    if (!order.includes(ds.driver_label)) order.push(ds.driver_label);
    const value = ds.sensitivity;
    if (typeof value !== "number" || !Number.isFinite(value)) {
      unmeasured.add(ds.driver_label);
      continue;
    }
    unmeasured.delete(ds.driver_label);
    measured.set(ds.driver_label, Math.max(measured.get(ds.driver_label) ?? 0, Math.abs(value)));
  }
  const labels = order.filter((label) => measured.has(label));
  return {
    labels,
    values: labels.map((label) => Math.round((measured.get(label) ?? 0) * 100) / 100),
    unmeasuredLabels: order.filter((label) => !measured.has(label) && unmeasured.has(label)),
  };
}

/** 미측정 드라이버를 이름으로 알리는 문구 — 0% 막대 대신 이 문장이 그 자리를 지킨다. */
export function UnmeasuredSensitivityNote({ labels }: { labels: string[] }) {
  const t = useTranslations("stages.s1.sizingCharts");
  if (labels.length === 0) return null;
  return (
    <p className="mt-2 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
      {t("unmeasuredSensitivity", { labels: labels.join(", ") })}
    </p>
  );
}
