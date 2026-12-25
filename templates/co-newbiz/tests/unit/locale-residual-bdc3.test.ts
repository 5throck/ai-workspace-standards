// Residual wave 3 — remaining class B/D prose, labels, vocabulary maps and
// class C diagnostics (ADR-0230 / design 2026-12-16-llm-output-locale §6.3–§6.4,
// §8, §12 row 16). Covers ko/en catalog parity for the wave-3 namespaces,
// English renders of the converted helpers, the new class C error catalog entry
// and the prompt-literal/allowlist hard bars.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import ko from "../../app/web-next/locales/ko.json";
import en from "../../app/web-next/locales/en.json";
import { catalogText } from "../../app/web-next/lib/localization/prose.ts";
import {
  TECHNICAL_ITEM_LABELS,
  ddItemStatusView,
  rollupLabel,
  technicalItemLabel,
} from "../../app/web-next/lib/technical-item-constituents.ts";
import { deriveT1, summarizeTechnicalLens, techItemLabel } from "../../app/web-next/lib/technical-lens.ts";
import { deriveFinancialAnalysis } from "../../app/web-next/lib/company-financials.ts";
import { mapSyncError, syncSuccessMessage, formatAsOfLabel } from "../../app/web-next/lib/company-page-format.ts";
import { fetchUserSourceText } from "../../app/web-next/lib/safe-fetch-text.ts";
import { checklistDisplayText, nonWaivableReason } from "../../app/web-next/lib/dd-checklist-ko.ts";
import { subjectMarketPromptBlock } from "../../app/web-next/lib/entry-market-context.ts";
import { factView } from "../../app/web-next/lib/deal-overview-view.ts";
import { buildInbox } from "../../app/web-next/lib/inbox.ts";
import { unitBasisLabel } from "../../app/web-next/lib/target-scope.ts";
import { stepTitles } from "../../app/web-next/lib/establishment.ts";
import { ENTRY_MODE_LABEL } from "../../app/web-next/lib/greenfield-entry-strategy.ts";
import { buildClaims } from "../../app/web-next/lib/company-profile-crosscheck.ts";
import { precheckRecommendation } from "../../app/web-next/lib/brownfield-precheck.ts";
import { formatDirectionLabel, unitSpec } from "../../app/web-next/lib/business-targets-format.ts";
import { hasMarker, markerToken } from "../../app/web-next/lib/markers.ts";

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
  "components.technicalItemConstituents",
  "components.technicalLens",
  "components.baselineVariance",
  "components.companyFinancials",
  "components.companyPageFormat",
  "components.safeFetchText",
  "components.covenantDscr",
  "components.ddChecklist",
  "components.sizingCorrection",
  "components.brownfieldPrecheck",
  "components.brownfieldEvalCriteria",
  "components.brownfieldTargets",
  "components.businessTargetsFormat",
  "components.businessTargets",
  "components.brownfieldCapabilityJudgement",
  "components.companyProfileCrosscheck",
  "components.companyWaccReference",
  "components.entryMarketContext",
  "components.dealOverviewView",
  "components.inbox",
  "components.marketPinning",
  "components.profileAnalystEdit",
  "components.projectCharter",
  "components.synergyPipeline",
  "components.s1QueryExpansion",
  "components.s5LinkageLabels",
  "components.routeTexts",
  "components.establishment",
  "components.betaCollectionView",
  "components.brownfieldBusinessReport",
  "components.dealOverview",
  "components.format",
  "components.gateSequenceView",
  "components.greenfieldEntryStrategy",
  "components.investmentUncertaintyS8",
  "components.s5PlanPinS8",
  "components.targetScope",
  "components.wiki",
  "components.s5ConnectStatus",
] as const;

describe("wave-3 catalogs have ko/en parity and English values carry no Hangul", () => {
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
        expect(HANGUL.test(String(e)), `${ns}.${key}`).toBe(false);
      }
    });
  }
});

describe("wave-3 deterministic helpers render in English and keep Korean defaults", () => {
  test("technical item constituents and technical lens", () => {
    expect(TECHNICAL_ITEM_LABELS.T2).toBe("기술 성숙도(TRL)");
    expect(technicalItemLabel("T2", "en")).toBe("Technology maturity (TRL)");
    expect(ddItemStatusView("pass").label).toBe("충족");
    expect(ddItemStatusView("pass", "en").label).toBe("Met");
    expect(rollupLabel("fail", "en")).toBe("Not met");
    expect(deriveT1([], "en").note).toContain("required-capability register is empty");
    expect(deriveT1([]).note).toContain("필요 역량 레지스터");
    expect(techItemLabel("T6", "en")).toBe("S9 DD reflection status");
    const enSummary = summarizeTechnicalLens([], null, { locale: "en" });
    expect(enSummary.items[0]?.note).toContain("S3 required-capability register is empty");
    expect(enSummary.items[1]?.note).toContain("S9 DD/verification checklist items");
    expect(HANGUL.test(enSummary.items.map((i) => i.note).join(" "))).toBe(false);
  });

  test("company financials notes and series labels", () => {
    const missing = deriveFinancialAnalysis(
      { corpCode: "", found: false, items: [], error: "not found" } as never,
      "en",
    );
    expect(missing.notes[0]).toBe("DART unavailable — not found");
    const empty = deriveFinancialAnalysis({ corpCode: "", found: false, items: [] } as never);
    expect(empty.notes[0]).toBe("DART 데이터 없음");
    const analysis = deriveFinancialAnalysis(
      {
        corpCode: "x",
        found: true,
        items: [
          { name: "매출액", value: 100, unit: "억원", year: "2025" },
          { name: "영업이익", value: 10, unit: "억원", year: "2025" },
          { name: "당기순이익", value: 8, unit: "억원", year: "2025" },
          { name: "자본총계", value: 50, unit: "억원", year: "2025" },
          { name: "부채총계", value: 20, unit: "억원", year: "2025" },
        ],
      } as never,
      "en",
    );
    expect(analysis.series.find((s) => s.key === "revenue")?.label).toBe("Revenue");
    expect(HANGUL.test(JSON.stringify(analysis))).toBe(false);
  });

  test("company page format helpers in English", () => {
    const message = mapSyncError(503, "dart_not_configured", "DART key missing", "en");
    expect(message).toContain("DART integration is not configured");
    expect(HANGUL.test(message)).toBe(false);
    expect(syncSuccessMessage({ inserted: 0, unchanged: 2, years: [2025] }, "en")).toContain("0 new");
    expect(formatAsOfLabel("2026-09", "en")).toBe("As of 2026-9");
    expect(formatAsOfLabel("2026-09")).toBe("2026년 9월 기준");
  });

  test("safe fetch failure reason in English", async () => {
    const r = await fetchUserSourceText(
      "https://example.test/",
      {
        validate: async () => ({ allowed: true, hostname: "example.test", resolvedAddresses: ["93.184.216.34"] }),
        transport: async () => {
          throw new Error("too_large");
        },
      },
      "en",
    );
    expect(r.status).toBe("failed");
    expect(r.reason).toBe("Response too large");
    expect(HANGUL.test(r.reason ?? "")).toBe(false);
  });

  test("checklist display text and waiver reason in English", () => {
    const enText = checklistDisplayText("chk-brownfield-feasibility-checklist", "bf-01", "English source", "en");
    expect(enText.translated).toBe(true);
    expect(HANGUL.test(enText.text)).toBe(false);
    expect(nonWaivableReason("chk-x", "bf-01", "en")).toContain("Kill Criteria");
    expect(nonWaivableReason("chk-x", "x-9")).toContain("면제 경로");
  });

  test("entry market prompt block, deal overview facts and inbox titles in English", () => {
    const block = subjectMarketPromptBlock(
      {
        regions: ["KR"],
        segments: ["construction"],
        growthRate: 0.05,
        derivedMarket: 12.5,
        derivedMarketKrwM: 17000,
        currency: "USD",
        fxRate: 1360,
        fxVolatility: 0.1,
        marketBrief: "brief",
        guard: "g",
      },
      "en",
    );
    expect(block).toContain("Target regions: KR");
    expect(block).toContain("Entry-market notes (human input): brief");
    expect(HANGUL.test(block)).toBe(false);
    const fact = factView(
      { key: "gate", value: { text: "FS", empty: false }, state: "none", note: null, href: "/x" },
      () => null,
      "en",
    );
    expect(fact.label).toBe("Gate");
    expect(fact.text).toBe("FS: No decision");
    expect(HANGUL.test(fact.text + (fact.linkText ?? ""))).toBe(false);
    const inbox = buildInbox(
      {
        proposals: [
          {
            id: "p1",
            kind: "gate_decision",
            entity_type: "opportunity",
            entity_id: "o1",
            stage_id: "S1",
            payload: { gate: "screening", decision: "go" },
            rationale: "r",
            via_client_id: null,
            status: "pending",
            expires_at: new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
            created_at: new Date().toISOString(),
          },
        ],
      } as never,
      Date.now(),
      "en",
    );
    expect(inbox[0]?.title).toContain("gate — confirm GO proposal");
    expect(HANGUL.test(inbox[0]?.title ?? "")).toBe(false);
  });

  test("remaining label helpers in English", () => {
    expect(unitBasisLabel("krw_m_year", "en")).toContain("Annual revenue");
    expect(unitBasisLabel(null, "en")).toBe("Undeclared");
    expect(stepTitles("new_entity", "en")[1]).toBe("Preparation (jurisdiction, share structure, board resolution)");
    expect(ENTRY_MODE_LABEL.build).toBe("직접 구축");
    expect(buildClaims({ competitors: [{ name: "A", note: "" }], positioning: "first" }, "en")).toEqual([
      "Competitor A: competitive relationship exists",
      "Competitive positioning: first",
    ]);
    expect(precheckRecommendation({}, "en").label).toBe("Hold — insufficient evidence");
    expect(precheckRecommendation({}).label).toBe("보류 — 근거 부족");
    expect(formatDirectionLabel("gte", "en")).toBe("at least");
    expect(unitSpec("krw_m", "en").inputLabel).toBe("KRW 100M");
  });

  test("class C error catalog entry and straggler codes exist in both locales", () => {
    expect(dot(ko as Cat, "errors.codes.financial_disclosure_missing")).toBeString();
    expect(dot(en as Cat, "errors.codes.financial_disclosure_missing")).toBeString();
    expect(HANGUL.test(String(dot(en as Cat, "errors.codes.financial_disclosure_missing")))).toBe(false);
    expect(catalogText("en", "components.dartClient.error.apiKeyMissing")).toBe("DART_API_KEY is not configured");
  });

  test("hard bars stay intact", () => {
    const root = join(import.meta.dirname, "../..");
    expect(JSON.parse(readFileSync(join(root, "scripts/co-newbiz/prompt-literal-lint.baseline.json"), "utf8"))).toEqual(
      {},
    );
    expect(JSON.parse(readFileSync(join(root, "scripts/co-newbiz/prompt-literal-lint.allow.json"), "utf8"))).toEqual(
      [],
    );
    expect(hasMarker(markerToken("needs_verification"), "needs_verification")).toBe(true);
    expect(hasMarker("검증 필요", "needs_verification")).toBe(true);
  });
});
