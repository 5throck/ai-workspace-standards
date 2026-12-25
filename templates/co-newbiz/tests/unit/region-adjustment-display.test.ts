// S1 region allocation table — repeated boilerplate in the "주요 조정" column is
// consolidated into a shared "비고" note under the table (design
// 2026-12-15-s1-region-adjustment-notes-display). The helper is presentation-only
// and must work on existing stored payloads unchanged.

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import en from "../../app/web-next/locales/en.json";
import ko from "../../app/web-next/locales/ko.json";
import { consolidateRegionAdjustments } from "../../app/web-next/lib/region-adjustment-display.ts";

// Transcribed from the real stored payload for analysis 01M8DC97JNF4QRR56Z13HAFFVF
// version 3 (deal 01M8DQ427PPDMYW25YFYEEB3N2/s1): five regions share every clause
// except the weight; north_america replaces the missing-reason tail with a
// row-specific model sentence.
const realRegions = () => [
  {
    code: "china",
    adjustment:
      "기계 산출: 가중치 25.00% — 앵커 근거에 권역 분해가 없어 외부 벤치마크 없음 — 모델 추정 · 웹 발췌 맥락 기반 LLM 추정 · 앵커 $30.03B × 가중치×믹스로 기준선 셀 구성(소수 3자리 반올림) — 근거 미제공 — LLM 추정 가중치, 인접 공시 프록시 검증 필요 — 검증 전",
  },
  {
    code: "apac_ex_china",
    adjustment:
      "기계 산출: 가중치 19.00% — 앵커 근거에 권역 분해가 없어 외부 벤치마크 없음 — 모델 추정 · 웹 발췌 맥락 기반 LLM 추정 · 앵커 $30.03B × 가중치×믹스로 기준선 셀 구성(소수 3자리 반올림) — 근거 미제공 — LLM 추정 가중치, 인접 공시 프록시 검증 필요 — 검증 전",
  },
  {
    code: "north_america",
    adjustment:
      "기계 산출: 가중치 23.00% — 앵커 근거에 권역 분해가 없어 외부 벤치마크 없음 — 모델 추정 · 웹 발췌 맥락 기반 LLM 추정 · 앵커 $30.03B × 가중치×믹스로 기준선 셀 구성(소수 3자리 반올림) — 도로 수요가 철도 수요보다 크게 우세하다고 가정했으며, 북미의 교통신호 제어기 수요를 언급한 발췌 [7]을 참고한 외부 벤치마크 미대조 추정으로 검증 필요. — 검증 전",
  },
  {
    code: "europe",
    adjustment:
      "기계 산출: 가중치 19.00% — 앵커 근거에 권역 분해가 없어 외부 벤치마크 없음 — 모델 추정 · 웹 발췌 맥락 기반 LLM 추정 · 앵커 $30.03B × 가중치×믹스로 기준선 셀 구성(소수 3자리 반올림) — 근거 미제공 — LLM 추정 가중치, 인접 공시 프록시 검증 필요 — 검증 전",
  },
  {
    code: "mea",
    adjustment:
      "기계 산출: 가중치 8.00% — 앵커 근거에 권역 분해가 없어 외부 벤치마크 없음 — 모델 추정 · 웹 발췌 맥락 기반 LLM 추정 · 앵커 $30.03B × 가중치×믹스로 기준선 셀 구성(소수 3자리 반올림) — 근거 미제공 — LLM 추정 가중치, 인접 공시 프록시 검증 필요 — 검증 전",
  },
  {
    code: "latam_row",
    adjustment:
      "기계 산출: 가중치 6.00% — 앵커 근거에 권역 분해가 없어 외부 벤치마크 없음 — 모델 추정 · 웹 발췌 맥락 기반 LLM 추정 · 앵커 $30.03B × 가중치×믹스로 기준선 셀 구성(소수 3자리 반올림) — 근거 미제공 — LLM 추정 가중치, 인접 공시 프록시 검증 필요 — 검증 전",
  },
];

describe("consolidateRegionAdjustments — real 6-region boilerplate payload", () => {
  test("common clauses move to one shared note in stable first-appearance order", () => {
    const result = consolidateRegionAdjustments(realRegions());
    expect(result.sharedNotes).toBe(
      "앵커 근거에 권역 분해가 없어 외부 벤치마크 없음 — 모델 추정 · 웹 발췌 맥락 기반 LLM 추정 · 앵커 $30.03B × 가중치×믹스로 기준선 셀 구성(소수 3자리 반올림) — 근거 미제공 — LLM 추정 가중치, 인접 공시 프록시 검증 필요 — 검증 전",
    );
    // "검증 전" appears once in the consolidated note despite matching all six rows.
    expect(result.sharedNotes.split("검증 전")).toHaveLength(2);
  });

  test("row cells keep only the row-specific weight or model sentence", () => {
    const result = consolidateRegionAdjustments(realRegions());
    expect(result.rows.map((r) => r.code)).toEqual([
      "china",
      "apac_ex_china",
      "north_america",
      "europe",
      "mea",
      "latam_row",
    ]);
    expect(result.rows.map((r) => r.specific)).toEqual([
      "기계 산출: 가중치 25.00%",
      "기계 산출: 가중치 19.00%",
      "기계 산출: 가중치 23.00% — 도로 수요가 철도 수요보다 크게 우세하다고 가정했으며, 북미의 교통신호 제어기 수요를 언급한 발췌 [7]을 참고한 외부 벤치마크 미대조 추정으로 검증 필요.",
      "기계 산출: 가중치 19.00%",
      "기계 산출: 가중치 8.00%",
      "기계 산출: 가중치 6.00%",
    ]);
    // The shared boilerplate is no longer repeated inside any row cell.
    for (const row of result.rows) {
      expect(row.specific).not.toContain("앵커 $30.03B");
      expect(row.specific).not.toContain("검증 전");
    }
  });

  test("a row-specific model sentence containing ' — ' stays intact for that row", () => {
    const result = consolidateRegionAdjustments([
      {
        code: "north_america",
        adjustment: "기계 산출: 가중치 23.00% — 앵커 공통 문장 — 북미를 2%p 상향했습니다 — 전방 산업 수요 — 검증 전",
      },
      {
        code: "china",
        adjustment: "기계 산출: 가중치 25.00% — 앵커 공통 문장 — 다른 사유 — 검증 전",
      },
    ]);
    expect(result.sharedNotes).toBe("앵커 공통 문장 — 검증 전");
    expect(result.rows[0].specific).toBe("기계 산출: 가중치 23.00% — 북미를 2%p 상향했습니다 — 전방 산업 수요");
    expect(result.rows[1].specific).toBe("기계 산출: 가중치 25.00% — 다른 사유");
  });
});

describe("consolidateRegionAdjustments — legacy and edge cases", () => {
  test("all-identical legacy rows consolidate fully and the shared text is deduplicated", () => {
    const result = consolidateRegionAdjustments([
      { code: "china", adjustment: "LLM 추정 배분 — 검증 전" },
      { code: "europe", adjustment: "LLM 추정 배분 — 검증 전" },
      { code: "mea", adjustment: "LLM 추정 배분 — 검증 전" },
    ]);
    expect(result.rows.every((r) => r.specific === "")).toBe(true);
    expect(result.sharedNotes).toBe("LLM 추정 배분 — 검증 전");
  });

  test("all-identical legacy fixture from the prior note keeps the original punctuation", () => {
    const note = "기계 산출: 가중치 16.67% — 균등 분배 17% 대비 -0.33%p";
    const result = consolidateRegionAdjustments(
      ["china", "apac_ex_china", "north_america", "europe", "mea", "latam_row"].map((code) => ({
        code,
        adjustment: note,
      })),
    );
    expect(result.rows.every((r) => r.specific === "")).toBe(true);
    expect(result.sharedNotes).toBe(note);
  });

  test("non-repeated simple adjustments are returned unchanged with no shared note", () => {
    const input = [
      { code: "china", adjustment: "가중치 상향: 전방 산업 수요 증가" },
      { code: "europe", adjustment: "규제 강화로 성장 제한" },
      { code: "mea", adjustment: "LLM 추정 배분 — 검증 전" },
    ];
    const result = consolidateRegionAdjustments(input);
    expect(result.sharedNotes).toBe("");
    expect(result.rows.map((r) => r.specific)).toEqual(input.map((r) => r.adjustment));
  });

  test("missing and empty adjustments are handled safely", () => {
    const result = consolidateRegionAdjustments([
      { code: "china", adjustment: null },
      { code: "europe", adjustment: undefined },
      { code: "mea", adjustment: "" },
      { code: "latam_row", adjustment: "   " },
    ]);
    expect(result.sharedNotes).toBe("");
    expect(result.rows.map((r) => r.specific)).toEqual(["", "", "", ""]);
    expect(consolidateRegionAdjustments([])).toEqual({ rows: [], sharedNotes: "" });
  });

  test("shared fragment order follows first appearance across rows and columns", () => {
    const result = consolidateRegionAdjustments([
      { code: "a", adjustment: "고유 A — 공통 1 · 공통 2 — 공통 3" },
      { code: "b", adjustment: "고유 B — 공통 2 — 공통 1 · 공통 4" },
      { code: "c", adjustment: "고유 C — 공통 4 — 검증 전" },
    ]);
    expect(result.sharedNotes).toBe("공통 1 · 공통 2 · 공통 4");
    expect(result.rows[0].specific).toBe("고유 A — 공통 3");
    expect(result.rows[1].specific).toBe("고유 B");
    expect(result.rows[2].specific).toBe("고유 C — 검증 전");
    // "공통 1" appears in rows a and b but only once in the shared note.
    expect(result.sharedNotes.split("공통 1")).toHaveLength(2);
  });
});

describe("SizingCharts region table — shared 비고 row wiring", () => {
  const source = readFileSync(
    new URL("../../app/web-next/components/stages/market/SizingCharts.tsx", import.meta.url),
    "utf8",
  );

  test("renders row-specific text via the helper and a semantic tfoot 비고 row", () => {
    expect(source).toContain("consolidateRegionAdjustments(");
    expect(source).toContain("renderProseValue(r.adjustment, proseT(tp))");
    expect(source).toContain('adjustmentDisplay.rows[rowIndex]?.specific || "—"');
    expect(source).not.toContain("{r.adjustment}");
    expect(source).toContain("<tfoot>");
    expect(source).toContain('data-testid="region-adjustment-shared-notes"');
    expect(source).toContain('<th scope="row">{t("regionNotes")}</th>');
    expect(source).toContain("renderMarkers(adjustmentDisplay.sharedNotes, tp)");
    expect(source).toMatch(/adjustmentDisplay\.sharedNotes && \(\s*<tfoot>/);
  });

  test("locale catalogs carry the translated regionNotes label", () => {
    expect(ko.stages.s1.sizingCharts.regionNotes).toBe("비고");
    expect(en.stages.s1.sizingCharts.regionNotes).toBe("Notes");
  });
});
