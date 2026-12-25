// 세그먼트 축의 출처 — 출처 우선(source) → 리서치(research) → 범용(generic)
// design 2026-12-14-segment-axis-source-first (DEC-20261214-07).
//
// 지키는 것(사용자 규칙 2026-12-14): 앵커의 증거가 세그먼트 구분을 말하면 **그
// 구분이 축**이다(이름·순서 보존, 코드만 정규화). 말하지 않으면 우리가 만든
// 축이고, 그때는 **리서치 기반이라고 라벨**하고 근거 출처를 함께 남긴다 — 출처가
// 말한 구분인 척하는 순간이 이 설계가 막는 일관성 결함이다. 형태가 깨진 분류는
// "축 없음"으로 열화하며, 이름을 지어내 메우지 않는다. 규칙 이전 버전은 라벨이
// 없고 `근거 미기록`으로 읽는다(소급 라벨 금지).
import { describe, expect, test } from "bun:test";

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

const {
  parseSegmentTaxonomy,
  resolveSegmentAxis,
  segmentAxisSummaryLine,
  segmentCodeOf,
  selectSourceSegmentAxis,
  sourceSegmentAxis,
  taxonomyToSegments,
  SEGMENT_TAXONOMY_MAX,
  SEGMENT_TAXONOMY_MIN,
} = await import(`${WEB}/lib/segment-axis.ts`);
const { GENERIC_SEGMENTS, checkSegmentAxis, checkSegmentReferences } = await import(`${WEB}/lib/market-sizing.ts`);
const { validateSegmentRemapMapping } = await import(`${WEB}/lib/segment-remap.ts`);
const { SegmentAxisBasis } = await import(`${WEB}/components/stages/market/SegmentAxisBasis.tsx`);

const render = (el: unknown, locale: "ko" | "en" = "ko") =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale, messages: locale === "ko" ? ko : en, now: new Date(), timeZone: "Asia/Seoul" },
      el,
    ),
  );

// 출처가 발췌에서 말한 구분 — 이름·순서 그대로.
const SOURCE_TAXONOMY = [
  { name: "Hyperscale construction", share: 42 },
  { name: "Colocation operations", share: 33 },
  { name: "Enterprise retrofit", share: 25 },
];

describe("parseSegmentTaxonomy — 발췌가 말한 이름·순서를 그대로 읽는다", () => {
  test("이름·순서·점유율 보존 (문자열 항목도 허용)", () => {
    expect(parseSegmentTaxonomy(SOURCE_TAXONOMY)).toEqual(SOURCE_TAXONOMY);
    expect(parseSegmentTaxonomy(["건설", "광산"])).toEqual([{ name: "건설" }, { name: "광산" }]);
    // 점유율이 없는 구분도 축이다 — 이름이 있으면 된다(share는 선택).
    expect(parseSegmentTaxonomy([{ name: "A" }, { name: "B", share: 60 }])).toEqual([
      { name: "A" },
      { name: "B", share: 60 },
    ]);
  });

  test("형태가 깨진 분류는 통째로 없다 — 이름을 지어내 메우지 않는다", () => {
    const malformed: unknown[] = [
      undefined,
      null,
      "construction",
      {},
      [{ name: "only one" }], // 2개 미만
      Array.from({ length: SEGMENT_TAXONOMY_MAX + 1 }, (_, i) => ({ name: `seg ${i}` })),
      [{ name: "A" }, { share: 40 }], // 이름 없음
      [{ name: "A" }, { name: "B", share: 140 }], // 범위 밖 점유율
      [{ name: "A" }, { name: "B", share: "40" }], // 숫자가 아님
      [{ name: "A" }, { name: "a" }], // 중복 이름
      [{ name: "A" }, ["B"]], // 배열 항목
      [{ name: "A" }, { name: "  " }], // 공백 이름
    ];
    for (const raw of malformed) expect(parseSegmentTaxonomy(raw)).toBeUndefined();
    // 최소 개수 경계는 유효하다 — 깨진 형태와 개수 부족을 같은 문으로 처리한다.
    expect(parseSegmentTaxonomy(SOURCE_TAXONOMY.slice(0, SEGMENT_TAXONOMY_MIN))).toHaveLength(SEGMENT_TAXONOMY_MIN);
  });
});

describe("taxonomyToSegments — 코드만 short_english_snake로 정규화, 이름·순서는 그대로", () => {
  test("출처 순서와 이름이 보존되고 코드는 snake_case", () => {
    const segs = taxonomyToSegments(parseSegmentTaxonomy(SOURCE_TAXONOMY)!);
    expect(segs).toEqual([
      { code: "hyperscale_construction", label: "Hyperscale construction" },
      { code: "colocation_operations", label: "Colocation operations" },
      { code: "enterprise_retrofit", label: "Enterprise retrofit" },
    ]);
  });

  test("한글만 있는 이름은 위치 코드로 — 번역을 지어내지 않는다(라벨이 원문을 나른다)", () => {
    expect(taxonomyToSegments(parseSegmentTaxonomy(["건설", "광산"])!)).toEqual([
      { code: "seg_1", label: "건설" },
      { code: "seg_2", label: "광산" },
    ]);
    expect(segmentCodeOf("로보틱스", 0)).toBe("seg_1");
  });

  test("정규화가 같은 코드를 만드는 이름은 결정론적으로 구분된다", () => {
    const segs = taxonomyToSegments(parseSegmentTaxonomy(["A/B", "A B"])!);
    expect(segs.map((s: { code: string }) => s.code)).toEqual(["a_b", "a_b_2"]);
    expect(segs.map((s: { label: string }) => s.label)).toEqual(["A/B", "A B"]);
  });
});

describe("selectSourceSegmentAxis — 하나의 출처를 고르고 멈춘다(혼합 없음)", () => {
  const candidate = (label: string, excerptIndex: number, evidenceTier: 0 | 1 | 2) => ({
    label,
    url: `https://example.com/${label}`,
    year: 2026,
    excerptIndex,
    taxonomy: SOURCE_TAXONOMY,
    evidenceTier,
  });

  test("증거 등급 → 발췌 순서로 하나를 채택하고, 나머지는 사유와 함께 남긴다", () => {
    const selection = selectSourceSegmentAxis({
      candidates: [candidate("제외 출처", 0, 2), candidate("합의 출처", 2, 0), candidate("중복 패배", 1, 1)],
      evidenceSources: 4,
    });
    expect(selection.selected?.label).toBe("합의 출처");
    expect(selection.skipped.map((s: { label: string; evidenceTier: number }) => [s.label, s.evidenceTier])).toEqual([
      ["중복 패배", 1],
      ["제외 출처", 2],
    ]);
    expect(selection.pool).toEqual({ evidenceSources: 4, withTaxonomy: 3 });
  });

  test("같은 등급이면 발췌 순서 — 출처를 섞지 않는다", () => {
    const selection = selectSourceSegmentAxis({
      candidates: [candidate("둘째 발췌", 1, 0), candidate("첫째 발췌", 0, 0)],
      evidenceSources: 2,
    });
    expect(selection.selected?.label).toBe("첫째 발췌");
  });

  test("축을 말한 출처가 없으면 선택 없음 — 없는 prior를 만들지 않는다", () => {
    const selection = selectSourceSegmentAxis({ candidates: [], evidenceSources: 2 });
    expect(selection.selected).toBeUndefined();
    expect(selection.pool).toEqual({ evidenceSources: 2, withTaxonomy: 0 });
  });
});

describe("resolveSegmentAxis — 순서는 source → research → generic", () => {
  const research = {
    segments: [
      { code: "seg_a", label: "리서치A" },
      { code: "seg_b", label: "리서치B" },
    ],
    derivation: "curated" as const,
    sources: [{ label: "데이터센터 건설", kind: "curated_industry" as const }],
  };

  test("출처가 축을 말하면 그 축이 이 버전의 축이다 — 이름·순서 그대로, basis=source", () => {
    const fromSource = sourceSegmentAxis({
      label: "세그먼트 구분 공표 협회",
      url: "https://example.com/report-1",
      year: 2026,
      excerptIndex: 0,
      taxonomy: SOURCE_TAXONOMY,
      evidenceTier: 0,
    });
    const resolved = resolveSegmentAxis({ source: fromSource, research, genericSegments: GENERIC_SEGMENTS });
    expect(resolved.segments.map((s: { label: string }) => s.label)).toEqual([
      "Hyperscale construction",
      "Colocation operations",
      "Enterprise retrofit",
    ]);
    expect(resolved.axis.basis).toBe("source");
    expect(resolved.axis.source).toMatchObject({
      label: "세그먼트 구분 공표 협회",
      url: "https://example.com/report-1",
      year: 2026,
      excerptIndex: 0,
      quotedNames: ["Hyperscale construction", "Colocation operations", "Enterprise retrofit"],
    });
    // 발췌가 준 점유율은 코드 키로 보존된다(축의 근거 — 믹스에 임의 배정하지 않는다).
    expect(resolved.axis.source?.shares).toEqual({
      hyperscale_construction: 42,
      colocation_operations: 33,
      enterprise_retrofit: 25,
    });
  });

  test("출처가 없으면 1단계 도출을 리서치 기반으로 라벨하고 그 출처를 남긴다", () => {
    const resolved = resolveSegmentAxis({ research, genericSegments: GENERIC_SEGMENTS });
    expect(resolved.segments).toEqual(research.segments);
    expect(resolved.axis).toEqual({
      basis: "research",
      derivation: "curated",
      researchSources: [{ label: "데이터센터 건설", kind: "curated_industry" }],
    });
  });

  test("도출이 2개 미만이면 범용 기본값 — 근거 없음(generic)", () => {
    const resolved = resolveSegmentAxis({
      research: { ...research, segments: [{ code: "only", label: "하나" }] },
      genericSegments: GENERIC_SEGMENTS,
    });
    expect(resolved.segments).toEqual(
      GENERIC_SEGMENTS.map((s: { code: string; label: string }) => ({ code: s.code, label: s.label })),
    );
    expect(resolved.axis).toEqual({ basis: "generic" });
  });

  test("summary 한 줄 — basis별로 다르게 말한다(레거시는 아무 말도 하지 않는다)", () => {
    expect(segmentAxisSummaryLine()).toBe("");
    expect(
      segmentAxisSummaryLine({
        basis: "source",
        source: { label: "공표 협회", year: 2026, excerptIndex: 2, quotedNames: [] },
      }),
    ).toBe(" 세그먼트 축: 출처 준용 — 공표 협회 (2026) 발췌 2");
    expect(segmentAxisSummaryLine({ basis: "research", researchSources: [] })).toContain(
      "리서치 기반 — 명명 출처 없음",
    );
    expect(segmentAxisSummaryLine({ basis: "generic" })).toBe(" 세그먼트 축: 범용 기본값 — 근거 없음");
  });
});

describe("축은 그대로 remap·검증 경로를 통과한다 (기존 동작 불변)", () => {
  const segs = taxonomyToSegments(parseSegmentTaxonomy(SOURCE_TAXONOMY)!);
  const codes = segs.map((s: { code: string }) => s.code);

  test("축 밖 코드는 참조 검증이 거부하고, 축 안 코드는 통과한다", () => {
    expect(checkSegmentReferences(codes, segs)).toEqual([]);
    const violations = checkSegmentReferences(["seg_a"], segs);
    expect(violations).toHaveLength(1);
    expect(violations[0].code).toBe("seg_a");
  });

  test("매트릭스 축 검증과 보정 사상은 이 축을 그대로 쓴다", () => {
    const regions = [{ code: "china", label: "중국", weight: 100, mix: {}, adjustment: "" }];
    const baseline2026 = { china: Object.fromEntries(codes.map((c: string) => [c, 1])) };
    const cagrBase = { china: Object.fromEntries(codes.map((c: string) => [c, 0.05])) };
    expect(checkSegmentAxis({ regions, segments: segs, baseline2026, cagrBase })).toEqual([]);

    const oldAxis = [
      { code: "seg_a", label: "리서치A" },
      { code: "seg_b", label: "리서치B" },
    ];
    expect(validateSegmentRemapMapping([{ from: "seg_a", to: "hyperscale_construction" }], oldAxis, segs).ok).toBe(
      true,
    );
    // 새 축에 없는 코드로의 사상은 거부된다 — 축이 SSOT라는 사실은 그대로다.
    expect(validateSegmentRemapMapping([{ from: "seg_a", to: "invented" }], oldAxis, segs).ok).toBe(false);
  });
});

describe("SegmentAxisBasis — 두 언어 모두에서 근거를 말한다", () => {
  const SOURCE_AXIS = {
    basis: "source" as const,
    source: {
      label: "세그먼트 구분 공표 협회",
      url: "https://example.com/report-1",
      year: 2026,
      excerptIndex: 0,
      quotedNames: SOURCE_TAXONOMY.map((e) => e.name),
    },
  };

  test("ko — 출처 준용 + 출처 링크", () => {
    const html = render(createElement(SegmentAxisBasis, { axis: SOURCE_AXIS }));
    expect(html).toContain('data-testid="segment-axis-basis"');
    expect(html).toContain("출처 준용 —");
    expect(html).toContain('href="https://example.com/report-1"');
    expect(html).toContain("세그먼트 구분 공표 협회");
    expect(html).toContain("발췌 0");
  });

  test("en — the same source basis", () => {
    const html = render(createElement(SegmentAxisBasis, { axis: SOURCE_AXIS }), "en");
    expect(html).toContain("Adopted from the source —");
    expect(html).toContain('href="https://example.com/report-1"');
    expect(html).toContain("excerpt 0");
  });

  test("ko — 리서치 기반은 출처와 '출처의 구분 아님'을 함께 말한다", () => {
    const html = render(
      createElement(SegmentAxisBasis, {
        axis: {
          basis: "research",
          derivation: "curated",
          researchSources: [
            { label: "데이터센터 건설", kind: "curated_industry" },
            { label: "외부 리서치 제목", url: "https://example.com/r", kind: "web_research" },
          ],
        },
      }),
    );
    expect(html).toContain("리서치 기반 세그먼트화 — 출처:");
    expect(html).toContain("출처가 말한 구분이 아닙니다");
    expect(html).toContain("데이터센터 건설");
    expect(html).toContain('href="https://example.com/r"');
  });

  test("en — research basis says plainly that it is not the source's own", () => {
    const html = render(
      createElement(SegmentAxisBasis, {
        axis: { basis: "research", researchSources: [{ label: "External report", kind: "web_research" }] },
      }),
      "en",
    );
    expect(html).toContain("Research-based segmentation — sources:");
    expect(html).toContain("NOT a segmentation the source states");
  });

  test("ko/en — 범용 기본값과 레거시(근거 미기록)", () => {
    expect(render(createElement(SegmentAxisBasis, { axis: { basis: "generic" } }))).toContain(
      "범용 기본값 — 근거 없음",
    );
    expect(render(createElement(SegmentAxisBasis, { axis: { basis: "generic" } }), "en")).toContain(
      "Generic default — no basis",
    );
    // 레거시 버전은 소급 라벨을 받지 않는다 — 필드 부재 = 근거 미기록.
    expect(render(createElement(SegmentAxisBasis, { axis: undefined }))).toContain("근거 미기록");
    expect(render(createElement(SegmentAxisBasis, { axis: undefined }), "en")).toContain("Basis not recorded");
  });
});
