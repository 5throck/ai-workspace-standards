// @version 1.0.0
/** WACC confirm feedback: gap-label mapping runs against the real capmComponentGaps output. */
import { describe, expect, test } from "bun:test";
import { capmComponentGaps } from "../../db/lib/wacc-components.ts";
import { CAPM_GAP_LABEL_KEYS, capmGapLabelKey } from "../../app/web-next/lib/wacc-gap-labels.ts";
import ko from "../../app/web-next/locales/ko.json";
import en from "../../app/web-next/locales/en.json";

const comp = (key: string) => ({ key, value: 0.1 });
type Panel = Record<string, unknown>;
const panel = (m: unknown) => (m as { stages: { s8: { wacc: { waccPanel: Panel } } } }).stages.s8.wacc.waccPanel;
const lookup = (p: Panel, path: string) =>
  path.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], p);

describe("capmGapLabelKey", () => {
  const scenarios = [
    capmComponentGaps([]),
    capmComponentGaps([comp("wacc.beta_levered")]),
    capmComponentGaps([comp("wacc.beta_unlevered"), comp("wacc.debt_spread")]),
    capmComponentGaps([comp("wacc.beta_levered"), comp("wacc.observed_de"), comp("wacc.cost_of_debt")]),
  ];
  const all = [...new Set(scenarios.flat())];

  test("real gap output covers all seven strings", () => {
    expect(all.length).toBe(7);
  });

  test("every real gap string maps to a key", () => {
    for (const g of all) expect(capmGapLabelKey(g)).not.toBeNull();
  });

  test("every mapped key exists in ko and en and ko labels hide registry keys", () => {
    for (const k of CAPM_GAP_LABEL_KEYS) {
      for (const m of [ko, en]) expect(typeof lookup(panel(m), k)).toBe("string");
      expect(lookup(panel(ko), k) as string).not.toContain("wacc.");
      expect(lookup(panel(en), k) as string).not.toContain("wacc.");
    }
  });

  test("unknown gap returns null", () => {
    expect(capmGapLabelKey("wacc.something_new")).toBeNull();
  });
});

describe("new waccPanel keys carry no approval wording", () => {
  const banned = /승인|approved|PASS|검증 완료|verified/i;
  const keys = [...CAPM_GAP_LABEL_KEYS, "savedWithWarningsP1", "savedRunP1P2", "capmComponentsMissingP1"];
  test("ko and en", () => {
    for (const m of [ko, en]) for (const k of keys) expect(banned.test(lookup(panel(m), k) as string)).toBe(false);
  });
});
