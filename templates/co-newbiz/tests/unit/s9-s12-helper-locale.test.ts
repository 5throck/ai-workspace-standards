// S9–S12 deterministic helper locale tests (design 2026-12-19-multilingual-
// coverage §8 S9–S12): checklist labels/waiver reasons, the DdStage no longer
// pins ko, gate sequence labels, baseline variance labels and greenfield
// execution status/finding messages render from catalogs in the requested
// locale while ko defaults stay unchanged.
import { testDataPath } from "../helpers/test-data-path.ts";
import { describe, expect, test, beforeAll, afterAll } from "bun:test";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "../..");
const TEST_DB_PATH = testDataPath("test-s9-s12-helper-locale.sqlite");
const PREV_DB = process.env.CO_NEWBIZ_DB_PATH;
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
const { checklistDisplayText, nonWaivableReason } = await import("../../app/web-next/lib/dd-checklist-ko.ts");
const { icStepLabel, IC_STEP_LABEL } = await import("../../app/web-next/lib/gate-sequence-view.ts");
const { buildBaselineVariance } = await import("../../app/web-next/lib/baseline-variance.ts");
const { EMPTY_ENTRIES, executionBaselineScope, trancheReconciliation } = await import(
  "../../app/web-next/lib/greenfield-execution.ts"
);

const HANGUL = /[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/;
const NOW = "2026-12-20T00:00:00.000Z";

resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);

beforeAll(() => {
  db.run("INSERT INTO md_project (id, project_no, project_name, created_at) VALUES (?,?,?,?)", [
    "p-s912-helper",
    "P-S912-H",
    "S9-S12 helper locale",
    NOW,
  ]);
});

afterAll(() => {
  resetDb();
  if (PREV_DB === undefined) delete process.env.CO_NEWBIZ_DB_PATH;
  else process.env.CO_NEWBIZ_DB_PATH = PREV_DB;
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

describe("S9 checklist labels and waiver reasons", () => {
  test("checklist display text falls back to source when no catalog row exists; en/ko stay distinct", () => {
    const en = checklistDisplayText("chk-commercial-dd-checklist", "cdd-01", "원본", "en");
    expect(en.translated).toBe(true);
    expect(en.text).not.toMatch(HANGUL);
    const ja = checklistDisplayText("chk-commercial-dd-checklist", "cdd-01", "원본", "ja");
    expect(ja.text).not.toMatch(HANGUL);
    expect(checklistDisplayText("unknown", "x-1", "Source text", "en")).toEqual({
      text: "Source text",
      translated: false,
    });
  });

  test("nonWaivableReason resolves en/ja and keeps ko default", () => {
    expect(nonWaivableReason("chk-x", "bf-01", "en")).toContain("Kill Criteria");
    expect(nonWaivableReason("chk-x", "bf-01", "ja")).not.toMatch(HANGUL);
    expect(nonWaivableReason("chk-x", "bf-01")).toContain("중단 기준");
    expect(nonWaivableReason("chk-x", "x-9", "en")).toContain("no waiver path");
  });

  test("DdStage uses the request locale instead of the ko-only checklist helper", () => {
    const source = readFileSync(join(ROOT, "app/web-next/components/stages/DdStage.tsx"), "utf8");
    expect(source).not.toContain("koChecklistText");
    expect(source).toContain("checklistDisplayText(domain.checklistId, item.id, item.text, locale)");
    expect(source).toContain("nonWaivableReason(domain.checklistId, item.id, locale)");
  });
});

describe("S11 gate sequence labels", () => {
  test("icStepLabel renders catalog labels per locale while IC_STEP_LABEL stays the ko protocol default", () => {
    expect(IC_STEP_LABEL.entity_ic).toMatch(HANGUL);
    expect(icStepLabel("entity_ic", "ko")).toBe(IC_STEP_LABEL.entity_ic);
    expect(icStepLabel("entity_ic", "en")).not.toMatch(HANGUL);
    expect(icStepLabel("group_ic", "en")).toContain("Group");
    expect(icStepLabel("other", "en")).toBe("other");
  });
});

describe("S10/S12 execution baseline and baseline variance labels", () => {
  test("executionBaselineScope and trancheReconciliation render findings in the requested locale", () => {
    expect(executionBaselineScope("p-s912-helper", db, "en").reason).not.toMatch(HANGUL);
    expect(executionBaselineScope("p-s912-helper", db, "en").reason).toContain("classify");
    expect(executionBaselineScope("p-s912-helper", db).reason).toMatch(HANGUL);
    const rec = trancheReconciliation("p-s912-helper", db, "en");
    expect(rec.findings.map((f) => f.message).join(" ")).not.toMatch(HANGUL);
    const ko = trancheReconciliation("p-s912-helper", db);
    expect(ko.findings.map((f) => f.message).join(" ")).toMatch(HANGUL);
  });

  test("baselineVariance labels render in en/ja and keep ko defaults", () => {
    const entries = {
      ...EMPTY_ENTRIES,
      hiring_plan: [{ role_family: "Engineer", quarter: "2027-Q1", headcount: 10 }],
      kpi_targets: [{ metric_key: "utilisation_pct", target_value: 60, unit: "%", due: "2027-06-30" }],
    };
    const en = buildBaselineVariance(db, "p-s912-helper", entries, "2027-Q2", [], "en");
    expect(en.length).toBeGreaterThan(0);
    expect(en.map((r) => `${r.label} ${r.note ?? ""}`).join(" ")).not.toMatch(HANGUL);
    const ja = buildBaselineVariance(db, "p-s912-helper", entries, "2027-Q2", [], "ja");
    expect(ja.map((r) => `${r.label} ${r.note ?? ""}`).join(" ")).not.toMatch(HANGUL);
    const ko = buildBaselineVariance(db, "p-s912-helper", entries, "2027-Q2", []);
    expect(ko.map((r) => r.label).join(" ")).toMatch(HANGUL);
  });
});
