"use client";

// 세그먼트 축의 근거 표시 — design 2026-12-14-segment-axis-source-first §5
// (DEC-20261214-07). 축 자체(`SizingMatrix.segments`)는 버전마다 하나이고 셀 키의
// SSOT다. 이 컴포넌트는 그 축이 **어디서 왔는지**만 말한다:
//
//   출처 준용 — {출처}(링크)          출처가 그 시장의 세그먼트 구분을 말했다
//   리서치 기반 세그먼트화 — 출처: …   우리가(또는 모델이) 따로 만든 축이다
//   범용 기본값 — 근거 없음            도출도 실패한 상수 폴백
//   근거 미기록                        규칙 이전 버전(필드 부재)
//
// 리서치 라벨에는 "출처가 말한 구분이 아니다"를 함께 붙인다 — 이 한 문장이 없으면
// 큐레이션 목록으로 만든 버킷이 그 산업의 공표 구분으로 읽힌다.
import type { SegmentAxis } from "../../../lib/segment-axis.ts";
import { useTranslations } from "next-intl";

export function SegmentAxisBasis({ axis }: { axis?: SegmentAxis }) {
  const t = useTranslations("stages.s1.sizingStructureTab");
  if (!axis) {
    return <span data-testid="segment-axis-basis">{t("segmentBasisUnrecorded")}</span>;
  }
  if (axis.basis === "source" && axis.source) {
    const s = axis.source;
    const detail = [s.year ? String(s.year) : null, t("segmentBasisExcerpt", { index: s.excerptIndex })]
      .filter((x): x is string => x !== null)
      .join(" · ");
    return (
      <span data-testid="segment-axis-basis">
        {t("segmentBasisSourceLabel")}{" "}
        {s.url ? (
          <a
            href={s.url}
            target="_blank"
            rel="noreferrer"
            className="text-[color:var(--accent)] underline"
            data-i18n-exempt="user-data"
          >
            {s.label}
          </a>
        ) : (
          <span data-i18n-exempt="user-data">{s.label}</span>
        )}
        <span> ({detail})</span>
      </span>
    );
  }
  if (axis.basis === "research") {
    const sources = axis.researchSources ?? [];
    return (
      <span data-testid="segment-axis-basis">
        {t("segmentBasisResearchLabel")}{" "}
        {sources.length === 0
          ? t("segmentBasisResearchNoSources")
          : sources.map((s, i) => (
              <span key={`${s.kind}:${s.label}`}>
                {i > 0 ? ", " : ""}
                {s.url ? (
                  <a
                    href={s.url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[color:var(--accent)] underline"
                    data-i18n-exempt="user-data"
                  >
                    {s.label}
                  </a>
                ) : (
                  <span data-i18n-exempt="user-data">{s.label}</span>
                )}
                {s.kind === "curated_industry" ? ` ${t("segmentBasisCuratedTag")}` : ""}
              </span>
            ))}
        {t("segmentBasisResearchCaveat")}
      </span>
    );
  }
  return <span data-testid="segment-axis-basis">{t("segmentBasisGeneric")}</span>;
}
