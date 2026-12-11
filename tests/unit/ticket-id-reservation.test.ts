// @version 1.0.0
// v1.0.0 (2026-12-07, T-20261207-014 — spec
//          docs/designs/2026-12-07-ticket-id-reservation-design.md §Tests): push-based id
//          reservation against a LOCAL BARE repository (no network). Five fixtures:
//          (a) two clean clones of one origin allocating around the same candidate get
//              distinct ids — the loser's push is rejected and it re-allocates;
//          (b) a reservation ref that already exists for the candidate forces the next seq;
//          (c) a readable origin/main with an unwritable remote REFUSES with a typed reason
//              and writes nothing; TICKET_ID_ALLOCATION_MODE=local allocates instead, loudly;
//          (d) prune removes only refs whose id is already on origin/main;
//          (e) a clean create mints exactly the next id and writes one ticket.
//          Also pinned: the reservation message carries the fingerprint and no title, the
//          release path clears the claim when the write is refused, and the pre-push hook
//          exempts reservation-only pushes (no repository content exists to gate).
//          Git fixtures call the fixture-git probes (FM1 at setup, FM2 after init) and
//          every spawn runs under gitCleanEnv().
import { describe, expect, test, beforeEach, afterEach } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { dump } from "js-yaml";
import { createTicket } from "../../scripts/helpers/ticket-store.ts";
import { computeFingerprint } from "../../scripts/helpers/ticket-schema.ts";
import { kstDate } from "../../scripts/helpers/kst-time.ts";
import { gitCleanEnv } from "../../scripts/lib/git-env.ts";
import { assertCallerEnvSafeForGitFixtures, assertFixtureGitIdentity } from "../helpers/fixture-git.ts";
import { resolveRemoteTicketStoreView } from "../../scripts/helpers/ticket-remote-store.ts";
import { isReservationRefOnlyPush } from "../../scripts/hooks/pre-push.ts";
import {
  RESERVATION_REF_PREFIX,
  ReservationUnavailableError,
  applyReservationPrune,
  listReservations,
  planReservationPrune,
  readReservationMessage,
  reservationRef,
  reserveTicketId,
  resetReservationTransportForTest,
} from "../../scripts/helpers/ticket-id-reservation.ts";

const prefix = `T-${kstDate().replace(/-/g, "")}`;
const id = (seq: number): string => `${prefix}-${String(seq).padStart(3, "0")}`;

let repo: string;
let bareOrigin: string;
const scratch: string[] = [];

function gitIn(cwd: string, args: string[]): string {
  return execFileSync("git", ["-C", cwd, ...args], {
    encoding: "utf-8",
    env: gitCleanEnv(),
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function governanceOf(root: string): string {
  return join(root, "tickets", "governance");
}

function initRepo(dir: string): void {
  mkdirSync(dir, { recursive: true });
  assertCallerEnvSafeForGitFixtures(dir); // FM1 — before any fixture git call
  gitIn(dir, ["init", "-q", "-b", "main"]);
  assertFixtureGitIdentity(dir); // FM2 — right after git init
  gitIn(dir, ["config", "user.name", "Fixture"]);
  gitIn(dir, ["config", "user.email", "fixture@example.invalid"]);
  gitIn(dir, ["config", "commit.gpgsign", "false"]);
  mkdirSync(governanceOf(dir), { recursive: true });
  writeFileSync(join(governanceOf(dir), ".gitkeep"), "", "utf-8");
  writeFileSync(join(dir, "README.md"), "fixture\n", "utf-8");
  gitIn(dir, ["add", "-A"]);
  gitIn(dir, ["commit", "-q", "-m", "base"]);
}

/** Repository + bare origin, with origin/main pushed. */
function makeRepoWithOrigin(): void {
  repo = mkdtempSync(join(tmpdir(), "ticket-res-"));
  scratch.push(repo);
  initRepo(repo);
  bareOrigin = mkdtempSync(join(tmpdir(), "ticket-res-origin-"));
  scratch.push(bareOrigin);
  execFileSync("git", ["init", "-q", "--bare", bareOrigin], { env: gitCleanEnv(), stdio: "ignore" });
  gitIn(repo, ["remote", "add", "origin", bareOrigin]);
  gitIn(repo, ["push", "-q", "origin", "main"]);
}

/** A second worktree-free checkout of the same origin — its own pair lock, its own scan. */
function cloneOfOrigin(): string {
  const dir = mkdtempSync(join(tmpdir(), "ticket-res-clone-"));
  scratch.push(dir);
  execFileSync("git", ["clone", "-q", bareOrigin, dir], { env: gitCleanEnv(), stdio: "ignore" });
  gitIn(dir, ["config", "user.name", "Fixture"]);
  gitIn(dir, ["config", "user.email", "fixture@example.invalid"]);
  gitIn(dir, ["config", "commit.gpgsign", "false"]);
  return dir;
}

/** A ticket file with the identity fields a reservation/doctor comparison reads. */
function ticketText(ticketId: string, title: string): string {
  const at = `${kstDate()}T00:00:00.000+09:00`;
  return dump({
    schemaVersion: 1,
    id: ticketId,
    kind: "manual",
    title,
    priority: "normal",
    status: "backlog",
    attempts: 0,
    created_at: at,
    history: [{ at, from: null, to: "backlog" }],
    result: null,
    error: null,
    fingerprint: computeFingerprint({ kind: "manual", title }),
  });
}

function landOnMain(ticketId: string, title: string): void {
  writeFileSync(join(governanceOf(repo), `${ticketId}.yaml`), ticketText(ticketId, title), "utf-8");
  gitIn(repo, ["add", "-A"]);
  gitIn(repo, ["commit", "-q", "-m", `land ${ticketId}`]);
  gitIn(repo, ["push", "-q", "origin", "main"]);
}

function captureStderr<T>(fn: () => T): { value: T; lines: string[] } {
  const lines: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => {
    lines.push(args.map(String).join(" "));
  };
  try {
    return { value: fn(), lines };
  } finally {
    console.error = original;
  }
}

beforeEach(() => {
  resetReservationTransportForTest();
  delete process.env.TICKET_ID_ALLOCATION_MODE;
  repo = "";
  bareOrigin = "";
  scratch.length = 0;
});

afterEach(() => {
  resetReservationTransportForTest();
  delete process.env.TICKET_ID_ALLOCATION_MODE;
  while (scratch.length > 0) {
    const dir = scratch.pop()!;
    if (dir !== "") rmSync(dir, { recursive: true, force: true });
  }
});

describe("push-based ticket id reservation (T-20261207-014)", () => {
  // (a) The residual T-20261207-013 could not close: two checkouts, both OPEN, neither
  // ticket visible to the other. Both scans see an empty store, so both start at 001 —
  // only the reservation push decides. The loser's push is rejected and it re-allocates.
  test("(a) two concurrent creates around the same candidate get distinct ids", async () => {
    makeRepoWithOrigin();
    const cloneA = cloneOfOrigin();
    const cloneB = cloneOfOrigin();
    const script = resolve(import.meta.dir, "../../scripts/ticket.ts");

    const spawn = (cwd: string, title: string) =>
      Bun.spawn(["bun", script, "create", "--manual", title], {
        cwd,
        env: { ...gitCleanEnv(), TICKET_WORKSPACE_ROOT: cwd },
        stdout: "pipe",
        stderr: "pipe",
      });
    const a = spawn(cloneA, "concurrent create A");
    const b = spawn(cloneB, "concurrent create B");
    const [outA, errA, outB, errB] = await Promise.all([
      new Response(a.stdout).text(),
      new Response(a.stderr).text(),
      new Response(b.stdout).text(),
      new Response(b.stderr).text(),
    ]);
    expect(await a.exited).toBe(0);
    expect(await b.exited).toBe(0);

    const idOf = (out: string): string => {
      const m = /Created manual ticket (T-\d{8}-\d{3,4})/.exec(out);
      if (m === null) throw new Error(`no create line in: ${out}`);
      return m[1];
    };
    const ids = [idOf(outA), idOf(outB)].sort();
    expect(ids).toEqual([id(1), id(2)]);
    // The loser learned about the claim from the REJECTED push, not from a scan.
    expect(`${errA}${errB}`).toContain("is already reserved");
    // Both claims are published; each clone wrote exactly its own ticket.
    expect(listReservations(repo).refs.map((r) => r.id)).toEqual([id(1), id(2)]);
    expect(readdirSync(governanceOf(cloneA)).filter((f) => f.endsWith(".yaml"))).toHaveLength(1);
    expect(readdirSync(governanceOf(cloneB)).filter((f) => f.endsWith(".yaml"))).toHaveLength(1);
  }, 60_000);

  // (b) A peer that reserved the candidate while our view was fresh: the rejection is
  // real, the winner's ref is untouched, and the create advances exactly one sequence.
  test("(b) an existing reservation ref forces the next sequence", () => {
    makeRepoWithOrigin();
    const peer = reserveTicketId({
      repoRoot: repo,
      id: id(1),
      fingerprint: computeFingerprint({ kind: "manual", title: "peer ticket" }),
    });
    expect(peer.status).toBe("acquired");

    const { value: created, lines } = captureStderr(() =>
      createTicket(governanceOf(repo), { kind: "manual", title: "after peer claim", priority: "normal" }),
    );
    expect(created.id).toBe(id(2));
    expect(lines.some((l) => l.includes(reservationRef(id(1))) && l.includes("already reserved"))).toBe(true);
    // The peer's claim was not overwritten, and ours is published.
    const refs = listReservations(repo).refs;
    expect(refs.find((r) => r.id === id(1))?.commit).toBe(peer.commit!);
    expect(refs.find((r) => r.id === id(2))?.commit).toBeTruthy();
  });

  // (c) origin/main is readable locally, but the remote cannot be written. A
  // minted-but-unreserved id is the defect being removed, so the create refuses outright;
  // the explicit local mode is the only way through, and it is loud.
  test("(c) an unreachable remote refuses with a typed reason and writes nothing", () => {
    makeRepoWithOrigin();
    gitIn(repo, ["remote", "set-url", "origin", join(tmpdir(), "no-such-remote-ticket-res.git")]);

    let error: unknown;
    try {
      createTicket(governanceOf(repo), { kind: "manual", title: "must refuse", priority: "normal" });
    } catch (err) {
      error = err;
    }
    expect(error).toBeInstanceOf(ReservationUnavailableError);
    const message = (error as Error).message;
    expect(message).toContain("RESERVATION_UNAVAILABLE");
    expect(message).toContain(RESERVATION_REF_PREFIX + id(1));
    expect(message).toContain("TICKET_ID_ALLOCATION_MODE=local");
    expect(readdirSync(governanceOf(repo)).filter((f) => f.endsWith(".yaml"))).toHaveLength(0);

    // The documented escape: explicit, and audible in the transcript.
    process.env.TICKET_ID_ALLOCATION_MODE = "local";
    const { value: created, lines } = captureStderr(() =>
      createTicket(governanceOf(repo), { kind: "manual", title: "offline create", priority: "normal" }),
    );
    expect(created.id).toBe(id(1));
    expect(lines.some((l) => l.includes("TICKET_ID_ALLOCATION_MODE=local"))).toBe(true);
  });

  // (d) Prune is explicit and narrow: only ids already on origin/main, never a live claim.
  test("(d) prune removes only refs whose ids are on origin/main", () => {
    makeRepoWithOrigin();
    expect(reserveTicketId({ repoRoot: repo, id: id(1), fingerprint: null }).status).toBe("acquired");
    expect(reserveTicketId({ repoRoot: repo, id: id(2), fingerprint: null }).status).toBe("acquired");
    landOnMain(id(1), "landed one");

    const view = resolveRemoteTicketStoreView(governanceOf(repo));
    expect(view.status).toBe("available");
    const plan = planReservationPrune(repo, view);
    expect(plan.status).toBe("available");
    expect(plan.remove.map((r) => r.id)).toEqual([id(1)]);
    expect(plan.keep.map((r) => r.id)).toEqual([id(2)]);
    // Planning is pure: nothing is deleted until the apply call.
    expect(listReservations(repo).refs).toHaveLength(2);

    const applied = applyReservationPrune(repo, plan.remove);
    expect(applied.removed).toEqual([reservationRef(id(1))]);
    expect(applied.failed).toEqual([]);
    expect(listReservations(repo).refs.map((r) => r.id)).toEqual([id(2)]);
  });

  // (e) Clean case: exactly the next id, exactly one ticket, exactly one claim — and the
  // claim records the fingerprint, never the title.
  test("(e) a clean create mints exactly the next id and one claim", () => {
    makeRepoWithOrigin();
    landOnMain(id(1), "landed one");
    const title = "the next ticket in sequence";
    const created = createTicket(governanceOf(repo), { kind: "manual", title, priority: "normal" });
    expect(created.id).toBe(id(2));
    expect(
      readdirSync(governanceOf(repo))
        .filter((f) => f.endsWith(".yaml"))
        .sort(),
    ).toEqual([`${id(1)}.yaml`, `${id(2)}.yaml`]);

    const refs = listReservations(repo).refs;
    expect(refs.map((r) => r.id)).toEqual([id(2)]);
    const message = readReservationMessage(repo, refs[0].commit);
    expect(message).not.toBeNull();
    expect(message!).toContain(`fp: ${computeFingerprint({ kind: "manual", title })}`);
    // The public remote learns a hash, not the ticket title.
    expect(message!).not.toContain(title);
  });

  // A refused write must not leave the claim behind (an abandoned claim blocks the id for
  // every checkout until pruned). The validation failure is raised AFTER the reservation.
  test("a refused write releases the claim", () => {
    makeRepoWithOrigin();
    expect(() =>
      createTicket(governanceOf(repo), {
        kind: "manual",
        title: "too much description",
        priority: "normal",
        description: "x".repeat(4000),
      }),
    ).toThrow();
    expect(listReservations(repo).refs).toEqual([]);
  });

  test("an invalid receipt releases the reservation and writes no ticket", () => {
    makeRepoWithOrigin();
    expect(() => createTicket(governanceOf(repo), {
      kind: "manual", title: "invalid receipt fixture", priority: "normal",
    }, { contentReceipts: { acknowledgements: ["invalid"] } })).toThrow("invalid content receipt format");
    expect(listReservations(repo).refs).toEqual([]);
    expect(readdirSync(governanceOf(repo)).filter((name) => name.endsWith(".yaml"))).toEqual([]);
    const retried = createTicket(governanceOf(repo), { kind: "manual", title: "valid retry", priority: "normal" });
    expect(retried.id).toBe(id(1));
    expect(listReservations(repo).refs.map((ref) => ref.id)).toEqual([id(1)]);
  });

  // The pre-push contract: reservation refs carry a root commit with the empty tree, so a
  // push that touches ONLY that namespace has no repository content to gate.
  test("the pre-push hook exempts reservation-only pushes, never mixed ones", () => {
    const ref = (remoteRef: string) => ({ localRef: "HEAD", localOid: "a".repeat(40), remoteRef, remoteOid: "0".repeat(40) });
    expect(isReservationRefOnlyPush([ref(reservationRef(id(1)))])).toBe(true);
    expect(isReservationRefOnlyPush([ref(reservationRef(id(1))), ref(reservationRef(id(2)))])).toBe(true);
    expect(isReservationRefOnlyPush([ref(reservationRef(id(1))), ref("refs/heads/pr/x")])).toBe(false);
    expect(isReservationRefOnlyPush([ref("refs/heads/pr/x")])).toBe(false);
    expect(isReservationRefOnlyPush([])).toBe(false);
  });
});
