"use client";

// 단계 산출물 블록 (design 2026-10-24-flow-console-screen-design §4.4, 2026-12-14 보강).
// flow.spec.yaml stages[].outputs를 /api/flows가 그대로 투영한 데이터를 렌더한다 —
// 읽기 전용 서술이며 버튼·내비게이션·디스패치가 없다.
// 문구 정책: 산출물 문장은 스펙(SSOT)이 유일한 사본이므로 카탈로그로 복제하지 않고
// 데이터로 그린다(카탈로그 복제는 스펙 개정마다 드리프트한다). 라벨(산출물/Outputs)만
// ko·en 카탈로그가 맡고, 단계명은 기존 stageDisplay 해소(stageNames.*)를 재사용한다.
import { useTranslations } from "next-intl";
import { SectionToolbar } from "../../components/layout.tsx";
import type { BlueprintStage } from "./flows-view-lib.ts";
import { stageDisplay } from "./flow-graph.tsx";

export function StageOutputs({ stages }: { stages: BlueprintStage[] }) {
  const t = useTranslations("pages.flows.blueprint");
  const tp = useTranslations("pages.flows");
  // 산출물이 없는 단계는 제목도 목록도 그리지 않는다 — 빈 머리글은 없는 정보를 약속한다.
  const withOutputs = stages.filter((s) => s.outputs.length > 0);
  if (withOutputs.length === 0) return null;

  return (
    <section aria-label={t("outputsTitle")} className="market-section">
      <SectionToolbar title={t("outputsTitle")} />
      <div className="mt-1 flex flex-col gap-2">
        {withOutputs.map((s) => (
          <div key={s.id}>
            <h3 className="m-0 text-[length:var(--fs-body)] font-semibold">
              <code className="dd-item-id mr-1">{s.id}</code>
              {stageDisplay(s, tp)}
            </h3>
            <ul className="mt-1 mb-0 ml-4 list-disc text-[length:var(--fs-caption)]">
              {s.outputs.map((output) => (
                <li key={`${s.id}:${output}`} className="mb-0.5">
                  {output}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
