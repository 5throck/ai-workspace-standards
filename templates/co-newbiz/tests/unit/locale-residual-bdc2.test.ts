// Residual wave 2 — class B/D deterministic prose, view labels and class C
// developer/error text (ADR-0230 / design 2026-12-16-llm-output-locale §6.3–§6.4,
// §8, §12 row 16). Covers ko/en key parity and English renders for the newly
// catalogued modules, legacy Korean defaults, class C messages and hard bars.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import ko from "../../app/web-next/locales/ko.json";
import en from "../../app/web-next/locales/en.json";
import { catalogText } from "../../app/web-next/lib/localization/prose.ts";
import { buildFinancialCommentary, historicalGrowthStats } from "../../app/web-next/lib/financial-commentary.ts";
import { computeSynergyScore } from "../../app/web-next/lib/synergy-score.ts";
import { draftFinancialVerdict, rubricFields } from "../../app/web-next/lib/brownfield-financial-rubric.ts";
import {
  siteControlState,
  codeMeta,
  validateNaReason,
  validateMigrationNote,
  scopeErrorText,
  judgedLine,
  statusText,
  notCountedNotice,
  countAnnouncement,
  peoplePlanView,
  replacedJudgedHelp,
  tabStepTags,
  splitScopeWarnings,
  planReadinessLabel,
  tabLabel,
} from "../../app/web-next/lib/greenfield-dd-view.ts";
import {
  bfCodeMeta,
  bfScopeErrorText,
  bfJudgedLine,
  bfCountAnnouncement,
  bfOptInExtrasLines,
  bfExtraChecklistLabel,
} from "../../app/web-next/lib/brownfield-dd-view.ts";
import {
  localizeItem,
  localizeNotPerformedReason,
  ai2ndStatusMessage,
  reviewOriginText,
  citationLabel,
  gateDisplayName,
} from "../../app/web-next/lib/review/review-display.ts";
import { localizeMessage, localizeRequirement, glossaryCategoryLabel } from "../../app/web-next/lib/labels.ts";
import { checkMatrixConsistencyDetailed, checkSegmentAxis, SEGMENTS } from "../../app/web-next/lib/market-sizing.ts";
import {
  s1ManifestLine,
  s1StructureLines,
  s1UnsetLabel,
  s3CapabilityLines,
  stageFinancialsLines,
  stalePinFallbackLine,
} from "../../app/web-next/lib/brownfield-universe.ts";
import { readRegionSplit, composeRegionNote } from "../../app/web-next/lib/region-prior.ts";
import { normalizeJudgementProposal } from "../../app/web-next/lib/capability-judgement-draft.ts";
import { classifyLlmConfigFailure } from "../../app/web-next/lib/llm.ts";
import {
  dryRunnablePromptCheck,
  renderExportMarkdown,
  type DryRunExportPackage,
} from "../../app/web-next/lib/dry-run.ts";
import { hasMarker, isMarkerOnly, markerToken } from "../../app/web-next/lib/markers.ts";

const HANGUL = /[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/;
type Cat = Record<string, unknown>;
const dot = (cat: Cat, key: string): unknown =>
  key.split(".").reduce<unknown>((acc, k) => (acc && typeof acc === "object" ? (acc as Cat)[k] : undefined), cat);
function leafKeys(obj: unknown, prefix = ""): string[] {
  if (typeof obj === "string") return [prefix];
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return [];
  return Object.entries(obj as Record<string, unknown>).flatMap(([k, v]) => leafKeys(v, prefix ? `${prefix}.${k}` : k));
}

const NEW_NAMESPACES = [
  "components.marketSizing",
  "components.financialCommentary",
  "components.synergyScore",
  "components.brownfieldFinancialRubric",
  "components.greenfieldDdView",
  "components.brownfieldDdView",
  "components.reviewDisplay",
  "components.labels",
  "components.brownfieldUniverse",
  "components.dryRun",
  "components.regionPrior",
  "components.capabilityJudgementDraft",
  "components.llm",
  "components.llmJson",
] as const;

describe("new residual catalogs have ko/en parity and English values carry no Hangul", () => {
  for (const ns of NEW_NAMESPACES) {
    test(ns, () => {
      const koObj = dot(ko as Cat, ns);
      const enObj = dot(en as Cat, ns);
      expect(koObj).toBeDefined();
      expect(enObj).toBeDefined();
      const koKeys = leafKeys(koObj)
        .filter((k) => k.length > 0)
        .sort();
      const enKeys = leafKeys(enObj)
        .filter((k) => k.length > 0)
        .sort();
      expect(enKeys).toEqual(koKeys);
      expect(koKeys.length).toBeGreaterThan(0);
      for (const key of enKeys) {
        const k = dot(ko as Cat, `${ns}.${key}`);
        const e = dot(en as Cat, `${ns}.${key}`);
        expect(typeof k).toBe("string");
        expect(typeof e).toBe("string");
        expect(String(k).trim().length).toBeGreaterThan(0);
        expect(String(e).trim().length).toBeGreaterThan(0);
        // gateScan holds legacy Korean pattern needles by design.
        if ((ns === "components.reviewDisplay" && key.startsWith("gateScan.")) || key.endsWith("Regex")) continue;
        expect(HANGUL.test(String(e)), `${ns}.${key}`).toBe(false);
      }
    });
  }
});

describe("deterministic B/D helpers render in English and keep Korean defaults", () => {
  const analysis = {
    available: true,
    years: ["2021", "2022", "2023", "2024", "2025"],
    series: [
      {
        key: "revenue",
        label: "매출액",
        points: [1000, 1200, 1440, 1728, 2073.6].map((value, i) => ({ year: `202${i + 1}`, value })),
      },
    ],
    ratios: [2, 3, 4, 5].map((value, i) => ({
      year: `202${i + 2}`,
      revenueGrowth: value / 10 - 0.15,
      operatingMargin: 0.08,
      debtRatio: 1.1,
      roe: 0.11,
    })),
    missingAccounts: [],
    notes: [],
  } as never;
  test("financial commentary", () => {
    const koC = buildFinancialCommentary(analysis);
    const enC = buildFinancialCommentary(analysis, "target", "en");
    expect(koC.summary.find((c) => c.key === "revenue_cagr")?.label).toBe("매출액 5년 CAGR");
    expect(enC.summary.find((c) => c.key === "revenue_cagr")?.label).toBe("Revenue 5-year CAGR");
    expect(HANGUL.test(JSON.stringify(enC))).toBe(false);
    expect(historicalGrowthStats(analysis).cagrBasis).toBe("single");
  });

  test("synergy score", () => {
    const inputs = {
      opportunity: { market_scope: "Robotics", value_chain_node: null, name: "Robo" },
      profile: {
        industryExposure: ["Robotics"],
        strengths: ["Servo"],
        ratios: [{ year: "2025", debtRatio: 80, roe: 12, operatingMargin: 8 }],
      },
      markets: [{ industry: "Robotics", cagr: 0.12, relatedIndustries: ["Robotics", "Automation"] }],
      capabilityCoverage: 70,
    };
    const koR = computeSynergyScore(inputs);
    const enR = computeSynergyScore(inputs, "en");
    expect(koR.factors[0]?.label).toBe("시장 매력도");
    expect(enR.factors[0]?.label).toBe("Market attractiveness");
    expect(enR.factors[0]?.note).toContain("normalized");
    expect(HANGUL.test(JSON.stringify(enR))).toBe(false);
  });

  test("brownfield financial rubric", () => {
    expect(rubricFields("revenue_5y")[0]?.label).toBe("최소 데이터 연수");
    expect(rubricFields("revenue_5y", "en")[0]?.label).toBe("Minimum data years");
    const koD = draftFinancialVerdict("revenue_5y", analysis, null);
    const enD = draftFinancialVerdict("revenue_5y", analysis, null, "en");
    expect(koD.note).toContain("DART 자동초안");
    expect(enD.note).toContain("DART automatic draft");
    expect(HANGUL.test(JSON.stringify(enD))).toBe(false);
  });

  test("greenfield and brownfield DD view helpers", () => {
    const scope = {
      sub_track: "existing_business_rbd",
      sub_track_class: "existing_business_rbd",
      selection_active: true,
      opted_in: true,
      extra_checklists: [],
      site: {
        site_required: true,
        basis: "confirmed",
        site_steps_apply: true,
        confirmed_by: "kim",
        confirmed_at: "2026-10-01",
      },
      na_reason_checklists: [],
      excluded_steps: [2],
      warnings: [],
    } as never;
    const koSite = siteControlState(scope);
    const enSite = siteControlState(scope, null, "en");
    expect(koSite.text).toContain("확인됨");
    expect(enSite.text).toContain("Confirmed");
    expect(HANGUL.test(enSite.text)).toBe(false);
    expect(
      codeMeta({
        code: "A",
        judgeable: true,
        rule: "overlay",
        checklist_id: "c",
        item_id: "i",
        overlay_code: "A",
        reading: null,
        reason: null,
        note: null,
        replaced_by: [],
        fallback: null,
        steps: [],
      }).label,
    ).toBe("A 그대로 적용");
    expect(
      codeMeta(
        {
          code: "A",
          judgeable: true,
          rule: "overlay",
          checklist_id: "c",
          item_id: "i",
          overlay_code: "A",
          reading: null,
          reason: null,
          note: null,
          replaced_by: [],
          fallback: null,
          steps: [],
        },
        "en",
      ).label,
    ).toBe("A Apply as written");
    expect(validateNaReason("", "en")).toContain("reason");
    expect(validateMigrationNote("", "en")).toContain("migration note");
    expect(scopeErrorText("human_only", 400, "", "en")).toContain("human account");
    expect(statusText("pass", "en")).toBe("Met");
    expect(notCountedNotice({ counted: false }, "en")?.text).toContain("Reference-only");
    expect(replacedJudgedHelp("en")).toContain("replacement item");
    expect(tabStepTags(scope, { domain: "technical", checklistId: "chk-technical-dd-checklist" }, "en")).toEqual([]);
    expect(splitScopeWarnings(["no default for site requirement"], "en").notes).toHaveLength(1);
    expect(planReadinessLabel(scope, "en")).toBeString();
    expect(
      tabLabel(scope, { domain: "technical", checklistId: "chk-technical-dd-checklist", title: "Technical" }, "en"),
    ).toBeString();
    expect(judgedLine(scope, [])).toBeNull();
    expect(countAnnouncement(null, "en")).toBe("");
    expect(peoplePlanView(null, [], "en")).toBeNull();

    expect(bfCodeMeta({ code: "R" } as never).label).toBe("R 이 거래 유형에 맞게 읽기");
    expect(bfCodeMeta({ code: "R" } as never, "en").label).toBe("R Read for this deal type");
    expect(bfScopeErrorText("not_brownfield", 400, "", "en")).toContain("brownfield-track");
    expect(bfJudgedLine(null, [])).toBeNull();
    expect(bfCountAnnouncement(null, "en")).toBe("");
    expect(bfExtraChecklistLabel("chk-x", "en")).toBe("chk-x");
    expect(
      bfOptInExtrasLines(
        {
          eligible: true,
          reason: null,
          before: { judged: 0, judgeable: 0 },
          after: { judged: 0, judgeable: 0, workspace_judgeable: 0, excluded: 0 },
          moves_to_previous_scope: [],
          fails_stay_unmet: [],
        },
        "en",
      ),
    ).toEqual([]);
  });

  test("market sizing consistency and segment axis details", () => {
    const missing = checkMatrixConsistencyDetailed(
      {
        regions: [{ code: "KR", weight: 100, mix: { seg: 100 } }],
        segments: [{ code: "seg" }],
        baseline2026: { KR: { seg: 1 } },
        cagrBase: { KR: { seg: 0.05 } },
        anchor: { total: 0 },
      } as never,
      "en",
    );
    expect(missing.violations.some((v) => v.detail.includes("Anchor"))).toBe(true);
    expect(HANGUL.test(JSON.stringify(missing.violations))).toBe(false);
    const axis = checkSegmentAxis(
      {
        regions: [{ code: "KR" }],
        segments: [{ code: "seg" }],
        baseline2026: { XX: { seg: 1 } },
        cagrBase: {},
      } as never,
      "en",
    );
    expect(axis[0]?.detail).toContain("outside the axis");
    expect(SEGMENTS[0]?.label).toBe("건설");
    expect(catalogText("en", "components.marketSizing.segment.construction")).toBe("Construction");
  });

  test("brownfield universe manifest helpers", () => {
    const res = {
      row: {
        id: "v1",
        version_no: 7,
        payload: JSON.stringify({
          matrix: {
            anchor: { total: 12.34 },
            segments: [{ code: "a", label: "A" }],
            regions: [{ code: "KR", weight: 100 }],
          },
        }),
        data_confidence_grade: "B",
        chain_hops: 1,
        confidence_basis: null,
        industry_id: "i1",
      },
      resolution: "pinned" as const,
      pinDiscarded: false,
    };
    const koLine = s1ManifestLine(res);
    const enLine = s1ManifestLine(res, "en");
    expect(koLine).toContain("S1 시장분석 (고정 버전 v7");
    expect(enLine).toContain("S1 market analysis (Pinned version v7");
    expect(enLine).not.toMatch(HANGUL);
    expect(s1StructureLines(res.row.payload, "en").join(" ")).toContain("Segments:");
    expect(stageFinancialsLines([], "en")[0]).toContain("Value-chain stage financials");
    expect(
      s3CapabilityLines(
        JSON.stringify({
          rows: [{ capability: "X", requiredLevel: "high", held: { status: "leading" }, necessity: "essential" }],
        }),
        "en",
      ).lines[0],
    ).toContain("industry leading");
    expect(stalePinFallbackLine("en")).toContain("incomplete");
    const fakeDb = { query: () => ({ get: () => ({ market_scope: null, industry_id: null }) }) } as never;
    expect(s1UnsetLabel(fakeDb, "o1", "en")).toContain("market_scope not set");
    void s1UnsetLabel;
  });

  test("region prior details and composed note", () => {
    const bad = readRegionSplit({ raw: null, estimate: 100 }, "en");
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.detail).toBe("no split");
    const noteKo = composeRegionNote({
      weight: 25,
      basis: "prior",
      priorWeight: 25,
      weightDeviationPp: 0,
      prior: {
        state: "selected",
        selected: {
          label: "SIA",
          estimate: 10,
          year: 2026,
          share: {},
          rankKeys: {} as never,
          sourceGrounding: {},
          checks: {} as never,
        },
      } as never,
      evenSharePct: 17,
      anchorTotal: 10,
      modelSentence: "reason",
    });
    const noteEn = composeRegionNote(
      {
        weight: 25,
        basis: "prior",
        priorWeight: 25,
        weightDeviationPp: 0,
        prior: {
          state: "selected",
          selected: {
            label: "SIA",
            estimate: 10,
            year: 2026,
            share: {},
            rankKeys: {} as never,
            sourceGrounding: {},
            checks: {} as never,
          },
        } as never,
        evenSharePct: 17,
        anchorTotal: 10,
        modelSentence: "reason",
      },
      "en",
    );
    expect(noteKo).toContain("기계 산출");
    expect(noteEn).toContain("Machine output");
    expect(HANGUL.test(noteEn)).toBe(false);
  });

  test("capability judgement draft unfilled/alias localization", () => {
    const koN = normalizeJudgementProposal({ id: "x", resolution: "bad", basis: {} });
    const enN = normalizeJudgementProposal({ id: "x", resolution: "bad", basis: {} }, "en");
    expect(koN.unfilled.resolution).toBe("해소 방식 값이 올바르지 않음");
    expect(enN.unfilled.resolution).toBe("Resolution value is not valid");
    expect(
      normalizeJudgementProposal({ id: "x", grade: "높음", rationale: "ok", basis: { grade: "g" } }).proposal?.grade,
    ).toBe("high");
  });

  test("review display legacy fallback in English", () => {
    expect(gateDisplayName("entity_ic")).toBe("법인 심의");
    expect(gateDisplayName("entity_ic", "en")).toBe("Entity IC review");
    expect(localizeNotPerformedReason("reviewer domain unresolved", "en")).toBe("reviewer domain unresolved");
    expect(localizeNotPerformedReason("LLM provider is not configured")).toBe(
      "LLM 제공자가 설정되지 않아 검토하지 못했습니다.",
    );
    expect(localizeItem({ claim: "Stage S1 (시장) completion predicate is satisfied", reason: "x" }).localized).toBe(
      true,
    );
    const enItem = localizeItem({ claim: "Stage S1 (Market) completion predicate is satisfied", reason: "x" }, "en");
    expect(enItem.claim).toContain("completion criteria are met");
    expect(HANGUL.test(enItem.claim + enItem.reason)).toBe(false);
    expect(
      ai2ndStatusMessage({ performed: false, not_performed_reason: "LLM provider is not configured" }, "en"),
    ).toContain("was not performed");
    expect(reviewOriginText({ origin: "AI 2st" as never, performed: false }, "en")).toBe("AI 2nd · not performed");
    expect(
      reviewOriginText(
        { origin: "AI 2nd", performed: true, reviewer_domain: "technical", reviewer_agent: "platform-lead" },
        "en",
      ),
    ).toBe("AI 2nd · technical domain · platform-lead");
    expect(citationLabel("AI 1st", null, "stage:S8", "en")).toBe("AI 1st · S8 stage");
  });

  test("labels legacy rewriters and glossary labels", () => {
    expect(localizeMessage("LLM provider is not configured", "ko")).toContain("AI 모델이 연결되어 있지 않아");
    expect(localizeMessage("LLM provider is not configured", "en")).toBe("LLM provider is not configured");
    expect(localizeRequirement("기회 선택(selected)이 필요합니다")).toBe("기회 선택이 필요합니다");
    expect(localizeRequirement("기회 선택(selected)이 필요합니다", "en")).toBe("기회 선택(selected)이 필요합니다");
    expect(glossaryCategoryLabel("business").label).toBe("사업");
    expect(glossaryCategoryLabel("business", "en").label).toBe("Business");
  });

  test("class C developer/error strings are English and catalog codes exist", () => {
    expect(classifyLlmConfigFailure("ko").reason.length).toBeGreaterThan(0);
    expect(HANGUL.test(classifyLlmConfigFailure("en").reason)).toBe(false);
    expect(dryRunnablePromptCheck("no.such_key") as never).toMatchObject({ ok: false, code: "unknown_prompt" });
    const pkg = {
      sessionId: "s1",
      promptKey: "p1",
      activityId: null,
      stageId: null,
      purpose: "test",
      catalogVersion: "1",
      specVersion: "1",
      baseAgentKey: "pm",
      overrideAgentKey: null,
      baseSystem: "BASE",
      overrideSystemProvided: null,
      effectiveOverrideSystem: "BASE",
      outputLocale: "ko",
      compareLocale: null,
      baseTemplate: null,
      overrideTemplateProvided: null,
      effectiveOverrideTemplate: null,
      diff: { addedLines: 0, removedLines: 0, changed: false },
      preference: null,
      preferenceNote: null,
      evidence: {
        baseOutput: null,
        overrideOutput: null,
        baseSource: null,
        overrideSource: null,
        baseRunCallId: null,
        overrideRunCallId: null,
        costUsd: null,
        ledgerRuns: 0,
        ledgerLlmCalls: 0,
        lastRunAt: null,
      },
      createdBy: "u",
      generatedAt: "2026-12-17T00:00:00.000Z",
      proposalOnly: true,
    } as DryRunExportPackage;
    expect(renderExportMarkdown(pkg)).toContain("제안 전용");
    const mdEn = renderExportMarkdown(pkg, "en");
    expect(mdEn).toContain("Proposal only");
    expect(HANGUL.test(mdEn)).toBe(false);
    for (const code of ["goal_exists", "goal_not_active", "invalid_preference", "not_executed", "dynamic_prompt"]) {
      expect(dot(ko as Cat, `errors.codes.${code}`)).toBeString();
      expect(dot(en as Cat, `errors.codes.${code}`)).toBeString();
      expect(HANGUL.test(String(dot(en as Cat, `errors.codes.${code}`)))).toBe(false);
    }
  });

  test("markers and hard bars remain intact", () => {
    expect(hasMarker("[[needs_verification]]", "needs_verification")).toBe(true);
    expect(hasMarker("검증 필요", "needs_verification")).toBe(true);
    expect(isMarkerOnly(markerToken("insufficient_evidence"), "insufficient_evidence")).toBe(true);
    const root = join(import.meta.dirname, "../..");
    expect(JSON.parse(readFileSync(join(root, "scripts/co-newbiz/prompt-literal-lint.baseline.json"), "utf8"))).toEqual(
      {},
    );
    expect(JSON.parse(readFileSync(join(root, "scripts/co-newbiz/prompt-literal-lint.allow.json"), "utf8"))).toEqual(
      [],
    );
  });
});
