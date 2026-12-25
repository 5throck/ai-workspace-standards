// @version 1.0.0
/** Pure mapping tests for describeLinkFailure (design 2026-12-09-duplicate-link-feedback-design). No DB. */
import { test, expect, describe } from "bun:test";
import { describeLinkFailure, feedbackKindOfFailure, shouldSettleAfterFailure } from "../../app/web-next/lib/idempotency-key.ts";
import en from "../../app/web-next/locales/en.json";
import ko from "../../app/web-next/locales/ko.json";

const links = [{ id: "L1", from_industry_ko: "크랭크축", to_industry_ko: "선박엔진" }];
const bindings = [{ industry_id: "I1", industry_name: "철강" }, { industry_id: "I2", industry_name: "조선" }];
const dup = (id: string | null) => ({ code: "duplicate_link", details: id ? { existing_link_id: id } : {} });

describe("describeLinkFailure", () => {
  test("1 names the edge from the matched list row and offers the existing row", () => {
    const d = describeLinkFailure({ ...dup("L1"), typedFrom: "I1", typedTo: "I2" }, { links, bindings });
    expect(d).toMatchObject({ kind: "info", textKey: "linkDuplicateNamed", params: { from: "크랭크축", to: "선박엔진" }, existingLinkId: "L1" });
  });
  test("2 row not loaded: bound-industry names, no show-existing control", () => {
    const d = describeLinkFailure({ ...dup("L9"), typedFrom: "I1", typedTo: "I2" }, { links, bindings });
    expect(d).toMatchObject({ kind: "info", textKey: "linkDuplicateNamed", params: { from: "철강", to: "조선" }, existingLinkId: null });
  });
  test("3 no names anywhere: typed ids", () => {
    const d = describeLinkFailure({ ...dup(null), typedFrom: "X1", typedTo: "X2" }, { links: [], bindings: [] });
    expect(d).toMatchObject({ kind: "info", textKey: "linkDuplicateNamed", params: { from: "X1", to: "X2" }, existingLinkId: null });
  });
  test("4 no typed ids: unnamed text", () => {
    const d = describeLinkFailure({ ...dup(null), typedFrom: "", typedTo: "" }, { links: [], bindings: [] });
    expect(d).toMatchObject({ kind: "info", textKey: "linkDuplicateUnnamed", existingLinkId: null });
  });
  test("5 idempotency_resource_gone is an error with the nothing-stored text", () => {
    const d = describeLinkFailure({ code: "idempotency_resource_gone", typedFrom: "a", typedTo: "b" }, { links, bindings });
    expect(d).toMatchObject({ kind: "error", textKey: "linkGoneNothingStored", existingLinkId: null });
  });
  test("6 other failures fall back to the generic error", () => {
    for (const code of ["validation_failed", "bad_request", "internal_error", undefined]) {
      const d = describeLinkFailure({ code, typedFrom: "a", typedTo: "b" }, { links, bindings });
      expect(d).toMatchObject({ kind: "error", textKey: "linkCreateFailed", useErrorMessage: true, existingLinkId: null });
    }
  });
  test("7 existing helpers unchanged", () => {
    expect(feedbackKindOfFailure({ code: "duplicate_link" })).toBe("info");
    expect(shouldSettleAfterFailure({ status: 409 })).toBe(true);
    expect(shouldSettleAfterFailure({ status: 500 })).toBe(false);
  });
});

describe("page-level keys", () => {
  const keys = ["linkDuplicateNamed", "linkDuplicateUnnamed", "linkDuplicateShowExisting", "linkExistingRowSr", "linkGoneNothingStored"];
  test("present in both locales, named ones keep placeholders", () => {
    for (const loc of [en, ko] as any[]) {
      const ns = loc.pages.projects.proxyChain;
      for (const k of keys) expect(typeof ns[k]).toBe("string");
      expect(ns.linkDuplicateNamed).toContain("{from}");
      expect(ns.linkDuplicateNamed).toContain("{to}");
    }
  });
});
