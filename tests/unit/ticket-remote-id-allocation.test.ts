// @version 1.0.0
// v1.0.0 (2026-12-07, T-20261207-013 — spec
//          docs/designs/2026-12-07-ticket-id-allocation-design.md §Tests): id
//          allocation against the origin/main view. Five fixtures:
//          (a) a local store lagging origin/main cannot mint an id present on origin;
//          (b) an unreadable remote view refuses with a typed reason and writes nothing;
//          (c) two creates around a remote advance get distinct ids, and a snapshot that
//              goes stale mid-create is detected after the write and re-allocated
//              (the lost-race path, driven through the interceptor seam);
//          (d) doctor's cross-checkout arm reports a same-id identity divergence and
//              counts a content-only divergence;
//          (e) a clean case mints exactly the next id.
//          Git fixtures call the fixture-git probes (FM1 at setup, FM2 after init) and
//          every spawn runs under gitCleanEnv().
import { describe, expect, test, beforeEach, afterEach } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dump } from "js-yaml";
import { createTicket } from "../../scripts/helpers/ticket-store.ts";
import { computeFingerprint } from "../../scripts/helpers/ticket-schema.ts";
import { kstDate } from "../../scripts/helpers/kst-time.ts";
import { gitCleanEnv } from "../../scripts/lib/git-env.ts";
import { assertCallerEnvSafeForGitFixtures, assertFixtureGitIdentity } from "../helpers/fixture-git.ts";
import {
  RemoteIdViewUnavailableError,
  diffTicketStoreAgainstRemote,
  resetLocalAllocationWarningForTest,
  resetRemoteViewInterceptorForTest,
  setRemoteViewInterceptorForTest,
  type RemoteTicketStoreView,
} from "../../scripts/helpers/ticket-remote-store.ts";
import {
  resetReservationTransportForTest,
  setReservationTransportForTest,
} from "../../scripts/helpers/ticket-id-reservation.ts";

const prefix = `T-${kstDate().replace(/-/g, "")}`;
const id = (seq: number): string => `${prefix}-${String(seq).padStart(3, "0")}`;

let root: string;
let governanceDir: string;
let bareOrigin: string;

function git(args: string[]): string {
  return execFileSync("git", ["-C", root, ...args], {
    encoding: "utf-8",
    env: gitCleanEnv(),
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

/** A ticket file with the identity fields the divergence arm reads. */
function ticketText(ticketId: string, title: string, status = "backlog"): string {
  const at = `${kstDate()}T00:00:00.000+09:00`;
  return dump({
    schemaVersion: 1,
    id: ticketId,
    kind: "manual",
    title,
    priority: "normal",
    status,
    attempts: 0,
    created_at: at,
    history: [{ at, from: null, to: "backlog" }],
    result: null,
    error: null,
    fingerprint: computeFingerprint({ kind: "manual", title }),
  });
}

/** Repository + bare origin, no origin/main yet (the fixture decides when to push). */
function makeRepoWithOrigin(): void {
  root = mkdtempSync(join(tmpdir(), "ticket-remote-alloc-"));
  assertCallerEnvSafeForGitFixtures(root); // FM1 — before any fixture git call
  git(["init", "-q", "-b", "main"]);
  assertFixtureGitIdentity(root); // FM2 — right after git init
  git(["config", "user.name", "Fixture"]);
  git(["config", "user.email", "fixture@example.invalid"]);
  git(["config", "commit.gpgsign", "false"]);
  governanceDir = join(root, "tickets", "governance");
  mkdirSync(governanceDir, { recursive: true });
  writeFileSync(join(governanceDir, ".gitkeep"), "", "utf-8");
  writeFileSync(join(root, "README.md"), "fixture\n", "utf-8");
  git(["add", "-A"]);
  git(["commit", "-q", "-m", "base"]);
  bareOrigin = mkdtempSync(join(tmpdir(), "ticket-remote-origin-"));
  execFileSync("git", ["init", "-q", "--bare", bareOrigin], { env: gitCleanEnv(), stdio: "ignore" });
  git(["remote", "add", "origin", bareOrigin]);
}

/** Commit a ticket in this tree and push it — the peer/landed-on-main simulation. */
function landAndPush(ticketId: string, title: string): void {
  writeFileSync(join(governanceDir, `${ticketId}.yaml`), ticketText(ticketId, title), "utf-8");
  git(["add", "-A"]);
  git(["commit", "-q", "-m", `land ${ticketId}`]);
  git(["push", "-q", "origin", "main"]);
}

beforeEach(() => {
  resetRemoteViewInterceptorForTest();
  resetLocalAllocationWarningForTest();
  resetReservationTransportForTest();
  delete process.env.TICKET_ID_ALLOCATION_MODE;
  root = "";
  bareOrigin = "";
});

afterEach(() => {
  setRemoteViewInterceptorForTest(null);
  resetReservationTransportForTest();
  delete process.env.TICKET_ID_ALLOCATION_MODE;
  if (bareOrigin !== "") rmSync(bareOrigin, { recursive: true, force: true });
  if (root !== "") rmSync(root, { recursive: true, force: true });
});

describe("id allocation against origin/main (T-20261207-013)", () => {
  // (a) The lagging-checkout shape: origin/main already carries 001-004, this tree
  // sees none of them (the T-20261207-008 incident). The candidate must clear the
  // remote maximum, and the typed notice must name each blocked id and its path.
  test("(a) a local store lagging origin/main cannot mint an id present on origin", () => {
    makeRepoWithOrigin();
    landAndPush(id(1), "remote one");
    landAndPush(id(2), "remote two");
    landAndPush(id(3), "remote three");
    landAndPush(id(4), "remote four");
    // Drop them from the working tree: this checkout is behind, origin/main is not.
    for (const seq of [1, 2, 3, 4]) rmSync(join(governanceDir, `${id(seq)}.yaml`));
    expect(readdirSync(governanceDir).filter((f) => f.endsWith(".yaml"))).toHaveLength(0);

    const notices: string[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => {
      notices.push(args.map(String).join(" "));
    };
    try {
      const created = createTicket(governanceDir, { kind: "manual", title: "lagging create", priority: "normal" });
      expect(created.id).toBe(id(5));
    } finally {
      console.error = original;
    }
    expect(existsSync(join(governanceDir, `${id(5)}.yaml`))).toBe(true);
    for (const seq of [1, 2, 3, 4]) expect(existsSync(join(governanceDir, `${id(seq)}.yaml`))).toBe(false);
    // The typed line names the id AND the exact origin/main path it was blocked by.
    expect(notices.some((n) => n.includes(`REMOTE_ID_TAKEN: ${id(4)} already exists on origin/main:tickets/governance/${id(4)}.yaml`))).toBe(true);
  });

  // (b) Fail-closed: an `origin` remote exists but origin/main does not. That IS the
  // lagging/offline shape, so the store refuses instead of guessing — zero writes.
  test("(b) an unreadable remote view refuses with a typed reason and writes nothing", () => {
    makeRepoWithOrigin();
    let error: unknown;
    try {
      createTicket(governanceDir, { kind: "manual", title: "must refuse", priority: "normal" });
    } catch (err) {
      error = err;
    }
    expect(error).toBeInstanceOf(RemoteIdViewUnavailableError);
    const message = (error as Error).message;
    expect(message).toContain("REMOTE_ID_VIEW_UNAVAILABLE");
    expect(message).toContain("origin/main");
    expect(message).toContain("git fetch origin main");
    expect(readdirSync(governanceDir).filter((f) => f.endsWith(".yaml"))).toHaveLength(0);
  });

  // (c-1) Two creates around a peer's landing: the second one sees the advanced ref
  // and mints a distinct id; the peer's file is never overwritten.
  test("(c) two creates around a simulated remote advance get distinct ids", () => {
    makeRepoWithOrigin();
    landAndPush(id(1), "remote one");
    const first = createTicket(governanceDir, { kind: "manual", title: "first create", priority: "normal" });
    expect(first.id).toBe(id(2));
    // The peer lands THEIR 002 in the same tick: move our uncommitted file aside,
    // commit + push theirs, then drop it locally so this store lags again.
    renameSync(join(governanceDir, `${id(2)}.yaml`), join(governanceDir, `${id(2)}.yaml.mine`));
    landAndPush(id(2), "peer ticket two");
    rmSync(join(governanceDir, `${id(2)}.yaml`));

    const second = createTicket(governanceDir, { kind: "manual", title: "second create", priority: "normal" });
    expect(second.id).toBe(id(3));
    expect(second.id).not.toBe(first.id);
    expect(readFileSync(join(governanceDir, `${id(3)}.yaml`), "utf-8")).toContain("second create");
  });

  // (c-2) The lost race itself: the snapshot says 002 is free, a peer claims it while
  // we write. The post-write verification must notice, remove OUR file and
  // re-allocate deterministically instead of overwriting the peer's claim.
  test("(c) a snapshot that goes stale mid-create is detected after the write and re-allocated", () => {
    root = mkdtempSync(join(tmpdir(), "ticket-remote-race-"));
    governanceDir = join(root, "tickets", "governance");
    mkdirSync(governanceDir, { recursive: true });
    writeFileSync(join(governanceDir, `${id(1)}.yaml`), ticketText(id(1), "local one"), "utf-8");
    const view = (commit: string, ids: number[]): RemoteTicketStoreView => ({
      status: "available",
      ref: "origin/main",
      commit,
      repoRoot: root,
      tickets: new Map(
        ids.map((seq) => [
          id(seq),
          { id: id(seq), path: `tickets/governance/${id(seq)}.yaml`, blob: `blob-${seq}` },
        ]),
      ),
    });
    const before = view("commit-before", [1]);
    const after = view("commit-after", [1, 2]);
    let viewReads = 0;
    let refReads = 0;
    setRemoteViewInterceptorForTest((_storeRoot, kind) => {
      if (kind === "ref") {
        refReads += 1;
        // The first probe sees the snapshot's commit; the post-write probe sees the
        // peer's landing (the ref advanced while we wrote).
        return refReads === 1 ? before : after;
      }
      viewReads += 1;
      return viewReads === 1 ? before : after;
    });
    // T-20261207-014: the interceptor fakes an origin the fixture does not have as a
    // repository, so the reservation transport is faked too. The reservation's own
    // rejection path is covered by the real-transport suite
    // (tests/unit/ticket-id-reservation.test.ts); this case pins the post-write race.
    setReservationTransportForTest((req) => ({
      status: "acquired",
      id: req.id,
      ref: req.ref,
      commit: `reservation-${req.id}`,
    }));

    createTicket(governanceDir, { kind: "manual", title: "race loser", priority: "normal" });
    // 002 was claimed by the peer mid-write: our file was removed, and the create
    // converged on 003 — deterministic re-allocation, no overwrite.
    expect(existsSync(join(governanceDir, `${id(2)}.yaml`))).toBe(false);
    expect(existsSync(join(governanceDir, `${id(3)}.yaml`))).toBe(true);
    expect(readFileSync(join(governanceDir, `${id(3)}.yaml`), "utf-8")).toContain("race loser");
  });

  // (d) Doctor arm: same id on both sides with a DIFFERENT identity is the reissued-id
  // class and is listed with both paths; a content-only edit of the same identity is
  // counted, not listed (every landing edits its own ticket).
  test("(d) doctor reports a cross-checkout identity divergence", () => {
    makeRepoWithOrigin();
    landAndPush(id(1), "original title");
    // Same id, different ticket: the local file carries another title (and therefore
    // another fingerprint) at the same path.
    writeFileSync(join(governanceDir, `${id(1)}.yaml`), ticketText(id(1), "a different ticket entirely"), "utf-8");

    const report = diffTicketStoreAgainstRemote(root);
    expect(report.status).toBe("available");
    expect(report.identity.map((d) => d.id)).toEqual([id(1)]);
    // Separator-agnostic: doctor reports the platform path, git reports forward slashes.
    expect(report.identity[0].localPath.endsWith(join("tickets", "governance", `${id(1)}.yaml`))).toBe(true);
    expect(report.identity[0].remotePath).toBe(`tickets/governance/${id(1)}.yaml`);
    expect(report.contentCount).toBe(0);
  });

  test("(d) a content-only divergence of the same identity is counted, not listed", () => {
    makeRepoWithOrigin();
    landAndPush(id(1), "original title");
    // Same identity (title + fingerprint kept), different bytes: an in-flight edit.
    writeFileSync(join(governanceDir, `${id(1)}.yaml`), ticketText(id(1), "original title", "review"), "utf-8");

    const report = diffTicketStoreAgainstRemote(root);
    expect(report.identity).toHaveLength(0);
    expect(report.contentCount).toBe(1);
  });

  // (e) Clean case: local and remote agree, so the next id is exactly max + 1.
  test("(e) a clean case mints exactly the next id", () => {
    makeRepoWithOrigin();
    landAndPush(id(1), "one");
    landAndPush(id(2), "two");
    const created = createTicket(governanceDir, { kind: "manual", title: "next in sequence", priority: "normal" });
    expect(created.id).toBe(id(3));
  });

  // The explicit offline escape: still works, still audible.
  test("TICKET_ID_ALLOCATION_MODE=local keeps local-only allocation with a loud warning", () => {
    makeRepoWithOrigin(); // no origin/main ref — strict mode would refuse
    process.env.TICKET_ID_ALLOCATION_MODE = "local";
    const warnings: string[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => {
      warnings.push(args.map(String).join(" "));
    };
    try {
      const created = createTicket(governanceDir, { kind: "manual", title: "offline create", priority: "normal" });
      expect(created.id).toBe(id(1));
    } finally {
      console.error = original;
    }
    expect(warnings.some((w) => w.includes("TICKET_ID_ALLOCATION_MODE=local"))).toBe(true);
  });

  test("a typo'd TICKET_ID_ALLOCATION_MODE is refused, never silently resolved", () => {
    root = mkdtempSync(join(tmpdir(), "ticket-remote-mode-"));
    governanceDir = join(root, "tickets", "governance");
    mkdirSync(governanceDir, { recursive: true });
    process.env.TICKET_ID_ALLOCATION_MODE = "offline";
    expect(() =>
      createTicket(governanceDir, { kind: "manual", title: "typo mode", priority: "normal" }),
    ).toThrow(/invalid TICKET_ID_ALLOCATION_MODE/);
  });
});
