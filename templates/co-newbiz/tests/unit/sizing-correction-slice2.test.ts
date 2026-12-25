/**
 * 조각 2의 화면·순수 함수 — design 2026-12-12-s1-consistency §5.7, §5.4, §5.5,
 * §5.3b. 서버 계산은 sizing-correction.test.ts가 맡는다. 여기서 고정하는 것:
 *
 *  1. `buildCorrectionChanges` — 사람이 바꾼 칸만 실리고, 화면 %가 저장 단위
 *     (성장률 소수)로 접히며, 밴드는 **두 경계가 모두** 있을 때만 실린다.
 *  2. 미리보기 셀 표 — CAGR·밴드의 전 → 후가 그려진다(§5.5 셀 표).
 *  3. 변경 이력 화면 — 저장된 `corrections`만 읽어 누가·언제·사유·각 변경의
 *     앞뒤·재정규화·재계산 값을 그린다(§5.4, 새 저장소 없음).
 *  4. 보정 전 생성 표시 — 보정된 버전에서만, §5.3b가 지목한 자리(서술·제안)에.
 *  5. 셀 편집기 — 권역×세그먼트마다 CAGR·밴드 입력과 오버라이드 표식.
 */
import { describe, expect, test } from "bun:test";
import type { CorrectionPreview, MatrixCorrectionRecord, SizingMatrix } from "../../app/web-next/lib/market-sizing.ts";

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
const { CorrectionPreviewView } = (await import(`${WEB}/components/stages/market/SizingCorrectionPreview.tsx`)) as {
  CorrectionPreviewView: unknown;
};
const { CorrectionHistory, collectCorrectionRecords } = (await import(
  `${WEB}/components/stages/market/CorrectionHistory.tsx`
)) as {
  CorrectionHistory: unknown;
  collectCorrectionRecords: (
    v: Array<{ version_no: number; payload: { matrix?: SizingMatrix } | null }>,
  ) => MatrixCorrectionRecord[];
};
const { PreCorrectionNotice, hasCorrections } = (await import(
  `${WEB}/components/stages/market/PreCorrectionNotice.tsx`
)) as {
  PreCorrectionNotice: unknown;
  hasCorrections: (m: SizingMatrix) => boolean;
};
const { CorrectionCellEditor } = (await import(`${WEB}/components/stages/market/SizingCorrectionCellEditor.tsx`)) as {
  CorrectionCellEditor: unknown;
};
const { cellKey } = await import(`${WEB}/lib/sizing-correction-cell-draft.ts`);
const { buildCorrectionChanges } = (await import(`${WEB}/components/stages/market/useSizingCorrection.ts`)) as {
  buildCorrectionChanges: (
    m: SizingMatrix,
    d: {
      anchor: string;
      weights: Record<string, string>;
      mix: Record<string, Record<string, string>>;
      reason: string;
      cells: { cagr: Record<string, string>; bandDown: Record<string, string>; bandUp: Record<string, string> };
    },
  ) => Array<Record<string, unknown>>;
};

function render(messages: Record<string, unknown>, el: unknown, locale: "ko" | "en" = "ko"): string {
  return renderToStaticMarkup(
    createElement(NextIntlClientProvider, { locale, messages, now: new Date(), timeZone: "Asia/Seoul" }, el),
  );
}

type Draft = {
  anchor: string;
  weights: Record<string, string>;
  mix: Record<string, Record<string, string>>;
  reason: string;
  cells: {
    cagr: Record<string, string>;
    bandDown: Record<string, string>;
    bandUp: Record<string, string>;
    bandRemove?: Record<string, boolean>;
  };
};

const emptyDraft = (): Draft => ({
  anchor: "",
  weights: {},
  mix: {},
  reason: "",
  cells: { cagr: {}, bandDown: {}, bandUp: {}, bandRemove: {} },
});

function matrix(over: Partial<SizingMatrix> = {}): SizingMatrix {
  return {
    industryLabel: "slice2",
    provenance: "llm-estimate",
    segments: [
      { code: "seg_a", label: "세그먼트A" },
      { code: "seg_b", label: "세그먼트B" },
    ],
    anchor: { sources: [], total: 4 },
    regions: [
      { code: "china", label: "중국", weight: 50, mix: { seg_a: 50, seg_b: 50 }, adjustment: "" },
      { code: "apac_ex_china", label: "아시아", weight: 50, mix: { seg_a: 50, seg_b: 50 }, adjustment: "" },
    ],
    baseline2026: {
      china: { seg_a: 1, seg_b: 1 },
      apac_ex_china: { seg_a: 1, seg_b: 1 },
    },
    cagrBase: {
      china: { seg_a: 0.05, seg_b: 0.05 },
      apac_ex_china: { seg_a: 0.05, seg_b: 0.05 },
    },
    chainGrade: { grade: "C", statisticalHops: 0, note: "" },
    chainDirection: { position: "midstream", note: "", relatedIndustries: [] },
    qualitative: { opportunityFactors: [], riskFactors: [] },
    consistency: { bottomUpCagr: 5, topDownCagr: 0, tolerance: "" },
    crossValidation: [],
    limitations: [],
    ...over,
  } as SizingMatrix;
}

const preview = (over: Partial<CorrectionPreview> = {}): CorrectionPreview => ({
  base_version_no: 1,
  new_version_no: 2,
  anchor: { from: 4, to: 4 },
  regions: [],
  segments: [
    { code: "seg_a", label: "세그먼트A" },
    { code: "seg_b", label: "세그먼트B" },
  ],
  cells: [
    {
      region: "china",
      segment: "seg_a",
      from: 1,
      to: 1,
      cagr: 0.08,
      cagrFrom: 0.05,
      proj2030From: 1.215,
      proj2030To: 1.36,
      band: { from: null, to: { down: 0.02, up: 0.12 } },
    },
    {
      region: "china",
      segment: "seg_b",
      from: 1,
      to: 1,
      cagr: 0.05,
      cagrFrom: 0.05,
      proj2030From: 1.215,
      proj2030To: 1.215,
    },
  ],
  summary: {
    total2026From: 4,
    total2026To: 4,
    total2030From: 4.86,
    total2030To: 4.9,
    bottomUpCagrFrom: 5,
    bottomUpCagrTo: 6.1,
    externalGapFrom: null,
    externalGapTo: null,
    calibrationTriggeredFrom: false,
    calibrationTriggeredTo: false,
    loopStateChanged: false,
  },
  changes: [],
  consistency: [],
  ...over,
});

const record = (over: Partial<MatrixCorrectionRecord> = {}): MatrixCorrectionRecord => ({
  seq: 1,
  version_no: 2,
  at: "2026-12-13T04:05:06.000Z",
  by: "corr-analyst",
  reason: "중국 실제 점유율 리서치 반영",
  changes: [
    {
      kind: "weight",
      region: "china",
      from: 50,
      to: 60,
      renormalized: [{ region: "apac_ex_china", from: 50, to: 40 }],
    },
    {
      kind: "band",
      region: "china",
      segment: "seg_a",
      from: 0.025,
      to: 0.02,
      band: { from: { down: 0.025, up: 0.0775 }, to: { down: 0.02, up: 0.12 }, fromOverride: false },
    },
  ],
  ...over,
});

describe("buildCorrectionChanges — 바뀐 칸만, % → 저장 단위 (§5.2·§5.7 조각 2)", () => {
  test("화면 %가 성장률 소수로 접히고, 밴드는 두 경계가 모두 있을 때만 실린다", () => {
    const m = matrix();
    const draft = emptyDraft();
    draft.cells.cagr[cellKey("china", "seg_a")] = "8.1";
    draft.cells.bandDown[cellKey("china", "seg_a")] = "2";
    draft.cells.bandUp[cellKey("china", "seg_a")] = "12";
    const changes = buildCorrectionChanges(m, draft);
    expect(changes).toEqual([
      { kind: "cagr", region: "china", segment: "seg_a", to: 0.081 },
      { kind: "band", region: "china", segment: "seg_a", down: 0.02, up: 0.12 },
    ]);
    // 8.1%는 0.081이다 — 부동소수 잔재(0.08100000000000002)를 저장하지 않는다.
    expect((changes[0] as { to: number }).to).toBe(0.081);
  });

  test("바꾸지 않은 값·한쪽 경계만 있는 밴드·빈 입력은 실리지 않는다", () => {
    const m = matrix();
    const draft = emptyDraft();
    draft.cells.cagr[cellKey("china", "seg_a")] = "5"; // 저장 값과 같다
    draft.cells.bandDown[cellKey("china", "seg_b")] = "1"; // 상한이 없다
    draft.anchor = "4"; // 저장 값과 같다
    expect(buildCorrectionChanges(m, draft)).toEqual([]);
    // 기본 밴드(0.5c–1.55c = 2.5%–7.75%)와 같은 두 경계도 변경이 아니다.
    const sameAsDefault = emptyDraft();
    sameAsDefault.cells.bandDown[cellKey("china", "seg_a")] = "2.5";
    sameAsDefault.cells.bandUp[cellKey("china", "seg_a")] = "7.75";
    expect(buildCorrectionChanges(m, sameAsDefault)).toEqual([]);
  });
});

describe("미리보기 — CAGR·밴드의 전 → 후 (§5.5, §5.7 조각 2)", () => {
  test("CAGR 칸은 전 → 후를 보이고, 밴드 열은 오버라이드가 있는 표에서만 생긴다", () => {
    const html = render(
      { ...ko },
      createElement(CorrectionPreviewView, { preview: preview(), segments: preview().segments }),
    );
    expect(html).toContain("8.00%"); // 후 — CAGR 칸은 프로젝트 표준 두 자리 %
    expect(html).toContain("(← 5.00%)"); // 전
    expect(html).toContain("밴드(비관~낙관)"); // 열 제목
    expect(html).toContain("2.00% ~ 12.00%"); // 오버라이드 후
    expect(html).toContain("기본 밴드"); // 오버라이드가 없던 쪽
  });

  test("오버라이드가 하나도 없으면 밴드 열을 만들지 않는다 — 빈 열로 표를 넓히지 않는다", () => {
    const p = preview();
    p.cells = p.cells.map(({ band: _band, ...rest }) => rest);
    const html = render({ ...ko }, createElement(CorrectionPreviewView, { preview: p, segments: p.segments }));
    expect(html).not.toContain("밴드(비관~낙관)");
  });
});

describe("변경 이력 — 저장된 기록만 읽는다 (§5.4, 새 저장소 없음)", () => {
  test("collectCorrectionRecords는 버전들을 합쳐 최신 순으로 돌려준다(누적 목록의 성질)", () => {
    const r1 = record({ seq: 1, version_no: 2 });
    const r2 = record({ seq: 2, version_no: 3, at: "2026-12-13T06:00:00.000Z" });
    // 누적: v3의 기록은 [r1, r2], v2의 기록은 [r1] — version_no로 한 번만 센다.
    const out = collectCorrectionRecords([
      { version_no: 3, payload: { matrix: matrix({ corrections: [r1, r2] }) } },
      { version_no: 2, payload: { matrix: matrix({ corrections: [r1] }) } },
      { version_no: 1, payload: null },
    ]);
    expect(out.map((r) => r.version_no)).toEqual([3, 2]);
    expect(collectCorrectionRecords([{ version_no: 1, payload: { matrix: matrix() } }])).toEqual([]);
  });

  test("화면은 누가·언제·사유·각 변경의 앞뒤·재정규화·재계산 값을 그린다", () => {
    const html = render(
      { ...ko },
      createElement(CorrectionHistory, {
        versions: [{ version_no: 2, payload: { matrix: matrix({ corrections: [record()] }) } }],
      }),
    );
    expect(html).toContain("사람 보정 이력 1건");
    expect(html).toContain("corr-analyst"); // 누가
    expect(html).toContain("2026-12-13 04:05"); // 언제
    expect(html).toContain("중국 실제 점유율 리서치 반영"); // 사유
    expect(html).toContain("중국: 50 → 60"); // 가중치 앞뒤
    expect(html).toContain("아시아 50 → 40"); // 재정규화 목록
    expect(html).toContain("기본 밴드 2.50% ~ 7.75%"); // 밴드 앞(기본 밴드에서 출발)
    expect(html).toContain("2.00% ~ 12.00%"); // 밴드 뒤
    expect(html).toContain("바텀업 CAGR"); // 재계산된 값 목록
    expect(html).toContain("읽기 전용입니다"); // 읽기 전용 안내 — 새 저장소가 아니다
  });

  test("보정이 없는 분석에서는 아무것도 그리지 않는다", () => {
    const html = render(
      { ...ko },
      createElement(CorrectionHistory, { versions: [{ version_no: 1, payload: { matrix: matrix() } }] }),
    );
    expect(html).toBe("");
  });

  test("영어 카탈로그에도 같은 표제와 열이 있다(ko가 마스터)", () => {
    const html = render(
      { ...en },
      createElement(CorrectionHistory, {
        versions: [{ version_no: 2, payload: { matrix: matrix({ corrections: [record()] }) } }],
      }),
      "en",
    );
    expect(html).toContain("Human correction history (1)");
    expect(html).toContain("Recomputed:");
  });
});

describe("보정 전 생성 표시 (§5.3b·§5.7 조각 2)", () => {
  test("보정된 버전에서만 참이고, 표시는 서술·제안 두 자리에 문구가 있다", () => {
    const corrected = matrix({ corrections: [record()] });
    expect(hasCorrections(corrected)).toBe(true);
    expect(hasCorrections(matrix())).toBe(false);
    const narrative = render({ ...ko }, createElement(PreCorrectionNotice, { variant: "narrative" }));
    expect(narrative).toContain("보정 전 생성");
    expect(narrative).toContain("다음 재분석에서 새 수치로 다시 생성됩니다");
    const proposals = render({ ...ko }, createElement(PreCorrectionNotice, { variant: "proposals" }));
    expect(proposals).toContain("제안은 이 버전의 보정 이전 수치를 근거로");
    // 두 자리의 표시는 서로 다른 문장이다 — 같은 말을 두 번 하지 않는다.
    expect(narrative).not.toBe(proposals);
  });
});

describe("셀 편집기 — CAGR·밴드 입력 (§5.7 조각 2)", () => {
  test("권역×세그먼트마다 세 입력이 있고, 기존 오버라이드는 표식이 붙는다", () => {
    const m = matrix({ bandOverrides: { "china|seg_a": { down: 0.02, up: 0.12 } } });
    const html = render(
      { ...ko },
      createElement(CorrectionCellEditor, {
        matrix: m,
        values: { cagr: {}, bandDown: {}, bandUp: {} },
        onChangeCagr: () => {},
        onChangeBandDown: () => {},
        onChangeBandUp: () => {},
        onToggleBandRemove: () => {},
      }),
    );
    // 2 권역 × 2 세그먼트 = 셀 4개 × (CAGR·하한·상한) = 입력 12개.
    expect((html.match(/type="number"/g) ?? []).length).toBe(12);
    expect((html.match(/밴드 하한\(%\)/g) ?? []).length).toBe(1 + 4); // 열 제목 + 입력별 aria-label
    expect((html.match(/<input[^>]*aria-label="/g) ?? []).length).toBe(12); // 입력마다 접근 가능한 이름
    // 저장된 오버라이드의 값이 placeholder로 보이고 표식이 붙는다.
    expect(html).toContain("오버라이드");
    // 저장된 오버라이드 0.02·0.12가 placeholder(2.00·12.00)로 보인다 — 표시 정밀도는
    // 프로젝트 표준(lib/format.ts PCT_DECIMALS)을 따른다.
    expect(html).toContain('placeholder="2.00"');
    expect(html).toContain('placeholder="12.00"');
    // 저장 CAGR 0.05가 placeholder(5.00)다 — 빈 입력이 곧 "변경 없음"이다.
    expect(html).toContain('placeholder="5.00"');
  });
});

describe("밴드 오버라이드 제거 — 편집기·초안·미리보기·이력 (§10.8, DEC-20261214-02)", () => {
  const overridden = () => matrix({ bandOverrides: { "china|seg_a": { down: 0.02, up: 0.12 } } });

  test("제거 동작은 오버라이드가 있는 칸에만 있다 — 없는 칸에 지울 것이 없다", () => {
    const html = render(
      { ...ko },
      createElement(CorrectionCellEditor, {
        matrix: overridden(),
        values: { cagr: {}, bandDown: {}, bandUp: {} },
        onChangeCagr: () => {},
        onChangeBandDown: () => {},
        onChangeBandUp: () => {},
        onToggleBandRemove: () => {},
      }),
    );
    // 오버라이드 1칸 = 제거 버튼 1개(4칸 전부에 붙지 않는다).
    expect((html.match(/오버라이드 제거/g) ?? []).length).toBe(1);
    // 제거를 세운 칸은 취소 버튼으로 바뀐다 — 같은 버튼이 두 상태를 말한다.
    const staged = render(
      { ...ko },
      createElement(CorrectionCellEditor, {
        matrix: overridden(),
        values: { cagr: {}, bandDown: {}, bandUp: {}, bandRemove: { [cellKey("china", "seg_a")]: true } },
        onChangeCagr: () => {},
        onChangeBandDown: () => {},
        onChangeBandUp: () => {},
        onToggleBandRemove: () => {},
      }),
    );
    expect(staged).toContain("제거 취소");
    expect(staged).toContain('aria-pressed="true"');
    // 영어 카탈로그에도 같은 동작이 있다(ko가 마스터).
    const enHtml = render(
      { ...en },
      createElement(CorrectionCellEditor, {
        matrix: overridden(),
        values: { cagr: {}, bandDown: {}, bandUp: {} },
        onChangeCagr: () => {},
        onChangeBandDown: () => {},
        onChangeBandUp: () => {},
        onToggleBandRemove: () => {},
      }),
      "en",
    );
    expect(enHtml).toContain("Remove override");
  });

  test("초안 — 제거가 서면 band_remove 하나만 실리고, 경계 입력·오버라이드 없는 칸의 표식은 실리지 않는다", () => {
    const m = overridden();
    const draft = emptyDraft();
    draft.cells.bandRemove = { [cellKey("china", "seg_a")]: true };
    expect(buildCorrectionChanges(m, draft)).toEqual([{ kind: "band_remove", region: "china", segment: "seg_a" }]);
    // 같은 칸에 경계를 함께 입력해도 set은 실리지 않는다 — 한 칸에 두 결정을 섞지 않는다.
    draft.cells.bandDown[cellKey("china", "seg_a")] = "2";
    draft.cells.bandUp[cellKey("china", "seg_a")] = "12";
    expect(buildCorrectionChanges(m, draft)).toEqual([{ kind: "band_remove", region: "china", segment: "seg_a" }]);
    // 오버라이드가 없는 칸의 제거 표식은 서버가 400으로 거부할 요청이다 — 화면이 만들지 않는다.
    const noOverride = emptyDraft();
    noOverride.cells.bandRemove = { [cellKey("china", "seg_b")]: true };
    expect(buildCorrectionChanges(matrix(), noOverride)).toEqual([]);
  });

  test("미리보기 — 제거된 칸은 유도 밴드(기본 밴드)로 돌아가고, 변경 목록은 제거라고 적는다", () => {
    const p = preview({
      cells: [
        {
          region: "china",
          segment: "seg_a",
          from: 1,
          to: 1,
          cagr: 0.05,
          cagrFrom: 0.05,
          proj2030From: 1.215,
          proj2030To: 1.215,
          band: { from: { down: 0.02, up: 0.12 }, to: null },
        },
      ],
      changes: [
        {
          kind: "band_remove",
          region: "china",
          segment: "seg_a",
          from: 0.02,
          removed: true,
          band: { from: { down: 0.02, up: 0.12 }, to: null, fromOverride: true },
        },
      ],
    });
    const html = render({ ...ko }, createElement(CorrectionPreviewView, { preview: p, segments: p.segments }));
    // 셀의 밴드 열: 뒤가 "기본 밴드"(유도 밴드)이고 앞이 지운 오버라이드다.
    expect(html).toContain(">기본 밴드</strong>");
    expect(html).toContain("(← 2.00% ~ 12.00%)");
    // 변경 목록이 제거를 말한다 — set(2.0% ~ 12.0%)으로 읽히지 않는다.
    expect(html).toContain("변경 목록");
    expect(html).toContain("밴드 제거");
    expect(html).toContain("2.00% ~ 12.00% → 제거(기본 밴드로)");
    expect(html).not.toContain("→ 2.00% ~ 12.00%");
  });

  test("이력 화면 — 저장된 제거 기록을 제거로 그린다(ko·en)", () => {
    const removal = record({
      changes: [
        {
          kind: "band_remove",
          region: "china",
          segment: "seg_a",
          from: 0.02,
          removed: true,
          band: { from: { down: 0.02, up: 0.12 }, to: null, fromOverride: true },
        },
      ],
    });
    const html = render(
      { ...ko },
      createElement(CorrectionHistory, {
        versions: [{ version_no: 2, payload: { matrix: matrix({ corrections: [removal] }) } }],
      }),
    );
    expect(html).toContain("밴드 제거");
    expect(html).toContain("중국/세그먼트A: 2.00% ~ 12.00% → 제거(기본 밴드로)");
    const enHtml = render(
      { ...en },
      createElement(CorrectionHistory, {
        versions: [{ version_no: 2, payload: { matrix: matrix({ corrections: [removal] }) } }],
      }),
      "en",
    );
    expect(enHtml).toContain("Band removal");
    expect(enHtml).toContain("removed (back to the default band)");
  });
});
