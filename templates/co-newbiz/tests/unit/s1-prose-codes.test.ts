// Deterministic S1 prose → code + params (ADR-0230 / design 2026-12-16-llm-
// output-locale §8, §11.5). Verifies ko/en catalog rendering, the legacy
// exact-match recognizer, server-side deep rendering and encoded column refs.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import ko from "../../app/web-next/locales/ko.json";
import en from "../../app/web-next/locales/en.json";
import {
  encodeProseRef,
  isProseRef,
  parseStoredProseRef,
  prose,
  recognizeLegacyProse,
  renderProseValue,
  type ProseRef,
} from "../../app/web-next/lib/localization/prose.ts";
import {
  createProseTranslator,
  localizeProseDeep,
  renderMarkerTokensPlain,
  renderProseListServer,
  translateProseValue,
  translateStoredColumn,
} from "../../app/web-next/lib/localization/server-prose.ts";
import { resolveTopDownConsensus } from "../../app/web-next/lib/market-sizing-pipeline.ts";

const HANGUL = /[\uac00-\ud7a3]/;

describe("prose catalog rendering ko/en", () => {
  const cases: Array<[ProseRef, string, string]> = [
    [
      prose("payload.s1.tolerance.same_source"),
      "같은 출처 단일 입력 · 내부 정합성 확인용(독립 검증 아님)",
      "Single same-source input · internal consistency check only (not independent verification)",
    ],
    [
      prose("payload.s1.tolerance.unverified_extract"),
      "웹 발췌 값 · 원문 확인 전 · 내부 정합성 확인용(독립 검증 아님)",
      "Web-excerpt value · not yet checked against the original · internal consistency check only (not independent verification)",
    ],
    [
      prose("payload.s1.tolerance.llm_prior"),
      "LLM 지식 기반 추정 · 원문 확인 전 · 내부 정합성 확인용(독립 검증 아님)",
      "LLM-knowledge estimate · not yet checked against the original · internal consistency check only (not independent verification)",
    ],
    [
      prose("payload.s1.tolerance.not_entered_primary"),
      "탑다운 컨센서스 미입력 — primary가 CAGR·두 점 정보를 제공하지 않았습니다(다른 출처로 채우지 않음).",
      "Top-down consensus not entered — the primary source provided neither a CAGR nor two-point data (not filled from another source).",
    ],
    [
      prose("payload.s1.tolerance.domestic_non_independent"),
      "국내 단순화 — 전국 CAGR 기준 (non_independent: 같은 출처의 전국 CAGR에서 유도 — 수렴 배지 아님)",
      "Domestic simplification — national CAGR basis (non_independent: derived from the same source's national CAGR — not a convergence badge)",
    ],
    [
      prose("payload.s1.external_forecast.note.web_extract"),
      "primary 출처 웹 발췌 전망 — 같은 출처, 원문 확인 전",
      "Primary-source web-excerpt forecast — same source, not yet checked against the original",
    ],
    [
      prose("payload.s1.external_forecast.note.primary_source", { label: "SIA" }),
      "primary 출처(SIA)가 발표한 전망 — 같은 출처",
      "Forecast published by the primary source (SIA) — same source",
    ],
    [
      prose("payload.s1.external_forecast.gap_analysis_fallback"),
      "격차 요인 분석 미생성 — 수동 작성 필요",
      "Gap-factor analysis not generated — manual input required",
    ],
    [
      prose("payload.s1.degeneracy.group", { count: 3, regions: "china, mea, latam_row" }),
      " 권역 3개 동일 값(퇴화): china, mea, latam_row — 검증 필요",
      " 3 regions share identical values (degenerate): china, mea, latam_row — Needs verification",
    ],
    [
      prose("payload.s1.summary.fallback", { industry: "S1 산업", title: "시장 구조 정의" }),
      "S1 산업 — 시장 구조 정의: 방법론 절차에 따라 작성되었습니다.",
      "S1 산업 — 시장 구조 정의: written according to the methodology procedure.",
    ],
    [
      prose("payload.s1.pending.hops"),
      "가치사슬 연계의 통계 hop 수 입력 (체인 등급 산정)",
      "Confirm the statistical hop count of value-chain links (chain grade calculation)",
    ],
    [
      prose("payload.s1.pending.step4.band_override_reask", { count: 2 }),
      "밴드 오버라이드 재제안 필요(2건)",
      "Band override re-proposal required (2 items)",
    ],
    [
      prose("payload.s1.pending.step4.degenerate_fallback_values", { regions: "mea" }),
      "퇴화·폴백 권역 실제 수치 입력(mea)",
      "Enter actual values for degenerate/fallback regions (mea)",
    ],
    [
      prose("payload.s1.pending.consensus.record_reference"),
      "보정 루프에서 외부 참조로 탑다운 컨센서스 CAGR 기록",
      "Record a top-down consensus CAGR as an external reference in the calibration loop",
    ],
    [
      prose("payload.s1.source_note.recollection.with_url"),
      "모델 기억 — 근거 미확인 (제시된 URL은 파이프라인이 가져온 적 없음 — 인용이 아니라 주장)",
      "Model recollection — basis unverified (the supplied URL was never fetched by the pipeline — a claim, not a citation)",
    ],
    [
      prose("payload.s1.source_note.web_extract_methodology", { year: "2026" }),
      "웹 검색 발췌 추출 (기준 2026년)",
      "Web-search excerpt extraction (base year 2026)",
    ],
    [
      prose("payload.s1.source_note.web_extract_note"),
      "웹 검색 발췌에서 추출한 시장규모 추정치 — 원문 확인 전",
      "Market-size estimate extracted from a web-search excerpt — not yet checked against the original",
    ],
    [
      prose("payload.s1.source_note.dedup_to_kept", { label: "알파 웹 출처" }),
      "동일 소스 중복 — 알파 웹 출처과(와) 통합",
      "Duplicate of the same source — merged with 알파 웹 출처",
    ],
    [
      prose("payload.s1.source_note.pinned_skipped_suffix", { reason: "outranked" }),
      "단일 출처 고정 탈락(outranked)",
      "Dropped by single-source pinning (outranked)",
    ],
    [
      prose("payload.s1.limitations.anchor_unset"),
      "기준 시장규모 미확정(2단계 수동 입력 대기)",
      "Base market size not confirmed (waiting for manual step-2 input)",
    ],
    [
      prose("payload.s1.limitations.region_prior_none"),
      "권역 배분은 외부 벤치마크와 대조되지 않았다 — 앵커 출처 중 권역 분해를 제공하고 자격을 통과한 출처가 없다",
      "The region allocation was not checked against an external benchmark — no anchor source provided a region split that passed eligibility",
    ],
    [
      prose("payload.s1.changelog.first"),
      "최초 분석 (8단계 LLM 파이프라인 — 추정치, 분석가 검토 전)",
      "Initial analysis (8-step LLM pipeline — estimates, before analyst confirmation)",
    ],
    [
      prose("payload.s1.changelog.rerun", { versionNo: 2 }),
      "v2 — LLM 정량 매트릭스 재생성 (8단계 전체)",
      "v2 — LLM quantitative matrix regenerated (all 8 steps)",
    ],
    [
      prose("payload.s1.confidence_basis.no_chain", { provenance: "llm-estimate", grade: "U", synthesized: "" }),
      "no_chain_recorded: 업종에 기록된 프록시 체인이 없음; 출처 llm-estimate — 직접 데이터 아님 -> 등급 U (unknown은 Amber 상한, Green 불가)",
      "no_chain_recorded: no proxy chain recorded for the industry; provenance llm-estimate is not direct data -> grade U (unknown caps at Amber, never Green)",
    ],
    [
      prose("payload.s1.warning.cagr_single_year_period", {
        label: "L",
        droppedCagrPct: 5,
        fromYear: 2025,
        toYear: 2026,
      }),
      "L: CAGR 5%는 2025-2026 1년만 다룹니다(단일 연도); 다년 제시 CAGR로 사용하지 않았습니다",
      "L: CAGR 5% covers only 2025-2026 (one year); not used as a stated multi-year CAGR",
    ],
    [
      prose("payload.s1.warning.horizon_mismatch", { primaryHorizonYears: 5, ourHorizonYears: 4 }),
      "primary 전망 기간 5년 ≠ 상향식 기간 4년 — cagrGapPct 없음",
      "primary horizon 5y ≠ bottom-up period 4y — no cagrGapPct",
    ],
    [
      prose("payload.s1.warning.regulatory_global_note_out_of_scope", { count: 2 }),
      "2개의 regulatoryGlobalNotes 항목은 해외 전용이라 국내 매트릭스 범위 밖입니다",
      "2 regulatoryGlobalNotes entries are global-only and out of scope for a domestic matrix",
    ],
    [prose("payload.s1.section.anchor"), "기준 시장규모 (앵커)", "Base market size (anchor)"],
    [
      prose("payload.s1.section_note.anchor.verified", { verifiedCount: 3, count: 3 }),
      "검증 소스 3개 — 교차 확인 — 웹 검색 3건 기반, 원문 확인 전",
      "3 verified sources — cross-checked — based on 3 web search results, not yet checked against the original",
    ],
    [
      prose("payload.s1.chain_grade.note"),
      "LLM 추정 매트릭스 — 통계 hop 미확정으로 잠정 C. 분석가가 가치사슬 연계를 확정하면 재평가합니다.",
      "LLM-estimated matrix — provisional C because statistical hops are unconfirmed. Re-evaluated when an analyst confirms the value-chain links.",
    ],
    [
      prose("payload.s1.rag_cap.rationale"),
      "LLM 추정 파이프라인 산출 — 앵커 삼각검증(2단계)과 공시 교차검증(6단계)을 거쳐 동결하기 전까지 상한 Amber. 데이터 신뢰도가 전체 등급을 캡핑합니다.",
      "LLM-estimate pipeline output — capped at Amber until anchor triangulation (step 2) and filing cross-validation (step 6) are complete and frozen. Data confidence caps the overall grade.",
    ],
    [
      prose("payload.s1.competitive.player_note", { note: "주요 기업" }),
      "주요 기업 — LLM 추정, 공시 대조 전",
      "주요 기업 — LLM estimate, before filing cross-check",
    ],
    [
      prose("payload.s1.region_note.composed", {
        weight: "22.00%",
        basis: "prior",
        priorSource: "SIA (2026)",
        hasSource: "true",
        priorWeight: "22.00%",
        hasDeviation: "true",
        deviation: "+0.00%p",
        evenShare: "17.00%",
        origin: "none",
        originLabel: "",
        conflict: "none",
        conflictLabels: "",
        anchorTotal: "12.00",
        modelSentenceKind: "llm",
        modelSentence: "모델 문장",
      }),
      "기계 산출: 가중치 22.00% — 앵커 근거 SIA (2026)의 권역 분해 22.00% 인용(편차 +0.00%p) · 앵커 $12.00B × 가중치×믹스로 기준선 셀 구성(소수 3자리 반올림) — 모델 문장 — 검증 전",
      "Machine output: weight 22.00% — cited region split 22.00% from anchor evidence SIA (2026) (deviation +0.00%p) · anchor $12.00B × weight×mix baseline cells (rounded to 3 decimals) — 모델 문장 — before verification",
    ],
  ];

  test("every moved deterministic prose field renders in ko and en from its catalog code", () => {
    for (const [ref, koText, enText] of cases) {
      expect(translateProseValue(ref, "ko")).toBe(koText);
      expect(translateProseValue(ref, "en")).toBe(enText);
    }
  });

  test("catalog parity holds for payload.s1.* keys", () => {
    const flat = (o: any, p = ""): string[] =>
      Object.entries(o).flatMap(([k, v]) =>
        v && typeof v === "object" ? flat(v, p ? `${p}.${k}` : k) : [p ? `${p}.${k}` : k],
      );
    expect(flat((en as any).payload.s1).sort()).toEqual(flat((ko as any).payload.s1).sort());
  });
});

describe("legacy exact-match recognizer", () => {
  test("maps the fixed legacy tolerance constants to their codes at read time", () => {
    expect(recognizeLegacyProse("같은 출처 단일 입력 · 내부 정합성 확인용(독립 검증 아님)")).toMatchObject({
      code: "payload.s1.tolerance.same_source",
    });
    expect(recognizeLegacyProse("웹 발췌 값 · 원문 확인 전 · 내부 정합성 확인용(독립 검증 아님)")).toMatchObject({
      code: "payload.s1.tolerance.unverified_extract",
    });
    expect(
      recognizeLegacyProse("LLM 지식 기반 추정 · 원문 확인 전 · 내부 정합성 확인용(독립 검증 아님)"),
    ).toMatchObject({
      code: "payload.s1.tolerance.llm_prior",
    });
    expect(recognizeLegacyProse("임의의 한국어 문장")).toBeNull();
  });

  test("legacy fixed constants render in the viewer locale; other legacy prose stays as stored", () => {
    expect(
      renderProseValue("같은 출처 단일 입력 · 내부 정합성 확인용(독립 검증 아님)", createProseTranslator("en")),
    ).toBe("Single same-source input · internal consistency check only (not independent verification)");
    expect(renderProseValue("예전 자유 서술", createProseTranslator("en"))).toBe("예전 자유 서술");
  });

  test("resolveTopDownConsensus supplies both legacy string and ProseRef (sibling-compatible helper)", () => {
    const td = resolveTopDownConsensus({ externalReference: null, llmCagrFrac: null });
    expect(td.toleranceNote).toContain("탑다운 컨센서스 미입력");
    expect(isProseRef(td.toleranceRef)).toBe(true);
    expect(td.toleranceRef.code).toBe("payload.s1.tolerance.not_entered_reference");
    expect(td.pendingInputRefs[0].code).toBe("payload.s1.pending.consensus.record_reference");
    expect(td.pendingInputs).toEqual(["보정 루프에서 외부 참조로 탑다운 컨센서스 CAGR 기록"]);
  });
});

describe("server-side rendering and stored column encoding", () => {
  test("localizeProseDeep replaces code objects recursively and keeps stored payload untouched", () => {
    const payload = {
      matrix: {
        consistency: { tolerance: prose("payload.s1.tolerance.same_source") },
        regions: [{ adjustment: prose("payload.s1.region_note.domestic.single_region", { mode: "none" }) }],
        limitations: [prose("payload.s1.limitations.anchor_unset"), "LLM 한계"],
      },
      meta: { outputLocale: "en" },
    };
    const snapshot = JSON.stringify(payload);
    const koRendered = localizeProseDeep(payload, "ko") as any;
    const enRendered = localizeProseDeep(payload, "en") as any;
    expect(JSON.stringify(payload)).toBe(snapshot);
    expect(koRendered.matrix.consistency.tolerance).toContain("같은 출처 단일 입력");
    expect(enRendered.matrix.consistency.tolerance).toContain("Single same-source input");
    expect(enRendered.matrix.regions[0].adjustment).toContain("domestic single region");
    expect(JSON.stringify(enRendered)).not.toContain('"payload.s1.');
    expect(koRendered.matrix.limitations[1]).toBe("LLM 한계");
  });

  test("changelog/confidence_basis TEXT columns decode ProseRef JSON and fall back to legacy prose", () => {
    const encoded = encodeProseRef(prose("payload.s1.changelog.rerun", { versionNo: 3 }));
    expect(parseStoredProseRef(encoded)).toMatchObject({
      code: "payload.s1.changelog.rerun",
      params: { versionNo: 3 },
    });
    expect(translateStoredColumn(encoded, "en")).toBe("v3 — LLM quantitative matrix regenerated (all 8 steps)");
    expect(translateStoredColumn(encoded, "ko")).toBe("v3 — LLM 정량 매트릭스 재생성 (8단계 전체)");
    expect(translateStoredColumn("legacy changelog text", "en")).toBe("legacy changelog text");
    expect(translateStoredColumn(null, "en")).toBeNull();
  });

  test("marker tokens in server output render as catalog labels", () => {
    expect(renderMarkerTokensPlain("권역 3개 — [[needs_verification]]", "en")).toContain("Needs verification");
    expect(renderMarkerTokensPlain("권역 3개 — [[needs_verification]]", "ko")).toContain("검증 필요");
    expect(renderMarkerTokensPlain("[[estimate_needs_verification]] / [[insufficient_evidence]]", "en")).toContain(
      "Insufficient evidence",
    );
  });

  test("server prose helpers never leak raw marker tokens", () => {
    const tokens = ["[[needs_verification]]", "[[estimate_needs_verification]]", "[[insufficient_evidence]]"];
    const degenerate = prose("payload.s1.degeneracy.group", { count: 2, regions: "mea" });
    const en = translateProseValue(degenerate, "en");
    const ko = translateProseValue(degenerate, "ko");
    expect(en).toContain("Needs verification");
    expect(ko).toContain("검증 필요");
    for (const token of tokens) {
      expect(en).not.toContain(token);
      expect(ko).not.toContain(token);
    }

    const narrative =
      "추정 [[estimate_needs_verification]] · 근거 [[insufficient_evidence]] · 확인 [[needs_verification]]";
    const enNarrative = translateProseValue(narrative, "en");
    expect(enNarrative).toContain("Estimate — needs verification");
    expect(enNarrative).toContain("Insufficient evidence");
    expect(enNarrative).toContain("Needs verification");
    for (const token of tokens) expect(enNarrative).not.toContain(token);

    const column = translateStoredColumn("요약 — [[needs_verification]]", "en");
    expect(column).toContain("Needs verification");
    expect(column).not.toContain("[[needs_verification]]");

    const payload = {
      matrix: { degenerate },
      narrative,
      nested: { list: [prose("payload.s1.degeneracy.fallback", { regions: "mea" }), narrative] },
    };
    const snapshot = JSON.stringify(payload);
    const localized = localizeProseDeep(payload, "en") as any;
    expect(JSON.stringify(payload)).toBe(snapshot);
    expect(JSON.stringify(localized)).not.toMatch(
      /\[\[(?:needs_verification|estimate_needs_verification|insufficient_evidence)\]\]/,
    );
    expect(localized.matrix.degenerate).toContain("Needs verification");
    expect(localized.narrative).toContain("Estimate — needs verification");

    const list = renderProseListServer([degenerate, narrative], "en", " · ");
    expect(list).not.toMatch(/\[\[(?:needs_verification|estimate_needs_verification|insufficient_evidence)\]\]/);
    expect(list).toContain("Needs verification");
    expect(list).toContain("Insufficient evidence");
  });

  test("prompt registry contains no legacy Korean marker literal and pins the tokens", () => {
    const prompts = JSON.parse(readFileSync("app/web-next/prompts/prompts.json", "utf8")) as {
      prompts: Array<{ key: string; system?: string; template?: string; userTemplate?: string }>;
    };
    const text = prompts.prompts
      .map((p) => [p.system, p.template, p.userTemplate].filter(Boolean).join("\n"))
      .join("\n");
    expect(text).not.toContain("검증 필요");
    expect(text).not.toContain("추정/검증 필요");
    expect(text).not.toContain("근거 부족");
    expect(text).toContain("[[needs_verification]]");
    expect(text).toContain("[[estimate_needs_verification]]");
    expect(text).toContain("[[insufficient_evidence]]");
    expect(prompts.prompts.find((p) => p.key === "s1.sizing_ask_json")?.system).toContain("[[needs_verification]]");
    expect(Object.hasOwn(prompts, "transitionalAllowlist")).toBe(false);
    expect(text).not.toMatch(/[\uAC00-\uD7A3]/);
  });

  test("deterministic prose fields moved to catalogs do not contain Hangul in English catalog values", () => {
    const koFlat = JSON.stringify((ko as any).payload.s1);
    expect(koFlat).toContain("같은 출처");
    // English catalog values for moved deterministic prose are Hangul-free
    // except for the verbatim legend label test fixture intentionally using Korean data.
    const enValues = Object.values((en as any).payload.s1).flatMap(function flat(v: any): string[] {
      if (typeof v === "string") return [v];
      if (v && typeof v === "object") return Object.values(v).flatMap(flat);
      return [];
    });
    const hangulValues = enValues.filter((v) => HANGUL.test(v));
    // Catalog messages are allowed to contain literal ICU argument placeholders only;
    // no English catalog value should embed Korean prose.
    expect(hangulValues).toEqual([]);
  });
});
