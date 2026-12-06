// @version 1.1.0
// v1.1.0 (2026-12-06): fixture-git adoption (FM1+FM2, spec
//          docs/designs/2026-11-09-repo-integrity-mode1-detector-design.md §3.5) —
//          every spawn already used gitCleanEnv(); the probes now convert a
//          redirecting caller environment into a loud setup failure before any write,
//          and the suite is registered in FIXTURE_GIT_ADOPTED_SUITES.
// tests/unit/ticket-reconcile-fixture-repo.test.ts — spec
// docs/designs/2026-12-06-ticket-identity-reconcile-design.md §7.2: the two-machine
// simulation that is the reason this feature exists. Two clones of one repo each mint
// ids from their own filesystem scan; the merge either conflicts on one path (one
// identity silently dropped by the hand resolution) or lands two paths for one
// identity (silent duplication). The fixtures below are real git repositories with
// real merges — nothing is simulated with a hand-built directory that could not occur.
import { describe, expect, test, beforeEach, afterEach } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dump } from "js-yaml";
import { computeFingerprint, type Status, type Ticket } from "../../scripts/helpers/ticket-schema.ts";
import { gitCleanEnv } from "../../scripts/lib/git-env.ts";
import {
  assertCallerEnvSafeForGitFixtures,
  assertFixtureGitIdentity,
} from "../helpers/fixture-git.ts";

const CLI = join(import.meta.dir, "..", "..", "scripts", "ticket.ts");

let repo: string;

function git(args: string[], opts: { allowFail?: boolean } = {}): string {
  try {
    return execFileSync("git", ["-C", repo, ...args], {
      encoding: "utf-8",
      env: gitCleanEnv(),
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (err) {
    if (opts.allowFail === true) return String((err as { stdout?: string }).stdout ?? "");
    throw err;
  }
}

function makeRepo(): void {
  repo = mkdtempSync(join(tmpdir(), "ticket-reconcile-repo-"));
  assertCallerEnvSafeForGitFixtures(repo); // FM1 — before any fixture git call
  git(["init", "-q", "-b", "main"]);
  assertFixtureGitIdentity(repo); // FM2 — right after git init
  git(["config", "user.name", "Fixture"]);
  git(["config", "user.email", "fixture@example.invalid"]);
  git(["config", "commit.gpgsign", "false"]);
  mkdirSync(join(repo, "tickets", "governance"), { recursive: true });
  // Git does not track empty directories: without a seed file the base commit would
  // lose tickets/governance on every branch checkout.
  writeFileSync(join(repo, "tickets", "governance", ".gitkeep"), "", "utf-8");
  writeFileSync(join(repo, "README.md"), "fixture\n", "utf-8");
  git(["add", "-A"]);
  git(["commit", "-q", "-m", "base"]);
}

function runCli(args: string[], env: Record<string, string> = {}) {
  const proc = Bun.spawnSync(["bun", CLI, ...args], {
    env: { ...process.env, TICKET_WORKSPACE_ROOT: repo, ...env },
    stdout: "pipe",
    stderr: "pipe",
  });
  return { code: proc.exitCode, out: proc.stdout.toString(), err: proc.stderr.toString() };
}

/** A ticket as a machine's own store would hold it: an id from THIS clone's scan, the
 * identity fields, and an explicit creation instant. */
function ticket(id: string, title: string, createdAt: string, status: Status = "backlog"): Ticket {
  const t: Ticket = {
    schemaVersion: 1,
    id,
    kind: "manual",
    title,
    priority: "normal",
    status,
    attempts: 0,
    created_at: createdAt,
    history: [{ at: createdAt, from: null, to: status }],
    result: null,
    error: null,
  };
  t.fingerprint = computeFingerprint(t)!;
  return t;
}

function writeTicket(t: Ticket): void {
  writeFileSync(join(repo, "tickets", "governance", `${t.id}.yaml`), dump(t), "utf-8");
}

function commitAll(message: string): void {
  git(["add", "-A"]);
  git(["commit", "-q", "-m", message]);
}

beforeEach(() => {
  makeRepo();
});

afterEach(() => {
  rmSync(repo, { recursive: true, force: true });
});

describe("two-machine simulation — clean merge, one identity under two paths", () => {
  test("the collision is caught by --check rather than silently resolved by git", () => {
    // Machine A files title X as its own first id of the day.
    writeTicket(ticket("T-20261206-001", "Fix the thing", "2026-12-06T09:00:00+09:00"));
    commitAll("machine A: file X");

    // Machine B branched from the base BEFORE A's ticket existed, so its scan saw an
    // empty store and it minted 002 for the same logical work (plus unrelated work).
    git(["checkout", "-q", "-b", "machine-b", "HEAD~1"]);
    writeTicket(ticket("T-20261206-005", "Unrelated work on machine B", "2026-12-06T08:30:00+09:00"));
    writeTicket(ticket("T-20261206-002", "fix  THE thing", "2026-12-06T10:00:00+09:00"));
    commitAll("machine B: file X again under a different id");

    // The merge is CLEAN — different paths, nothing for git to complain about.
    git(["checkout", "-q", "main"]);
    git(["merge", "--no-edit", "machine-b"]);
    expect(git(["ls-files", "-u", "--", "tickets/governance"]).trim()).toBe("");
    expect(existsSync(join(repo, "tickets/governance/T-20261206-001.yaml"))).toBe(true);
    expect(existsSync(join(repo, "tickets/governance/T-20261206-002.yaml"))).toBe(true);

    // The gate catches it: one identity, two ids.
    const check = runCli(["reconcile", "--check"], { TICKET_RECONCILE_MODE: "enforce" });
    expect(check.code).toBe(1);
    expect(check.out).toContain("duplicate");
    expect(check.out).toContain("T-20261206-001");
    expect(check.out).toContain("T-20261206-002");

    // Apply: the earlier created_at record keeps its id; the later one is renumbered.
    const apply = runCli(["reconcile", "--apply"]);
    expect(apply.code).toBe(0);
    expect(apply.out).toContain("reallocated T-20261206-002 → T-20261206-006");
    expect(existsSync(join(repo, "tickets/governance/T-20261206-002.yaml"))).toBe(false);
    expect(existsSync(join(repo, "tickets/governance/T-20261206-006.yaml"))).toBe(true);

    // Both records survive with one identity and a marker explaining the renumbering.
    const kept = readFileSync(join(repo, "tickets/governance/T-20261206-001.yaml"), "utf-8");
    const moved = readFileSync(join(repo, "tickets/governance/T-20261206-006.yaml"), "utf-8");
    expect(moved).toContain("action: id-reallocated");
    expect(moved).toContain("from: T-20261206-002");
    expect(moved).toContain("to: T-20261206-006");
    const keptFingerprint = /fingerprint: (sha256:[0-9a-f]{64})/.exec(kept)![1];
    const movedFingerprint = /fingerprint: (sha256:[0-9a-f]{64})/.exec(moved)![1];
    expect(movedFingerprint).toBe(keptFingerprint);

    // Amendment §12.1: the settled pair is NEVER silent again — it is reported as
    // acknowledged (advisory, so enforce still passes) instead of vanishing.
    const after = runCli(["reconcile", "--check"], { TICKET_RECONCILE_MODE: "enforce" });
    expect(after.code).toBe(0);
    expect(after.out).toContain("acknowledged as distinct tickets");
    expect(after.out).toContain("T-20261206-001");
    expect(after.out).toContain("T-20261206-006");

    // Idempotent: no further renumbering.
    const second = runCli(["reconcile", "--apply"]);
    expect(second.code).toBe(0);
    expect(second.out).toContain("0 reallocation(s)");
    expect(existsSync(join(repo, "tickets/governance/T-20261206-002.yaml"))).toBe(false);
  });
});

describe("two-machine simulation — conflicted merge, one path two identities", () => {
  test("--check blocks on the unmerged path; resolving keeps both identities", () => {
    writeTicket(ticket("T-20261206-001", "Machine A work", "2026-12-06T09:00:00+09:00"));
    commitAll("machine A: its 001");

    git(["checkout", "-q", "-b", "machine-b", "HEAD~1"]);
    writeTicket(ticket("T-20261206-001", "Machine B different work", "2026-12-06T11:00:00+09:00"));
    commitAll("machine B: its own 001");

    git(["checkout", "-q", "main"]);
    git(["merge", "--no-edit", "machine-b"], { allowFail: true });

    const unmerged = git(["ls-files", "-u", "--", "tickets/governance"]);
    expect(unmerged.trim()).not.toBe("");

    const check = runCli(["reconcile", "--check"], { TICKET_RECONCILE_MODE: "enforce" });
    expect(check.code).toBe(1);
    expect(check.out).toContain("unmerged");
    expect(check.out).toContain("tickets/governance/T-20261206-001.yaml");

    // Resolve by materializing BOTH sides: A's version stays at 001, B's is restored
    // at a free id through the sanctioned locked restore path.
    const theirs = execFileSync("git", ["-C", repo, "show", ":3:tickets/governance/T-20261206-001.yaml"], {
      encoding: "utf-8",
      env: gitCleanEnv(),
    });
    const staged = join(repo, "T-20261206-009.yaml");
    writeFileSync(staged, theirs.replace(/^id: .*/m, "id: T-20261206-009"), "utf-8");
    const restored = runCli(["restore-file", staged, join(repo, "tickets", "governance")]);
    expect(restored.code).toBe(0);
    // The conflicted path itself keeps machine A's side and is marked resolved.
    git(["checkout", "--ours", "--", "tickets/governance/T-20261206-001.yaml"]);
    git(["add", "--", "tickets/governance/T-20261206-001.yaml"]);
    expect(git(["ls-files", "-u", "--", "tickets/governance"]).trim()).toBe("");

    const settled = runCli(["reconcile", "--check"], { TICKET_RECONCILE_MODE: "enforce" });
    expect(settled.code).toBe(0);
    expect(settled.out).toContain("No ticket identity findings.");
    expect(existsSync(join(repo, "tickets/governance/T-20261206-001.yaml"))).toBe(true);
    expect(existsSync(join(repo, "tickets/governance/T-20261206-009.yaml"))).toBe(true);

    const apply = runCli(["reconcile", "--apply"]);
    expect(apply.code).toBe(0);
    expect(apply.out).toContain("0 reallocation(s)");
  });
});

describe("id collision without git — live and archive, divergent identity", () => {
  test("--apply reallocates the later record inside the archive and never overwrites the live one", () => {
    const live = ticket("T-20261206-001", "Live work", "2026-12-06T09:00:00+09:00", "done");
    writeTicket(live);
    const archiveDir = join(repo, "tickets", "governance", "archive");
    mkdirSync(archiveDir, { recursive: true });
    const archived = ticket("T-20261206-001", "Archived other work", "2026-12-06T10:00:00+09:00", "done");
    writeFileSync(join(archiveDir, "T-20261206-001.yaml"), dump(archived), "utf-8");
    commitAll("live and archive share one id");

    const liveBefore = readFileSync(join(repo, "tickets/governance/T-20261206-001.yaml"), "utf-8");
    const check = runCli(["reconcile", "--check"], { TICKET_RECONCILE_MODE: "enforce" });
    expect(check.code).toBe(1);
    expect(check.out).toContain("id-collision");

    const apply = runCli(["reconcile", "--apply"]);
    expect(apply.code).toBe(0);
    // The live record is untouched; the archived copy moves INSIDE the archive.
    expect(readFileSync(join(repo, "tickets/governance/T-20261206-001.yaml"), "utf-8")).toBe(liveBefore);
    expect(existsSync(join(archiveDir, "T-20261206-001.yaml"))).toBe(false);
    const reallocated = readFileSync(join(archiveDir, "T-20261206-002.yaml"), "utf-8");
    expect(reallocated).toContain("title: Archived other work");
    expect(reallocated).toContain("action: id-reallocated");
  });
});

describe("unparseable — leftover conflict markers", () => {
  test("--check blocks naming the path and the parser error; --apply writes nothing", () => {
    writeTicket(ticket("T-20261206-001", "Clean ticket", "2026-12-06T09:00:00+09:00"));
    const broken = join(repo, "tickets", "governance", "T-20261206-099.yaml");
    writeFileSync(broken, "<<<<<<< HEAD\nid: T-20261206-099\n=======\nid: T-20261206-098\n>>>>>>> machine-b\n", "utf-8");
    const before = readFileSync(broken, "utf-8");

    const check = runCli(["reconcile", "--check"], { TICKET_RECONCILE_MODE: "enforce" });
    expect(check.code).toBe(1);
    expect(check.out).toContain("unparseable");
    expect(check.out).toContain("T-20261206-099.yaml");

    const apply = runCli(["reconcile", "--apply"]);
    expect(apply.code).toBe(1);
    expect(apply.err).toContain("could not be applied");
    expect(readFileSync(broken, "utf-8")).toBe(before);
    expect(existsSync(join(repo, "tickets/governance/T-20261206-099.yaml"))).toBe(true);
  });
});
