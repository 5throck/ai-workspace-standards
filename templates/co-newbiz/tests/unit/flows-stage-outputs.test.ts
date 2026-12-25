// @version 1.0.0
// 단계 산출물 블록 (design 2026-10-24-flow-console-screen-design §4.4, 2026-12-14).
// flow.spec.yaml stages[].outputs를 /api/flows가 그대로 투영하고, 콘솔은 이를
// 데이터로 렌더한다 — 라벨(산출물/Stage outputs)만 ko·en 카탈로그가 맡는다.
// 검증 범위: 라벨(양 로케일)·항목 원문 그대로·단계별 h3 제목(섹션 제목은 h2)·
// 산출물 없는 단계는 아무것도 그리지 않음(빈 블록 포함)·읽기 전용(버튼 없음).
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const WEB = "../../app/web-next";
const { renderToStaticMarkup } = (await import(`${WEB}/node_modules/react-dom/server.js`)) as {
  renderToStaticMarkup: (el: unknown) => string;
};
const { createElement } = (await import(`${WEB}/node_modules/react/index.js`)) as {
  createElement: (type: unknown, props: unknown, ...c: unknown[]) => unknown;
};
const { NextIntlClientProvider } = (await import(`${WEB}/node_modules/next-intl`)) as {
  NextIntlClientProvider: unknown;
};
import ko from "../../app/web-next/locales/ko.json";
import en from "../../app/web-next/locales/en.json";
import { SPEC_STAGES } from "../../app/web-next/lib/spec-activities.generated.ts";
import type { BlueprintStage } from "../../app/web-next/app/flows/flows-view-lib.ts";

// The view module is imported dynamically (the render-test convention here):
// the root tsconfig has no JSX setting, so a static import of a .tsx would fail
// the typecheck baseline while the runtime resolves it fine.
const { StageOutputs } = (await import(`${WEB}/app/flows/stage-outputs.tsx`)) as {
  StageOutputs: (props: { stages: BlueprintStage[] }) => unknown;
};

type Catalog = Record<string, unknown>;
const lookup = (catalog: Catalog, key: string): unknown =>
  key
    .split(".")
    .reduce<unknown>((acc, k) => (acc !== null && typeof acc === "object" ? (acc as Catalog)[k] : undefined), catalog);

function stage(over: Partial<BlueprintStage> & Pick<BlueprintStage, "id">): BlueprintStage {
  return {
    name: "시장분석",
    applicableTracks: ["greenfield", "brownfield"],
    outputs: [],
    requiredArtifacts: [],
    activities: [],
    ...over,
  };
}

function render(stages: BlueprintStage[], locale: "ko" | "en" = "ko"): string {
  return renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale, messages: locale === "ko" ? ko : en, now: new Date(), timeZone: "Asia/Seoul" },
      createElement(StageOutputs, { stages }),
    ),
  );
}

const S1 = stage({
  id: "S1",
  name: SPEC_STAGES.find((s) => s.id === "S1")!.name,
  outputs: SPEC_STAGES.find((s) => s.id === "S1")!.outputs ?? [],
});
const S2 = stage({
  id: "S2",
  name: SPEC_STAGES.find((s) => s.id === "S2")!.name,
  outputs: SPEC_STAGES.find((s) => s.id === "S2")!.outputs ?? [],
});

describe("StageOutputs — 단계 산출물 렌더", () => {
  test("ko: 섹션 라벨은 h2, 단계 제목은 h3 — 항목은 스펙 원문 그대로", () => {
    const html = render([S1, S2]);
    expect(html).toContain(`aria-label="${lookup(ko as Catalog, "pages.flows.blueprint.outputsTitle")}"`);
    expect(html).toContain("<h2>단계 산출물</h2>");
    expect(html).toContain("<h3");
    // 단계명은 기존 stageDisplay 해소(stageNames.*)를 재사용한다.
    expect(html).toContain(lookup(ko as Catalog, "pages.flows.stageNames.S1") as string);
    expect(html).toContain(lookup(ko as Catalog, "pages.flows.stageNames.S2") as string);
    // 스펙 산출물 문장은 데이터 그대로 — 콘솔이 문구를 만들지 않는다.
    for (const output of S1.outputs) expect(html).toContain(output.replace(/&/g, "&amp;"));
    expect(html).toContain(String(S2.outputs[0]));
    // 목록 항목 수 = 두 단계 산출물 합계(읽기 전용 <li>, 버튼·링크 없음).
    expect(html.split("<li").length - 1).toBe(S1.outputs.length + S2.outputs.length);
    expect(html).not.toContain("<button");
    expect(html).not.toContain("<a ");
  });

  test("en: 라벨과 단계명은 영어 카탈로그, 산출물 문장은 스펙 원문(데이터) 유지", () => {
    const html = render([S1], "en");
    expect(html).toContain("<h2>Stage outputs</h2>");
    expect(html).toContain(lookup(en as Catalog, "pages.flows.stageNames.S1") as string);
    // 카탈로그로 복제하지 않는 결정의 핀 — 데이터는 그대로 한국어 문장이다.
    expect(html).toContain(String(S1.outputs[0]));
    expect(lookup(ko as Catalog, "pages.flows.blueprint.outputsTitle")).toBe("단계 산출물");
    expect(lookup(en as Catalog, "pages.flows.blueprint.outputsTitle")).toBe("Stage outputs");
  });

  test("산출물이 없는 단계는 제목도 목록도 그리지 않는다", () => {
    expect(render([stage({ id: "S3", outputs: [] })])).toBe("");
    const html = render([stage({ id: "S3", outputs: [] }), S1]);
    expect(html).not.toContain("S3");
    expect(html).toContain(String(S1.outputs[0]));
  });

  test("블루프린트 뷰는 필터된 단계를 산출물 블록으로 넘긴다", () => {
    const src = readFileSync(join(import.meta.dirname, "../../app/web-next/app/flows/blueprint-view.tsx"), "utf8");
    expect(src).toContain('import { StageOutputs } from "./stage-outputs.tsx"');
    expect(src).toContain("<StageOutputs stages={visibleStages} />");
    expect(src).toContain("visibleStages");
  });
});
