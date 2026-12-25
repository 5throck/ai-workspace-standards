// 일괄 반영 패널 (design 2026-12-12-s1-consistency §6.6, §6.8 지연 조각 ①②) —
// 선택 목록과 산업별 진행(대기·진행·완료·실패 + 실패 사유)을 ko·en 카탈로그로 렌더해
// 두 언어 모두에서 실제로 그려지는지 고정한다. 서버 쪽(제출·상태·차단기)은
// sizing-propagation-batch.test.ts가 맡고, 이 파일은 표시만 본다.
import { describe, expect, test } from "bun:test";
import type { PropagationBatch, PropagationItem } from "../../app/web-next/components/stages/market/types.ts";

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
const ko = (await import(`${WEB}/locales/ko.json`)).default as Record<string, unknown>;
const en = (await import(`${WEB}/locales/en.json`)).default as Record<string, unknown>;
const { PropagationBatchPanel } = (await import(`${WEB}/components/stages/market/PropagationBatchPanel.tsx`)) as {
  PropagationBatchPanel: unknown;
};

const render = (el: unknown, locale: "ko" | "en" = "ko") =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale, messages: locale === "ko" ? ko : en, now: new Date(), timeZone: "Asia/Seoul" },
      el,
    ),
  );

const actionItem = (id: string, industryName: string): PropagationItem => ({
  id,
  industry_id: `ind-${id}`,
  industry_name: industryName,
  analysis_id: `an-${id}`,
  root_change_id: `root-${id}`,
  root_industry_id: "ind-origin",
  root_industry_name: "원점",
  changed_industry_id: "ind-origin",
  changed_industry_name: "원점",
  relation: "전방",
  kind: "action_needed",
  depth: 1,
  summary: { anchor: { from: 1, to: 2 }, bottomUpCagr: { from: 1, to: 2 }, weightedCagr: { from: 1, to: 2 } },
  state: "open",
  dismissed_reason: null,
  last_error: null,
  created_at: "2026-12-14T00:00:00.000Z",
  settled_at: null,
});

const BATCH: PropagationBatch = {
  id: "batch-1",
  created_by: "analyst",
  created_at: "2026-12-14T00:00:00.000Z",
  industry_count: 2,
  item_count: 2,
  estimated_llm_calls: 150,
  cost_cap_llm_calls: 375,
  states: { waiting: 0, running: 1, done: 1, failed: 0 },
  rows: [
    {
      analysis_id: "an-a",
      industry_id: "ind-a",
      industry_name: "산업A",
      job_id: "job-a",
      job_status: "running",
      state: "running",
      attempt: 1,
      items: [
        {
          id: "item-a",
          state: "rerun_started",
          relation: "전방",
          depth: 1,
          origin_industry_id: "ind-origin",
          origin_industry_name: "원점",
          last_error: null,
        },
      ],
      last_error: null,
    },
    {
      analysis_id: "an-b",
      industry_id: "ind-b",
      industry_name: "산업B",
      job_id: "job-b",
      job_status: "failed",
      state: "failed",
      attempt: 1,
      items: [
        {
          id: "item-b",
          state: "rerun_started",
          relation: "전방",
          depth: 1,
          origin_industry_id: "ind-origin",
          origin_industry_name: "원점",
          last_error: "LLM 호출 실패 — 3단계",
        },
      ],
      last_error: "LLM 호출 실패 — 3단계",
    },
  ],
};

describe("일괄 반영 패널 — 선택 목록", () => {
  test("ko: 상한 문구(5)와 열린 반영 필요 항목이 체크박스로 그려진다", () => {
    const html = render(
      createElement(PropagationBatchPanel, {
        items: [actionItem("item-a", "산업A"), actionItem("item-b", "산업B")],
        batch: null,
        canAct: true,
      }),
      "ko",
    );
    expect(html).toContain("일괄 반영");
    expect(html).toContain("최대 5개 산업");
    expect(html).toContain("산업A");
    expect(html).toContain('type="checkbox"');
    expect(html).toContain('data-testid="propagation-batch"');
  });

  test("en: 같은 키가 영어로 렌더된다", () => {
    const html = render(
      createElement(PropagationBatchPanel, {
        items: [actionItem("item-a", "산업A")],
        batch: null,
        canAct: true,
      }),
      "en",
    );
    expect(html).toContain("Batch reflection");
    expect(html).toContain("At most 5 industries");
    expect(html).toContain("Reflect all (0)");
  });

  test("읽기 전용(viewer)은 선택 UI 없이 상태만 그린다", () => {
    const html = render(
      createElement(PropagationBatchPanel, {
        items: [actionItem("item-a", "산업A")],
        batch: BATCH,
        canAct: false,
      }),
      "ko",
    );
    expect(html).not.toContain('type="checkbox"');
    expect(html).toContain("propagation-batch-status");
  });
});

describe("일괄 반영 패널 — 산업별 진행", () => {
  test("ko: 진행·실패 행과 실패 사유가 그려진다", () => {
    const html = render(
      createElement(PropagationBatchPanel, {
        items: [],
        batch: BATCH,
        canAct: true,
      }),
      "ko",
    );
    expect(html).toContain("진행");
    expect(html).toContain("완료");
    expect(html).toContain("실패");
    expect(html).toContain("LLM 호출 실패 — 3단계");
    expect(html).toContain("150");
    expect(html).toContain("375");
    expect(html).toContain('data-testid="propagation-batch-row-running"');
    expect(html).toContain('data-testid="propagation-batch-row-failed"');
  });

  test("en: 상태 어휘가 영어로 나온다", () => {
    const html = render(
      createElement(PropagationBatchPanel, {
        items: [],
        batch: BATCH,
        canAct: true,
      }),
      "en",
    );
    expect(html).toContain("Running");
    expect(html).toContain("Done");
    expect(html).toContain("Failed");
    expect(html).toContain("Estimated ceiling for this batch: 150 calls (batch cap 375)");
  });

  test("아무 항목도 배치도 없으면 아무것도 그리지 않는다", () => {
    const html = render(createElement(PropagationBatchPanel, { items: [], batch: null, canAct: true }), "ko");
    expect(html).toBe("");
  });
});
