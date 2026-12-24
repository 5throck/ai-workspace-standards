// Opt-in pre-release evidence gate for scripts/deploy-web.ts (design
// 2026-12-09-prerelease-db-checks D6 / decision U3). The pure gate lives in
// scripts/lib/prerelease-evidence-gate.ts so it is testable without docker;
// the source pins below keep deploy-web.ts wired to it ahead of any docker action.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  EVIDENCE_FLAG,
  EVIDENCE_REMINDER,
  checkPrereleaseEvidence,
  parseEvidenceFlag,
} from "../../scripts/lib/prerelease-evidence-gate.ts";

const ROOT = resolve(import.meta.dir, "../..");
const NOW = new Date("2026-12-10T12:00:00.000Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString();

function evidence(over: { checked_at?: string; ship?: string; readonly?: boolean } = {}): string {
  return JSON.stringify({
    meta: { checked_at: over.checked_at ?? hoursAgo(1), db_opened_readonly: over.readonly ?? true },
    verdicts: { ship_0204: over.ship ?? "go", reasons: [] },
  });
}
const check = (raw: string | Error) =>
  checkPrereleaseEvidence("evidence.json", NOW, () => {
    if (raw instanceof Error) throw raw;
    return raw;
  });

describe("deploy-web --require-prerelease-evidence (U3)", () => {
  test("no flag leaves behavior unchanged (absent, reminder only)", () => {
    expect(parseEvidenceFlag(["bun", "deploy-web.ts"])).toEqual({ kind: "absent" });
    expect(parseEvidenceFlag(["bun", "deploy-web.ts", "--build"])).toEqual({ kind: "absent" });
    expect(EVIDENCE_REMINDER).toBe(
      "reminder: pre-release DB check recorded? (see docs/runbooks/deployment.md section 1). " +
        "Use --require-prerelease-evidence <file> to enforce.",
    );
  });

  test("flag with a path parses, alongside --build", () => {
    expect(parseEvidenceFlag(["x", "--build", EVIDENCE_FLAG, "e.json"])).toEqual({ kind: "path", path: "e.json" });
  });

  test("flag with a missing value is a usage error", () => {
    expect(parseEvidenceFlag(["x", EVIDENCE_FLAG])).toEqual({ kind: "usage_error" });
    expect(parseEvidenceFlag(["x", EVIDENCE_FLAG, "--build"])).toEqual({ kind: "usage_error" });
  });

  test("fresh go evidence is accepted", () => {
    expect(check(evidence())).toEqual({ ok: true, reason: "evidence_fresh_go" });
  });

  test("missing/unreadable file is refused as evidence_unreadable", () => {
    expect(check(new Error("ENOENT"))).toEqual({ ok: false, reason: "evidence_unreadable" });
  });

  test("malformed JSON is refused", () => {
    expect(check("{not json").ok).toBe(false);
  });

  test("well-formed JSON missing required fields is evidence_malformed", () => {
    expect(check("{}")).toEqual({ ok: false, reason: "evidence_malformed" });
  });

  test("not-go verdict is refused", () => {
    expect(check(evidence({ ship: "hold" }))).toEqual({ ok: false, reason: "evidence_not_go" });
  });

  test("stale evidence (>24h) is refused; exactly within 24h is accepted", () => {
    expect(check(evidence({ checked_at: hoursAgo(25) }))).toEqual({ ok: false, reason: "evidence_stale" });
    expect(check(evidence({ checked_at: hoursAgo(23) })).ok).toBe(true);
  });

  test("future-dated evidence is refused", () => {
    expect(check(evidence({ checked_at: hoursAgo(-2) }))).toEqual({ ok: false, reason: "evidence_from_future" });
  });

  test("evidence not opened read-only is refused", () => {
    expect(check(evidence({ readonly: false }))).toEqual({ ok: false, reason: "evidence_not_readonly" });
  });
});

describe("deploy-web.ts wiring", () => {
  const src = readFileSync(join(ROOT, "scripts/deploy-web.ts"), "utf8");

  test("the gate runs before any docker action", () => {
    const gate = src.indexOf("parseEvidenceFlag(process.argv)");
    expect(gate).toBeGreaterThan(0);
    // First executed run( call is the docker inspect at module level.
    expect(gate).toBeLessThan(src.indexOf('const prev = run(["docker"'));
  });

  test("the script never opens a database itself", () => {
    expect(src).not.toMatch(/bun:sqlite|better-sqlite3|new Database\(/);
  });
});
