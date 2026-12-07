#!/usr/bin/env bun
// @version 1.0.0
// v1.0.0 (2026-12-07, T-20261207-013 — spec
//          docs/designs/2026-12-07-ticket-id-allocation-design.md): the
//          origin/main view of the ticket store. Four id collisions on
//          2026-12-07 (T-20261206-003/-004/-005, T-20261207-002/-008) all had
//          one cause: `nextSeqGuess` minted `max + 1` from the LOCAL checkout,
//          so a tree behind origin/main reissued ids that had already landed,
//          and adopting a ticket into a PR freed its number in the tree it
//          left. This module reads the TRACKED store on the already-fetched
//          `origin/main` ref (no network) so allocation can fold the remote
//          maximum into the candidate and prove a candidate free on both
//          sides. Fail-closed contract: a repository that HAS an `origin`
//          remote but whose `origin/main` ref cannot be read refuses id
//          allocation (RemoteIdViewUnavailableError) instead of guessing —
//          that shape IS the lagging checkout. A store with no git repository
//          or no `origin` remote keeps the pre-v1.0.0 local-only behaviour
//          (there is no peer checkout to race). Doctor consumes the same view
//          for its cross-checkout divergence arm.
//
// Scope note: L0 only. `scripts/ticket.ts` and `scripts/helpers/ticket-store.ts`
// are `@l2-propagate: false` (workspace-root store), so nothing here is
// delivered to templates/common.
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { load, JSON_SCHEMA } from "js-yaml";
import { gitCleanEnv } from "../lib/git-env.ts";

/** The ref every view is read from. Never fetched here — the caller's sync
 * pipeline owns fetching; this module reads only what is already present. */
export const REMOTE_REF = "origin/main";

/** Directory, relative to the repository root, that holds every ticket subtree
 * (service live, governance live, and both archives). One path prefix keeps the
 * {@link lsTree} read to a single spawn and covers every subtree the local scan
 * (storeScanDirs) covers. */
const TICKET_TREE_PREFIX = "tickets";

/** `<anything>/<id>.yaml` — the id is the whole basename without the suffix, so
 * the same pattern covers live stores and archives without enumerating paths. */
const TICKET_FILE_BASENAME = /^([TU]-\d{8}-\d{3,4})\.yaml$/;

/** Read states. `available` is the only state that permits union allocation;
 * `unreadable` refuses; the other two keep the legacy local-only path. */
export type RemoteViewStatus = "available" | "no-git-repository" | "no-origin-remote" | "unreadable";

export interface RemoteTicketRecord {
  id: string;
  /** Repo-relative path on the ref, e.g. `tickets/governance/T-20261207-013.yaml`. */
  path: string;
  /** Blob sha of the file content on the ref (comparable with `git hash-object`). */
  blob: string;
}

export interface RemoteTicketStoreView {
  status: RemoteViewStatus;
  ref: string;
  /** Commit sha the view was read at; null unless available (or when the ref
   * could be resolved but the tree read failed — diagnostics only). */
  commit: string | null;
  repoRoot: string | null;
  /** Every ticket id on the ref, whichever subtree it lives in. */
  tickets: Map<string, RemoteTicketRecord>;
  /** Human-readable cause for `unreadable` / `no-origin-remote` — carried into
   * the typed refusal so the operator is told what to fix. */
  detail?: string;
}

/** Typed refusal: the remote view cannot be read, so a fresh id cannot be
 * proven free anywhere outside this tree. Zero writes have happened. */
export class RemoteIdViewUnavailableError extends Error {
  readonly code = "REMOTE_ID_VIEW_UNAVAILABLE";
  constructor(message: string) {
    super(`[ticket-store] REMOTE_ID_VIEW_UNAVAILABLE: ${message}`);
    this.name = "RemoteIdViewUnavailableError";
  }
}

/** Typed refusal: the candidate id is taken on the remote ref. Names the id and
 * the exact `origin/main` path so the operator sees the collision, not a retry. */
export class RemoteIdTakenError extends Error {
  readonly code = "REMOTE_ID_TAKEN";
  readonly id: string;
  readonly remotePath: string;
  readonly ref: string;
  constructor(id: string, remotePath: string, ref: string) {
    super(`[ticket-store] REMOTE_ID_TAKEN: ${id} already exists on ${ref}:${remotePath} — refusing to mint it`);
    this.name = "RemoteIdTakenError";
    this.id = id;
    this.remotePath = remotePath;
    this.ref = ref;
  }
}

/** Allocation posture. `strict` (default) folds the remote view in and refuses
 * when it is unreadable; `local` is the explicit, logged offline escape. Any
 * other value is an error — a typo must never silently pick a mode. */
export type IdAllocationMode = "strict" | "local";

export function resolveIdAllocationMode(
  raw: string | undefined = process.env.TICKET_ID_ALLOCATION_MODE,
): IdAllocationMode {
  const value = (raw ?? "strict").trim().toLowerCase();
  if (value === "" || value === "strict") return "strict";
  if (value === "local") return "local";
  throw new Error(
    `[ticket-store] invalid TICKET_ID_ALLOCATION_MODE ${JSON.stringify(raw)} — expected strict|local ` +
      `(strict: allocate against ${REMOTE_REF} and refuse when it cannot be read; local: explicit offline opt-out, ` +
      `ids allocated from this checkout only and a cross-checkout collision stays possible)`,
  );
}

/** One-shot warning for the `local` escape: the exemption must be audible in the
 * transcript, never silent. */
let localModeWarned = false;
export function warnLocalAllocationModeOnce(): void {
  if (localModeWarned) return;
  localModeWarned = true;
  console.error(
    `⚠️  TICKET_ID_ALLOCATION_MODE=local — allocating ids from this checkout only. ` +
      `${REMOTE_REF} is not consulted, so an id that already landed there can be reissued (T-20261207-013).`,
  );
}

/** Test seam (mirrors resetTicketLockModeForTest): re-arm the one-shot warning. */
export function resetLocalAllocationWarningForTest(): void {
  localModeWarned = false;
}

/** Test seam: substitute the remote view (and the ref-advancement probe) so a race
 * that normally needs two machines and a fetch can be driven deterministically —
 * the stale-snapshot / lost-race path is otherwise unobservable in one process.
 * Production code never sets it; tests must reset it in afterEach. */
let viewInterceptor: ((storeRoot: string, kind: "view" | "ref") => RemoteTicketStoreView | null) | null = null;

export function setRemoteViewInterceptorForTest(
  fn: ((storeRoot: string, kind: "view" | "ref") => RemoteTicketStoreView | null) | null,
): void {
  viewInterceptor = fn;
}

export function resetRemoteViewInterceptorForTest(): void {
  viewInterceptor = null;
}

interface GitResult {
  ok: boolean;
  stdout: string;
  stderr: string;
}

/** Sanitized git spawn — gitCleanEnv() strips a hook context's GIT_DIR / GIT_WORK_TREE
 * (scripts/lib/git-env.ts v1.2.0), which would otherwise redirect these reads at a
 * different repository than the store being written. Never throws: a failed read
 * is data (it becomes a typed view state), not an exception. */
function git(args: string[], cwd: string): GitResult {
  try {
    const res = Bun.spawnSync(["git", ...args], {
      cwd,
      env: gitCleanEnv(),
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

/** The workspace root a store pair belongs to: `<root>/tickets` and
 * `<root>/tickets/governance` both resolve to `<root>`. The git root is then
 * discovered upward from there (a store may sit below the repo root). */
export function storeWorkspaceRoot(dir: string): string {
  const serviceDir = basename(dir) === "governance" ? dirname(dir) : dir;
  return dirname(serviceDir);
}

/** Parses `git ls-tree -r -z` output (`<mode> <type> <sha>\t<path>` NUL-separated)
 * into ticket records. Non-ticket yaml under tickets/ is ignored. When the SAME id
 * lives at two paths on the ref, the governance copy wins — the same precedence
 * resolveTicketLocation applies to a bare id, so the divergence arm compares like
 * with like. */
function parseTree(output: string): Map<string, RemoteTicketRecord> {
  const records = new Map<string, RemoteTicketRecord>();
  const isGovernance = (path: string): boolean => path.includes("governance/");
  for (const entry of output.split("\0")) {
    if (entry === "") continue;
    const tab = entry.indexOf("\t");
    if (tab < 0) continue;
    const [, type, blob] = entry.slice(0, tab).split(" ");
    if (type !== "blob") continue;
    const path = entry.slice(tab + 1);
    const match = TICKET_FILE_BASENAME.exec(basename(path));
    if (match === null) continue;
    const id = match[1];
    const existing = records.get(id);
    if (existing !== undefined && (isGovernance(existing.path) || !isGovernance(path))) continue;
    records.set(id, { id, path, blob });
  }
  return records;
}

/** Resolves the store as of {@link REMOTE_REF}. Never throws for a git-level
 * condition (those become `unreadable`); does throw for an invalid
 * TICKET_ID_ALLOCATION_MODE only through {@link resolveIdAllocationMode}, which
 * callers invoke separately. */
export function resolveRemoteTicketStoreView(storeRoot: string): RemoteTicketStoreView {
  const intercepted = viewInterceptor?.(storeRoot, "view");
  if (intercepted !== null && intercepted !== undefined) return intercepted;
  const base: RemoteTicketStoreView = {
    status: "no-git-repository",
    ref: REMOTE_REF,
    commit: null,
    repoRoot: null,
    tickets: new Map(),
  };
  // 1. Is the store inside a git work tree at all?
  const toplevel = git(["rev-parse", "--show-toplevel"], storeRoot);
  if (!toplevel.ok || toplevel.stdout.trim() === "") {
    return {
      ...base,
      detail: `not inside a git work tree (${toplevel.stderr || "git rev-parse --show-toplevel failed"})`,
    };
  }
  const repoRoot = toplevel.stdout.trim();
  // 2. Does this repository have an `origin` remote? A repo without one has no
  //    peer checkout to race, so local-only allocation stays correct there.
  const remotes = git(["remote"], repoRoot);
  const remoteNames = remotes.ok ? remotes.stdout.split("\n").map((r) => r.trim()) : [];
  if (!remoteNames.includes("origin")) {
    return {
      ...base,
      status: "no-origin-remote",
      repoRoot,
      detail:
        remoteNames.length === 0
          ? "the repository has no remote"
          : `no 'origin' remote (has: ${remoteNames.join(", ")})`,
    };
  }
  // 3. The ref must already be fetched. No network call: a missing ref is the
  //    lagging/offline shape this module exists to refuse rather than guess at.
  const refRead = git(["rev-parse", "--verify", "--quiet", `${REMOTE_REF}^{commit}`], repoRoot);
  const commit = refRead.ok ? refRead.stdout.trim() : "";
  if (commit === "") {
    return {
      ...base,
      status: "unreadable",
      repoRoot,
      detail:
        `the ${REMOTE_REF} ref is not present in this checkout ` +
        `(${refRead.stderr || "git rev-parse --verify origin/main returned no commit"})`,
    };
  }
  // 4. One tree read covers service + governance live stores and both archives.
  const tree = git(["ls-tree", "-r", "-z", commit, "--", TICKET_TREE_PREFIX], repoRoot);
  if (!tree.ok) {
    return {
      ...base,
      status: "unreadable",
      repoRoot,
      commit,
      detail: `git ls-tree ${commit.slice(0, 12)} -- ${TICKET_TREE_PREFIX} failed (${tree.stderr || "no detail"})`,
    };
  }
  return {
    status: "available",
    ref: REMOTE_REF,
    commit,
    repoRoot,
    tickets: parseTree(tree.stdout),
  };
}

/** Re-reads just the ref's commit — the cheap advancement probe used inside the
 * allocation retry loop (one `git rev-parse`; no tree walk). Returns null when the
 * ref cannot be read, which callers treat as "the view is no longer trustworthy". */
export function readRemoteRefCommit(repoRoot: string | null): string | null {
  if (viewInterceptor !== null) {
    const intercepted = viewInterceptor(repoRoot ?? "", "ref");
    if (intercepted !== null && intercepted !== undefined) return intercepted.commit;
  }
  if (repoRoot === null) return null;
  const res = git(["rev-parse", "--verify", "--quiet", `${REMOTE_REF}^{commit}`], repoRoot);
  const commit = res.ok ? res.stdout.trim() : "";
  return commit === "" ? null : commit;
}

/** Highest sequence already used on the ref for one date prefix (0 when none).
 * Only the T- family feeds sequence guesses — the U- namespace is the upstream
 * request space and never a ticket-create target. */
export function remoteMaxSeq(view: RemoteTicketStoreView, prefix: string): number {
  if (view.status !== "available") return 0;
  const re = new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}-(\\d+)$`);
  let max = 0;
  for (const id of view.tickets.keys()) {
    const m = re.exec(id);
    if (m === null) continue;
    const n = Number.parseInt(m[1], 10);
    if (!Number.isNaN(n) && n > max) max = n;
  }
  return max;
}

/** The record for an id on the ref, or null when the id is free there. */
export function findRemoteTicket(view: RemoteTicketStoreView, id: string): RemoteTicketRecord | null {
  if (view.status !== "available") return null;
  return view.tickets.get(id) ?? null;
}

/** Turns an `unreadable` view into the typed refusal, naming the cause and the
 * remedy. Callers pass the candidate id when one is already in hand so the
 * operator sees what was NOT minted. */
export function remoteViewRefusal(view: RemoteTicketStoreView, candidateId?: string): RemoteIdViewUnavailableError {
  const about =
    candidateId === undefined
      ? "cannot allocate a ticket id"
      : `cannot allocate a ticket id (candidate ${candidateId})`;
  return new RemoteIdViewUnavailableError(
    `${about}: the ${view.ref} store view is unreadable — ${view.detail ?? "no detail"}. ` +
      `Fix: run 'git fetch origin main' in ${view.repoRoot ?? "this repository"} and retry, or set ` +
      `TICKET_ID_ALLOCATION_MODE=local to allocate from this checkout only (an id that already landed on ` +
      `${view.ref} can then be reissued)`,
  );
}

// ── Doctor arm: cross-checkout divergence ──────────────────────────────────────

export interface CrossCheckoutDivergence {
  id: string;
  /** Absolute local path when the id is present locally. */
  localPath: string;
  /** Repo-relative path on the ref. */
  remotePath: string;
}

export interface CrossCheckoutReport {
  status: RemoteViewStatus;
  ref: string;
  commit: string | null;
  detail?: string;
  /** Same id, DIFFERENT identity on the two sides — a reissued id (the harmful class). */
  identity: CrossCheckoutDivergence[];
  /** Same id, same identity, different bytes — an in-flight edit; counted, not listed. */
  contentCount: number;
  /** Ids on the ref that this checkout does not have — the lagging-checkout signal. */
  laggingIds: string[];
  /** Files that could not be classified (unparseable, or outside the repo work tree). */
  unclassified: number;
}

/** Identity projection used to separate "two different tickets share this id"
 * from "the same ticket was edited". Prefers the immutable fingerprint
 * (ticket-schema v1.16.0, reconcile design §3.3) and falls back to the fields a
 * reissue necessarily changes. A side that fails to parse yields null. */
function identityProjection(text: string): string | null {
  let parsed: unknown;
  try {
    parsed = load(text, { schema: JSON_SCHEMA });
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== "object") return null;
  const t = parsed as Record<string, unknown>;
  const fingerprint = t["fingerprint"];
  if (typeof fingerprint === "string" && fingerprint !== "") return `fp:${fingerprint}`;
  const pick = (key: string): string => {
    const v = t[key];
    return typeof v === "string" ? v : "";
  };
  return `legacy:${pick("kind")}|${pick("title")}|${pick("service")}|${pick("created_at")}`;
}

/** Local blob shas in ONE spawn (`git hash-object --stdin-paths`). Paths are fed
 * relative to the repo root so the subprocess needs no path normalization.
 * Returns null when the batch read fails, so the caller can fall back. */
function localBlobHashes(repoRoot: string, relPaths: string[]): string[] | null {
  if (relPaths.length === 0) return [];
  try {
    const res = Bun.spawnSync(["git", "hash-object", "--stdin-paths"], {
      cwd: repoRoot,
      env: gitCleanEnv(),
      stdin: Buffer.from(`${relPaths.join("\n")}\n`, "utf-8"),
      stdout: "pipe",
      stderr: "pipe",
    });
    if (res.exitCode !== 0) return null;
    const lines = res.stdout
      .toString()
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l !== "");
    return lines.length === relPaths.length ? lines : null;
  } catch {
    return null;
  }
}

/** Compares the local store pair against the ref. Pure read: no locks, no writes
 * (the doctor contract — report-only, never changes the exit code). */
export function diffTicketStoreAgainstRemote(storeRoot: string): CrossCheckoutReport {
  const view = resolveRemoteTicketStoreView(storeRoot);
  const report: CrossCheckoutReport = {
    status: view.status,
    ref: view.ref,
    commit: view.commit,
    detail: view.detail,
    identity: [],
    contentCount: 0,
    laggingIds: [],
    unclassified: 0,
  };
  if (view.status !== "available") return report;
  const repoRoot = view.repoRoot!;
  // Local side: the same four subtrees the allocation scan covers.
  const localByid = new Map<string, string>();
  for (const relDir of ["tickets", "tickets/governance", "tickets/archive", "tickets/governance/archive"]) {
    const absDir = join(repoRoot, relDir);
    if (!existsSync(absDir)) continue;
    for (const name of readdirSync(absDir)) {
      const match = TICKET_FILE_BASENAME.exec(name);
      if (match === null) continue;
      const id = match[1];
      if (!localByid.has(id)) localByid.set(id, join(absDir, name));
    }
  }
  const shared = [...localByid.keys()].filter((id) => view.tickets.has(id)).sort();
  for (const id of [...view.tickets.keys()].sort()) if (!localByid.has(id)) report.laggingIds.push(id);
  // Compare in one batch read; `relative` keeps the paths repo-local.
  const relPaths: string[] = [];
  const ids: string[] = [];
  for (const id of shared) {
    const abs = localByid.get(id)!;
    const rel = relative(repoRoot, abs).split(sep).join("/");
    if (rel.startsWith("..") || isAbsolute(rel)) {
      report.unclassified += 1;
      continue;
    }
    ids.push(id);
    relPaths.push(rel);
  }
  const hashes = localBlobHashes(repoRoot, relPaths);
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    const remote = view.tickets.get(id)!;
    const localPath = localByid.get(id)!;
    const localBlob = hashes === null ? null : hashes[i];
    // Identical bytes need no identity comparison. Only a divergence (or an
    // unavailable batch hash, where bytes must be compared directly) pays for
    // a content read of the ref — in practice zero to a couple of tickets.
    if (localBlob !== null && localBlob === remote.blob) continue;
    let localText: string;
    try {
      localText = readFileSync(localPath, "utf-8");
    } catch {
      report.unclassified += 1;
      continue;
    }
    let remoteText: string;
    try {
      const shown = Bun.spawnSync(["git", "cat-file", "blob", remote.blob], {
        cwd: repoRoot,
        env: gitCleanEnv(),
        stdout: "pipe",
        stderr: "pipe",
      });
      if (shown.exitCode !== 0) {
        report.unclassified += 1;
        continue;
      }
      remoteText = shown.stdout.toString();
    } catch {
      report.unclassified += 1;
      continue;
    }
    if (localText === remoteText) continue;
    const localIdentity = identityProjection(localText);
    const remoteIdentity = identityProjection(remoteText);
    if (localIdentity === null || remoteIdentity === null) {
      report.unclassified += 1;
      continue;
    }
    if (localIdentity !== remoteIdentity) {
      report.identity.push({ id, localPath, remotePath: remote.path });
    } else {
      report.contentCount += 1;
    }
  }
  return report;
}
