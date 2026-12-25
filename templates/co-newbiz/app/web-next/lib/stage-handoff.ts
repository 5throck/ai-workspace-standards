// 단계 연계 스트립 표시 데이터 (ADR-0120 단계 연계, flow.spec inputs/outputs의
// 프레젠테이션 발췌). 스펙이 SSOT이며 이 레코드는 화면 표시용 문자열이다 —
// StageFrame이 모든 단계 화면에 자동 렌더링한다.
import type { StageMetaId } from "./stage-meta.ts";
import { catalogText } from "./localization/prose.ts";

export interface StageHandoff {
  inputs: string[];
  output: string;
}

const STAGE_IDS: StageMetaId[] = ["S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8", "S9", "S10", "S11", "S12"];

/** Localized input/output strip data from the catalog (payload.stage_handoff.<id>). */
export function stageHandoff(id: StageMetaId, locale = "ko"): StageHandoff {
  const base = `payload.stage_handoff.${id}`;
  const inputs: string[] = [];
  for (let i = 1; i <= 12; i++) {
    const text = catalogText(locale, `${base}.input_${i}`);
    if (text === `${base}.input_${i}`) break;
    inputs.push(text);
  }
  return { inputs, output: catalogText(locale, `${base}.output`) };
}

export const STAGE_HANDOFF: Record<StageMetaId, StageHandoff> = Object.fromEntries(
  STAGE_IDS.map((id) => [id, stageHandoff(id, "ko")]),
) as Record<StageMetaId, StageHandoff>;
