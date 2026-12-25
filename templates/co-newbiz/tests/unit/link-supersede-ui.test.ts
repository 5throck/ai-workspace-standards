// @version 1.0.0
/** Pure helper tests for the revise / retire / history UI (ADR-0210, design 2026-12-09-value-chain-link-supersede-design 6). No DB. */
import { test, expect, describe } from "bun:test";
import { describeLinkFailure } from "../../app/web-next/lib/idempotency-key.ts";
import {
  buildRetirePayload, buildRevisionPayload, diffVersions, formFromLink, groupHistory, isRevisionChanged, resolveIndustryName, versionState,
  type HistoryLink, type SupersedableLink,
} from "../../app/web-next/lib/link-supersede.ts";
import en from "../../app/web-next/locales/en.json";
import ko from "../../app/web-next/locales/ko.json";

const base: SupersedableLink = {
  id: "L1", direction: "downstream", from_industry_id: "A", to_industry_id: "B", elasticity: 0.62, lag_months: 3, correlation: 0.8, r2: 0.64,
  pass_through_rate: 0.5, pass_through_lag_months: 2, concentration_hhi: 1800, switching_cost_grade: "low", substitution_threat: "moderate", evidence_ref: "doc:x",
};
const ctx = { links: [], bindings: [] };

describe("describeLinkFailure supersede codes", () => {
  test("link_superseded carries current_link_id, null when retired", () => {
    expect(describeLinkFailure({ code: "link_superseded", details: { current_link_id: "L2" }, typedFrom: "", typedTo: "" }, ctx))
      .toMatchObject({ kind: "error", textKey: "linkSupersededReload", currentLinkId: "L2", useErrorMessage: false });
    expect(describeLinkFailure({ code: "link_superseded", details: { current_link_id: null }, typedFrom: "", typedTo: "" }, ctx).currentLinkId).toBeNull();
  });
  test("other new codes map to their own text keys", () => {
    const keys: Record<string, string> = { revision_unchanged: "linkRevisionUnchanged", supersede_reason_required: "linkReasonRequired", link_not_found: "linkNotFound", edge_immutable: "linkEdgeImmutable" };
    for (const [code, textKey] of Object.entries(keys)) {
      expect(describeLinkFailure({ code, typedFrom: "", typedTo: "" }, ctx)).toMatchObject({ kind: "error", textKey, currentLinkId: null });
    }
  });
  test("every new text key exists in en and ko", () => {
    const keys = ["linkSupersededReload", "linkRevisionUnchanged", "linkReasonRequired", "linkNotFound", "linkEdgeImmutable", "linkDuplicateReviseExisting"];
    for (const loc of [en, ko] as Array<{ pages: { projects: { proxyChain: Record<string, string> } } }>) {
      for (const k of keys) expect(typeof loc.pages.projects.proxyChain[k]).toBe("string");
    }
  });
});

describe("revision payload", () => {
  test("untouched form equals the live row (unchanged)", () => {
    expect(isRevisionChanged(base, formFromLink(base))).toBe(false);
  });
  test("a changed value is detected and the unedited fields are kept", () => {
    const f = { ...formFromLink(base), elasticity: "0.70" };
    expect(isRevisionChanged(base, f)).toBe(true);
    expect(buildRevisionPayload(base, f, "  new data ")).toMatchObject({ elasticity: 0.7, correlation: 0.8, r2: 0.64, concentration_hhi: 1800, reason: "new data" });
  });
  test("blank text becomes null, never NaN", () => {
    const p = buildRevisionPayload(base, { ...formFromLink(base), elasticity: "", lag_months: "abc", evidence_ref: " " }, "r");
    expect(p).toMatchObject({ elasticity: null, lag_months: null, evidence_ref: null });
  });
  test("endpoints are never sent; retire body is the trimmed reason", () => {
    expect("from_industry_id" in buildRevisionPayload(base, formFromLink(base), "r")).toBe(false);
    expect(buildRetirePayload(" why ")).toEqual({ reason: "why" });
  });
});

const h = (id: string, at: string, over: Partial<HistoryLink> = {}): HistoryLink => ({
  ...base, id, assessed_at: at, assessed_by: "u1", superseded_by: null, superseded_at: null, superseded_actor: null, supersede_reason: null, ...over,
});

describe("history grouping", () => {
  test("versionState: live, superseded, retired", () => {
    expect(versionState({ id: "a", superseded_by: null })).toBe("live");
    expect(versionState({ id: "a", superseded_by: "b" })).toBe("superseded");
    expect(versionState({ id: "a", superseded_by: "a" })).toBe("retired");
  });
  test("per edge, newest first, with field-level changes against the previous version", () => {
    const rows = [h("L2", "2026-12-02", { elasticity: 0.7 }), h("L1", "2026-12-01", { superseded_by: "L2", superseded_at: "2026-12-02", superseded_actor: "u2", supersede_reason: "r" })];
    const [edge] = groupHistory(rows);
    expect(edge.versions.map((v) => v.row.id)).toEqual(["L2", "L1"]);
    expect(edge.versions[0].state).toBe("live");
    expect(edge.versions[0].changes).toEqual([{ field: "elasticity", before: "0.62", after: "0.7" }]);
    expect(edge.versions[1].changes).toEqual([]);
  });
  test("separate edges stay separate; a retired edge keeps its Retired state", () => {
    const rows = [h("L1", "2026-12-01", { superseded_by: "L1" }), h("M1", "2026-12-01", { from_industry_id: "C", to_industry_id: "D" })];
    const groups = groupHistory(rows);
    expect(groups).toHaveLength(2);
    expect(groups.find((g) => g.from_industry_id === "A")?.versions[0].state).toBe("retired");
  });
  test("diffVersions renders empty values as an em dash", () => {
    expect(diffVersions(base, { ...base, evidence_ref: null })).toEqual([{ field: "evidence_ref", before: "doc:x", after: "—" }]);
  });
});

describe("resolveIndustryName", () => {
  const live = [{ from_industry_id: "A", to_industry_id: "B", from_industry_ko: "Live A", to_industry_ko: "Live B" }];
  const hist = [h("L1", "2026-12-01", { from_industry_id: "C", to_industry_id: "D", from_industry_ko: "Hist C", to_industry_ko: "Hist D" })];
  test("live links win over history", () => {
    expect(resolveIndustryName("A", live, [h("X", "2026-12-01", { from_industry_id: "A", from_industry_ko: "Old A" })])).toBe("Live A");
  });
  test("names come from history rows when there are no live links", () => {
    expect(resolveIndustryName("C", [], hist)).toBe("Hist C");
    expect(resolveIndustryName("D", [], hist)).toBe("Hist D");
  });
  test("falls back to the bound name, then to the id", () => {
    expect(resolveIndustryName("Z", [], hist, "Bound Z")).toBe("Bound Z");
    expect(resolveIndustryName("Z", [], hist)).toBe("Z");
    expect(resolveIndustryName("Z", [], null)).toBe("Z");
    expect(resolveIndustryName("C", [], [h("L2", "2026-12-01", { from_industry_id: "C", from_industry_ko: null })])).toBe("C");
  });
});
