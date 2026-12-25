// @version 1.0.0
/**
 * Deal overview locale rendering (design 2026-12-19 multilingual coverage
 * residual closeout): buildDealOverview, nextActionCopy, holdAgeText and
 * factView follow the requested locale for en/ja while the ko default is
 * unchanged.
 */
import { describe, expect, test } from "bun:test";
import { buildDealOverview } from "../../app/web-next/lib/deal-overview.ts";
import { factView, holdAgeText, nextActionCopy } from "../../app/web-next/lib/deal-overview-view.ts";
import { catalogText } from "../../app/web-next/lib/localization/prose.ts";

const HANGUL = /[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/;

const proc = (over: Record<string, unknown> = {}) => ({
  currentStage: "S3",
  blockers: [],
  requiredArtifacts: ["Market size and growth estimate"],
  gateStatus: {},
  track: "greenfield",
  ...over,
});

describe("deal overview locale support", () => {
  test("en/ja buildDealOverview localizes stage metadata, status labels and next-action copy", () => {
    for (const locale of ["en", "ja"] as const) {
      const ov = buildDealOverview(
        "D1",
        { name: "Deal", status: "assessed", attractiveness_score: 72, synergy_score: null },
        proc(),
        [],
        Date.now(),
        locale,
      );
      expect(ov.currentStage?.name).toBe(catalogText(locale, "payload.stage_names.S3"));
      expect(ov.currentStage?.objective).toBe(catalogText(locale, "payload.stage_objectives.S3"));
      expect(ov.identity.statusLabel).toBe(catalogText(locale, `components.dealOverview.statusLabel.assessed`));
      expect(HANGUL.test(JSON.stringify(ov))).toBe(false);
      const action = nextActionCopy(ov.nextAction!, locale);
      expect(action.what.length).toBeGreaterThan(0);
      expect(action.cta.length).toBeGreaterThan(0);
      expect(HANGUL.test(`${action.what}${action.why}${action.cta}`)).toBe(false);
    }
  });

  test("en/ja hold copy and fact view contain no Hangul; ko default stays Korean", () => {
    expect(holdAgeText(0, "en")).not.toBe("오늘 보류됨");
    expect(holdAgeText(3, "en")).toContain("3");
    expect(holdAgeText(0, "ja")).not.toMatch(HANGUL);
    expect(holdAgeText(3, "ja")).not.toMatch(HANGUL);
    expect(holdAgeText(0)).toBe("오늘 보류됨");
    const gateFact = {
      key: "gate" as const,
      value: { text: "FS", empty: false },
      state: "none" as const,
      note: null,
      href: "/deals/D1/s8",
    };
    for (const locale of ["en", "ja"] as const) {
      const view = factView(gateFact, () => null, locale);
      expect(HANGUL.test(`${view.label}${view.text}${view.linkText ?? ""}`)).toBe(false);
    }
    expect(factView(gateFact, () => null, "ko").linkText).toBe("결정 화면 열기");
  });

  test("en/ja terminate and no-stage status texts are localized", () => {
    const terminated = buildDealOverview(
      "D1",
      { status: "assessed", attractiveness_score: null, synergy_score: null },
      proc({ terminated: true }),
      [],
      Date.now(),
      "en",
    );
    expect(terminated.statusText).toBe(catalogText("en", "components.dealOverviewView.status.terminated"));
    const noStage = buildDealOverview(
      "D1",
      { status: null, attractiveness_score: null, synergy_score: null },
      proc({ currentStage: null, requiredArtifacts: [] }),
      [],
      Date.now(),
      "ja",
    );
    expect(noStage.statusText).toBe(catalogText("ja", "components.dealOverviewView.status.noStage"));
    expect(HANGUL.test(noStage.statusText ?? "")).toBe(false);
  });
});
