#!/usr/bin/env bun
// @version 1.0.0 (T-20261218-005/006: session-start clock capture, evidence-gated
// step completion, persisted carryover ordering, and scope-closure declarations)
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPT = join(import.meta.dir, "..", "..", "scripts", "run-manifest.ts");
const DATE = "2026-12-18";

let root: string;
let stateDir: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "run-manifest-v12-"));
  stateDir = join(root, "state");
  mkdirSync(stateDir, { recursive: true });
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function cli(args: string[], cwd: string = root): { exit: number; stdout: string; stderr: string } {
  const res = Bun.spawnSync(["bun", SCRIPT, ...args, "--state-dir", stateDir], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  });
  return { exit: res.exitCode, stdout: res.stdout.toString(), stderr: res.stderr.toString() };
}

function ledgerPath(): string {
  return join(stateDir, `run-manifest-${DATE}.json`);
}

function readLedger(): Record<string, any> {
  return JSON.parse(readFileSync(ledgerPath(), "utf8"));
}

function writeLegacyLedger(extra: Record<string, unknown> = {}): void {
  const manifest = {
    run: "unified-2026-12-18",
    started: "2026-12-18T03:00:00.000Z",
    prerunHeads: {},
    mergedPRs: [],
    sanctionedRepairs: [],
    billingWallEvidence: [],
    skippedBudget: [],
    steps: [],
    projectReviews: [],
    gateChecks: [],
    ...extra,
  };
  writeFileSync(ledgerPath(), `${JSON.stringify(manifest, null, 1)}\n`);
}

function evidenceFile(rel: string): string {
  const p = join(root, rel);
  mkdirSync(join(p, ".."), { recursive: true });
  writeFileSync(p, "evidence\n");
  return rel;
}

describe("session-start clock capture", () => {
  test("captures once and init consumes the captured timestamp", () => {
    const cap = cli(["session-start", "--run", "unified-2026-12-18", "--at", "2026-12-17T18:00:00Z"]);
    expect(cap.exit).toBe(0);
    expect(cap.stdout.trim()).toBe("2026-12-17T18:00:00.000Z");
    const init = cli(["init", "--run", "unified-2026-12-18", "--date", DATE, "--require-session-start"]);
    expect(init.exit).toBe(0);
    const m = readLedger();
    expect(m.started).toBe("2026-12-17T18:00:00.000Z");
    expect(m.startedSource).toBe("session-start");
    expect(m.scopeChecks).toEqual([]);
  });

  test("--require-session-start fails closed when capture is absent or for another run", () => {
    const missing = cli(["init", "--run", "unified-2026-12-18", "--date", DATE, "--require-session-start"]);
    expect(missing.exit).toBe(1);
    expect(missing.stderr).toContain("no matching session-start capture");
    cli(["session-start", "--run", "different-run", "--at", "2026-12-17T18:00:00Z"]);
    const mismatch = cli(["init", "--run", "unified-2026-12-18", "--date", DATE, "--require-session-start"]);
    expect(mismatch.exit).toBe(1);
  });
});

describe("step completion requires collected evidence and terminal ordering", () => {
  function initLedger(): void {
    expect(cli(["init", "--run", "r1", "--date", DATE]).exit).toBe(0);
  }

  test("complete without evidence or with missing/empty evidence is refused", () => {
    initLedger();
    expect(cli(["step", "--date", DATE, "--step", "STEP_A", "--status", "complete"]).exit).toBe(1);
    const missing = cli([
      "step", "--date", DATE, "--step", "STEP_A", "--status", "complete", "--evidence", "nope.txt",
    ]);
    expect(missing.exit).toBe(1);
    expect(missing.stderr).toContain("missing or empty");
    writeFileSync(join(root, "empty.txt"), "");
    const empty = cli([
      "step", "--date", DATE, "--step", "STEP_A", "--status", "complete", "--evidence", "empty.txt",
    ]);
    expect(empty.exit).toBe(1);
    expect(empty.stderr).toContain("missing or empty");
  });

  test("STEP_C cannot complete before STEP_B is terminal or before its review report exists", () => {
    initLedger();
    const ev = evidenceFile("artifacts/a.txt");
    expect(cli(["step", "--date", DATE, "--step", "STEP_A", "--status", "complete", "--evidence", ev]).exit).toBe(0);
    const order = cli(["step", "--date", DATE, "--step", "STEP_C", "--status", "complete", "--evidence", ev]);
    expect(order.exit).toBe(1);
    expect(order.stderr).toContain("preceding STEP_B");
    expect(cli(["step", "--date", DATE, "--step", "STEP_B", "--status", "complete", "--evidence", ev]).exit).toBe(0);
    const noReport = cli(["step", "--date", DATE, "--step", "STEP_C", "--status", "complete", "--evidence", ev]);
    expect(noReport.exit).toBe(1);
    expect(noReport.stderr).toContain("project-review-daily.md");
    const report = evidenceFile(`docs/reports/${DATE}-project-review-daily.md`);
    const ok = cli(["step", "--date", DATE, "--step", "STEP_C", "--status", "complete", "--evidence", report]);
    expect(ok.exit).toBe(0);
    const steps = readLedger().steps;
    const last = steps[steps.length - 1];
    expect(last.step).toBe("STEP_C");
    expect(last.evidence).toEqual([report]);
  });
});

describe("persisted carryover state", () => {
  test("add/list/done drive mechanical order and deadlines", () => {
    const a = cli([
      "carryover", "--action", "add", "--kind", "carried-wave", "--subject", "co-work wave",
      "--reason", "gate deferred", "--date", DATE, "--deadline-days", "2",
    ]);
    expect(a.exit).toBe(0);
    const b = cli([
      "carryover", "--action", "add", "--kind", "learning-extraction", "--subject", "newbiz overflow",
      "--reason", "3/night cap", "--date", DATE, "--deadline-days", "0",
    ]);
    expect(b.exit).toBe(0);
    const listed = cli(["carryover", "--action", "list", "--json", "--as-of", DATE]);
    expect(listed.exit).toBe(0);
    const parsed = JSON.parse(listed.stdout);
    expect(parsed.items.map((x: any) => x.subject)).toEqual(["newbiz overflow", "co-work wave"]);
    expect(parsed.items[0].dueDate).toBe(DATE);
    expect(parsed.items[0].overdue).toBe(false);
    expect(parsed.items[1].dueDate).toBe("2026-12-20");
    const older = cli(["carryover", "--action", "list", "--json", "--as-of", "2026-12-21"]);
    expect(JSON.parse(older.stdout).items[0].overdue).toBe(true);
    expect(cli(["carryover", "--action", "done", "--id", parsed.items[0].id]).exit).toBe(0);
    const after = JSON.parse(cli(["carryover", "--action", "list", "--json", "--as-of", DATE]).stdout);
    expect(after.items[1].status).toBe("done");
    expect(after.items[0].status).toBe("open");
  });
});

describe("scope-check closure registry", () => {
  function fixtureProject(project: string, variant: string): void {
    mkdirSync(join(root, "Projects", project), { recursive: true });
    writeFileSync(join(root, "Projects", project, "variant.json"), JSON.stringify({ name: variant }));
  }

  test("declared phase-a-prototype admits co-newbiz and records a pass row in the ledger", () => {
    fixtureProject("co-newbiz", "co-newbiz");
    mkdirSync(join(root, "docs"), { recursive: true });
    writeFileSync(
      join(root, "docs", "scope-closure.json"),
      JSON.stringify({
        version: 1,
        exclusions: [
          { project: "co-newbiz", variant: "co-newbiz", class: "phase-a-prototype", decision_ref: "T-20261218-005" },
        ],
      }),
    );
    initLedgerForTest();
    const res = cli(["scope-check", "--date", DATE, "--project", "co-newbiz", "--root", root]);
    expect(res.exit).toBe(0);
    expect(res.stdout).toContain("phase-a-prototype");
    const row = readLedger().scopeChecks[0];
    expect(row.project).toBe("co-newbiz");
    expect(row.verdict).toBe("pass");
    expect(row.className).toBe("phase-a-prototype");
  });

  test("unclassified mismatch fails closed and an existing template passes", () => {
    fixtureProject("co-mystery", "co-mystery");
    mkdirSync(join(root, "docs"), { recursive: true });
    writeFileSync(join(root, "docs", "scope-closure.json"), JSON.stringify({ version: 1, exclusions: [] }));
    initLedgerForTest();
    const bad = cli(["scope-check", "--date", DATE, "--project", "co-mystery", "--root", root]);
    expect(bad.exit).toBe(1);
    expect(bad.stderr).toContain("no declared exclusion class");
    expect(readLedger().scopeChecks[0].verdict).toBe("fail");

    fixtureProject("co-templated", "co-templated");
    mkdirSync(join(root, "templates", "co-templated"), { recursive: true });
    const good = cli(["scope-check", "--date", DATE, "--project", "co-templated", "--root", root]);
    expect(good.exit).toBe(0);
    expect(good.stdout).toContain("templates/co-templated present");
  });

  test("gate-step-i requires a passing scope-check row on new ledgers", () => {
    const sha = "a".repeat(40);
    writeLegacyLedger({
      scopeChecks: [],
      projectReviews: [
        { project: "co-x", tier: "full", outcome: "pass", basis: sha, at: new Date().toISOString() },
      ],
    });
    const noScope = cli(["gate-step-i", "--date", DATE, "--project", "co-x", "--basis", sha]);
    expect(noScope.exit).toBe(1);
    expect(readLedger().gateChecks.at(-1).detail).toContain("scope closure: no scope-check row");

    const m = readLedger();
    m.scopeChecks.push({ project: "co-x", verdict: "pass", detail: "scope closure: declared class host-only" });
    writeFileSync(ledgerPath(), JSON.stringify(m, null, 1));
    const ok = cli(["gate-step-i", "--date", DATE, "--project", "co-x", "--basis", sha]);
    expect(ok.exit).toBe(0);
    expect(readLedger().gateChecks.at(-1).verdict).toBe("pass");
  });
});

function initLedgerForTest(): void {
  expect(cli(["init", "--run", "r1", "--date", DATE]).exit).toBe(0);
}

describe("Orca prompt snapshot and manifest lockstep", () => {
  test("the Orca manifest hash matches the active snapshot and the snapshot carries the v12+ controls", async () => {
    const root = join(import.meta.dir, "..", "..");
    const manifest = JSON.parse(await Bun.file(join(root, "prompts.manifest.json")).text());
    const entry = manifest.entries.find((e: any) => e.id === "599d872c-0205-44c3-b43c-a85bfb71853a");
    expect(entry.snapshot).toMatch(/^docs\/governance\/automation-prompts\/orca-runner-v\d+\.snapshot\.txt$/);
    const bytes = await Bun.file(join(root, entry.snapshot)).bytes();
    // Snapshot bytes are LF in the repository; normalize CRLF checkouts on Windows.
    const text = new TextDecoder().decode(bytes).replace(/\r\n/g, "\n");
    const hash = new Bun.CryptoHasher("sha256").update(text, "utf8").digest("hex");
    expect(entry.sha256).toBe(hash);
    for (const needle of ["session-start", "carryover", "--evidence", "scope-check", "--require-session-start", "ai-governance-audit.ts"]) {
      expect(text).toContain(needle);
    }
  });
});
