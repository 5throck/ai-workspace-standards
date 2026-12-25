// The S1 region note ('주요 조정') must LEAD with where the weight came from
// (design 2026-12-12-s1-consistency §5.6, Amendment 2026-12-14b).
//
// The defect this file pins: every note opened with
// `기계 산출: 가중치 26% — 균등 분배 17% 대비 +9%p`, which reads as "a uniform
// allocation that was then adjusted". For a `prior` row the weight is not an
// adjustment of an even split at all — it is the anchor's own cited evidence.
// The uniform comparison is therefore allowed in ONE case only: a legacy
// uniform-fallback artifact, where it is literally what happened.
//
// The sentences are pinned as fixtures (composed in, not read from the DB) so the
// assertions do not depend on whichever analyses a local SQLite file happens to
// carry. The legacy fixture below is transcribed from the real stored payload —
// analysis 01M9A0YCYACW14794BPY9VCJTG version 11 (`sqlite3 -readonly
// db/data/co-newbiz.sqlite`): six regions at 16.67/16.66, identical segment
// mixes, no `weightBasis`, no `anchor.regionPrior`.

import { describe, expect, test } from "bun:test";
import en from "../../app/web-next/locales/en.json";
import ko from "../../app/web-next/locales/ko.json";
import { detectUniformFallback } from "../../app/web-next/lib/market-sizing.ts";
import { composeRegionNote, type RegionPrior } from "../../app/web-next/lib/region-prior.ts";

const ANCHOR_TOTAL = 12;
const EVEN_SHARE = 17;
const MODEL_SENTENCE = "북미를 2%p 상향했습니다 — 전방 산업 수요";

/** A selected prior: SIA's published split, year stored. */
const selected = (): RegionPrior => ({
  state: "selected",
  selected: {
    label: "SIA",
    url: "https://example.test/sia",
    estimate: 12,
    year: 2026,
    share: { china: 24, apac_ex_china: 18, north_america: 22, europe: 20, mea: 9, latam_row: 7 },
    rankKeys: {
      consensusTier: 0,
      periodDistance: 0,
      definitionGapPct: 0,
      publicationTier: 1,
      identityOrder: 0,
    },
    checks: { sumOk: true, ownTotalOk: true, ownTotalGapPct: 0, coverage: "global", splitCheck: "passed" },
  },
  skipped: [],
  pool: { evidenceSources: 3, withSplit: 1, admissible: 1 },
  thresholds: { perRegionPp: 10, totalVariationPp: 15, conflictPp: 15, periodYears: 2, definitionGapPct: 0.5 },
  asOf: "2026-12-14",
});

/**
 * The real legacy row's shape — no basis, no prior, equal weights, identical
 * mixes. `detectUniformFallback` is the read-time detector that calls this shape
 * a fallback; the note must call it the same thing.
 */
const legacyMatrix = () => ({
  segments: [
    { code: "seg_a", label: "A" },
    { code: "seg_b", label: "B" },
  ],
  regions: (
    [
      ["china", 16.67],
      ["apac_ex_china", 16.67],
      ["north_america", 16.67],
      ["europe", 16.67],
      ["mea", 16.66],
      ["latam_row", 16.66],
    ] as const
  ).map(([code, weight]) => ({
    code,
    label: code,
    weight,
    mix: { seg_a: 50, seg_b: 50 },
    // No `weightBasis`, no `weightAdjustmentReason` — v11 predates the fields.
    adjustment: "기계 산출: 가중치 16.67% — 균등 분배 17% 대비 -0.33%p",
  })),
  anchor: {},
});

describe("region note — one sentence per weight basis", () => {
  test("prior — the note opens with the cited source's own split, not a uniform frame", () => {
    const note = composeRegionNote({
      weight: 22,
      basis: "prior",
      priorWeight: 22,
      weightDeviationPp: 0,
      prior: selected(),
      evenSharePct: EVEN_SHARE,
      anchorTotal: ANCHOR_TOTAL,
      modelSentence: MODEL_SENTENCE,
    });
    expect(note.startsWith("기계 산출: 가중치 22.00% — 앵커 근거 SIA (2026)의 권역 분해 22.00% 인용")).toBe(true);
    // The reported defect: the sentence must not read as "uniform, then adjusted".
    expect(note).not.toContain("균등 분배");
    expect(note).not.toContain("LLM 추정");
    expect(note.endsWith(" — 검증 전")).toBe(true);
  });

  test("model — a moved weight names the prior it moved from and says it is the model's move", () => {
    const note = composeRegionNote({
      weight: 32,
      basis: "model",
      priorWeight: 22,
      weightDeviationPp: 10,
      prior: selected(),
      weightOrigin: "웹 발췌 맥락 기반 LLM 추정",
      evenSharePct: EVEN_SHARE,
      anchorTotal: ANCHOR_TOTAL,
      modelSentence: MODEL_SENTENCE,
    });
    expect(
      note.startsWith("기계 산출: 가중치 32.00% — 앵커 근거 SIA (2026)의 권역 분해 22.00% 대비 +10.00%p(모델 조정)"),
    ).toBe(true);
    expect(note).not.toContain("균등 분배");
  });

  test("model_unexplained — the departure is stated plainly, with no reason and no uniform frame", () => {
    const note = composeRegionNote({
      weight: 40,
      basis: "model_unexplained",
      priorWeight: 22,
      weightDeviationPp: 18,
      prior: selected(),
      evenSharePct: EVEN_SHARE,
      anchorTotal: ANCHOR_TOTAL,
      modelSentence: MODEL_SENTENCE,
    });
    expect(note.startsWith("기계 산출: 가중치 40.00% — 앵커 근거 SIA (2026)의 권역 분해 22.00% 대비 +18.00%p")).toBe(
      true,
    );
    expect(note).toContain("근거 미제시");
    expect(note).not.toContain("균등 분배");
    // The missing-reason marker sits next to the number, before the model sentence.
    expect(note.indexOf("근거 미제시")).toBeLessThan(note.indexOf(MODEL_SENTENCE));
  });

  test("ungrounded — no source carried a regional split, and the note says exactly that", () => {
    const note = composeRegionNote({
      weight: 16.67,
      basis: "ungrounded",
      weightOrigin: "발췌 없음 — 맥락 없이 LLM 추정",
      evenSharePct: EVEN_SHARE,
      anchorTotal: ANCHOR_TOTAL,
      modelSentence: MODEL_SENTENCE,
    });
    expect(
      note.startsWith("기계 산출: 가중치 16.67% — 앵커 근거에 권역 분해가 없어 외부 벤치마크 없음 — 모델 추정"),
    ).toBe(true);
    expect(note).not.toContain("균등 분배");
    expect(note).not.toContain("prior");
  });
});

describe("region note — the uniform frame survives only where it is the truth", () => {
  test("legacy uniform-fallback row — the even split is named as a fallback artifact, never as an adjustment", () => {
    const matrix = legacyMatrix();
    // Pins the signature the sentence is keyed to: the read-time detector calls
    // this shape the manufactured fallback (no prior, equal weights, same mixes).
    expect(detectUniformFallback(matrix)).not.toBeNull();
    const note = composeRegionNote({
      weight: 16.67,
      basis: "legacy_uniform",
      evenSharePct: EVEN_SHARE,
      anchorTotal: 2.03,
      modelSentence: "근거 미제공 — LLM 추정 가중치, 인접 공시 프록시 검증 필요",
    });
    expect(note.startsWith("기계 산출: 가중치 16.67% — 균등 분배 17.00% 폴백 산출물 — 조정 아님")).toBe(true);
    expect(note).toContain("잔재");
    expect(note).not.toContain("대비");
    expect(note.endsWith(" — 검증 전")).toBe(true);
  });

  test("conflict — the note says the adopted split is one of two that disagree, not a settled single source", () => {
    const prior: RegionPrior = {
      ...selected(),
      state: "conflict",
      conflictWith: [
        {
          label: "Statista",
          share: { china: 20, apac_ex_china: 20, north_america: 30, europe: 18, mea: 6, latam_row: 6 },
          rankKeys: {
            consensusTier: 0,
            periodDistance: 0,
            definitionGapPct: 0.02,
            publicationTier: 3,
            identityOrder: 1,
          },
          maxGapPp: 8,
        },
      ],
    };
    const note = composeRegionNote({
      weight: 26,
      basis: "model",
      priorWeight: 22,
      weightDeviationPp: 4,
      prior,
      evenSharePct: EVEN_SHARE,
      anchorTotal: ANCHOR_TOTAL,
      modelSentence: MODEL_SENTENCE,
    });
    expect(note).toContain("복수 근거 불일치");
    expect(note).toContain("Statista");
    expect(note).toContain("사람 판정 대기");
    expect(note).not.toContain("균등 분배");
    // The chip's own wording (§6.2) is '복수 근거 불일치' — never a claim of agreement.
    expect(note).not.toContain("단일 근거");
  });
});

describe("region note — rendering surface", () => {
  test("the note is a stored Korean string rendered verbatim; the catalog carries only the labels", () => {
    // SizingCharts.tsx renders the stored note through the presentation helper
    // `consolidateRegionAdjustments` (design 2026-12-15-s1-region-adjustment-notes-display):
    // row-specific fragments stay in the '주요 조정' cell and repeated clauses move
    // to the shared '비고' tfoot row. The note text never passes through the
    // translator, so there is no en rendering to pin. What IS translated are the
    // column head and the notes label; both keys must exist in both catalogs.
    const keyAdjustments = (loc: unknown): string | undefined => {
      const walk = (node: unknown): string | undefined => {
        if (!node || typeof node !== "object") return undefined;
        const rec = node as Record<string, unknown>;
        if (typeof rec.keyAdjustments === "string") return rec.keyAdjustments;
        for (const v of Object.values(rec)) {
          const hit = walk(v);
          if (hit) return hit;
        }
        return undefined;
      };
      return walk(loc);
    };
    expect(keyAdjustments(ko)).toBe("주요 조정");
    expect(keyAdjustments(en)).toBe("Key adjustments");
    expect(ko.stages.s1.sizingCharts.regionNotes).toBe("비고");
    expect(en.stages.s1.sizingCharts.regionNotes).toBe("Notes");
    // The region-note surface itself is still a stored string (new S1 summary codes
    // live under payload.s1.*; this label check only pins the label keys).
    expect(JSON.stringify(ko.stages.s1.sizingCharts)).not.toContain("기계 산출");
    expect(JSON.stringify(en)).not.toContain("기계 산출");
  });
});
