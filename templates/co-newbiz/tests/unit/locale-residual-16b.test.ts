// PR 16b (part 1) — deterministic residual catalogs and viewer-locale rendering
// (ADR-0230 / design 2026-12-16-llm-output-locale §8, §12 row 16 follow-up).
import { testDataPath } from "../helpers/test-data-path.ts";
import { describe, expect, test, afterAll } from "bun:test";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "../..");
const TEST_DB = testDataPath("test-locale-residual-16b.sqlite");
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB + s)) rmSync(TEST_DB + s);

const { runMigrations } = await import("../../db/migrate.ts");
runMigrations(TEST_DB);
const { getDb } = await import("../../db/client.ts");
const db = getDb(TEST_DB);

const HANGUL = /[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/;

afterAll(() => {
  db.close();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB + s)) rmSync(TEST_DB + s);
});

describe("deterministic residual prose renders in the requested locale", () => {
  test("pure helpers: anchor scope, share guard, entry-market reach, S8 lens, uncertainty, entry strategy", async () => {
    const anchor = await import("../../app/web-next/lib/anchor-scope.ts");
    const share = await import("../../app/web-next/lib/share-guard.ts");
    const em = await import("../../app/web-next/lib/entry-market.ts");
    const lens = await import("../../app/web-next/lib/s8-lens-status.ts");
    const unc = await import("../../app/web-next/lib/investment-uncertainty-s8.ts");
    const es = await import("../../app/web-next/lib/greenfield-entry-strategy.ts");

    const scopeKo = anchor.compareAnchorScope(null, null);
    const scopeEn = anchor.compareAnchorScope(null, null, "en");
    expect(HANGUL.test(scopeKo.reason)).toBe(true);
    expect(HANGUL.test(scopeEn.reason)).toBe(false);
    expect(HANGUL.test(anchor.anchorScopeConfidenceNote("en"))).toBe(false);

    expect(share.shareUnsourcedLabel(0.005)).toBe("근거 없는 기본 점유율 (0.50%)");
    expect(share.shareUnsourcedLabel(0.005, "en")).toBe("Unsourced default market share (0.50%)");
    expect(HANGUL.test(share.shareUnsourcedLabel(0.005, "en"))).toBe(false);

    const reached = em.compareReachedScope(
      { regions: ["we"] },
      { regions: ["we"], segments: [], unit_basis: null } as never,
      "en",
    );
    expect(reached.status).toBe("exact");
    expect(HANGUL.test(reached.reason)).toBe(false);
    expect(HANGUL.test(em.entryMarketScopeNote("en"))).toBe(false);
    expect(HANGUL.test(em.entryMarketConfidenceNote("en"))).toBe(false);
    expect(HANGUL.test(em.regionDefinitionCaveat("en"))).toBe(false);

    expect(lens.goalsStatusText({ goalCount: 2, met: 1, hasCase: true })).toBe("목표 2개 중 달성 1개");
    expect(lens.goalsStatusText({ goalCount: 2, met: 1, hasCase: true }, "en")).toBe("1 of 2 goals met");
    expect(
      HANGUL.test(
        lens.financialLensStatus(
          { hasAdoptedCase: false, baseIrr: null, hurdleIrr: null, downsideNpvP50: null, missedGoals: 0, goalCount: 0 },
          "en",
        ).reasons[0],
      ),
    ).toBe(false);
    expect(
      HANGUL.test(lens.technicalLensBriefLine({ status: "met", judged: 6, total: 6, cautionItems: [] }, "en")),
    ).toBe(false);

    const view: import("../../app/web-next/lib/investment-uncertainty-s8.ts").InvestUncertaintyView = {
      hasRun: false,
      opportunityId: null,
      run: null,
      total: null,
      exceed: null,
      topSensitivities: [],
      npv: { state: "not_applicable", stale: false, reason: null, label: "", includes: false },
      disclaimer: "",
      infoLine: null,
    };
    expect(HANGUL.test(unc.investUncertaintyBriefText(view))).toBe(true);
    expect(HANGUL.test(unc.investUncertaintyBriefText(view, "en"))).toBe(false);

    const esText = es.entryStrategyText("[진출방식] build*,partner\n시장 진출", "en");
    expect(esText).toContain("Entry strategy: Direct build (primary), Strategic partnership");
    expect(esText).toContain("rationale: 시장 진출");
    expect(es.entryStrategyText(`[진출방식] build\n근거`, "en")).not.toContain("진출방식");
  });

  test("gate manifest renders in ko and en", async () => {
    const gb = await import("../../app/web-next/lib/gate-brief.ts");
    const ko = gb.gateManifest("project", "fs");
    const en = gb.gateManifest("project", "fs", "en");
    expect(ko?.some((m) => HANGUL.test(m))).toBe(true);
    expect(en).toBeDefined();
    expect(en!.some((m) => HANGUL.test(m))).toBe(false);
    expect(en).toContain("S8 adopted Business Case and valuation summary");
  });

  test("report composer, IC review steps and risk heatmap render deterministic labels in en", async () => {
    const { composeProjectReport } = await import("../../app/web-next/lib/report-composer.ts");
    const { icReviewStepsView } = await import("../../app/web-next/lib/ic-review-steps.ts");
    const { buildRiskHeatmap } = await import("../../app/web-next/lib/risk-heatmap.ts");
    const { buildBriefingPack } = await import("../../app/web-next/lib/briefing-pack.ts");
    const now = "2026-12-17T00:00:00Z";
    db.run("INSERT INTO md_project (id, project_no, created_at, project_name, track) VALUES (?,?,?,?,?)", [
      "p-16b",
      "P-16B",
      now,
      "Residual 16b",
      "greenfield",
    ]);

    const reportKo = composeProjectReport(db, "p-16b", "P-16B", "Residual 16b");
    const reportEn = composeProjectReport(db, "p-16b", "P-16B", "Residual 16b", "en");
    expect(reportKo.markdown).toContain("투자 검토 보고서");
    expect(reportEn.markdown).toContain("Investment Review Report");
    expect(reportEn.markdown).toContain("## 1. Executive Summary");
    expect(reportEn.markdown).toContain("## 8. Risk heatmap summary");
    expect(reportEn.markdown).toContain("## 12. Investment-review procedure steps");
    expect(reportEn.sections.join("|")).not.toMatch(HANGUL);

    const stepsKo = icReviewStepsView(db, "p-16b");
    const stepsEn = icReviewStepsView(db, "p-16b", "en");
    expect(stepsKo.entity[0]!.title).toContain("종합 등급 제안");
    expect(stepsEn.entity[0]!.title).not.toMatch(HANGUL);
    expect(stepsEn.gaps.join(" ")).not.toMatch(HANGUL);

    const heatKo = buildRiskHeatmap(db, "p-16b");
    const heatEn = buildRiskHeatmap(db, "p-16b", "en");
    expect(heatKo.sources_status.some((s) => HANGUL.test(s.label))).toBe(true);
    expect(heatEn.sources_status.some((s) => HANGUL.test(s.label))).toBe(false);

    const pack = buildBriefingPack(db, { type: "project", id: "p-16b" }, "en");
    expect(pack).toContain("Pipeline briefing pack");
    expect(pack).toContain("This pack was generated automatically");
  });
});
