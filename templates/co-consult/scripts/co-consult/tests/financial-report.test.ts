/**
 * Unit tests for the driver-tree rendering in financial-report.ts.
 *
 * @version 1.0.0
 */
import { describe, expect, test } from "bun:test";
import { generateReport } from "../financial-report";

const years = ["2024", "2025"];

function node(id: string, type: string, unit: string, change: number) {
  return {
    id,
    label: id,
    label_ko: id,
    level: 1,
    type,
    unit,
    values: { "2024": 10, "2025": 15 },
    changes: { "2025": change },
    weight: 0,
    comment: "",
  };
}

/** Render a report around one driver node and return that node's line. */
function driverLine(type: string, unit: string, change: number): string {
  const report = generateReport(
    {
      meta: { company: "Test", corp_code: "", ticker: "", industry: "", currency: "KRW", unit: "B", years },
      data: {},
    },
    { meta: { company: "Test", years_checked: years }, summary: { total_checks: 0, passed: 0, failed: 0, pass_rate: 0 } },
    { meta: { company: "Test", unit: "B", years }, kpi: {} },
    { meta: { company: "Test", years }, tree: node("driver-under-test", type, unit, change) },
  );
  return report.split("\n").find((line) => line.includes("**driver-under-test**")) ?? "";
}

describe("driver tree change unit", () => {
  test("a ratio node shows its change in percentage points", () => {
    expect(driverLine("ratio", "%", 5)).toContain("(+5.0pp)");
  });

  test.each([
    ["absolute", "B"],
    ["ratio_x", "x"],
    ["days", "days"],
  ])("a %s node shows its relative change in percent", (type, unit) => {
    expect(driverLine(type, unit, -12.5)).toContain("(-12.5%)");
  });
});
