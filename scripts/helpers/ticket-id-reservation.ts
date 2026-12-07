#!/usr/bin/env bun
// @version 1.0.0
// v1.0.0 (2026-12-07, T-20261207-014 — spec
//          docs/designs/2026-12-07-ticket-id-reservation-design.md): push-based id
//          reservation. T-20261207-013 made allocation read `origin/main`, which closed
//          the lagging-checkout class but left its accepted residual open: two PRs that
//          are both OPEN see neither ticket, so both mint `max + 1` and the collision
//          surfaces at merge. Four renumbers on 2026-12-07 trace to that window. This
//          module claims an id on the REMOTE before it is written:
//          `git push origin <commit>:refs/ticket-reservations/<ID>`. Creating a ref
//          that does not exist succeeds; a second push of different content to it is
//          rejected non-fast-forward — that rejection IS the atomic compare-and-swap.
//          No lock service, no force push, no fetch.
//
//          The pushed commit is a ROOT commit with the EMPTY tree: the push transfers
//          one tiny commit object and no repository content, and a root commit can
//          never be a fast-forward of another reservation commit, so a loser cannot
//          overwrite a winner. A per-push nonce in the message keeps the commit unique,
//          so a repeat push can never be reported "up to date" (exit 0 without winning).
//          The message carries the identity FINGERPRINT, never the ticket title — the
//          ref namespace is readable by anyone who can read the repository.
//
//          Fail-closed contract: a store with no `origin` remote (or no git repo) never
//          reserves — there is no peer checkout to race. A store WITH an `origin` whose
//          push fails REFUSES to mint (ReservationUnavailableError): a minted-but-
//          unreserved id is exactly the defect this module removes, so it fails loudly
//          and leaves TICKET_ID_ALLOCATION_MODE=local as the explicit, logged opt-out.
//
//          Cleanup is explicit (planReservationPrune / applyReservationPrune, surfaced
//          as `ticket.ts reservation-prune`): a reservation whose ticket has landed is
//          redundant, but never prune inside create — that would add a second network
//          mutation to the hot path and could delete a peer's fresh claim.
//
// Scope note: L0 only. `scripts/ticket.ts` and `scripts/helpers/ticket-store.ts` are
// `@l2-propagate: false` (workspace-root store), so nothing here is delivered to
// templates/common.
import { randomUUID } from "node:crypto";
import { load, JSON_SCHEMA } from "js-yaml";
import { gitCleanEnv } from "../lib/git-env.ts";
import { computeFingerprint, type FingerprintInput } from "./ticket-schema.ts";
import type { RemoteTicketStoreView } from "./ticket-remote-store.ts";

/** Namespace of the reservation refs. Deliberately NOT `refs/heads/`: these are not
 * branches, must not appear in the branch list, and must not interact with branch
 * protection. */
export const RESERVATION_REF_PREFIX = "refs/ticket-reservations/";

/** A ref name is built from an id, so the id grammar is validated before interpolation
 * (defence in depth: git is spawned without a shell, but a malformed id must never
 * become a ref name at all). */
const RESERVATION_ID_RE = /^T-\d{8}-\d{3,4}$/;

/** The ref a reservation for `id` lives at. Throws on a non-ticket id. */
export function reservationRef(id: string): string {
  if (!RESERVATION_ID_RE.test(id)) {
    throw new Error(
      `[ticket-reservation] refusing to build a reservation ref for a non-ticket id: ${JSON.stringify(id)}`,
    );
  }
  return `${RESERVATION_REF_PREFIX}${id}`;
}

// ── Typed outcomes ─────────────────────────────────────────────────────────────

/** The remote could not be written, so the id cannot be claimed. Zero writes have
 * happened — the caller must not mint. */
export class ReservationUnavailableError extends Error {
  readonly code = "RESERVATION_UNAVAILABLE";
  constructor(message: string) {
    super(`[ticket-reservation] RESERVATION_UNAVAILABLE: ${message}`);
    this.name = "ReservationUnavailableError";
  }
}

export interface ReservationResult {
  /** acquired = the ref is ours; taken = a peer holds it; unavailable = the remote
   * could not be written (refuse to mint). */
  status: "acquired" | "taken" | "unavailable";
  id: string;
  ref: string;
  /** Our reservation commit (acquired/unavailable-when-created) or the holder's sha
   * (taken) when known. */
  commit: string | null;
  detail?: string;
}

export interface ReservationRef {
  id: string;
  ref: string;
  /** Commit sha the ref points at (read from `git ls-remote`). */
  commit: string;
}

/** Builds the typed refusal naming the id, the ref, the git failure and the remedy. */
export function reservationRefusal(id: string, result: ReservationResult): ReservationUnavailableError {
  return new ReservationUnavailableError(
    `cannot reserve ticket id ${id}: pushing ${result.ref} to origin failed — ${result.detail ?? "no detail"}. ` +
      `Fix: restore push access to 'origin' and retry, or set TICKET_ID_ALLOCATION_MODE=local to allocate from this ` +
      `checkout only (an id claimed in another open PR can then be reissued)`,
  );
}

/** The one-line notice printed when the candidate was already reserved by a peer. */
export function reservationTakenMessage(id: string, ref: string, holder: string | null): string {
  const at = holder === null ? "" : ` at ${holder.slice(0, 12)}`;
  return (
    `[ticket-reservation] ${id} is already reserved on origin:${ref}${at} — a peer claimed it before this create; ` +
    `advancing to the next sequence`
  );
}

// ── git transport ──────────────────────────────────────────────────────────────

interface GitResult {
  ok: boolean;
  stdout: string;
  stderr: string;
}

/** Sanitized git spawn. `gitCleanEnv()` strips a hook context's GIT_DIR / GIT_WORK_TREE
 * (scripts/lib/git-env.ts v1.2.0) so the push targets the repository the store lives
 * in, never the one that invoked a hook. `GIT_TERMINAL_PROMPT=0` makes a missing
 * credential fail fast instead of parking a create on a prompt. Never throws: a failed
 * git call is data (an `unavailable` outcome), not an exception. */
function git(args: string[], cwd: string, stdin?: string): GitResult {
  try {
    const res = Bun.spawnSync(["git", ...args], {
      cwd,
      env: { ...gitCleanEnv(), GIT_TERMINAL_PROMPT: "0" },
      stdin: stdin === undefined ? "ignore" : Buffer.from(stdin, "utf-8"),
      stdout: "pipe",
      stderr: "pipe",
    });
    return {
      ok: res.exitCode === 0,
      stdout: res.stdout.toString(),
      stderr: res.stderr.toString().trim(),
    };
  } catch (err) {
    return { ok: false, stdout: "", stderr: (err as Error).message };
  }
}

// ── Test seam ──────────────────────────────────────────────────────────────────

/** Test seam: substitute the push transport so an allocation loop that normally needs
 * two machines and a network can be driven inside one process (the existing
 * remote-view interceptor suites fake the view but must not push anywhere). Production
 * code never sets it; tests must reset it in afterEach. A release under the seam is a
 * no-op (there is no real ref to delete). */
export type ReservationTransport = (req: {
  repoRoot: string;
  id: string;
  fingerprint: string | null;
  ref: string;
}) => ReservationResult;

let transportForTest: ReservationTransport | null = null;

export function setReservationTransportForTest(fn: ReservationTransport | null): void {
  transportForTest = fn;
}

export function resetReservationTransportForTest(): void {
  transportForTest = null;
}

// ── Reserve / release ──────────────────────────────────────────────────────────

/** The reservation commit's message. Public because doctor parses it back, and because
 * the shape is the contract between the writer and the readers. */
export interface ReservationRecord {
  id: string | null;
  fingerprint: string | null;
  at: string | null;
}

const MESSAGE_MARKER = "ticket-id-reservation";

/** Parses a reservation commit message. Tolerant: an unknown/older shape, or a commit
 * whose body is not a reservation at all (a hand-pushed ref), yields nulls rather than
 * throwing — doctor must stay report-only. */
export function parseReservationMessage(message: string): ReservationRecord {
  const markerAt = message.startsWith(MESSAGE_MARKER) ? 0 : message.indexOf(`\n\n${MESSAGE_MARKER}`) + 2;
  if (!message.startsWith(MESSAGE_MARKER) && markerAt < 2) {
    return { id: null, fingerprint: null, at: null };
  }
  const body = message.slice(markerAt);
  const read = (key: string): string | null => {
    const m = new RegExp(`^${key}: (.*)$`, "m").exec(body);
    const value = m?.[1]?.trim();
    return value === undefined || value === "" ? null : value;
  };
  const fp = read("fp");
  return {
    id: read("id"),
    fingerprint: fp === null || fp === "none" ? null : fp,
    at: read("at"),
  };
}

/** Creates the unique, content-free reservation commit locally. Returns its sha, or
 * null with the git failure detail when the object cannot be written. */
function createReservationCommit(
  repoRoot: string,
  id: string,
  fingerprint: string | null,
): { commit: string | null; detail?: string } {
  // Empty tree first: it is the only tree the reservation commit references, so the
  // push transfers one commit object and nothing of this repository's content.
  const emptyTree = git(["hash-object", "-t", "tree", "-w", "--stdin"], repoRoot, "");
  const tree = emptyTree.stdout.trim();
  if (!emptyTree.ok || tree === "") {
    return { commit: null, detail: `git hash-object -t tree failed (${emptyTree.stderr || "no detail"})` };
  }
  const message = [
    MESSAGE_MARKER,
    `id: ${id}`,
    `fp: ${fingerprint ?? "none"}`,
    `at: ${new Date().toISOString()}`,
    // Uniqueness: a second push must never be "up to date" (exit 0 without winning).
    `nonce: ${randomUUID()}`,
  ].join("\n");
  // Identity is supplied per-invocation so a create never depends on the caller's
  // git config being writable or present (fresh CI clones, worktrees).
  const created = git(
    [
      "-c",
      "user.name=ticket-id-reservation",
      "-c",
      "user.email=reservation@invalid",
      "commit-tree",
      tree,
      "-m",
      message,
    ],
    repoRoot,
  );
  const commit = created.stdout.trim();
  if (!created.ok || commit === "") {
    return { commit: null, detail: `git commit-tree failed (${created.stderr || "no detail"})` };
  }
  return { commit };
}

/**
 * Claims `id` on `origin` by creating `refs/ticket-reservations/<id>`.
 *
 * The plain `git push` is the CAS: the ref is created atomically if absent and a
 * different (root) commit to the same ref is rejected, so exactly one writer wins.
 * Never force.
 */
export function reserveTicketId(req: { repoRoot: string; id: string; fingerprint: string | null }): ReservationResult {
  const ref = reservationRef(req.id);
  if (transportForTest !== null) return transportForTest({ ...req, ref });
  const created = createReservationCommit(req.repoRoot, req.id, req.fingerprint);
  if (created.commit === null) {
    return { status: "unavailable", id: req.id, ref, commit: null, detail: created.detail };
  }
  const push = git(["push", "--porcelain", "origin", `${created.commit}:${ref}`], req.repoRoot);
  // `--porcelain` emits one line per ref: `<flag>\t<from>:<to>\t<summary>`. Only a `*`
  // (new ref) for OUR ref proves the claim; an exit 0 without it is not a win.
  const createdLine = push.stdout.split("\n").some((line) => line.startsWith("*\t") && line.includes(`:${ref}`));
  if (push.ok && createdLine) {
    return { status: "acquired", id: req.id, ref, commit: created.commit };
  }
  // Classify instead of trusting message wording: if the ref is readable and present a
  // peer holds it; if it is absent the push failed for another reason (network, auth,
  // policy) and allocating anyway would silently restore the collision.
  const probe = git(["ls-remote", "--exit-code", "origin", ref], req.repoRoot);
  const holder = probe.stdout.trim().split(/\s+/)[0] ?? "";
  if (probe.ok && holder !== "") {
    return { status: "taken", id: req.id, ref, commit: holder };
  }
  const why = probe.ok
    ? `the push was refused but ${ref} does not exist on origin (${push.stderr || "no detail"})`
    : `git ls-remote failed (${probe.stderr || "no detail"}); push said: ${push.stderr || "no detail"}`;
  return { status: "unavailable", id: req.id, ref, commit: null, detail: why };
}

/** Best-effort release of a reservation this invocation just acquired and then did not
 * use (EEXIST, validation failure, lost post-write race). Deletion is a plain ref
 * delete — not a force push. Failure is reported, never thrown: the ticket is already
 * written (or already refused) and the ref is then an abandoned reservation that
 * `reservation-prune --id <ID>` clears. */
export function releaseTicketId(
  repoRoot: string,
  id: string,
  commit: string | null,
): { released: boolean; detail?: string } {
  if (transportForTest !== null) return { released: true };
  const ref = reservationRef(id);
  const res = git(["push", "--porcelain", "origin", `:${ref}`], repoRoot);
  const deleted = res.stdout.split("\n").some((line) => line.startsWith("-\t") && line.includes(ref));
  if (res.ok && deleted) return { released: true };
  return { released: false, detail: res.stderr || "git push --delete accepted no ref" };
}

export interface ReleaseFailureNotice {
  id: string;
  ref: string;
  detail: string;
}

/** The operator-facing line for a release failure, naming the manual cleanup. */
export function releaseFailureMessage(n: ReleaseFailureNotice): string {
  return (
    `[ticket-reservation] could not release ${n.ref} (${n.detail}) — the reservation is abandoned; ` +
    `clear it with 'bun scripts/ticket.ts reservation-prune --id ${n.id} --apply'`
  );
}

// ── Listing / parsing ──────────────────────────────────────────────────────────

export interface ReservationList {
  status: "available" | "unavailable";
  refs: ReservationRef[];
  detail?: string;
}

/** Every reservation ref on `origin` (`git ls-remote`, no fetch). */
export function listReservations(repoRoot: string): ReservationList {
  const res = git(["ls-remote", "--refs", "origin", `${RESERVATION_REF_PREFIX}*`], repoRoot);
  if (!res.ok) return { status: "unavailable", refs: [], detail: res.stderr || "git ls-remote failed" };
  const refs: ReservationRef[] = [];
  for (const line of res.stdout.split("\n")) {
    const [sha, ref] = line.trim().split(/\s+/);
    if (sha === undefined || ref === undefined || !ref.startsWith(RESERVATION_REF_PREFIX)) continue;
    const id = ref.slice(RESERVATION_REF_PREFIX.length);
    if (!RESERVATION_ID_RE.test(id)) continue;
    refs.push({ id, ref, commit: sha });
  }
  refs.sort((a, b) => a.id.localeCompare(b.id));
  return { status: "available", refs };
}

/** The reservation commit's message, or null when the object is not in this clone (a
 * peer's claim — the namespace is not fetched, only `ls-remote` names are visible). */
export function readReservationMessage(repoRoot: string, commit: string): string | null {
  if (!/^[0-9a-f]{40,64}$/.test(commit)) return null;
  const body = git(["cat-file", "commit", commit], repoRoot);
  return body.ok ? body.stdout.toString() : null;
}

/** Fingerprint of the ticket that holds `id` on `origin/main`, from its blob. Null when
 * the view is not available, the id is absent, or the ticket is unfingerprintable. */
export function remoteTicketFingerprint(view: RemoteTicketStoreView, id: string): string | null {
  if (view.status !== "available" || view.repoRoot === null) return null;
  const record = view.tickets.get(id);
  if (record === undefined) return null;
  const blob = git(["cat-file", "blob", record.blob], view.repoRoot);
  if (!blob.ok) return null;
  return fingerprintOfTicketText(blob.stdout);
}

/** Parses ticket YAML and recomputes its identity fingerprint. Tolerant: a corrupt or
 * foreign record yields null (never a fabricated identity). */
export function fingerprintOfTicketText(text: string): string | null {
  let parsed: unknown;
  try {
    parsed = load(text, { schema: JSON_SCHEMA });
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== "object") return null;
  const t = parsed as Record<string, unknown>;
  const kind = t["kind"];
  if (kind !== "manual" && kind !== "service") return null;
  const upstream =
    t["upstream"] !== null && typeof t["upstream"] === "object"
      ? (t["upstream"] as { project?: unknown; dedupe_key?: unknown })
      : undefined;
  const input: FingerprintInput = {
    kind,
    title: typeof t["title"] === "string" ? t["title"] : undefined,
    upstream:
      upstream === undefined
        ? undefined
        : {
            project: typeof upstream.project === "string" ? upstream.project : undefined,
            dedupe_key: typeof upstream.dedupe_key === "string" ? upstream.dedupe_key : undefined,
          },
  };
  return computeFingerprint(input);
}

// ── Prune ──────────────────────────────────────────────────────────────────────

export interface ReservationPrunePlan {
  status: "available" | "unavailable";
  detail?: string;
  /** Ids already on origin/main — the reservation is redundant. */
  remove: ReservationRef[];
  /** Ids not on origin/main — a live claim; never touched. */
  keep: ReservationRef[];
}

/** Computes the prune set: reservations whose id is already on `origin/main`. Pure
 * read. `--id` narrowing is applied by the caller (it deletes an abandoned ref that
 * this intersection can never see). */
export function planReservationPrune(repoRoot: string, view: RemoteTicketStoreView): ReservationPrunePlan {
  const list = listReservations(repoRoot);
  if (list.status !== "available") return { status: "unavailable", detail: list.detail, remove: [], keep: [] };
  const remove: ReservationRef[] = [];
  const keep: ReservationRef[] = [];
  for (const ref of list.refs) {
    if (view.status === "available" && view.tickets.has(ref.id)) remove.push(ref);
    else keep.push(ref);
  }
  return { status: "available", remove, keep };
}

export interface PruneApplyResult {
  removed: string[];
  failed: Array<{ ref: string; detail: string }>;
}

/** Deletes the given reservation refs in one plain (non-force) ref-deletion push. Each
 * result is read back from `--porcelain`; a mixed outcome is reported per ref. */
export function applyReservationPrune(repoRoot: string, refs: ReservationRef[]): PruneApplyResult {
  if (refs.length === 0) return { removed: [], failed: [] };
  const res = git(["push", "--porcelain", "origin", ...refs.map((r) => `:${r.ref}`)], repoRoot);
  const removed: string[] = [];
  const failed: Array<{ ref: string; detail: string }> = [];
  const stdout = res.stdout;
  for (const row of refs) {
    const deleted = stdout.split("\n").some((line) => line.startsWith("-\t") && line.includes(row.ref));
    if (deleted) removed.push(row.ref);
    else failed.push({ ref: row.ref, detail: res.stderr || "the remote accepted no deletion for this ref" });
  }
  return { removed, failed };
}

// ── Doctor arm ─────────────────────────────────────────────────────────────────

export interface ReservationState {
  status: "available" | "unavailable";
  detail?: string;
  /** Reserved, id not on origin/main — an in-flight claim (expected while a PR is open). */
  pending: Array<ReservationRef & { fingerprint: string | null; messageReadable: boolean }>;
  /** Reserved, id already on origin/main — redundant, a prune candidate. */
  landed: ReservationRef[];
  /** The id is held by a ticket whose identity differs from the reservation's — the
   * collision this mechanism exists to prevent, seen after the fact. */
  doubleClaimed: Array<{
    id: string;
    ref: string;
    reserved: string;
    holder: string;
    source: "local" | "origin/main" | "reservation-ref";
  }>;
  /** Reservations whose identity could not be compared (peer commit objects are not in
   * this clone; an unfingerprintable ticket has nothing to compare). */
  unverified: number;
  /** Two ref names that decode to the same sequence (e.g. `-014` and `-0014`). */
  duplicateRefs: Array<{ sequence: string; refs: string[] }>;
}

/** Report-only reservation state for `ticket.ts doctor`. Never mutates anything, local
 * or remote. `localFingerprint` is supplied by the CLI because the store directories
 * are its concern, not this module's. */
export function readReservationState(opts: {
  repoRoot: string;
  view: RemoteTicketStoreView;
  localFingerprint: (id: string) => string | null;
}): ReservationState {
  const list = listReservations(opts.repoRoot);
  const state: ReservationState = {
    status: list.status,
    detail: list.detail,
    pending: [],
    landed: [],
    doubleClaimed: [],
    unverified: 0,
    duplicateRefs: [],
  };
  if (list.status !== "available") return state;
  const bySequence = new Map<string, string[]>();
  for (const ref of list.refs) {
    const sequence = ref.id.replace(/-\d+$/, `-${String(Number.parseInt(ref.id.replace(/^.*-/, ""), 10))}`);
    bySequence.set(sequence, [...(bySequence.get(sequence) ?? []), ref.ref]);
  }
  for (const [sequence, refs] of bySequence) {
    if (refs.length > 1) state.duplicateRefs.push({ sequence, refs });
  }
  for (const ref of list.refs) {
    const landed = opts.view.status === "available" && opts.view.tickets.has(ref.id);
    const message = readReservationMessage(opts.repoRoot, ref.commit);
    const record = message === null ? null : parseReservationMessage(message);
    if (!landed) {
      state.pending.push({
        ...ref,
        fingerprint: record?.fingerprint ?? null,
        messageReadable: message !== null,
      });
      continue;
    }
    state.landed.push(ref);
    if (record === null) {
      // The holder is known (it landed) but the reservation's identity is not readable
      // here — count it instead of calling it clean.
      state.unverified += 1;
      continue;
    }
    if (record.fingerprint === null) {
      state.unverified += 1;
      continue;
    }
    const local = opts.localFingerprint(ref.id);
    const holder = local ?? remoteTicketFingerprint(opts.view, ref.id);
    if (holder === null) {
      state.unverified += 1;
      continue;
    }
    if (holder !== record.fingerprint) {
      state.doubleClaimed.push({
        id: ref.id,
        ref: ref.ref,
        reserved: record.fingerprint,
        holder,
        source: local !== null ? "local" : "origin/main",
      });
    }
  }
  return state;
}
