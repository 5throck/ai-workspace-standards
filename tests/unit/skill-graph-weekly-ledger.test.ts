import { test, expect, describe, beforeEach, afterEach } from "bun:test";
import { mkdtempSync, mkdirSync, rmSync, existsSync, readFileSync, writeFileSync, readdirSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  enroll,
  loadConsent,
  revoke,
  buildWeeklyPreview,
  submitWeeklyReport,
  ledgerStatus,
  ledgerPath,
  isoWeekOf,
  SUPPRESSION_THRESHOLD,
  acquireLedgerLock,
  releaseLedgerLock,
  ledgerLockHeld,
  ledgerLockIsHeldBy,
  repairLedger,
  verifyLedgerLines,
  lineChainOf,
  type WeeklyPreview,
} from "../../scripts/lib/skill-graph-weekly-ledger.ts";
import type { MetricRow } from "../../scripts/lib/skill-graph-dashboard-models.ts";

let stateDir: string;
const NOW = new Date("2026-12-19T12:00:00Z"); // ISO week 51

beforeEach(() => {
  stateDir = mkdtempSync(join(tmpdir(), "sgd-ledger-"));
});

afterEach(() => {
  rmSync(stateDir, { recursive: true, force: true });
});

async function drain(proc: ReturnType<typeof Bun.spawn>): Promise<{ out: string; err: string; code: number }> {
  const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  return { out, err, code };
}

function metricRow(date: string, opts: { newSkills?: string[]; fleetPresence?: Record<string, number>; projects?: number; parseError?: string } = {}): MetricRow {
  return {
    date,
    raw: null,
    projects: opts.projects === undefined ? { [`p${Math.floor(Math.random() * 20)}`]: { nodes: 10, edges: 20, skills: 4 } } : null,
    fleetPresence: opts.fleetPresence ?? null,
    convergence: null,
    fanIn2: null,
    newSkills: opts.newSkills ?? null,
    vanishedSkills: null,
    transient: null,
    parseError: opts.parseError,
  };
}

describe("isoWeekOf", () => {
  test("computes UTC ISO weeks with Monday start", () => {
    const { isoWeek, startUtc, endUtc } = isoWeekOf(new Date("2026-12-19T00:00:00Z")); // Saturday
    expect(isoWeek).toMatch(/^2026-W\d{2}$/);
    expect(new Date(startUtc).getUTCDay()).toBe(1); // Monday
    expect(new Date(endUtc).getUTCDay()).toBe(0); // Sunday
  });
});

describe("enrollment and consent", () => {
  test("enroll persists random service-scoped identity, weekday and zone", () => {
    const c = enroll(stateDir, { weekday: 5, timeZone: "Asia/Seoul", now: NOW });
    expect(c.installationId).not.toBe(c.projectId);
    expect(c.installationId).toMatch(/[0-9a-f-]{36}/);
    expect(c.weekday).toBe(5);
    expect(c.timeZone).toBe("Asia/Seoul");
    expect(c.grantedScope).toEqual(["collect", "submit", "preview"]);
    expect(c.revoked).toBe(false);
    // re-enroll while active is refused
    expect(() => enroll(stateDir, {})).toThrow("already enrolled");
  });

  test("revoke stops collection, clears queued payloads, and blocks submission", () => {
    enroll(stateDir, { now: NOW });
    const payload = buildWeeklyPreview(stateDir, [metricRow("2026-12-10")], { now: NOW });
    expect(revoke(stateDir, { now: NOW }).revoked).toBe(true);
    const after = loadConsent(stateDir)!;
    expect(after.revoked).toBe(true);
    expect(after.grantedScope).toEqual([]);
    expect(() => buildWeeklyPreview(stateDir, [], { now: NOW })).toThrow("consent revoked");
    const r = submitWeeklyReport(stateDir, payload, { now: NOW });
    expect(r.outcome).toBe("rejected-revoked");
  });

  test("preview and submit fail closed without enrollment", () => {
    expect(() => buildWeeklyPreview(stateDir, [], { now: NOW })).toThrow("not enrolled");
    const r = submitWeeklyReport(stateDir, { projectId: "x" } as unknown as WeeklyPreview, { now: NOW });
    expect(r.outcome).toBe("rejected-not-enrolled");
  });
});

describe("weekly preview", () => {
  test("allowlists payload fields and carries provenance + week bucket", () => {
    enroll(stateDir, { now: NOW });
    const p = buildWeeklyPreview(stateDir, [metricRow("2026-12-18")], { now: NOW });
    expect(p.schema).toBe(1);
    expect(p.isoWeek).toMatch(/^2026-W\d{2}$/);
    expect(p.provenance.sourceKind).toBe("local-fleet-snapshots");
    // No file paths, repository names, URLs, or sub-week timestamps in the payload
    const flat = JSON.stringify(p);
    expect(flat).not.toContain("SKILL.md");
    expect(flat).not.toContain(".md");
    expect(flat).not.toContain("docs/");
    expect(flat).not.toContain("memory/");
    expect(flat).not.toContain("Projects/");
    expect(flat).not.toContain("http");
    for (const k of Object.keys(p)) {
      expect(["schema", "ledgerSchema", "projectId", "installationId", "isoWeek", "weekStartUtc", "weekEndUtc", "provenance", "capabilities", "totals", "unavailable", "collectedAtUtc"]).toContain(k);
    }
  });

  test("cells below the disclosure threshold are suppressed without a count", () => {
    enroll(stateDir, { now: NOW });
    const p = buildWeeklyPreview(stateDir, [metricRow("2026-12-10", { fleetPresence: { "some-capability": 2 } })], { now: NOW });
    const cell = p.capabilities["some-capability"]!;
    expect(cell.state).toBe("suppressed");
    expect(cell.state === "suppressed" && cell.reason).toContain(`${SUPPRESSION_THRESHOLD}`);
    expect(JSON.stringify(cell)).not.toContain('"observedCount"');
  });

  test("cells at or above the threshold expose bounded coarse counters only", () => {
    enroll(stateDir, { now: NOW });
    const p = buildWeeklyPreview(stateDir, [metricRow("2026-12-10", { fleetPresence: { "big-capability": SUPPRESSION_THRESHOLD } })], { now: NOW });
    const cell = p.capabilities["big-capability"]!;
    expect(cell.state).toBe("observed");
    expect(cell.state === "observed" && cell.distinctProjects).toBe(SUPPRESSION_THRESHOLD);
  });

  test("a week with no snapshots is unknown, never zero-filled", () => {
    enroll(stateDir, { now: NOW });
    const p = buildWeeklyPreview(stateDir, [metricRow("2026-01-05")], { now: NOW }); // far outside the bucket
    expect(p.unavailable.some((u) => u.includes("unknown"))).toBe(true);
    expect(p.totals.unknownWeeks).toBe(1);
    expect(Object.keys(p.capabilities).length).toBe(0);
  });
});

describe("ledger idempotency (revision/digest)", () => {
  test("duplicate identical revision+digest returns the previous result without a new line", () => {
    enroll(stateDir, { now: NOW });
    const payload = buildWeeklyPreview(stateDir, [metricRow("2026-12-10", { fleetPresence: { cap: 9 } })], { now: NOW });
    const r1 = submitWeeklyReport(stateDir, payload, { revision: 1, now: NOW });
    expect(r1.outcome).toBe("accepted");
    const r2 = submitWeeklyReport(stateDir, payload, { revision: 1, now: NOW });
    expect(r2.outcome).toBe("duplicate-accepted");
    expect(r2.entry?.recordedAtUtc).toBe(r1.entry?.recordedAtUtc);
    const lines = readFileSync(ledgerPath(stateDir), "utf-8").trim().split("\n");
    expect(lines.length).toBe(1);
  });

  test("conflicting same revision is rejected; lower revision cannot replace newer data", () => {
    enroll(stateDir, { now: NOW });
    const base = buildWeeklyPreview(stateDir, [metricRow("2026-12-10", { fleetPresence: { cap: 9 } })], { now: NOW });
    expect(submitWeeklyReport(stateDir, base, { revision: 2, now: NOW }).outcome).toBe("accepted");
    // same revision, different digest (mutate a counter) → conflict
    const conflicting = JSON.parse(JSON.stringify(base)) as WeeklyPreview;
    const key = Object.keys(conflicting.capabilities)[0]!;
    conflicting.capabilities[key] = { state: "observed", observedCount: 99, coverage: "observed", distinctProjects: 99, eligibleProjects: 99 };
    const r = submitWeeklyReport(stateDir, conflicting, { revision: 2, now: NOW });
    expect(r.outcome).toBe("rejected-conflict");
    // lower revision with a DIFFERENT digest → stale (identical content would be an idempotent retry)
    const corrected = JSON.parse(JSON.stringify(base)) as WeeklyPreview;
    const k0 = Object.keys(corrected.capabilities)[0]!;
    corrected.capabilities[k0] = { state: "observed", observedCount: 9, coverage: "observed", distinctProjects: 9, eligibleProjects: 9, basis: "corrected" };
    const stale = submitWeeklyReport(stateDir, corrected, { revision: 1, now: NOW });
    expect(stale.outcome).toBe("rejected-stale-revision");
    // identical content at a higher revision is an idempotent retry, not a new record
    const retry = submitWeeklyReport(stateDir, base, { revision: 3, now: NOW });
    expect(retry.outcome).toBe("duplicate-accepted");
    expect(ledgerStatus(stateDir).latestRevision).toBe(2);
    // genuinely different content at a higher revision → accepted correction
    const ok = submitWeeklyReport(stateDir, corrected, { revision: 3, now: NOW });
    expect(ok.outcome).toBe("accepted");
    expect(ledgerStatus(stateDir).latestRevision).toBe(3);
  });

  test("submission is bound to the enrolled project/installation identity", () => {
    enroll(stateDir, { now: NOW });
    const payload = buildWeeklyPreview(stateDir, [], { now: NOW });
    const forged = { ...payload, projectId: "00000000-0000-0000-0000-000000000000" };
    const r = submitWeeklyReport(stateDir, forged as WeeklyPreview, { now: NOW });
    expect(r.outcome).toBe("rejected-conflict");
    expect(r.detail).toContain("binding");
  });

  test("reordered identical payload is a duplicate (digest is field-order independent per object)", () => {
    enroll(stateDir, { now: NOW });
    const payload = buildWeeklyPreview(stateDir, [metricRow("2026-12-18", { fleetPresence: { cap: 9 } })], { now: NOW });
    expect(submitWeeklyReport(stateDir, payload, { revision: 1, now: NOW }).outcome).toBe("accepted");
    // rebuild the same logical payload (new collectedAtUtc → different bucket object order is
    // irrelevant; digest compares content, so an identical re-collection is a duplicate only
    // when the preview is content-identical. Re-collection updates collectedAtUtc → new digest,
    // so a same-revision re-send of the SAME captured payload is the duplicate case.)
    const again = submitWeeklyReport(stateDir, payload, { revision: 1, now: NOW });
    expect(again.outcome).toBe("duplicate-accepted");
  });
});

describe("ledger status", () => {
  test("reports enrollment, weeks and revisions without payload contents", async () => {
    enroll(stateDir, { now: NOW });
    const payload = buildWeeklyPreview(stateDir, [metricRow("2026-12-10", { fleetPresence: { cap: 9 } })], { now: NOW });
    await submitWeeklyReport(stateDir, payload, { now: NOW });
    const st = ledgerStatus(stateDir);
    expect(st.enrolled).toBe(true);
    expect(st.consent).toBe("active");
    expect(st.weeks.length).toBe(1);
    expect(st.entries).toBe(1);
    expect(st.weekday).toBe(NOW.getUTCDay());
    expect(existsSync(ledgerPath(stateDir))).toBe(true);
  });
});

// ── QA release blocker 3: ledger period boundaries, contributors, retries ────

describe("weekly preview period boundaries (QA blocker 3)", () => {
  test("buckets ONLY the previous completed UTC week — current-week rows are excluded", () => {
    enroll(stateDir, { now: NOW }); // NOW = Sat 2026-12-19 → previous completed week = 2026-W50 (Mon Dec 7 – Sun Dec 13)
    const prevWeekRow = metricRow("2026-12-10", { fleetPresence: { "cap-in-week": 9 } });
    const currentWeekRow = metricRow("2026-12-18", { fleetPresence: { "cap-current-week": 9 } });
    const p = buildWeeklyPreview(stateDir, [prevWeekRow, currentWeekRow], { now: NOW });
    expect(p.capabilities["cap-in-week"]).toBeDefined();
    expect(p.capabilities["cap-current-week"]).toBeUndefined();
    expect(p.weekStartUtc).toBe("2026-12-07T00:00:00.000Z");
    expect(p.weekEndUtc).toBe("2026-12-13T23:59:59.999Z");
    expect(p.isoWeek).toBe("2026-W50");
  });
});

describe("distinct contributor arithmetic (QA blocker 3)", () => {
  test("presence counts are distinct project counts and are never double counted with fleet-level attributions", () => {
    enroll(stateDir, { now: NOW });
    const rows = [
      metricRow("2026-12-10", { fleetPresence: { "cap-a": 7 } }),
      metricRow("2026-12-11", { fleetPresence: { "cap-a": 3 } }), // earlier daily count must not inflate
      metricRow("2026-12-11", { newSkills: ["skill:co-design/cap-b"] }),
    ];
    const p = buildWeeklyPreview(stateDir, rows, { now: NOW });
    const a = p.capabilities["cap-a"]!;
    expect(a.state).toBe("observed");
    expect(a.state === "observed" && a.distinctProjects).toBe(7);
    // fleet-level attribution without project identities: distinct = 1 < threshold → suppressed
    const b = p.capabilities["cap-b"]!;
    expect(b.state).toBe("suppressed");
  });
  test("eligible denominator uses distinct project identities across the week", () => {
    enroll(stateDir, { now: NOW });
    const r1 = metricRow("2026-12-10");
    r1.projects = { "co-a": { nodes: 1, edges: 1, skills: 1 }, "co-b": { nodes: 2, edges: 2, skills: 2 } };
    const r2 = metricRow("2026-12-11");
    r2.projects = { "co-b": { nodes: 2, edges: 2, skills: 2 }, "co-c": { nodes: 1, edges: 1, skills: 1 } };
    const p = buildWeeklyPreview(stateDir, [r1, r2], { now: NOW });
    expect(p.totals.state === "observed" ? p.totals.state === "suppressed" : true).toBe(true); // 3 distinct < 5 → suppressed total
    const suppressedTotal = p.totals.distinctProjects;
    expect(suppressedTotal.state).toBe("suppressed");
  });
});

describe("retry idempotency (QA blocker 3)", () => {
  test("re-submitting the same payload without an explicit revision is duplicate-accepted with a single ledger line", () => {
    enroll(stateDir, { now: NOW });
    const payload = buildWeeklyPreview(stateDir, [metricRow("2026-12-10", { fleetPresence: { cap: 9 } })], { now: NOW });
    const r1 = submitWeeklyReport(stateDir, payload, { now: NOW });
    expect(r1.outcome).toBe("accepted");
    const r2 = submitWeeklyReport(stateDir, payload, { now: NOW }); // plain retry, no revision arg
    expect(r2.outcome).toBe("duplicate-accepted");
    const lines = readFileSync(ledgerPath(stateDir), "utf-8").trim().split("\n");
    expect(lines.length).toBe(1);
    expect(ledgerStatus(stateDir).latestRevision).toBe(1);
  });
  test("identical content at a higher requested revision is still a duplicate (no double counting)", () => {
    enroll(stateDir, { now: NOW });
    const payload = buildWeeklyPreview(stateDir, [metricRow("2026-12-10", { fleetPresence: { cap: 9 } })], { now: NOW });
    submitWeeklyReport(stateDir, payload, { revision: 2, now: NOW });
    const r = submitWeeklyReport(stateDir, payload, { revision: 5, now: NOW });
    expect(r.outcome).toBe("duplicate-accepted");
    expect(readFileSync(ledgerPath(stateDir), "utf-8").trim().split("\n").length).toBe(1);
  });
  test("a genuinely different payload retries as a correction (auto revision = latest+1), never a duplicate line for the same content", () => {
    enroll(stateDir, { now: NOW });
    const payload = buildWeeklyPreview(stateDir, [metricRow("2026-12-10", { fleetPresence: { cap: 9 } })], { now: NOW });
    submitWeeklyReport(stateDir, payload, { now: NOW });
    const corrected = JSON.parse(JSON.stringify(payload)) as WeeklyPreview;
    corrected.capabilities["cap"] = { state: "observed", observedCount: 9, coverage: "observed", distinctProjects: 9, eligibleProjects: 9 };
    const r = submitWeeklyReport(stateDir, corrected, { now: NOW });
    expect(r.outcome).toBe("accepted");
    expect(ledgerStatus(stateDir).latestRevision).toBe(2);
  });
});

describe("CLI retry flow (QA blocker 3, made deterministic in QA round 4 item 2)", () => {
  test("pre-seeded pending preview: two racing submits land on documented outcomes only", async () => {
    const cliDir = mkdtempSync(join(tmpdir(), "sgd-ledger-cli-"));
    const run = async (args: string[]): Promise<{ out: string; err: string; code: number }> => {
      const proc = Bun.spawn(["bun", join(import.meta.dir, "..", "..", "scripts", "skill-graph-weekly-ledger.ts"), ...args, "--state-dir", cliDir], { stdout: "pipe", stderr: "pipe" });
      const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
      return { out, err, code };
    };
    try {
      await run(["enroll"]);
      // Deterministic seeding (QA round 4 item 2): BOTH processes get the same
      // pending preview — the winner clears it, so the loser may either record
      // the identical payload (duplicate-accepted) or fail closed on the
      // already-cleared pending (exit 2 "No pending preview"). Both are the
      // documented clean outcomes; a stack trace or crash is not.
      const payload = {
        schema: 1, ledgerSchema: "skill-graph-weekly-ledger/v1",
        projectId: null as string | null, installationId: null as string | null, isoWeek: "2026-W50",
        weekStartUtc: "2026-12-07T00:00:00.000Z", weekEndUtc: "2026-12-13T23:59:59.999Z",
        provenance: { cohort: "fleet", templateFamily: "workspace-root", measurementSchema: 1, sourceKind: "local-fleet-snapshots" },
        capabilities: {}, totals: { distinctProjects: { state: "suppressed", reason: "x" }, weeksCovered: 1, unknownWeeks: 0 },
        unavailable: [], collectedAtUtc: "2026-12-19T00:00:00.000Z",
      };
      // capture the enrolled identity from a first real preview run, then pin
      // the exact same pending payload for both racers
      const prev = await run(["preview"]);
      expect(prev.code).toBe(0);
      const seeded = JSON.parse(readFileSync(join(cliDir, "pending-preview.json"), "utf-8"));
      payload.projectId = seeded.projectId;
      payload.installationId = seeded.installationId;
      writeFileSync(join(cliDir, "pending-preview.json"), JSON.stringify(seeded, null, 2));
      // restore the pending file after the first racer may have cleared it:
      // re-seed between launches is NOT done — the race below starts from the
      // one seeded file, exactly like the real multi-process race in the
      // stress test above (which exercises item 1's lock directly).
      const [a, b] = await Promise.all([run(["submit"]), run(["submit"])]);
      const outcomes: Array<{ code: number; text: string }> = [
        { code: a.code, text: a.out + a.err },
        { code: b.code, text: b.out + b.err },
      ];
      for (const r of outcomes) {
        // documented clean outcomes only — no stack traces, no crashes
        const ok =
          (r.code === 0 && (r.text.includes("accepted") || r.text.includes("duplicate-accepted"))) ||
          (r.code === 2 && r.text.includes("No pending preview")) ||
          (r.code === 1 && r.text.includes("rejected"));
        expect(ok).toBe(true);
        expect(r.text).not.toMatch(/\n\s+at /);
      }
      const lines = readFileSync(join(cliDir, "ledger.jsonl"), "utf-8").trim().split("\n");
      expect(lines.length).toBe(1); // identical payload → exactly one authoritative line
      expect(() => JSON.parse(lines[0]!)).not.toThrow();
    } finally {
      rmSync(cliDir, { recursive: true, force: true });
    }
  });
});

// ── QA round 2 (a): digest must exclude collectedAtUtc ───────────────────────

describe("digest stability (QA round 2 a)", () => {
  test("rebuilding the same week's preview at a later clock is duplicate-accepted (no second revision)", () => {
    enroll(stateDir, { now: NOW });
    const rows = [metricRow("2026-12-10", { fleetPresence: { cap: 9 } })];
    const p1 = buildWeeklyPreview(stateDir, rows, { now: NOW });
    const r1 = submitWeeklyReport(stateDir, p1, { now: NOW });
    expect(r1.outcome).toBe("accepted");
    // same content, later collection timestamp — the ONLY difference
    const p2 = buildWeeklyPreview(stateDir, rows, { now: new Date(NOW.getTime() + 3 * 3600_000) });
    expect(p2.collectedAtUtc).not.toBe(p1.collectedAtUtc);
    const r2 = submitWeeklyReport(stateDir, p2, { now: new Date(NOW.getTime() + 3 * 3600_000) });
    expect(r2.outcome).toBe("duplicate-accepted");
    expect(readFileSync(ledgerPath(stateDir), "utf-8").trim().split("\n").length).toBe(1);
    expect(ledgerStatus(stateDir).latestRevision).toBe(1);
  });
});

// ── QA round 2 (g): weeksCovered, eligibleProjects suppression, file lock ────

describe("totals semantics (QA round 2 g)", () => {
  test("weeksCovered counts weeks, not snapshot rows", () => {
    enroll(stateDir, { now: NOW });
    const p = buildWeeklyPreview(stateDir, [metricRow("2026-12-10"), metricRow("2026-12-11"), metricRow("2026-12-12")], { now: NOW });
    expect(p.totals.weeksCovered).toBe(1); // three daily rows inside ONE week bucket
    expect(p.totals.unknownWeeks).toBe(0);
  });
  test("eligibleProjects is withheld from cells while the total is suppressed (complementary suppression)", () => {
    enroll(stateDir, { now: NOW });
    const row = metricRow("2026-12-10", { fleetPresence: { "cap-x": 9 } });
    row.projects = { "co-a": { nodes: 1, edges: 1, skills: 1 }, "co-b": { nodes: 2, edges: 2, skills: 2 }, "co-c": { nodes: 3, edges: 3, skills: 3 } };
    const p = buildWeeklyPreview(stateDir, [row], { now: NOW });
    expect(p.totals.distinctProjects.state).toBe("suppressed");
    const cell = p.capabilities["cap-x"]!;
    expect(cell.state).toBe("observed");
    expect(cell.state === "observed" && cell.eligibleProjects).toBeNull();
  });
});

describe("generation-directory lock (QA round 2 g → QA round 5 item 1)", () => {
  test("concurrent submissions of the same payload produce exactly one valid JSONL line", async () => {
    enroll(stateDir, { now: NOW });
    const payload = buildWeeklyPreview(stateDir, [metricRow("2026-12-10", { fleetPresence: { cap: 9 } })], { now: NOW });
    const [r1, r2] = await Promise.all([
      Promise.resolve(submitWeeklyReport(stateDir, payload, { lockTimeoutMs: 2000 })),
      Promise.resolve(submitWeeklyReport(stateDir, payload, { lockTimeoutMs: 2000 })),
    ]);
    const outcomes = [r1.outcome, r2.outcome].sort();
    expect(outcomes).toEqual(["accepted", "duplicate-accepted"]);
    const lines = readFileSync(ledgerPath(stateDir), "utf-8").trim().split("\n");
    expect(lines.length).toBe(1);
    expect(() => JSON.parse(lines[0]!)).not.toThrow();
    // no lock/graveyard leftovers
    expect(readdirSync(stateDir).filter((f) => f.startsWith("ledger.lock"))).toEqual([]);
  });

  test("acquire creates a generation directory with an owner token; release removes it cleanly", () => {
    const dir = mkdtempSync(join(tmpdir(), "sgd-lock-api-"));
    try {
      const lock = acquireLedgerLock(dir, { timeoutMs: 500, staleMs: 5_000 });
      expect(lock.gen).toBeGreaterThanOrEqual(1);
      expect(basename(lock.dir)).toMatch(/^ledger\.lock\.\d+$/);
      expect(ledgerLockHeld(dir)).toBe(true);
      const owner = JSON.parse(readFileSync(join(lock.dir, "owner.json"), "utf-8"));
      expect(owner.token).toBe(lock.token);
      expect(typeof owner.pid).toBe("number");
      expect(typeof owner.createdAt).toBe("number");
      releaseLedgerLock(lock);
      expect(ledgerLockHeld(dir)).toBe(false);
      expect(readdirSync(dir).filter((f) => f.startsWith("ledger.lock"))).toEqual([]);
      // releasing twice is harmless (ENOENT ignored)
      releaseLedgerLock(lock);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("lock publication is atomic: owner.json is present on acquire and no staging dirs remain", () => {
    const dir = mkdtempSync(join(tmpdir(), "sgd-lock-publish-"));
    try {
      const lock = acquireLedgerLock(dir, { timeoutMs: 500, staleMs: 5_000 });
      expect(readdirSync(lock.dir).sort()).toEqual(["owner.json"]);
      expect(JSON.parse(readFileSync(join(lock.dir, "owner.json"), "utf-8")).token).toBe(lock.token);
      expect(readdirSync(dir).filter((f) => f.includes("tmp"))).toEqual([]);
      releaseLedgerLock(lock);
      expect(readdirSync(dir).filter((f) => f.includes("tmp"))).toEqual([]);
      expect(readdirSync(dir).filter((f) => f.startsWith("ledger.lock"))).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a crash-leftover staging temp dir cannot block acquisition", () => {
    const dir = mkdtempSync(join(tmpdir(), "sgd-lock-tmp-leftover-"));
    try {
      const leftover = join(dir, "ledger.lock-tmp.9999.123456.abc123");
      mkdirSync(leftover);
      writeFileSync(join(leftover, "owner.json"), JSON.stringify({ token: "dead", pid: 9999, createdAt: Date.now() }));
      expect(ledgerLockHeld(dir)).toBe(false);
      const lock = acquireLedgerLock(dir, { timeoutMs: 500, staleMs: 5_000 });
      expect(lock.gen).toBe(1);
      expect(JSON.parse(readFileSync(join(lock.dir, "owner.json"), "utf-8")).token).toBe(lock.token);
      releaseLedgerLock(lock);
      expect(ledgerLockHeld(dir)).toBe(false);
      expect(existsSync(leftover)).toBe(true); // not deleted while potentially in-flight/fresh
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a fresh lock blocks a second acquirer (fail closed); a later acquire uses a higher generation", () => {
    const dir = mkdtempSync(join(tmpdir(), "sgd-lock-api2-"));
    try {
      const a = acquireLedgerLock(dir, { timeoutMs: 500, staleMs: 30_000 });
      let threw = false;
      try {
        acquireLedgerLock(dir, { timeoutMs: 120, staleMs: 30_000 });
      } catch {
        threw = true;
      }
      expect(threw).toBe(true);
      releaseLedgerLock(a);
      const b = acquireLedgerLock(dir, { timeoutMs: 500, staleMs: 30_000 });
      expect(b.gen).toBeGreaterThan(a.gen); // generations are never reused
      releaseLedgerLock(b);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("stale takeover renames the exact stale generation, creates a fresh one, and the stale holder cannot release the new lock", () => {
    const dir = mkdtempSync(join(tmpdir(), "sgd-lock-api3-"));
    try {
      const a = acquireLedgerLock(dir, { timeoutMs: 500, staleMs: 1_000 });
      // make A's lock stale
      const ownerPath = join(a.dir, "owner.json");
      const owner = JSON.parse(readFileSync(ownerPath, "utf-8"));
      owner.createdAt = Date.now() - 60_000;
      writeFileSync(ownerPath, JSON.stringify(owner));
      utimesSync(a.dir, new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));
      const b = acquireLedgerLock(dir, { timeoutMs: 1_000, staleMs: 1_000 });
      expect(b.gen).toBeGreaterThan(a.gen);
      expect(b.dir).not.toBe(a.dir);
      expect(basename(b.dir)).toMatch(/^ledger\.lock\.\d+$/);
      // the stale holder's release must NOT remove B's lock
      releaseLedgerLock(a);
      expect(ledgerLockHeld(dir)).toBe(true);
      expect(JSON.parse(readFileSync(join(b.dir, "owner.json"), "utf-8")).token).toBe(b.token);
      releaseLedgerLock(b);
      expect(ledgerLockHeld(dir)).toBe(false);
      expect(readdirSync(dir).filter((f) => f.startsWith("ledger.lock"))).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("submit fails closed on a held fresh lock and succeeds after a stale lock is taken over", () => {
    enroll(stateDir, { now: NOW });
    const payload = buildWeeklyPreview(stateDir, [metricRow("2026-12-10", { fleetPresence: { cap: 9 } })], { now: NOW });
    const held = acquireLedgerLock(stateDir, { timeoutMs: 500, staleMs: 5_000 });
    let failed = false;
    try {
      submitWeeklyReport(stateDir, payload, { lockTimeoutMs: 100 });
    } catch {
      failed = true;
    }
    expect(failed).toBe(true);
    expect(existsSync(ledgerPath(stateDir))).toBe(false);
    // backdate the held lock past the stale threshold → taken over, submit succeeds
    const ownerPath = join(held.dir, "owner.json");
    const owner = JSON.parse(readFileSync(ownerPath, "utf-8"));
    owner.createdAt = Date.now() - 60_000;
    writeFileSync(ownerPath, JSON.stringify(owner));
    utimesSync(held.dir, new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));
    const r = submitWeeklyReport(stateDir, payload, { lockTimeoutMs: 500, lockStaleMs: 5_000 });
    expect(r.outcome).toBe("accepted");
    releaseLedgerLock(held); // stale holder release is a no-op
    expect(ledgerLockHeld(stateDir)).toBe(false);
  });
});

describe("CLI pending-preview lifecycle (QA round 2 d, subprocess)", () => {
  test("pending preview is cleared after submit; submit without a preview fails closed", async () => {
    const cliDir = mkdtempSync(join(tmpdir(), "sgd-ledger-cli2-"));
    const run = async (args: string[]): Promise<{ out: string; err: string; code: number }> => {
      const proc = Bun.spawn(["bun", join(import.meta.dir, "..", "..", "scripts", "skill-graph-weekly-ledger.ts"), ...args, "--state-dir", cliDir], { stdout: "pipe", stderr: "pipe" });
      const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
      return { out, err, code };
    };
    try {
      await run(["enroll"]);
      await run(["preview"]);
      expect(existsSync(join(cliDir, "pending-preview.json"))).toBe(true);
      const s1 = await run(["submit"]);
      expect(s1.out).toContain("accepted");
      expect(existsSync(join(cliDir, "pending-preview.json"))).toBe(false);
      // submit without a pending preview must fail closed, not silently rebuild+submit
      const s2 = await run(["submit"]);
      expect(s2.code).toBe(2);
      expect(s2.err).toContain("No pending preview");
      const lines = readFileSync(join(cliDir, "ledger.jsonl"), "utf-8").trim().split("\n");
      expect(lines.length).toBe(1);
      // revoke clears a leftover pending preview
      await run(["preview"]);
      expect(existsSync(join(cliDir, "pending-preview.json"))).toBe(true);
      await run(["revoke"]);
      expect(existsSync(join(cliDir, "pending-preview.json"))).toBe(false);
    } finally {
      rmSync(cliDir, { recursive: true, force: true });
    }
  });
});

describe("preview after revoke (QA round 3 item 5)", () => {
  test("prints a clean error instead of a stack trace", async () => {
    const cliDir = mkdtempSync(join(tmpdir(), "sgd-ledger-revoke-"));
    const run = async (args: string[]): Promise<{ out: string; err: string; code: number }> => {
      const proc = Bun.spawn(["bun", join(import.meta.dir, "..", "..", "scripts", "skill-graph-weekly-ledger.ts"), ...args, "--state-dir", cliDir], { stdout: "pipe", stderr: "pipe" });
      const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
      return { out, err, code };
    };
    try {
      await run(["enroll"]);
      await run(["revoke"]);
      const prev = await run(["preview"]);
      expect(prev.code).toBe(1);
      expect(prev.err).toContain("consent revoked");
      expect(prev.err).not.toContain("at "); // no thrown stack
      expect(prev.out).not.toContain("Error:");
    } finally {
      rmSync(cliDir, { recursive: true, force: true });
    }
  });
});

// ── QA round 5 (1)+(2): deterministic multi-process stress on the lock ───────

const STRESS_WORKER = `
const { submitWeeklyReport } = await import(process.env.LIB_PATH);
const payload = JSON.parse(process.env.PAYLOAD);
try {
  const r = await submitWeeklyReport(process.env.STATE_DIR, payload, { lockTimeoutMs: 20000, lockStaleMs: 5000 });
  console.log(JSON.stringify({ outcome: r.outcome, detail: r.detail }));
  if (r.outcome === "accepted" || r.outcome === "duplicate-accepted") process.exit(0);
  process.exit(3);
} catch (e) {
  console.error("CONTENTION: " + (e && e.message));
  process.exit(4);
}
`;

function stressSpawn(stateDir: string, payload: unknown) {
  return Bun.spawn(["bun", "-e", STRESS_WORKER], {
    stdout: "pipe",
    stderr: "pipe",
    env: {
      ...process.env,
      STATE_DIR: stateDir,
      PAYLOAD: JSON.stringify(payload),
      // Dynamic `import()` needs a file:// URL to load an absolute path on Windows.
      LIB_PATH: pathToFileURL(join(import.meta.dir, "..", "..", "scripts", "lib", "skill-graph-weekly-ledger.ts")).href,
    },
  });
}
async function stressDrain(proc: ReturnType<typeof Bun.spawn>): Promise<{ out: string; err: string; code: number }> {
  const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  return { out, err, code };
}

function stressPayload(isoWeek: string, cap: string, capValue = 9) {
  return {
    schema: 1, ledgerSchema: "skill-graph-weekly-ledger/v1",
    projectId: "proj", installationId: "inst", isoWeek,
    weekStartUtc: "2026-12-07T00:00:00.000Z", weekEndUtc: "2026-12-13T23:59:59.999Z",
    provenance: { cohort: "external-opt-in", templateFamily: "t", measurementSchema: 1, sourceKind: "local-fleet-snapshots" },
    capabilities: { [cap]: { state: "observed", observedCount: capValue, coverage: "observed", distinctProjects: capValue, eligibleProjects: null } },
    totals: { distinctProjects: { state: "suppressed", reason: "x" }, weeksCovered: 1, unknownWeeks: 0 },
    unavailable: [], collectedAtUtc: "2026-12-19T00:00:00.000Z",
  };
}

function plantStaleLock(dir: string): void {
  // pre-planted stale lock in the generation-directory format
  const lockDir = join(dir, "ledger.lock.1");
  mkdirSync(lockDir, { recursive: true });
  const old = Date.now() - 60_000;
  writeFileSync(join(lockDir, "owner.json"), JSON.stringify({ token: "9999:stale:token", pid: 9999, createdAt: old }));
  utimesSync(lockDir, new Date(old), new Date(old));
}

function stressConsent(dir: string): void {
  writeFileSync(join(dir, "consent.json"), JSON.stringify({
    schema: "consent/v1", consentVersion: 1, installationId: "inst", projectId: "proj",
    cohort: "external-opt-in", templateFamily: "t", weekday: 5, timeZone: "Asia/Seoul",
    grantedScope: ["collect", "submit", "preview"], revoked: false, revokedAt: null, enrolledAt: "2026-12-19T00:00:00.000Z",
  }));
}

function stressLedgerLines(dir: string): string[] {
  return readFileSync(join(dir, "ledger.jsonl"), "utf-8").trim().split("\n").filter(Boolean);
}

function assertStressClean(results: Array<{ out: string; err: string; code: number }>, dir: string): void {
  for (const r of results) {
    // documented clean codes only: 0 ok, 3 design rejection, 4 contention failure
    expect([0, 3, 4]).toContain(r.code);
    expect(r.err).not.toMatch(/\n\s+at /); // never a thrown stack
  }
  const leftovers = readdirSync(dir).filter((f) => f.startsWith("ledger.lock"));
  expect(leftovers).toEqual([]); // no leaked lock or graveyard after all exit
}

const STRESS_N = 12;
const STRESS_REPS = 2;

describe("deterministic multi-process stress (QA round 5 items 1+2)", () => {
  test("identical payloads, no stale lock: one line per week, all clean, no leak", async () => {
    for (let rep = 0; rep < STRESS_REPS; rep++) {
      const dir = mkdtempSync(join(tmpdir(), "sgd-stress-a-"));
      try {
        stressConsent(dir);
        const payload = stressPayload("2026-W50", "shared-cap");
        const results = await Promise.all(Array.from({ length: STRESS_N }, () => stressDrain(stressSpawn(dir, payload))));
        assertStressClean(results, dir);
        for (const r of results) expect(r.code, `worker failed: ${r.err} ${r.out}`).toBe(0);
        const outcomes = results.map((r) => JSON.parse(r.out.trim()).outcome as string);
        expect(outcomes.filter((o) => o === "accepted").length).toBe(1);
        expect(outcomes.filter((o) => o === "duplicate-accepted").length).toBe(STRESS_N - 1);
        const lines = stressLedgerLines(dir);
        expect(lines.length).toBe(1); // exactly one line per distinct week
        expect(verifyLedgerLines(lines).problems).toEqual([]);
        // no lost weeks for exit-0 workers: the payload digest is present
        const parsed = JSON.parse(lines[0]!);
        expect(parsed.isoWeek).toBe("2026-W50");
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  }, 180000);

  test("identical payloads with a pre-planted stale lock: one line per week, no leak", async () => {
    for (let rep = 0; rep < STRESS_REPS; rep++) {
      const dir = mkdtempSync(join(tmpdir(), "sgd-stress-b-"));
      try {
        stressConsent(dir);
        plantStaleLock(dir);
        const payload = stressPayload("2026-W50", "shared-cap");
        const results = await Promise.all(Array.from({ length: STRESS_N }, () => stressDrain(stressSpawn(dir, payload))));
        assertStressClean(results, dir);
        for (const r of results) expect(r.code, `worker failed: ${r.err} ${r.out}`).toBe(0);
        const outcomes = results.map((r) => JSON.parse(r.out.trim()).outcome as string);
        expect(outcomes.filter((o) => o === "accepted").length).toBe(1);
        expect(outcomes.filter((o) => o === "duplicate-accepted").length).toBe(STRESS_N - 1);
        const lines = stressLedgerLines(dir);
        expect(lines.length).toBe(1);
        expect(verifyLedgerLines(lines).problems).toEqual([]);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  }, 180000);

  test("distinct weeks: every week lands exactly once (no lost weeks), revisions unique", async () => {
    for (let rep = 0; rep < STRESS_REPS; rep++) {
      const dir = mkdtempSync(join(tmpdir(), "sgd-stress-c-"));
      try {
        stressConsent(dir);
        const weeks = Array.from({ length: STRESS_N }, (_, i) => `2026-W${String(i + 1).padStart(2, "0")}`);
        const results = await Promise.all(weeks.map((w, i) => stressDrain(stressSpawn(dir, stressPayload(w, `cap-${i}`)))));
        assertStressClean(results, dir);
        for (const r of results) expect(r.code, `worker failed: ${r.err} ${r.out}`).toBe(0);
        const lines = stressLedgerLines(dir);
        expect(lines.length).toBe(STRESS_N);
        const parsed = lines.map((l) => JSON.parse(l));
        expect(new Set(parsed.map((e) => e.isoWeek)).size).toBe(STRESS_N); // every distinct week present exactly once
        expect(new Set(parsed.map((e) => `${e.isoWeek}#${e.revision}`)).size).toBe(STRESS_N); // no duplicate (week, revision)
        expect(verifyLedgerLines(lines).problems).toEqual([]);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  }, 180000);

  test("distinct payloads, same week: valid JSONL, unique revisions, every exit-0 worker represented", async () => {
    for (let rep = 0; rep < STRESS_REPS; rep++) {
      const dir = mkdtempSync(join(tmpdir(), "sgd-stress-d-"));
      try {
        stressConsent(dir);
        const payloads = Array.from({ length: STRESS_N }, (_, i) => stressPayload("2026-W50", `stress-cap-${i}`));
        const results = await Promise.all(payloads.map((p) => stressDrain(stressSpawn(dir, p))));
        assertStressClean(results, dir);
        const lines = stressLedgerLines(dir);
        const parsed = lines.map((l) => JSON.parse(l));
        expect(verifyLedgerLines(lines).problems).toEqual([]); // valid JSONL + chain
        const keys = parsed.map((e) => `${e.isoWeek}#${e.revision}`);
        expect(new Set(keys).size).toBe(keys.length); // no duplicate (week, revision)
        // no lost weeks for exit-0 workers: each exit-0 worker's payload digest is in the ledger
        const ledgerDigests = new Set(parsed.map((e) => e.digest));
        results.forEach((r, i) => {
          if (r.code !== 0) return;
          const outcome = JSON.parse(r.out.trim()).outcome as string;
          const digest = new Bun.CryptoHasher("sha256").update(JSON.stringify((() => { const { collectedAtUtc: _x, ...c } = payloads[i]!; return c; })())).digest("hex");
          expect(ledgerDigests.has(digest)).toBe(true);
          expect(["accepted", "duplicate-accepted"]).toContain(outcome);
        });
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  }, 180000);
});

// The stress tests above can only hit this interleaving by chance; here the
// seam forces it: a publisher stalls between its used-generation check and the
// rename, while another process acquires and releases that same generation.
describe("ledger lock mutual exclusion with a delayed publisher", () => {
  function acquireWithStall(dir: string, whileStalled: () => void) {
    let stalled = false;
    return acquireLedgerLock(dir, {
      timeoutMs: 200,
      onBeforeRename: () => {
        if (stalled) return;
        stalled = true;
        whileStalled();
      },
    });
  }

  test("never grants the lock while a newer holder has it", () => {
    const dir = mkdtempSync(join(tmpdir(), "sgd-stall-a-"));
    try {
      let holder: ReturnType<typeof acquireLedgerLock> | undefined;
      expect(() =>
        acquireWithStall(dir, () => {
          releaseLedgerLock(acquireLedgerLock(dir));
          holder = acquireLedgerLock(dir);
        }),
      ).toThrow(/held by another process/);
      expect(holder!.gen).toBe(2);
      expect(ledgerLockIsHeldBy(holder!)).toBe(true);
      expect(readdirSync(dir).filter((f) => f.startsWith("ledger.lock"))).toEqual(["ledger.lock.2"]);
      releaseLedgerLock(holder!);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("never reuses a generation released during the stall", () => {
    const dir = mkdtempSync(join(tmpdir(), "sgd-stall-b-"));
    try {
      const lock = acquireWithStall(dir, () => releaseLedgerLock(acquireLedgerLock(dir)));
      expect(lock.gen).toBe(2);
      releaseLedgerLock(lock);
      expect(readdirSync(dir).filter((f) => f.startsWith("ledger.lock"))).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("ledger integrity on read (QA round 4 item 5 → QA round 5 item 3)", () => {
  function writeLedger(dir: string, lines: string[]): void {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "ledger.jsonl"), lines.join("\n") + "\n");
  }
  function enrolledState(dir: string): void {
    writeFileSync(join(dir, "consent.json"), JSON.stringify({
      schema: "consent/v1", consentVersion: 1, installationId: "inst", projectId: "proj",
      cohort: "external-opt-in", templateFamily: "t", weekday: 5, timeZone: "Asia/Seoul",
      grantedScope: ["collect", "submit", "preview"], revoked: false, revokedAt: null, enrolledAt: "2026-12-19T00:00:00.000Z",
    }));
  }
  function validEntry(revision: number, capValue: number, prev: string | null = null, isoWeek = "2026-W50"): { line: string; chain: string } {
    const payload = {
      schema: 1, ledgerSchema: "skill-graph-weekly-ledger/v1",
      projectId: "proj", installationId: "inst", isoWeek,
      weekStartUtc: "2026-12-07T00:00:00.000Z", weekEndUtc: "2026-12-13T23:59:59.999Z",
      provenance: { cohort: "external-opt-in", templateFamily: "t", measurementSchema: 1, sourceKind: "local-fleet-snapshots" },
      capabilities: { cap: { state: "observed", observedCount: capValue, coverage: "observed", distinctProjects: capValue, eligibleProjects: null } },
      totals: { distinctProjects: { state: "suppressed", reason: "x" }, weeksCovered: 1, unknownWeeks: 0 },
      unavailable: [], collectedAtUtc: "2026-12-19T00:00:00.000Z",
    };
    const { collectedAtUtc: _ignored, ...content } = payload as never as Record<string, unknown>;
    const digest = new Bun.CryptoHasher("sha256").update(JSON.stringify(content)).digest("hex");
    const recordedAtUtc = "2026-12-19T00:00:00.000Z";
    const chain = lineChainOf(prev, { isoWeek, revision, digest, recordedAtUtc });
    return { line: JSON.stringify({ kind: "weekly-report", revision, digest, isoWeek, payload, recordedAtUtc, prev, chain }), chain };
  }
  test("status reports a tampered payload cleanly (exit non-zero, no stack) and submit refuses without rewriting history", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sgd-tamper-"));
    enrolledState(dir);
    writeLedger(dir, [validEntry(1, 9).line]);
    // tamper: bump the payload's counter without updating the digest
    const entry = JSON.parse(readFileSync(join(dir, "ledger.jsonl"), "utf-8"));
    entry.payload.capabilities.cap.observedCount = 999;
    writeLedger(dir, [JSON.stringify(entry)]);
    const run = async (args: string[]) => {
      const proc = Bun.spawn(["bun", join(import.meta.dir, "..", "..", "scripts", "skill-graph-weekly-ledger.ts"), ...args, "--state-dir", dir], { stdout: "pipe", stderr: "pipe" });
      return drain(proc);
    };
    try {
      const st = await run(["status"]);
      expect(st.code).toBe(2);
      expect(st.out + st.err).toContain("digest mismatch");
      expect(st.out + st.err).not.toMatch(/\n\s+at /);
      const payload = JSON.parse(validEntry(2, 9).line);
      const r = submitWeeklyReport(dir, { ...payload.payload } as never, { lockTimeoutMs: 1000 });
      expect(r.outcome).toBe("rejected-corrupt");
      // history untouched
      const after = readFileSync(join(dir, "ledger.jsonl"), "utf-8");
      expect(JSON.parse(after).payload.capabilities.cap.observedCount).toBe(999);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  test("truncated last line and duplicate revisions are corruption", () => {
    const dir = mkdtempSync(join(tmpdir(), "sgd-trunc-"));
    enrolledState(dir);
    writeLedger(dir, [validEntry(1, 9).line, '{"kind":"weekly-re']);
    let st = ledgerStatus(dir) as unknown as { corruption: string[] };
    expect(st.corruption.some((c) => c.includes("unparseable"))).toBe(true);
    rmSync(dir, { recursive: true, force: true });

    const dir2 = mkdtempSync(join(tmpdir(), "sgd-duprev-"));
    enrolledState(dir2);
    const e1 = validEntry(2, 9, null);
    const e2 = validEntry(2, 9, e1.chain); // same revision twice (chained)
    writeLedger(dir2, [e1.line, e2.line]);
    st = ledgerStatus(dir2) as unknown as { corruption: string[] };
    expect(st.corruption.some((c) => c.includes("duplicate revision"))).toBe(true);
    rmSync(dir2, { recursive: true, force: true });
  });
  test("a clean chained ledger reports no corruption", () => {
    const dir = mkdtempSync(join(tmpdir(), "sgd-clean-"));
    enrolledState(dir);
    const e1 = validEntry(1, 9, null);
    const e2 = validEntry(2, 10, e1.chain);
    writeLedger(dir, [e1.line, e2.line]);
    const st = ledgerStatus(dir) as unknown as { corruption: string[] };
    expect(st.corruption).toEqual([]);
    rmSync(dir, { recursive: true, force: true });
  });
});

// ── QA round 5 (3): digest chain (reorder / same-week duplicate content) ────

describe("digest chain integrity (QA round 5 item 3)", () => {
  function writeLedger(dir: string, lines: string[]): void {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "ledger.jsonl"), lines.join("\n") + "\n");
  }
  function enrolledState(dir: string): void {
    writeFileSync(join(dir, "consent.json"), JSON.stringify({
      schema: "consent/v1", consentVersion: 1, installationId: "inst", projectId: "proj",
      cohort: "external-opt-in", templateFamily: "t", weekday: 5, timeZone: "Asia/Seoul",
      grantedScope: ["collect", "submit", "preview"], revoked: false, revokedAt: null, enrolledAt: "2026-12-19T00:00:00.000Z",
    }));
  }
  function entry(revision: number, capValue: number, prev: string | null, isoWeek = "2026-W50"): { line: string; chain: string } {
    const payload = {
      schema: 1, ledgerSchema: "skill-graph-weekly-ledger/v1",
      projectId: "proj", installationId: "inst", isoWeek,
      weekStartUtc: "2026-12-07T00:00:00.000Z", weekEndUtc: "2026-12-13T23:59:59.999Z",
      provenance: { cohort: "external-opt-in", templateFamily: "t", measurementSchema: 1, sourceKind: "local-fleet-snapshots" },
      capabilities: { cap: { state: "observed", observedCount: capValue, coverage: "observed", distinctProjects: capValue, eligibleProjects: null } },
      totals: { distinctProjects: { state: "suppressed", reason: "x" }, weeksCovered: 1, unknownWeeks: 0 },
      unavailable: [], collectedAtUtc: "2026-12-19T00:00:00.000Z",
    };
    const { collectedAtUtc: _ignored, ...content } = payload as never as Record<string, unknown>;
    const digest = new Bun.CryptoHasher("sha256").update(JSON.stringify(content)).digest("hex");
    const recordedAtUtc = "2026-12-19T00:00:00.000Z";
    const chain = lineChainOf(prev, { isoWeek, revision, digest, recordedAtUtc });
    return { line: JSON.stringify({ kind: "weekly-report", revision, digest, isoWeek, payload, recordedAtUtc, prev, chain }), chain };
  }
  test("line reordering is detected by the prev/chain linkage", () => {
    const dir = mkdtempSync(join(tmpdir(), "sgd-reorder-"));
    enrolledState(dir);
    const e1 = entry(1, 9, null);
    const e2 = entry(1, 10, e1.chain, "2026-W51");
    writeLedger(dir, [e2.line, e1.line]); // swapped
    const st = ledgerStatus(dir) as unknown as { corruption: string[] };
    expect(st.corruption.some((c) => c.includes("chain") || c.includes("prev"))).toBe(true);
    rmSync(dir, { recursive: true, force: true });
  });
  test("same-week identical content at another revision (double count) is detected", () => {
    const dir = mkdtempSync(join(tmpdir(), "sgd-samecontent-"));
    enrolledState(dir);
    const e1 = entry(1, 9, null);
    const e2 = entry(2, 9, e1.chain); // same payload digest, revision 2, valid chain
    writeLedger(dir, [e1.line, e2.line]);
    const st = ledgerStatus(dir) as unknown as { corruption: string[] };
    expect(st.corruption.some((c) => c.includes("identical payload digest") || c.includes("duplicate content"))).toBe(true);
    rmSync(dir, { recursive: true, force: true });
  });
  test("tampered middle line is detected by digest and chain", () => {
    const dir = mkdtempSync(join(tmpdir(), "sgd-mid-"));
    enrolledState(dir);
    const e1 = entry(1, 9, null);
    const e2 = entry(2, 10, e1.chain);
    const e3 = entry(3, 11, e2.chain);
    const mid = JSON.parse(e2.line);
    mid.payload.capabilities.cap.observedCount = 777;
    writeLedger(dir, [e1.line, JSON.stringify(mid), e3.line]);
    const st = ledgerStatus(dir) as unknown as { corruption: string[] };
    expect(st.corruption.some((c) => c.includes("digest mismatch"))).toBe(true);
    rmSync(dir, { recursive: true, force: true });
  });
  test("truncated tail after a valid chain is detected", () => {
    const dir = mkdtempSync(join(tmpdir(), "sgd-tail-"));
    enrolledState(dir);
    const e1 = entry(1, 9, null);
    writeLedger(dir, [e1.line, e1.line.slice(0, 40)]);
    const st = ledgerStatus(dir) as unknown as { corruption: string[] };
    expect(st.corruption.some((c) => c.includes("unparseable"))).toBe(true);
    rmSync(dir, { recursive: true, force: true });
  });
});

// ── QA round 5 (4): audited repair path ──────────────────────────────────────

describe("audited repair (QA round 5 item 4)", () => {
  function enrolledState(dir: string): void {
    writeFileSync(join(dir, "consent.json"), JSON.stringify({
      schema: "consent/v1", consentVersion: 1, installationId: "inst", projectId: "proj",
      cohort: "external-opt-in", templateFamily: "t", weekday: 5, timeZone: "Asia/Seoul",
      grantedScope: ["collect", "submit", "preview"], revoked: false, revokedAt: null, enrolledAt: "2026-12-19T00:00:00.000Z",
    }));
  }
  function entry(revision: number, capValue: number, prev: string | null): { line: string; chain: string } {
    const payload = {
      schema: 1, ledgerSchema: "skill-graph-weekly-ledger/v1",
      projectId: "proj", installationId: "inst", isoWeek: "2026-W50",
      weekStartUtc: "2026-12-07T00:00:00.000Z", weekEndUtc: "2026-12-13T23:59:59.999Z",
      provenance: { cohort: "external-opt-in", templateFamily: "t", measurementSchema: 1, sourceKind: "local-fleet-snapshots" },
      capabilities: { cap: { state: "observed", observedCount: capValue, coverage: "observed", distinctProjects: capValue, eligibleProjects: null } },
      totals: { distinctProjects: { state: "suppressed", reason: "x" }, weeksCovered: 1, unknownWeeks: 0 },
      unavailable: [], collectedAtUtc: "2026-12-19T00:00:00.000Z",
    };
    const { collectedAtUtc: _ignored, ...content } = payload as never as Record<string, unknown>;
    const digest = new Bun.CryptoHasher("sha256").update(JSON.stringify(content)).digest("hex");
    const recordedAtUtc = "2026-12-19T00:00:00.000Z";
    const chain = lineChainOf(prev, { isoWeek: "2026-W50", revision, digest, recordedAtUtc });
    return { line: JSON.stringify({ kind: "weekly-report", revision, digest, isoWeek: "2026-W50", payload, recordedAtUtc, prev, chain }), chain };
  }
  test("rewrites only the longest valid chain prefix, with backup copy + quarantine sidecar", () => {
    const dir = mkdtempSync(join(tmpdir(), "sgd-repair-"));
    try {
      enrolledState(dir);
      const e1 = entry(1, 9, null);
      const e2 = entry(2, 10, e1.chain);
      const tampered = JSON.parse(e2.line);
      tampered.payload.capabilities.cap.observedCount = 999;
      const e3 = entry(3, 11, e2.chain);
      const original = [e1.line, JSON.stringify(tampered), e3.line].join("\n") + "\n";
      writeFileSync(join(dir, "ledger.jsonl"), original);
      const report = repairLedger(dir);
      expect(report.action).toBe("repaired");
      expect(report.keptLines).toBe(1);
      expect(report.quarantinedLines).toBe(2);
      // backup holds the exact original bytes
      expect(existsSync(report.backupPath!)).toBe(true);
      expect(readFileSync(report.backupPath!, "utf-8")).toBe(original);
      // quarantine holds the offending tail lines
      expect(existsSync(report.quarantinePath!)).toBe(true);
      const quarantined = readFileSync(report.quarantinePath!, "utf-8");
      expect(quarantined).toContain("999");
      // ledger now contains only the valid prefix and verifies clean
      const kept = readFileSync(join(dir, "ledger.jsonl"), "utf-8").trim().split("\n");
      expect(kept.length).toBe(1);
      expect(kept[0]).toBe(e1.line);
      expect((ledgerStatus(dir) as unknown as { corruption: string[] }).corruption).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  test("refuses while a lock is held and leaves the ledger untouched", () => {
    const dir = mkdtempSync(join(tmpdir(), "sgd-repair-lock-"));
    try {
      enrolledState(dir);
      const e1 = entry(1, 9, null);
      const bad = JSON.stringify({ kind: "weekly-report", revision: 2, digest: "nope", isoWeek: "2026-W50", payload: {}, recordedAtUtc: "x", prev: null, chain: "x" });
      const raw = e1.line + "\n" + bad + "\n";
      writeFileSync(join(dir, "ledger.jsonl"), raw);
      const lock = acquireLedgerLock(dir, { timeoutMs: 500, staleMs: 30_000 });
      const t0 = Date.now();
      const report = repairLedger(dir);
      expect(report.action).toBe("refused-lock");
      expect(Date.now() - t0).toBeLessThan(1_000); // short timeout, no deadlock
      expect(ledgerLockHeld(dir)).toBe(true);
      expect(ledgerLockIsHeldBy(lock)).toBe(true);
      expect(readFileSync(join(dir, "ledger.jsonl"), "utf-8")).toBe(raw); // untouched
      releaseLedgerLock(lock);
      const after = repairLedger(dir);
      expect(after.action).toBe("repaired");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // The deterministic pause below relies on a POSIX FIFO (mkfifo/cat) to hold
  // repair inside its locked section; Windows has no FIFO fixture, so this
  // probe would not block and the writer-interleaving assertion would fail
  // spuriously. Skip only this FIFO-based test on Windows; the lock/repair
  // contract is covered cross-platform by the adjacent tests.
  test.skipIf(process.platform === "win32")("repair holds the lock for the whole sequence: a concurrent writer cannot interleave or lose a line", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sgd-repair-concurrent-"));
    const now = new Date("2026-12-19T00:00:00Z");
    const stamp = now.toISOString().replace(/[:.]/g, "-");
    const backupFifo = join(dir, `ledger.jsonl.bak-${stamp}`);
    try {
      enrolledState(dir);
      const e1 = entry(1, 9, null);
      const e2 = entry(2, 10, e1.chain);
      const tampered = JSON.parse(e2.line);
      tampered.payload.capabilities.cap.observedCount = 999;
      writeFileSync(join(dir, "ledger.jsonl"), e1.line + "\n" + JSON.stringify(tampered) + "\n");
      // Make the backup write block on a FIFO so repair pauses deterministically
      // inside its locked section, exposing any check-then-act window.
      const mk = Bun.spawnSync(["mkfifo", backupFifo]);
      expect(mk.exitCode).toBe(0);
      const libPath = pathToFileURL(join(import.meta.dir, "..", "..", "scripts", "lib", "skill-graph-weekly-ledger.ts")).href;
      const repairProc = Bun.spawn(["bun", "-e", `const { repairLedger } = await import(process.env.LIB_PATH); const r = repairLedger(process.env.STATE_DIR, { now: new Date("2026-12-19T00:00:00Z") }); console.log(JSON.stringify(r));`], {
        stdout: "pipe",
        stderr: "pipe",
        env: { ...process.env, LIB_PATH: libPath, STATE_DIR: dir },
      });
      // Wait for the lock directory to appear: repair must acquire the lock
      // before reading/backing up/quarantining/rewriting.
      let lockSeen = false;
      for (let i = 0; i < 600; i++) {
        try {
          if (readdirSync(dir).some((f) => /^ledger\.lock\.\d+$/.test(f))) { lockSeen = true; break; }
        } catch {}
        await Bun.sleep(5);
      }
      expect(lockSeen).toBe(true);
      // A concurrent writer during repair must fail closed (cannot append while repair holds the lock).
      let writerBlocked = false;
      try {
        submitWeeklyReport(dir, stressPayload("2026-W51", "cap-writer"), { lockTimeoutMs: 120, lockStaleMs: 5_000 });
      } catch {
        writerBlocked = true;
      }
      expect(writerBlocked).toBe(true);
      const midRaw = readFileSync(join(dir, "ledger.jsonl"), "utf-8");
      expect(midRaw).not.toContain("2026-W51");
      // Unblock the backup write and let repair finish.
      const reader = Bun.spawn(["cat", backupFifo], { stdout: "ignore", stderr: "ignore" });
      const repairOut = await new Response(repairProc.stdout).text();
      const repairErr = await new Response(repairProc.stderr).text();
      const repairCode = await repairProc.exited;
      await reader.exited;
      expect(repairErr).toBe("");
      expect(repairCode).toBe(0);
      const report = JSON.parse(repairOut.trim());
      expect(report.action).toBe("repaired");
      expect(report.keptLines).toBe(1);
      expect(readdirSync(dir).filter((f) => f.startsWith("ledger.lock"))).toEqual([]);
      // After release, a writer's accepted line lands and survives next to the kept prefix.
      const accepted = submitWeeklyReport(dir, stressPayload("2026-W51", "cap-writer"), { lockTimeoutMs: 2_000, lockStaleMs: 5_000 });
      expect(accepted.outcome).toBe("accepted");
      const finalLines = readFileSync(join(dir, "ledger.jsonl"), "utf-8").trim().split("\n");
      expect(finalLines.length).toBe(2);
      expect(finalLines[0]).toBe(e1.line);
      expect(finalLines[1]).toContain("2026-W51");
      expect(verifyLedgerLines(finalLines).problems).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  test("a clean ledger is a no-op (no backup, no quarantine)", () => {
    const dir = mkdtempSync(join(tmpdir(), "sgd-repair-clean-"));
    try {
      enrolledState(dir);
      const e1 = entry(1, 9, null);
      const e2 = entry(2, 10, e1.chain);
      writeFileSync(join(dir, "ledger.jsonl"), e1.line + "\n" + e2.line + "\n");
      const report = repairLedger(dir);
      expect(report.action).toBe("noop-clean");
      expect(report.backupPath).toBeNull();
      expect(report.quarantinePath).toBeNull();
      expect(readdirSync(dir).filter((f) => f.includes("bak-") || f.includes("quarantine"))).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  test("CLI repair subcommand: corrupt ledger repaired, then status exits 0", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sgd-repair-cli-"));
    const run = async (args: string[]) => {
      const proc = Bun.spawn(["bun", join(import.meta.dir, "..", "..", "scripts", "skill-graph-weekly-ledger.ts"), ...args, "--state-dir", dir], { stdout: "pipe", stderr: "pipe" });
      return drain(proc);
    };
    try {
      enrolledState(dir);
      const e1 = entry(1, 9, null);
      writeFileSync(join(dir, "ledger.jsonl"), e1.line + "\n" + '{"broken":\n');
      const before = await run(["status"]);
      expect(before.code).toBe(2);
      const rep = await run(["repair"]);
      expect(rep.code).toBe(0);
      expect(rep.out).toContain("repaired");
      expect(rep.err).not.toMatch(/\n\s+at /);
      const after = await run(["status"]);
      expect(after.code).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
