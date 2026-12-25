// 전파 표시 계층 (design 2026-12-12-s1-consistency §6.3, 결정 5 조각 1 ②) —
// 목록 칩(PropagationChip)과 리포트 패널(PropagationPanelView)을 ko·en 카탈로그로
// 렌더해 두 언어 모두에서 실제로 그려지는지 고정한다. 서버 계산·전이·사슬은
// sizing-propagation.test.ts가 맡고, 이 파일은 표시만 본다.
import { describe, expect, test } from "bun:test";
import type { PropagationItem } from "../../app/web-next/components/stages/market/types.ts";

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
const ko = (await import(`${WEB}/locales/ko.json`)).default as Record<string, any>;
const en = (await import(`${WEB}/locales/en.json`)).default as Record<string, any>;
const { PropagationChip, PropagationPanelView } = (await import(
  `${WEB}/components/stages/market/PropagationPanel.tsx`
)) as {
  PropagationChip: unknown;
  PropagationPanelView: unknown;
};
// 실제 빌더로 요약을 만든다 — 손으로 만든 퍼센트 값을 쓰면 단위 회귀(가중 평균이 소수로
// 남는 버그)를 화면 테스트가 그대로 통과시킨다. `cagrBase`는 소수(0.04), `bottomUpCagr`는
// 퍼센트(4)로 넣고, 화면이 두 값을 같은 `%`로 찍는지 본다.
const { buildPropagationSummary } = (await import(`${WEB}/lib/sizing-propagation.ts`)) as {
  buildPropagationSummary: (before: unknown, after: unknown) => Record<string, any>;
};

const render = (el: unknown, locale: "ko" | "en" = "ko") =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale, messages: locale === "ko" ? ko : en, now: new Date(), timeZone: "Asia/Seoul" },
      el,
    ),
  );

const chip = (
  counts: { needs_action: number; reference: number; rerun_started: number; open: number; top?: unknown } | null,
) => createElement(PropagationChip, { counts });

/** 앵커 $4B → $6B, 바텀업 CAGR 4 → 6%, 셀 가중 평균 0.04 → 0.06(소수) — 실제 빌더 경유. */
const SUMMARY = buildPropagationSummary(
  {
    matrix: {
      anchor: { total: 4 },
      consistency: { bottomUpCagr: 4 },
      baseline2026: { china: { seg_a: 100, seg_b: 0 }, apac_ex_china: { seg_a: 0, seg_b: 0 } },
      cagrBase: { china: { seg_a: 0.04, seg_b: 0 }, apac_ex_china: { seg_a: 0, seg_b: 0 } },
    },
  },
  {
    matrix: {
      anchor: { total: 6 },
      consistency: { bottomUpCagr: 6 },
      baseline2026: { china: { seg_a: 100, seg_b: 0 }, apac_ex_china: { seg_a: 0, seg_b: 0 } },
      cagrBase: { china: { seg_a: 0.06, seg_b: 0 }, apac_ex_china: { seg_a: 0, seg_b: 0 } },
    },
  },
);

const ACTION_ITEM: PropagationItem = {
  id: "item-action",
  industry_id: "ind-b",
  industry_name: "산업B",
  analysis_id: "an-b",
  root_change_id: "root-1",
  root_industry_id: "ind-a",
  root_industry_name: "산업A",
  changed_industry_id: "ind-a",
  changed_industry_name: "산업A",
  relation: "전방",
  kind: "action_needed",
  depth: 1,
  summary: SUMMARY as PropagationItem["summary"],
  state: "open",
  dismissed_reason: null,
  last_error: null,
  created_at: "2026-12-13T00:00:00.000Z",
  settled_at: null,
};

const REFERENCE_ITEM: PropagationItem = {
  ...ACTION_ITEM,
  id: "item-reference",
  industry_id: "ind-c",
  industry_name: "산업C",
  analysis_id: "an-c",
  relation: "후방",
  kind: "reference",
  depth: 1,
};

/** 사슬(깊이 2) 항목 — 값의 주인은 중간 산업 B, 원점은 A다. */
const CHAINED_ITEM: PropagationItem = {
  ...ACTION_ITEM,
  id: "item-chained",
  industry_id: "ind-h",
  industry_name: "산업H",
  analysis_id: "an-h",
  root_change_id: "root-9",
  root_industry_id: "ind-root",
  root_industry_name: "산업원점",
  changed_industry_id: "ind-mid",
  changed_industry_name: "산업중간",
  relation: "전전방",
  depth: 2,
};

/** 패널은 데이터·콜백만 받는 순수 뷰다 — 라벨은 카탈로그에서 직접 넘긴다. */
function panel(items: PropagationItem[], locale: "ko" | "en", canAct = true) {
  const m = (locale === "ko" ? ko : en).stages.s1.propagationPanel as Record<string, string>;
  return createElement(PropagationPanelView, {
    items,
    canAct,
    busyId: null,
    error: null,
    dismissCandidate: null,
    dismissReason: "",
    onStartDismiss: () => {},
    onCancelDismiss: () => {},
    onReasonChange: () => {},
    onRerun: () => {},
    onDismiss: () => {},
    title: m.title,
    actionNeededLabel: m.actionNeeded,
    referenceLabel: m.reference,
    rerunLabel: m.rerun,
    dismissLabel: m.dismiss,
    confirmDismissLabel: m.confirmDismiss,
    cancelLabel: m.cancel,
    reasonLabel: m.reasonLabel,
    reasonPlaceholder: m.reasonPlaceholder,
    anchorLabel: m.anchorLabel,
    bottomUpLabel: m.bottomUpLabel,
    weightedLabel: m.weightedLabel,
    stateOpenLabel: m.stateOpen,
    stateRerunStartedLabel: m.stateRerunStarted,
    stateFailedLabel: m.stateFailed,
    stateDoneLabel: m.stateDone,
    stateDismissedLabel: m.stateDismissed,
    closedHeading: (count: number) => m.closedHeading.replace("{count}", String(count)),
    originTrace: (originName: string) => m.originTrace.replace("{origin}", originName),
    gapEstimate: m.gapEstimate,
  });
}

describe("목록 칩 — ko·en (§6.3 ②)", () => {
  test("반영 필요가 있으면 노란 칩, 참고만 있으면 회색 칩", () => {
    const koHtml = render(chip({ needs_action: 1, reference: 0, rerun_started: 0, open: 1 }));
    expect(koHtml).toContain("연계 산업 변경 — 반영 필요");
    expect(koHtml).toContain("status-amber");
    const koRef = render(chip({ needs_action: 0, reference: 1, rerun_started: 0, open: 1 }));
    expect(koRef).toContain("연계 산업 변경 — 참고");
    expect(koRef).toContain("status-not-started");
    const enHtml = render(chip({ needs_action: 1, reference: 0, rerun_started: 0, open: 1 }), "en");
    expect(enHtml).toContain("Linked industry changed — update needed");
  });

  test("도구 설명은 원점·깊이·앵커·CAGR 앞뒤 값을 말한다(§6.3 목록 화면)", () => {
    const top = {
      origin_name: "산업A",
      depth: 1,
      anchor_from: 4,
      anchor_to: 6,
      cagr_from: 4,
      cagr_to: 6,
    };
    const koHtml = render(chip({ needs_action: 1, reference: 0, rerun_started: 0, open: 1, top }));
    expect(koHtml).toContain("산업A 보정(깊이 1)");
    expect(koHtml).toContain("4.00 → 6.00B");
    expect(koHtml).toContain("CAGR 4.00 → 6.00%");
    const enHtml = render(chip({ needs_action: 1, reference: 0, rerun_started: 0, open: 1, top }), "en");
    expect(enHtml).toContain("산업A corrected (depth 1)");
    // 숫자가 없으면 일반 문구로 돌아간다(지어내지 않는다).
    const bare = render(chip({ needs_action: 1, reference: 0, rerun_started: 0, open: 1, top: null }));
    expect(bare).toContain("원점 산업과 앞뒤 값은 리포트의 전파 패널에서 확인한 뒤");
  });

  test("열린 항목이 없으면 칩을 그리지 않는다", () => {
    expect(render(chip(null))).toBe("");
    expect(render(chip({ needs_action: 0, reference: 0, rerun_started: 0, open: 0 }))).toBe("");
  });
});

describe("리포트 전파 패널 — ko·en (§6.3 ②)", () => {
  test("원점 산업·관계·깊이·앞뒤 값이 ko에서 그려지고 반영·무시 버튼이 붙는다", () => {
    const html = render(panel([ACTION_ITEM], "ko"));
    expect(html).toContain("연계 산업 변경 — 전파");
    expect(html).toContain("산업A");
    expect(html).toContain("전방");
    expect(html).toContain("4.00 → 6.00");
    expect(html).toContain("재분석으로 반영");
    expect(html).toContain("무시");
    expect(html).toContain('data-testid="propagation-item-action_needed"');
  });

  test("두 CAGR이 같은 퍼센트 단위로 그려진다 — 가중 평균이 100배 작게 보이지 않는다(H1)", () => {
    const html = render(panel([ACTION_ITEM], "ko"));
    // 같은 변경(4%→6%)이 두 줄에서 같은 크기로 보인다.
    expect(html).toContain("바텀업 CAGR 4.00 → 6.00%");
    expect(html).toContain("셀 가중 평균 CAGR 4.00 → 6.00%");
    expect(html).not.toContain("0.00 → 0.10%");
  });

  test("en 카탈로그도 같은 항목을 영어로 그린다", () => {
    const html = render(panel([ACTION_ITEM], "en"), "en");
    expect(html).toContain("Linked industry changed — propagation");
    expect(html).toContain("Update needed");
    expect(html).toContain("Reflect by re-analysing");
    expect(html).toContain("Dismiss");
    expect(html).toContain("4.00 → 6.00");
    expect(html).toContain("Cell-weighted mean CAGR 4.00 → 6.00%");
  });

  test("상태 칩이 상태를 말한다 — 열림·재분석 중·실패 (§6.3 '상태')", () => {
    expect(render(panel([ACTION_ITEM], "ko"))).toContain('data-testid="propagation-state-open"');
    const rerunning = render(panel([{ ...ACTION_ITEM, state: "rerun_started" }], "ko"));
    expect(rerunning).toContain('data-testid="propagation-state-rerun_started"');
    expect(rerunning).toContain("재분석 중");
    // 실패는 별도 상태가 아니라 rerun_started + last_error다.
    const failed = render(panel([{ ...ACTION_ITEM, state: "rerun_started", last_error: "LLM 미설정" }], "ko"));
    expect(failed).toContain('data-testid="propagation-state-failed"');
    expect(failed).toContain("실패");
    expect(failed).toContain("LLM 미설정");
  });

  test("참고(공급자 방향) 항목은 회색 안내 · 재분석 버튼 없음 · 무시는 있다", () => {
    const html = render(panel([REFERENCE_ITEM], "ko"));
    expect(html).toContain('data-testid="propagation-item-reference"');
    expect(html).toContain("참고");
    expect(html).not.toContain("재분석으로 반영");
    // 서버는 열린 항목이면 방향과 무관하게 닫으므로 무시는 있어야 한다(없으면 영영 열림).
    expect(html).toContain("무시");
  });

  test("사슬(깊이 2) 항목은 값의 주인을 밝히고 원점은 따로 적는다", () => {
    const html = render(panel([CHAINED_ITEM], "ko"));
    expect(html).toContain('data-testid="propagation-changed"');
    expect(html).toContain("산업중간");
    expect(html).toContain('data-testid="propagation-origin"');
    expect(html).toContain("원점 산업원점의 변경이 사슬로 이어졌습니다");
    // 깊이 1 항목은 원점 문장을 반복하지 않는다.
    expect(render(panel([ACTION_ITEM], "ko"))).not.toContain('data-testid="propagation-origin"');
  });

  test("격차 예측은 추정으로 표시되고 문구는 재분석 후 확인이다 (§6.3)", () => {
    const html = render(panel([ACTION_ITEM], "ko"));
    expect(html).toContain('data-testid="propagation-gap-estimate"');
    expect(html).toContain("추정입니다 — 재분석 후 확인");
    const enHtml = render(panel([ACTION_ITEM], "en"), "en");
    expect(enHtml).toContain("is an estimate — verify after re-analysis");
  });

  test("닫힌 항목(done·dismissed)은 사라지지 않고 접힌 목록에 상태와 함께 남는다", () => {
    const html = render(
      panel(
        [
          { ...ACTION_ITEM, id: "i-done", state: "done" },
          { ...ACTION_ITEM, id: "i-dismissed", state: "dismissed", dismissed_reason: "영향 없음" },
        ],
        "ko",
      ),
    );
    expect(html).toContain('data-testid="propagation-closed"');
    expect(html).toContain("정리된 알림 2건");
    expect(html).toContain("반영됨");
    expect(html).toContain("무시됨");
    expect(html).toContain("영향 없음");
    // 살아 있는 항목이 없으면 섹션 제목만 남고 행동 버튼은 없다.
    expect(html).not.toContain("재분석으로 반영");
  });

  test("열린 항목이 하나도 없으면 패널 자체가 렌더되지 않는다", () => {
    expect(render(panel([], "ko"))).toBe("");
  });

  test("권한이 없으면 행동 버튼 없이 알림만 보인다", () => {
    const html = render(panel([ACTION_ITEM], "ko", false));
    expect(html).toContain("연계 산업 변경 — 전파");
    expect(html).not.toContain("재분석으로 반영");
    expect(html).not.toContain("무시");
  });
});
