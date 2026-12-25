"use client";

// 보정 전 생성 산출물 표시 (design 2026-12-12-s1-consistency §5.3b·§5.7 조각 2).
//
// 보정은 **입력**만 다시 쓰고 전체를 재계산하지만, LLM이 쓴 서술(외부 격차 서술
// `gapAnalysis`·`newDrivers`)과 드라이버 제안 행은 다시 계산할 수 없다 — 그대로
// 유지된다(§5.3b). 그대로 두되 "이 문장은 보정 이전 숫자를 설명한다"는 사실을
// 보이는 자리마다 밝힌다. 표시는 **읽기**다: 저장 값·문장을 바꾸지 않고, 기록도
// 만들지 않는다(재생성은 다음 재분석의 일).
//
// 판정은 저장된 사실 하나뿐이다 — 이 버전이 보정을 하나라도 거쳤으면
// (`matrix.corrections` 비어 있지 않음) 옆의 서술·제안은 모두 보정 전 산출물이다.
// 보정 경로가 그 값들을 다시 만들지 않기 때문이다(§5.3b 표).
import type { SizingMatrix } from "../../../lib/market-sizing.ts";
import { useTranslations } from "next-intl";

/** 이 버전이 사람 보정을 거쳤는가 — 보정 전 생성 표시의 유일한 판정 근거. */
export function hasCorrections(matrix: SizingMatrix): boolean {
  return Array.isArray(matrix.corrections) && matrix.corrections.length > 0;
}

/**
 * `variant`: `narrative` = LLM 서술(외부 격차 분석·새 드라이버),
 * `proposals` = 드라이버 제안·제외 제안 행.
 */
export function PreCorrectionNotice({ variant }: { variant: "narrative" | "proposals" }) {
  const t = useTranslations("stages.s1.preCorrection");
  return (
    <p
      className="mb-1 text-[length:var(--fs-caption)] text-[color:var(--amber-fg)]"
      role="note"
      data-testid={`pre-correction-${variant}`}
    >
      <span className="status-chip status-amber mr-1">{t("chip")}</span>
      {variant === "narrative" ? t("narrative") : t("proposals")}
    </p>
  );
}
