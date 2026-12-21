// @version 1.1.0
// v1.1.0 (2026-12-06): fixture-git adoption (FM1+FM2, spec
//          docs/designs/2026-11-09-repo-integrity-mode1-detector-design.md §3.5) — the
//          real-conflict gate fixture spawns git, so it now runs the caller-env probe
//          before git init and the sanitized-identity probe right after; registered in
//          FIXTURE_GIT_ADOPTED_SUITES.
// tests/unit/ticket-reconcile.test.ts — spec
// docs/designs/2026-12-06-ticket-identity-reconcile-design.md §3.4/§3.6/§3.7/§3.8,
// test plan §7.1 items 13-19: the `ticket.ts reconcile` CLI surface (dry run,
// --check under both modes, an invalid mode, --backfill, --apply --backfill, the
// doctor arm) plus the dev-sync step 3.89b wiring and the L0/L1 mirror parity.
import { describe, expect, test, beforeEach, afterEach } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dump, load } from "js-yaml";
import { computeFingerprint, type Ticket } from "../../scripts/helpers/ticket-schema.ts";
import { backfillFingerprintsUnlocked, scanTicketIdentity } from "../../scripts/helpers/ticket-store.ts";
import { scrubConstitutionRefs } from "../../scripts/lib/constitution-scrub.ts";
import { gitCleanEnv } from "../../scripts/lib/git-env.ts";
import {
  assertCallerEnvSafeForGitFixtures,
  assertFixtureGitIdentity,
} from "../helpers/fixture-git.ts";

const T0 = "2026-12-06T09:00:00+09:00";
const T1 = "2026-12-06T10:00:00+09:00";
const CLI = join(import.meta.dir, "..", "..", "scripts", "ticket.ts");
const WORKSPACE = join(import.meta.dir, "..", "..");

let root: string;
let governanceDir: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "ticket-reconcile-cli-"));
  governanceDir = join(root, "tickets", "governance");
  mkdirSync(governanceDir, { recursive: true });
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function ticket(overrides: Partial<Ticket> = {}): Ticket {
  const base: Ticket = {
    schemaVersion: 1,
    id: "T-20261206-001",
    kind: "manual",
    title: "Fix the thing",
    priority: "normal",
    status: "backlog",
    attempts: 0,
    created_at: T0,
    history: [{ at: T0, from: null, to: "backlog" }],
    result: null,
    error: null,
  };
  return { ...base, ...overrides };
}

function seed(t: Ticket, opts: { fingerprint?: boolean } = {}): string {
  const withFp = opts.fingerprint === false ? t : { ...t, fingerprint: computeFingerprint(t)! };
  const path = join(governanceDir, `${t.id}.yaml`);
  writeFileSync(path, dump(withFp), "utf-8");
  return path;
}

/** One duplicate pair: two ids, one identity, distinct created_at. */
function seedDuplicatePair(): void {
  seed(ticket({ id: "T-20261206-001", created_at: T0 }));
  seed(ticket({ id: "T-20261206-002", created_at: T1, title: "fix  THE thing" }));
}

function runCli(args: string[], env: Record<string, string> = {}) {
  const proc = Bun.spawnSync(["bun", CLI, ...args], {
    env: { ...process.env, TICKET_WORKSPACE_ROOT: root, ...env },
    stdout: "pipe",
    stderr: "pipe",
  });
  return { code: proc.exitCode, out: proc.stdout.toString(), err: proc.stderr.toString() };
}

function snapshot(): Map<string, { bytes: string; mtimeMs: number }> {
  const map = new Map<string, { bytes: string; mtimeMs: number }>();
  for (const entry of readdirSync(governanceDir)) {
    if (!entry.endsWith(".yaml")) continue;
    const path = join(governanceDir, entry);
    map.set(entry, { bytes: readFileSync(path, "utf-8"), mtimeMs: statSync(path).mtimeMs });
  }
  return map;
}

// ── §7.1 item 13 ─────────────────────────────────────────────────────────────
describe("dry run is the default", () => {
  test("prints the finding and the plan and writes nothing", () => {
    seedDuplicatePair();
    const before = snapshot();
    const res = runCli(["reconcile"]);
    expect(res.code).toBe(0);
    expect(res.out).toContain("duplicate");
    expect(res.out).toContain("T-20261206-001");
    expect(res.out).toContain("reallocate T-20261206-002");
    expect(res.out).toContain("Re-run with --apply");
    const after = snapshot();
    expect([...after.keys()].sort()).toEqual([...before.keys()].sort());
    for (const [name, entry] of before) {
      expect(after.get(name)!.bytes).toBe(entry.bytes);
      expect(after.get(name)!.mtimeMs).toBe(entry.mtimeMs);
    }
  });
});

// ── §7.1 items 14-16 ─────────────────────────────────────────────────────────
describe("--check", () => {
  test("default mode (T-20261214-004): blocking findings present, exit 1, nothing written", () => {
    seedDuplicatePair();
    const before = snapshot();
    const res = runCli(["reconcile", "--check"]);
    expect(res.code).toBe(1);
    expect(res.out).toContain("duplicate");
    expect(res.out).toContain("TICKET_RECONCILE_MODE=enforce");
    expect(snapshot()).toEqual(before);
  });

  test("report mode (explicit override): blocking findings present, exit 0, nothing written", () => {
    seedDuplicatePair();
    const before = snapshot();
    const res = runCli(["reconcile", "--check"], { TICKET_RECONCILE_MODE: "report" });
    expect(res.code).toBe(0);
    expect(res.out).toContain("duplicate");
    expect(res.out).toContain("BLOCKING (would fail under enforce)");
    expect(snapshot()).toEqual(before);
  });

  test("enforce mode: a blocking finding exits 1", () => {
    seedDuplicatePair();
    const res = runCli(["reconcile", "--check"], { TICKET_RECONCILE_MODE: "enforce" });
    expect(res.code).toBe(1);
    expect(res.out).toContain("duplicate");
  });

  test("enforce mode: advisory-only findings (duplicate-file) exit 0", () => {
    // Same id in the live store and its archive with identical identity is a stray
    // copy — advisory, and the store never deletes a ticket.
    const record = ticket({ id: "T-20261206-001" });
    const bytes = dump({ ...record, fingerprint: computeFingerprint(record)! }, { lineWidth: -1 });
    writeFileSync(join(governanceDir, "T-20261206-001.yaml"), bytes, "utf-8");
    mkdirSync(join(governanceDir, "archive"), { recursive: true });
    writeFileSync(join(governanceDir, "archive", "T-20261206-001.yaml"), bytes, "utf-8");
    const res = runCli(["reconcile", "--check"], { TICKET_RECONCILE_MODE: "enforce" });
    expect(res.out).toContain("duplicate-file");
    expect(res.code).toBe(0);
  });

  test("an invalid mode value fails loudly naming report and enforce", () => {
    seedDuplicatePair();
    const res = runCli(["reconcile", "--check"], { TICKET_RECONCILE_MODE: "enforced" });
    expect(res.code).toBe(1);
    expect(res.err).toContain("report");
    expect(res.err).toContain("enforce");
    expect(res.err).toContain("TICKET_RECONCILE_MODE");
  });

  test("--check and --apply are mutually exclusive", () => {
    const res = runCli(["reconcile", "--check", "--apply"]);
    expect(res.code).toBe(1);
    expect(res.err).toContain("mutually exclusive");
  });
});

// ── §7.1 item 17 ─────────────────────────────────────────────────────────────
describe("--backfill", () => {
  test("without --apply it plans the backfill and writes nothing", () => {
    const path = seed(ticket({ id: "T-20261206-010", created_at: T0 }), { fingerprint: false });
    const before = readFileSync(path, "utf-8");
    const res = runCli(["reconcile", "--backfill"]);
    expect(res.code).toBe(0);
    expect(res.out).toContain("unfingerprinted");
    expect(res.out).toContain("1 backfill(s)");
    expect(readFileSync(path, "utf-8")).toBe(before);
  });

  test("with --apply it inserts exactly one line and re-parses to the same document plus the field", () => {
    const path = seed(ticket({ id: "T-20261206-010", created_at: T0 }), { fingerprint: false });
    const beforeText = readFileSync(path, "utf-8");
    const beforeDoc = load(beforeText) as Record<string, unknown>;
    const res = runCli(["reconcile", "--apply", "--backfill"]);
    expect(res.code).toBe(0);
    expect(res.out).toContain("backfilled T-20261206-010");

    const afterText = readFileSync(path, "utf-8");
    const beforeLines = beforeText.split("\n");
    const afterLines = afterText.split("\n");
    expect(afterLines).toHaveLength(beforeLines.length + 1);
    const insertedIndex = afterLines.findIndex((line) => line.startsWith("fingerprint: "));
    expect(insertedIndex).toBeGreaterThan(0);
    expect(afterLines[insertedIndex]).toMatch(/^fingerprint: sha256:[0-9a-f]{64}$/);
    // Removing that one line restores the original byte sequence exactly.
    expect(afterLines.filter((_, index) => index !== insertedIndex)).toEqual(beforeLines);
    const afterDoc = load(afterText) as Record<string, unknown>;
    const { fingerprint, ...rest } = afterDoc;
    expect(rest).toEqual(beforeDoc);
    expect(fingerprint).toBe(computeFingerprint(ticket({ id: "T-20261206-010", created_at: T0 }))!);
  });

  test("refuses a file whose document no longer matches the fingerprint it would write", () => {
    const path = seed(ticket({ id: "T-20261206-011", created_at: T0 }), { fingerprint: false });
    const before = readFileSync(path, "utf-8");
    const scanned = scanTicketIdentity(governanceDir);
    const [entry] = scanned.entries;
    // An injected mismatch: the scanned document claims a different title than the
    // file on disk, exactly the parse-drift class the deep-equality check guards.
    const tampered = { ...entry, ticket: { ...entry.ticket, title: "a different title entirely" } };
    const results = backfillFingerprintsUnlocked([tampered]);
    expect(results).toHaveLength(1);
    expect(results[0].status).toBe("refused");
    expect(results[0].reason).toContain("document changed");
    expect(readFileSync(path, "utf-8")).toBe(before);
  });
});

// ── §7.1 item 18 ─────────────────────────────────────────────────────────────
describe("--apply --backfill on an already-fingerprinted file", () => {
  test("changes nothing", () => {
    const path = seed(ticket({ id: "T-20261206-020", created_at: T0 }));
    const before = readFileSync(path, "utf-8");
    const res = runCli(["reconcile", "--apply", "--backfill"]);
    expect(res.code).toBe(0);
    expect(res.out).not.toContain("backfilled");
    expect(readFileSync(path, "utf-8")).toBe(before);
  });
});

// ── §7.1 item 19 ─────────────────────────────────────────────────────────────
describe("doctor identity arm", () => {
  test("clean store prints the clean line and mutates nothing", () => {
    seed(ticket({ id: "T-20261206-030", created_at: T0 }));
    const before = snapshot();
    const res = runCli(["doctor"]);
    expect(res.code).toBe(0);
    expect(res.out).toContain("No ticket identity findings.");
    expect(snapshot()).toEqual(before);
  });

  test("a settled pair stays visible as acknowledged (never silent)", () => {
    seedDuplicatePair();
    const applied = runCli(["reconcile", "--apply"]);
    expect(applied.code).toBe(0);
    const res = runCli(["doctor"]);
    expect(res.code).toBe(0);
    const line = res.out.split("\n").find((l) => l.startsWith("Ticket identity:"))!;
    expect(line).toContain("0 duplicate");
    expect(line).toContain("1 acknowledged");
  });

  test("a duplicate and an unfingerprinted ticket appear in the counts", () => {
    seedDuplicatePair();
    seed(ticket({ id: "T-20261206-031", created_at: T0, title: "legacy without fingerprint" }), {
      fingerprint: false,
    });
    const before = snapshot();
    const res = runCli(["doctor"]);
    expect(res.code).toBe(0);
    const line = res.out.split("\n").find((l) => l.startsWith("Ticket identity:"))!;
    expect(line).toContain("1 duplicate");
    expect(line).toContain("0 id-collision");
    expect(line).toContain("0 unparseable");
    expect(line).toContain("1 unfingerprinted");
    expect(snapshot()).toEqual(before);
  });
});

// ── §3.7: the dev-sync gate and the L0/L1 mirror ─────────────────────────────
describe("dev-sync step 3.89b wiring", () => {
  const l0Path = join(WORKSPACE, "scripts", "dev-sync.ts");
  const l1Path = join(WORKSPACE, "templates", "common", "scripts", "dev-sync.ts");
  const l0 = readFileSync(l0Path, "utf-8");

  test("the step runs the read-only reconcile check and sits between 3.89 and 3.9", () => {
    expect(l0).toContain("// 3.89b Ticket identity reconcile");
    expect(l0).toContain("bun scripts/ticket.ts reconcile --check");
    const step = l0.indexOf("// 3.89b Ticket identity reconcile");
    expect(step).toBeGreaterThan(l0.indexOf("// 3.89 Skill-graph pre-convergence"));
    expect(step).toBeLessThan(l0.indexOf("// 3.9 Spec registry check"));
  });

  test("the step is guarded on scripts/ticket.ts existing (L0-only machinery)", () => {
    const step = l0.indexOf("// 3.89b Ticket identity reconcile");
    const next = l0.indexOf("// 3.9 Spec registry check");
    const block = l0.slice(step, next);
    expect(block).toContain('fs.existsSync(path.join("scripts", "ticket.ts"))');
  });

  test("the L0 and L1 dev-sync copies stay identical under the sanctioned scrub", () => {
    const l1 = readFileSync(l1Path, "utf-8");
    expect(scrubConstitutionRefs(l0, "scripts/dev-sync.ts", "templates/common/scripts/dev-sync.ts")).toBe(l1);
  });
});

// ── the child command the gate runs, shape-level sanity ──────────────────────
describe("gate contract", () => {
  function git(args: string[], repo: string, allowFail = false): string {
    try {
      return execFileSync("git", ["-C", repo, ...args], {
        encoding: "utf-8",
        env: gitCleanEnv(),
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (err) {
      if (allowFail) return String((err as { stdout?: string }).stdout ?? "");
      throw err;
    }
  }

  test("a real unmerged governance path is reported and blocks under enforce", () => {
    // F5: the same-path precondition is the gate's only view of a merge-side identity
    // loss, so this fixture is a REAL conflicted merge, not a seeded duplicate.
    assertCallerEnvSafeForGitFixtures(root); // FM1 — before any fixture git call
    git(["init", "-q", "-b", "main"], root);
    assertFixtureGitIdentity(root); // FM2 — right after git init
    git(["config", "user.name", "Fixture"], root);
    git(["config", "user.email", "fixture@example.invalid"], root);
    git(["config", "commit.gpgsign", "false"], root);
    const path = seed(ticket({ id: "T-20261206-001", title: "base work", created_at: T0 }));
    git(["add", "-A"], root);
    git(["commit", "-q", "-m", "base"], root);
    git(["checkout", "-q", "-b", "machine-b"], root);
    const theirs = ticket({ id: "T-20261206-001", title: "machine B work", created_at: T1 });
    theirs.fingerprint = computeFingerprint(theirs)!;
    writeFileSync(path, dump(theirs), "utf-8");
    git(["add", "-A"], root);
    git(["commit", "-q", "-m", "b"], root);
    git(["checkout", "-q", "main"], root);
    // Both sides must modify the SAME region, or git three-way merges them cleanly and
    // there is no unmerged index entry to assert.
    const ours = ticket({ id: "T-20261206-001", title: "machine A work", created_at: T0 });
    ours.fingerprint = computeFingerprint(ours)!;
    writeFileSync(path, dump(ours), "utf-8");
    git(["add", "-A"], root);
    git(["commit", "-q", "-m", "a"], root);
    git(["merge", "--no-edit", "machine-b"], root, true);
    expect(git(["ls-files", "-u", "--", "tickets/governance"], root).trim()).not.toBe("");

    const res = runCli(["reconcile", "--check"], { TICKET_RECONCILE_MODE: "enforce" });
    expect(res.code).toBe(1);
    expect(res.out).toContain("unmerged");
    expect(res.out).toContain("tickets/governance/T-20261206-001.yaml");
    expect(res.out).toContain("keep both identities");
  });

  // ── G1: the reconcile writes under the ADR-0110 content guard ────────────────
  test("a full settle succeeds under the content guard's enforce mode", () => {
    // The provenance prose carries the ABBREVIATED fingerprint, so the 64-hex
    // P:long-hex class never fires on a `history[].reason` (amendment §12.6).
    seedDuplicatePair();
    const res = runCli(["reconcile", "--apply"], { AIWS_TICKET_CONTENT_PATTERNS_MODE: "enforce" });
    expect(res.code).toBe(0);
    expect(res.err.includes("write blocked")).toBe(false);
    expect(res.out).toContain("reallocated T-20261206-002 → T-20261206-003");
    const moved = readFileSync(join(governanceDir, "T-20261206-003.yaml"), "utf-8");
    expect(moved).toContain("action: duplicate-acknowledged");
    expect(moved).toContain("fingerprint sha256:");
    expect(moved).toMatch(/sha256:[0-9a-f]+…[0-9a-f]+/);
  });

  test("a genuinely sensitive token in the reconciled data is still blocked", () => {
    // The guard must not be neutered by the abbreviation: a denylisted/pattern token in
    // a scanned prose field still blocks the write, and nothing is moved.
    const keeper = ticket({ id: "T-20261206-001", created_at: T0 });
    seed(keeper);
    const loser = ticket({
      id: "T-20261206-002",
      created_at: T1,
      title: "Fix the  thing",
      description: `suspicious token ${"a".repeat(64)}`,
    });
    seed(loser);
    const res = runCli(["reconcile", "--apply"], { AIWS_TICKET_CONTENT_PATTERNS_MODE: "enforce" });
    expect(res.code).toBe(1);
    expect(res.err).toContain("write blocked");
    expect(res.err).toContain("P:long-hex");
    expect(existsSync(join(governanceDir, "T-20261206-002.yaml"))).toBe(true);
    expect(existsSync(join(governanceDir, "T-20261206-003.yaml"))).toBe(false);
  });

  test("F4: --backfill refuses a live unreadable store and still runs past an archived one", () => {
    const legacy = seed(ticket({ id: "T-20261206-040", created_at: T0 }), { fingerprint: false });
    writeFileSync(join(governanceDir, "T-20261206-041.yaml"), "id: T-20261206-041\nstatus: nope\n", "utf-8");
    const liveRefusal = runCli(["reconcile", "--apply", "--backfill"]);
    // The live record is still an unapplied blocking finding, so the run exits 1 — the
    // backfill itself is refused and writes nothing.
    expect(liveRefusal.code).toBe(1);
    expect(liveRefusal.err).toContain("backfill refused");
    expect(readFileSync(legacy, "utf-8")).not.toContain("fingerprint:");

    // An archived record's schema age is advisory (amendment 12.3), so it must not
    // withhold a live-store backfill.
    rmSync(join(governanceDir, "T-20261206-041.yaml"));
    mkdirSync(join(governanceDir, "archive"), { recursive: true });
    writeFileSync(join(governanceDir, "archive", "T-20261206-042.yaml"), "id: T-20261206-042\nstatus: nope\n", "utf-8");
    const okRun = runCli(["reconcile", "--apply", "--backfill"]);
    expect(okRun.code).toBe(0);
    expect(okRun.out).toContain("backfilled T-20261206-040");
    expect(readFileSync(legacy, "utf-8")).toContain("fingerprint:");
  });

  test("an empty store is clean in both modes", () => {
    for (const mode of ["report", "enforce"]) {
      const res = runCli(["reconcile", "--check"], { TICKET_RECONCILE_MODE: mode });
      expect(res.code).toBe(0);
      expect(res.out).toContain("No ticket identity findings.");
    }
    expect(existsSync(join(root, "tickets"))).toBe(true);
  });
});
