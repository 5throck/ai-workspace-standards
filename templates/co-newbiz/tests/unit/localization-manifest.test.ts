// S1 localization manifest (design 2026-12-16-llm-output-locale §7.3):
// JSON-Pointer pattern extraction of narrative fields, deterministic-code
// exclusion, legacyProseFields for PR 10, and prompt-key mapping.
import { describe, expect, test } from "bun:test";
import {
  LOCALIZATION_MANIFEST,
  legacyProseFields,
  localizedFields,
  manifestFor,
  promptKeyForField,
} from "../../app/web-next/lib/localization/manifest.ts";

function fixturePayload() {
  return {
    methodology: "v1",
    meta: { outputLocale: "ko" },
    stepSummaries: [
      {
        step: 1,
        summary: "struktur 요약",
        summaryCodes: [{ code: "payload.s1.x", params: {} }],
        source: "llm",
        pendingInputs: [{ code: "payload.s1.pending.hops", params: {} }],
      },
      {
        step: 2,
        summary: "",
        summaryCodes: [{ code: "payload.s1.summary.fallback", params: { industry: "x", title: "y" } }],
        source: "synthesis",
        pendingInputs: [],
      },
    ],
    matrix: {
      chainDirection: {
        position: "midstream",
        note: "가치사슬 설명",
        relatedIndustries: [{ relation: "전방", name: "산업", note: "관계 설명" }],
      },
      competitive: {
        structure: { code: "payload.s1.competitive.structure_fallback", params: {} },
        players: [
          {
            name: "Player",
            tier: "leader",
            note: { code: "payload.s1.competitive.player_note", params: { note: "플레이어 설명" } },
            attributes: [{ label: "share", value: "12.5%" }],
          },
        ],
      },
      qualitative: {
        opportunityFactors: ["기회", { code: "payload.s1.qualitative.opportunity_fallback", params: {} }],
        riskFactors: [],
      },
      limitations: ["한계", { code: "payload.s1.limitations.anchor_unset", params: {} }],
      externalForecast: {
        sourceLabel: "S",
        targetYear: 2030,
        marketSize: 1,
        note: { code: "payload.s1.external_forecast.note.fallback", params: {} },
        gapAnalysis: "격차 설명",
        newDrivers: ["드라이버"],
      },
      crossValidation: [{ claim: "주장", status: "confirmed", evidence: "근거" }],
      verificationLedger: [{ claim: "주장", status: "confirmed", note: "메모" }],
      killCriteriaProposals: [{ name: "K", thresholdText: "10%", rationale: "이유", severity: "high" }],
      demandPipeline: [{ tier: 1, project: "Project Proper", status: "상태 설명" }],
      regulatoryComparison: [{ jurisdiction: "KR", item: "항목", status: "규제 설명", confirmedDirectly: true }],
      regions: [
        {
          code: "china",
          label: "중국",
          weight: 100,
          mix: {},
          adjustment: { code: "payload.s1.region_note.composed", params: { modelSentence: "모델 문장" } },
        },
      ],
      consistency: {
        tolerance: { code: "payload.s1.tolerance.same_source", params: {} },
        warnings: [{ code: "horizon_mismatch", detail: { code: "payload.s1.warning.horizon_mismatch", params: {} } }],
      },
      chainGrade: { grade: "C", statisticalHops: 0, note: { code: "payload.s1.chain_grade.note", params: {} } },
      ragCapRecommendation: { grade: "amber", rationale: { code: "payload.s1.rag_cap.rationale", params: {} } },
      sectionConfidence: [
        {
          section: { code: "payload.s1.section.anchor", params: {} },
          grade: "C",
          note: { code: "payload.s1.section_note.anchor.unverified", params: { verifiedCount: 0, count: 0 } },
        },
      ],
      anchor: {
        sources: [
          {
            label: "S",
            estimate: 1,
            status: "consensus",
            note: [{ code: "payload.s1.source_note.web_extract_note", params: {} }],
            quote: "verbatim quote",
          },
        ],
        total: 1,
      },
      baseline2026: { china: { seg: 1 } },
      cagrBase: { china: { seg: 0.05 } },
      limitations2: undefined,
    },
  };
}

function paths(entityType: string, payload: unknown): string[] {
  return localizedFields(entityType, payload).map((f) => f.path);
}

describe("localizedFields — market_sizing_version", () => {
  test("extract narrative strings with concrete RFC 6901 JSON Pointers", () => {
    const fields = localizedFields("market_sizing_version", fixturePayload());
    const map = new Map(fields.map((f) => [f.path, f.text]));
    expect(map.get("/stepSummaries/0/summary")).toBe("struktur 요약");
    expect(map.get("/matrix/chainDirection/note")).toBe("가치사슬 설명");
    expect(map.get("/matrix/chainDirection/relatedIndustries/0/note")).toBe("관계 설명");
    expect(map.get("/matrix/competitive/players/0/note/params/note")).toBe("플레이어 설명");
    expect(map.get("/matrix/qualitative/opportunityFactors/0")).toBe("기회");
    expect(map.get("/matrix/limitations/0")).toBe("한계");
    expect(map.get("/matrix/externalForecast/gapAnalysis")).toBe("격차 설명");
    expect(map.get("/matrix/crossValidation/0/claim")).toBe("주장");
    expect(map.get("/matrix/crossValidation/0/evidence")).toBe("근거");
    expect(map.get("/matrix/killCriteriaProposals/0/rationale")).toBe("이유");
    expect(map.get("/matrix/demandPipeline/0/status")).toBe("상태 설명");
    expect(map.get("/matrix/regulatoryComparison/0/status")).toBe("규제 설명");
    expect(map.get("/matrix/regions/0/adjustment/params/modelSentence")).toBe("모델 문장");
  });

  test("never extract deterministic prose codes, numbers, ids, URLs, enums or verbatim quotes", () => {
    const fields = localizedFields("market_sizing_version", fixturePayload());
    const all = fields.map((f) => f.text);
    expect(all.some((t) => t.startsWith("payload."))).toBe(false);
    expect(all).not.toContain("verbatim quote");
    expect(all).not.toContain("구형");
    expect(all).not.toContain("payload.s1.tolerance.same_source");
    // code-only fields (competitive structure, tolerance, notes, pending inputs) are absent
    const p = fields.map((f) => f.path);
    expect(p).not.toContain("/matrix/competitive/structure");
    expect(p).not.toContain("/matrix/consistency/tolerance");
    expect(p).not.toContain("/stepSummaries/0/pendingInputs/0");
    expect(p).not.toContain("/matrix/chainGrade/note");
    expect(p).not.toContain("/matrix/sectionConfidence/0/note");
    expect(p).not.toContain("/matrix/regions/0/adjustment");
  });

  test("every manifest entry has narrativeFields and a legacyProseFields list", () => {
    expect(manifestFor("market_sizing_version")).toBe(LOCALIZATION_MANIFEST.market_sizing_version);
    expect(LOCALIZATION_MANIFEST.market_sizing_version.legacyProseFields).toContain("/matrix/consistency/tolerance");
    expect(LOCALIZATION_MANIFEST.market_sizing_version.legacyProseFields).toContain("/stepSummaries/*/pendingInputs/*");
    expect(localizedFields("unknown_entity", fixturePayload())).toEqual([]);
  });

  test("legacyProseFields extracts deterministic prose from a pre-change version for backfill", () => {
    const legacy = {
      stepSummaries: [{ step: 4, summary: "요약", pendingInputs: ["셀별 CAGR 근거(소스) 입력"] }],
      matrix: {
        consistency: { tolerance: "같은 출처 단일 입력 · 내부 정합성 확인용(독립 검증 아님)" },
        externalForecast: { note: "primary 출처 웹 발췌 전망 — 같은 출처, 원문 확인 전" },
        chainGrade: { note: "LLM 추정 매트릭스 — 통계 hop 미확정으로 잠정 C..." },
        sectionConfidence: [
          { section: "기준 시장규모 (앵커)", note: "외부 소스 없음 — 모델 추정 — 벤더 리포트 원문 대조 전" },
        ],
        regions: [{ code: "china", adjustment: "기계 산출: ..." }],
        anchor: {
          sources: [
            {
              note: "웹 검색 발췌에서 추출한 시장규모 추정치 — 원문 확인 전",
              methodology: "웹 검색 발췌 추출 (기준 2026년)",
            },
          ],
        },
        limitations: ["LLM 한계"],
      },
    };
    const fields = legacyProseFields("market_sizing_version", legacy);
    const p = fields.map((f) => f.path);
    expect(p).toContain("/matrix/consistency/tolerance");
    expect(p).toContain("/matrix/externalForecast/note");
    expect(p).toContain("/matrix/regions/0/adjustment");
    expect(p).toContain("/stepSummaries/0/pendingInputs/0");
    expect(p).toContain("/matrix/anchor/sources/0/note");
    expect(fields.every((f) => f.fieldKind === "legacy_prose")).toBe(true);
  });

  test("promptKeyForField maps unambiguous narrative paths", () => {
    expect(promptKeyForField("market_sizing_version", "/stepSummaries/0/summary")).toBe("s1.sizing_summarize");
    expect(promptKeyForField("market_sizing_version", "/matrix/crossValidation/2/claim")).toBe(
      "s1.sizing_ask_json.cross_validation",
    );
    expect(promptKeyForField("market_sizing_version", "/matrix/limitations/0")).toBe("s1.sizing_ask_json.limitations");
    expect(promptKeyForField("market_sizing_version", "/matrix/chainDirection/note")).toBe(
      "s1.sizing_ask_json.value_chain_position",
    );
    expect(promptKeyForField("other", "/stepSummaries/0/summary")).toBeNull();
  });
});
