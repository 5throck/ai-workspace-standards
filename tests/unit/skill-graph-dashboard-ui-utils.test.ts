import { test, expect, describe } from "bun:test";
// QA round 4 (3) + (6): pure UI helpers shared by app.js (no DOM needed).
const ui = require("../../scripts/skill-graph-dashboard-ui/ui-utils.js");

describe("rewriteSnapshotParam (QA round 4 item 3)", () => {
  test("replaces only the snapshot param, preserving tab path and other params", () => {
    expect(ui.rewriteSnapshotParam("#/history?snapshot=sg-bogus&scope=co-deck", null)).toBe("#/history?scope=co-deck");
    expect(ui.rewriteSnapshotParam("#/history?snapshot=sg-bogus&scope=co-deck", "sg-1")).toBe("#/history?snapshot=sg-1&scope=co-deck");
    expect(ui.rewriteSnapshotParam("#/explore?snapshot=sg-bogus&gv=table", null)).toBe("#/explore?gv=table");
    expect(ui.rewriteSnapshotParam("#/history", "sg-1")).toBe("#/history?snapshot=sg-1");
    expect(ui.rewriteSnapshotParam("#/history?", null)).toBe("#/history");
    expect(ui.rewriteSnapshotParam("#/compare?tab=x&snapshot=old", "new")).toBe("#/compare?tab=x&snapshot=new");
  });
});

describe("nodeListEntryLabel (QA round 4 item 6)", () => {
  test("returns the RAW concatenation (single escape happens at the render site)", () => {
    expect(ui.nodeListEntryLabel({ id: "x", label: "skill", version: "<b>1.0.0" })).toBe("skill · v<b>1.0.0");
    expect(ui.nodeListEntryLabel({ id: "x", label: "skill", version: null })).toBe("skill · version unknown");
    expect(ui.nodeListEntryLabel({ id: "only-id" })).toBe("only-id · version unknown");
  });
});

// ── QA round 5 (6): scope round-trip + pin replacement ───────────────────────

describe("hash param helpers (QA round 5 item 6)", () => {
  test("getParam reads a param from the hash; setParam writes it back preserving the rest", () => {
    expect(ui.getParam("#/history?snapshot=sg-1&scope=co-deck", "scope")).toBe("co-deck");
    expect(ui.getParam("#/history?scope=co-deck", "missing")).toBe(null);
    expect(ui.getParam("#/history", "scope")).toBe(null);
    expect(ui.setParam("#/explore?snapshot=sg-1", "scope", "co-deck")).toBe("#/explore?snapshot=sg-1&scope=co-deck");
    expect(ui.setParam("#/compare?scope=co-deck&ct=skill", "scope", "co-news")).toBe("#/compare?scope=co-news&ct=skill");
    expect(ui.setParam("#/history?scope=co-deck", "scope", null)).toBe("#/history");
  });
  test("rewriteSnapshotParam replaces the pin with a current id (never drops it when one is supplied)", () => {
    expect(ui.rewriteSnapshotParam("#/history?snapshot=sg-bogus&scope=co-deck", "sg-current")).toBe("#/history?snapshot=sg-current&scope=co-deck");
    expect(ui.rewriteSnapshotParam("#/explore?gv=table&snapshot=old", "new")).toBe("#/explore?gv=table&snapshot=new");
  });
});
