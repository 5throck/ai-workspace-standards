// @version 1.2.1
// v1.2.1 (2026-12-11, T-20261202-020): operator-identifier redaction landed in the
//          classification prose; version token advanced per template bump-first
//          discipline (lifecycle-sync-audit Check J).
// v1.2.0 (2026-12-04, T-20261202-024 — design
//          docs/designs/2026-12-04-dev-sync-config-delta-classification-design.md
//          §3.1): `classifyRepoConfigDelta(delta, ownBranchSection)` — the delta
//          TIER the 4.88 Arm 1 gate was missing. Every delta FATALed, including
//          git's OWN switch/checkout bookkeeping: switching to a branch whose
//          `<branch>.merge`/`<branch>.remote` rows differ writes new rows into
//          the shared local config — not corruption, yet it blocked the sync
//          (PR #2345's diagnostic-only fix explicitly deferred this).
//          benign-concurrent = EVERY added/removed/changed row is exactly
//          `branch.<subsection>.merge` or `branch.<subsection>.remote` where
//          `<subsection>` is NOT the run's own branch (captured at snapshot time
//          via `git branch --show-current` into the new `ownBranch` snapshot
//          field; subsection matching is EXACT and CASE-SENSITIVE — git config
//          subsections are case-sensitive, so `branch.A.merge` ≠ own-branch
//          `a`; dotted subsections `branch.a.b.merge` parse as subsection
//          `a.b`). Everything else classifies `fatal` fail-closed: core.*, user.*,
//          remote.*, url.*, credential.*, gpg.*/commit.gpgsign, alias.*,
//          extensions.*, include.*, any `branch.<own-branch>.*` mutation (the
//          run's own tracking rows are never benign during a run), any
//          `branch.<subsection>.*` key other than .merge/.remote, any
//          `branch.<subsection>` row when ownBranch is unknown (detached HEAD /
//          legacy snapshot — fatal-conservative per design §7 risk 3), and any
//          unrecognized namespace. The FATAL path, exit code and wording stay
//          in the caller verbatim — classification only decides whether the run
//          reaches it. No skip env var exists for either tier (the no-bypass
//          contract is preserved; the caller's loud WARN lists every row).
//          Same version, same design §3.2: `parseWorktreeList(porcelain, cwd)`
//          — the PURE half of the fresh-worktree bootstrap's detection
//          (`git worktree list --porcelain` → main / linked / bare-main /
//          outside; the linked kind exposes the main checkout root as the
//          mirror --from source; the git spawn stays in dev-sync step 3.865).
//          `ownBranch` is OPTIONAL on the snapshot type per design §7 risk 3 —
//          pre-v1.2.0 snapshot literals (test fixtures, replay tooling) omit it
//          and an absent field behaves exactly like null (fatal-conservative).
// v1.1.0 (2026-11-09, spec docs/designs/2026-11-09-repo-integrity-mode1-detector-design.md,
//          T-20261109-002): the FIRST corruption mode of the 2026-11-09 incident gets a
//          mechanical, fail-closed detector, and the snapshot gains the per-worktree
//          config scope:
//            - ROGUE_IDENTITY_EMAIL_PATTERNS — blocklist of known fixture identity
//              emails (author AND committer, case-insensitive). Extending the list is a
//              ONE-LINE change: add a literal regex with a comment naming where the
//              identity came from, then re-run the identity census
//              (`git log --all --format='%an <%ae> | %cn <%ce>' | sort -u` — the
//              2026-11-09 census found zero test@example.com identities in the full
//              history). NEVER add a skip environment variable — the §11 "reports,
//              does not edit / no blanket skip" discipline carries over.
//            - filterRogueCommits() — pure filter over one `git log` stream, so the
//              matching rules are unit-testable without any git spawn and refusal
//              messages carry SHA + identity + subject.
//            - scanRogueCommitsInRange() / scanRogueCommits() — one git spawn per scan
//              (`git log <range> --format=...`), under gitCleanEnv() like every read
//              here. Non-zero git exit → { ok:false } → callers abort (fail-closed).
//            - resolveRogueScanBase() — upstream → origin/main → { ok:false }. A gate
//              that cannot establish a comparison base must not silently pass.
//            - snapshotRepoConfig() now also snapshots the WORKTREE config scope:
//              `git config --worktree --list` when `extensions.worktreeConfig` is
//              enabled (verified 2026-11-09: with the extension on but no
//              config.worktree file, `git config --worktree --list` exits 128 with
//              "unable to read config file ... config.worktree" — that is an EMPTY
//              scope, not a failure; with the extension off git consults no worktree
//              config at all, so [] is the truthful snapshot). Worktree delta rows are
//              printed with a `wt: ` prefix (formatRepoConfigDeltaRows) so the operator
//              can see which scope moved.
//          Callers (one derivation, many callers — the scripts/lib/fleet.ts discipline):
//          scripts/dev-sync.ts (step 4.88 spawned-child integrity gate: config Arm 1 +
//          rogue-commit Arm 2) and scripts/hooks/pre-push.ts (config snapshot/compare
//          around the changed-path test run + rogue-identity scan over the exact pushed
//          range, before the gitleaks stage).
// v1.0.0 (2026-11-09, spec docs/designs/2026-11-08-gw-tenant-loop-and-hardening-design.md
//          §11): repository-config integrity guard. The 2026-11-09 incident had two
//          corruption modes, both from a spawned child inheriting a git hook's
//          environment:
//            1. rogue commits — `git push` exports GIT_DIR into pre-push, the hook's
//               `bun test` child inherited it, and upgrade-project fixtures committed
//               INTO the checkout (fixed by scripts/lib/git-env.ts);
//            2. repository CONFIG corruption — the same inheritance let a fixture-side
//               `git config` write land on the REAL repository, leaving
//               `core.bare = true` in `.git/config` (git then refuses every work-tree
//               operation: "fatal: this operation must be run in a work tree") and
//               wiping `.git/worktrees/`. Worktrees SHARE the main `.git/config`, so
//               one redirected write corrupts every checkout of the repository.
//          This module makes mode 2 mechanical and fail-closed:
//            - snapshotRepoConfig() — stable (sorted) serialization of
//              `git config --local --list` plus the EFFECTIVE core.bare value;
//            - diffRepoConfig() — pure before/after diff (added/removed/changed);
//            - assertWorkTreeHealthy() — one-line refusal + the exact repair command
//              when the tree is not a usable work tree (`core.bare = true` or a
//              non-repository directory), instead of a cryptic git fatal.
//
//          Sanctioned config writers: NONE write this repository's local config during
//          a dev-sync run or a pre-push run (verified 2026-11-09). Every `git config`
//          WRITE in scripts/ targets an explicit `-C <projectDir>` or a chdir'd
//          scaffold (new-project.ts, adopt-project.ts, migrate-project.ts,
//          upgrade-project.ts, create-l3-scaffold.ts) and never the invoking repo, and
//          dev-sync installs no hooks. So the gate is exact — no key is excluded. If a
//          sanctioned writer is ever added (e.g. a bootstrap writing core.hooksPath),
//          declare THAT key by name at the call site; never add a blanket skip env.
//
//          Every git spawn here goes through gitCleanEnv() (scripts/lib/git-env.ts):
//          these reads must inspect the repo at --root, not one a hook's GIT_DIR points
//          at. Ambiguity would defeat the gate itself — a redirected read snapshots a
//          different repository and compares clean.

import { spawnSync } from "node:child_process";
import { gitCleanEnv } from "./git-env.ts";

/**
 * One-line incident reference carried by every refusal message, so an operator who
 * meets the guard for the first time can find the mechanism without git archaeology.
 */
export const REPO_INTEGRITY_INCIDENT_REF =
  "2026-11-09 repository-config corruption incident (design §11 of 2026-11-08-gw-tenant-loop-and-hardening-design)";

/** The exact command that clears the `core.bare = true` half of the incident. */
export const CORE_BARE_REPAIR_COMMAND = "git config --local core.bare false";

/**
 * Design reference for the corruption-mode-1 detector (rogue commits), cited by the
 * base-resolution refusal and the Arm-2 wiring.
 */
export const ROGUE_COMMIT_DESIGN_REF =
  "docs/designs/2026-11-09-repo-integrity-mode1-detector-design.md (rogue-commit detector, §3.1-§3.3)";

/**
 * Blocklist of KNOWN fixture identity emails. A commit authored or committed by one of
 * these in this repository's own history is by definition a redirected fixture write —
 * the exact hazard the 2026-11-09 incident produced (10 commits authored
 * `Test <test@example.com>`, ~393 files, three L1 core scripts deleted).
 *
 * Matching is on the EMAIL only, case-insensitive and exact (`^...$` anchors) — never a
 * substring match, so `test@example.com.evil.example` or `tests@example.com` cannot
 * collide, and a human legitimately named "Test" with a different email passes.
 *
 * EXTENDING THE LIST (design §3.1): add ONE literal regex with a comment naming where
 * the identity came from (the fixture harness that sets it), then re-run the identity
 * census over the full history to confirm zero legitimate commits carry it:
 *
 *   git log --all --format='%an <%ae> | %cn <%ce>' | sort -u
 *
 * The 2026-11-09 census found only operator identities (operator@example.com and GitHub
 * noreply addresses, one historical operator@example.com typo), dependabot, and Claude
 * bot identities — zero test@example.com. There is deliberately NO skip environment
 * variable for this blocklist; the remedy for a legitimate commit that somehow carries
 * a blocklisted identity is `git config user.email <real>` +
 * `git commit --amend --reset-author`, which is auditable.
 */
export const ROGUE_IDENTITY_EMAIL_PATTERNS: RegExp[] = [
  /^test@example\.com$/i, // the standard fixture identity set by test harnesses (upgrade-project, generator-manifest, …)
];

/** Field separator for the single-spawn `git log` record format (%x1f). */
const FIELD_SEPARATOR = "\x1f";

/** One blocklisted commit, with WHICH identity field matched so the operator can see the shape. */
export interface RogueCommitRecord {
  sha: string;
  field: "author" | "committer";
  /** Reconstructed `Name <email>` of the matched field. */
  identity: string;
  subject: string;
}

/**
 * Outcome of a rogue-commit scan. `ok:false` covers the fail-closed conditions (git
 * failure, malformed range) — callers MUST abort on it, never treat it as clean.
 */
export type RogueScanResult =
  | { ok: true; commits: RogueCommitRecord[] } // commits.length === 0 means clean
  | { ok: false; reason: string };

/**
 * Pure filter over one `git log` stream — unit-testable without any git spawn.
 *
 * Input lines are `sha<US>authorName<US>authorEmail<US>committerName<US>committerEmail<US>subject`
 * records (US = \x1f, the %x1f separator of the scan format). Empty and malformed lines
 * are skipped defensively; a subject containing the separator stays one record (the
 * remainder re-joins). A commit whose author AND committer emails both match yields TWO
 * records (one per field) — the refusal lists each, which is informative, not noisy.
 */
export function filterRogueCommits(
  logOutput: string,
  patterns: RegExp[] = ROGUE_IDENTITY_EMAIL_PATTERNS,
): RogueCommitRecord[] {
  const hits: RogueCommitRecord[] = [];
  for (const line of logOutput.split("\n")) {
    if (line.length === 0) continue;
    const fields = line.split(FIELD_SEPARATOR);
    if (fields.length < 6) continue; // not a scan record — ignore rather than misreport
    const [sha, authorName, authorEmail, committerName, committerEmail] = fields;
    const subject = fields.slice(5).join(FIELD_SEPARATOR);
    if (patterns.some((p) => p.test(authorEmail))) {
      hits.push({ sha, field: "author", identity: `${authorName} <${authorEmail}>`, subject });
    }
    if (patterns.some((p) => p.test(committerEmail))) {
      hits.push({ sha, field: "committer", identity: `${committerName} <${committerEmail}>`, subject });
    }
  }
  return hits;
}

/** The exact `git log` record format: SHA + both identities + subject, one line each. */
const ROGUE_SCAN_FORMAT = "%H%x1f%an%x1f%ae%x1f%cn%x1f%ce%x1f%s";

/**
 * Spawn + filter over an explicit rev range (pre-push scans the EXACT pushed range:
 * `remoteOid..localOid` for existing refs, `localOid --not --remotes` for new branches).
 * One git spawn per scan, under gitCleanEnv() (a redirected read would scan the wrong
 * repository and report clean — the same rule as every read in this module).
 * Non-zero git exit → { ok:false } (fail-closed). An EMPTY revArgs list would scan the
 * entire history — refused as a programming error instead.
 */
export function scanRogueCommitsInRange(revArgs: string[], root: string = process.cwd()): RogueScanResult {
  if (revArgs.length === 0) {
    return {
      ok: false,
      reason: "rogue-commit scan received an empty revision range — refusing to scan unbounded history",
    };
  }
  const res = runGit(["log", ...revArgs, `--format=${ROGUE_SCAN_FORMAT}`], root);
  if (res.status !== 0) {
    return {
      ok: false,
      reason: `git log ${revArgs.join(" ")} failed (exit ${res.status}): ${res.stderr.trim() || "no stderr"}`,
    };
  }
  return { ok: true, commits: filterRogueCommits(res.stdout) };
}

/**
 * Spawn + filter over `base..HEAD` (the dev-sync Arm-2 window). See
 * {@link scanRogueCommitsInRange} for the failure semantics.
 */
export function scanRogueCommits(base: string, root: string = process.cwd()): RogueScanResult {
  return scanRogueCommitsInRange([`${base}..HEAD`], root);
}

/**
 * Base-ref resolution for the Arm-2 scan window, in order (design §3.2):
 *
 *   1. `HEAD@{upstream}` — the remote PR-branch tip: the window is exactly "commits
 *      made since the last successful push", covering both a rogue commit produced
 *      during THIS run's test steps and one left over from an earlier gate-less session.
 *   2. `origin/main` — the workspace's protected default branch (pre-push blocks direct
 *      pushes to it, so it is a trustworthy known-good boundary). Used when HEAD has no
 *      upstream (first dev-sync run on a brand-new branch, local-only branches).
 *   3. Neither resolvable → { ok:false } and the caller aborts — fail-closed on
 *      purpose: an integrity gate that cannot establish a comparison base must not
 *      silently pass.
 */
export function resolveRogueScanBase(
  root: string = process.cwd(),
): { ok: true; base: string } | { ok: false; reason: string } {
  const upstream = runGit(["rev-parse", "--abbrev-ref", "HEAD@{upstream}"], root);
  if (upstream.status === 0 && upstream.stdout.trim() !== "") {
    return { ok: true, base: upstream.stdout.trim() };
  }
  const originMain = runGit(["rev-parse", "--verify", "origin/main"], root);
  if (originMain.status === 0 && originMain.stdout.trim() !== "") {
    return { ok: true, base: "origin/main" };
  }
  return {
    ok: false,
    reason:
      `cannot resolve a rogue-commit scan base in ${root}: neither HEAD@{upstream} ` +
      `(exit ${upstream.status}: ${upstream.stderr.trim() || "no stderr"}) nor origin/main ` +
      `(exit ${originMain.status}: ${originMain.stderr.trim() || "no stderr"}) resolves. ` +
      `An integrity gate that cannot establish a comparison base must not silently pass. Ref: ${ROGUE_COMMIT_DESIGN_REF} §3.2.`,
  };
}

/**
 * Operator-facing refusal lines for a non-empty rogue-commit scan (one derivation for
 * the dev-sync Arm-2 gate and the pre-push pushed-range scan). `windowLabel` names the
 * scanned range (e.g. `origin/pr/123..HEAD` or `abc123..def456`). No auto-repair: the
 * remedy is manual history surgery, per the §11 "reports, does not edit" discipline.
 */
export function rogueScanRefusalLines(commits: RogueCommitRecord[], windowLabel: string): string[] {
  const lines = [
    `${commits.length} commit(s) authored by a KNOWN TEST-FIXTURE identity exist in ${windowLabel} — the branch must not be pushed or staged:`,
  ];
  for (const c of commits) {
    lines.push(`${c.sha} [${c.field}] ${c.identity} — ${c.subject}`);
  }
  lines.push(
    "These commits were produced by a spawned test that inherited a hook's git environment (2026-11-09 incident class).",
    "Repair is MANUAL history surgery — no auto-repair: drop the commits with `git rebase` (or `git reset` while unpushed)",
    "after confirming no legitimate work is discarded, then re-run /sync.",
    "Fix the spawning test to run under scripts/lib/git-env.ts (gitCleanEnvForShell for Bun Shell, gitCleanEnv for spawnSync);",
    "fixture suites must self-assert via tests/helpers/fixture-git.ts.",
    `Spec: ${ROGUE_COMMIT_DESIGN_REF} §3.3.`,
  );
  return lines;
}

/** Stable, comparable view of a repository's local configuration. */
export interface RepoConfigSnapshot {
  /** Repository root the snapshot was taken against. */
  root: string;
  /** Sorted `key=value` lines from `git -C <root> config --local --list`. */
  entries: string[];
  /** Effective `core.bare` (local > global > system), or null when unset. */
  coreBare: string | null;
  /**
   * Sorted `key=value` lines from `git config --worktree --list`, captured only when
   * `extensions.worktreeConfig` is enabled. Empty when the extension is off — git
   * consults no worktree config in that mode, so `[]` and "feature off" are
   * behaviorally identical for diffing (no nullable third state; v1.1.0).
   */
  worktreeEntries: string[];
  /**
   * v1.2.0: the checked-out branch (`git branch --show-current`, trimmed) at
   * snapshot time — classifyRepoConfigDelta's own-branch section for the
   * benign-concurrent tier. null on a detached HEAD or when git fails; an
   * unknown own branch classifies fatal-conservatively (design §3.1/§7).
   * OPTIONAL (design §7 risk 3): snapshot literals predating v1.2.0 (test
   * fixtures, replay tooling) omit it; an absent field behaves exactly like
   * null — no branch.<subsection> row can be proven foreign, so any branch.*
   * delta classifies fatal.
   */
  ownBranch?: string | null;
}

/** Structural difference between two snapshots. Empty arrays mean "no change". */
export interface RepoConfigDelta {
  /** `key=value` lines only present AFTER the run. */
  added: string[];
  /** `key=value` lines only present BEFORE the run. */
  removed: string[];
  /** `key: <before values> → <after values>` for keys whose value set changed. */
  changed: string[];
}

/** Outcome of the work-tree health probe. */
export type WorkTreeHealth = { ok: true } | { ok: false; reason: string };

interface GitResult {
  status: number;
  stdout: string;
  stderr: string;
}

function runGit(args: string[], root: string): GitResult {
  const res = spawnSync("git", ["-C", root, ...args], {
    encoding: "utf8",
    // gitCleanEnv(): never let a hook-inherited GIT_DIR/GIT_CONFIG redirect these
    // reads onto another repository (that would silently defeat the gate).
    env: gitCleanEnv(),
  });
  return {
    status: res.status ?? 1,
    stdout: res.stdout ?? "",
    stderr: res.stderr ?? res.error?.message ?? "",
  };
}

/** Split `git config --list` output into sorted, CR-trimmed, non-empty lines. */
function normalizeConfigList(stdout: string): string[] {
  return stdout
    .split("\n")
    .map((line) => line.replace(/\r$/, ""))
    .filter((line) => line.length > 0)
    .sort();
}

/**
 * Snapshot `git -C <root> config --local --list` as sorted `key=value` lines, plus the
 * effective `core.bare` value and — when `extensions.worktreeConfig` is enabled — the
 * per-worktree config scope (`git config --worktree --list`, v1.1.0).
 *
 * Git reads: the local list + the effective bare probe + the worktree-extension probe
 * (+1 when the extension is off), plus the worktree list itself (+1 more when on).
 * Throws when the repository cannot be read at all — a caller inside a checkout treats
 * that as a hard failure, and `assertWorkTreeHealthy()` is the separate, graceful
 * non-repository probe.
 */
export function snapshotRepoConfig(root: string = process.cwd()): RepoConfigSnapshot {
  const list = runGit(["config", "--local", "--list"], root);
  if (list.status !== 0) {
    throw new Error(
      `repo-integrity: cannot read local git config at ${root} (exit ${list.status}): ${list.stderr.trim()}`,
    );
  }
  const entries = normalizeConfigList(list.stdout);

  // Effective value, not just the local one: a global `core.bare` would break the
  // work tree just as effectively. Exit 1 with empty stdout = key unset.
  const bare = runGit(["config", "--bool", "--get", "core.bare"], root);
  const coreBare = bare.status === 0 && bare.stdout.trim() !== "" ? bare.stdout.trim() : null;

  // Worktree scope (v1.1.0): gated on the extension probe — with the extension OFF,
  // `git config --worktree --list` silently falls back to the LOCAL config (verified
  // 2026-11-09), so an ungated read would duplicate `entries` instead of snapshotting
  // a distinct scope. With the extension ON but no config.worktree file, the read
  // exits 128 with "unable to read config file … config.worktree" — that is git
  // reporting an EMPTY worktree scope, not a failure (verified 2026-11-09).
  let worktreeEntries: string[] = [];
  const wtProbe = runGit(["config", "--type=bool", "--get", "extensions.worktreeConfig"], root);
  if (wtProbe.status === 0 && wtProbe.stdout.trim() === "true") {
    const wt = runGit(["config", "--worktree", "--list"], root);
    if (wt.status === 0) {
      worktreeEntries = normalizeConfigList(wt.stdout);
    } else if (/unable to read config file .*config\.worktree/i.test(wt.stderr)) {
      worktreeEntries = [];
    } else {
      throw new Error(
        `repo-integrity: cannot read worktree-scoped git config at ${root} (exit ${wt.status}): ${wt.stderr.trim()}`,
      );
    }
  }

  // v1.2.0: the run's own branch section for classifyRepoConfigDelta. Empty
  // output (detached HEAD) or a failed probe → null (fatal-conservative — the
  // classifier refuses to bless any branch.<subsection> row it cannot prove
  // foreign).
  const branch = runGit(["branch", "--show-current"], root);
  const ownBranch = branch.status === 0 && branch.stdout.trim() !== "" ? branch.stdout.trim() : null;

  return { root, entries, coreBare, worktreeEntries, ownBranch };
}

interface ParsedConfig {
  /** key → sorted values (duplicates PRESERVED — a repeated `remote.origin.fetch` line is
   *  a distinct value and must keep its multiplicity, so a run that adds a duplicate is
   *  reported as a change), plus the original lines for message fidelity. */
  values: Map<string, string[]>;
  lines: Map<string, string[]>;
}

function parseEntries(entries: string[]): ParsedConfig {
  const values = new Map<string, string[]>();
  const lines = new Map<string, string[]>();
  for (const entry of entries) {
    const eq = entry.indexOf("=");
    const key = eq === -1 ? entry : entry.slice(0, eq);
    const value = eq === -1 ? "" : entry.slice(eq + 1);
    const bucket = values.get(key) ?? [];
    bucket.push(value);
    values.set(key, bucket);
    const lineBucket = lines.get(key) ?? [];
    lineBucket.push(entry);
    lines.set(key, lineBucket);
  }
  for (const [key, bucket] of values) values.set(key, bucket.sort());
  for (const [key, bucket] of lines) lines.set(key, bucket.sort());
  return { values, lines };
}

/**
 * Pure difference between two `key=value` line lists (normally the `entries` of two
 * snapshots). Order-insensitive and multi-value aware (`remote.origin.fetch` can appear
 * several times). added/removed are KEY-level; a key that already existed and gained or
 * lost a value lands in `changed` (its before/after value sets are printed), because the
 * key itself is not new. Empty arrays on both sides means the run left the config
 * untouched — the contract both callers gate on.
 */
export function diffRepoConfig(before: string[], after: string[]): RepoConfigDelta {
  const b = parseEntries(before);
  const a = parseEntries(after);
  const added: string[] = [];
  const removed: string[] = [];
  const changed: string[] = [];

  for (const key of [...a.lines.keys()].sort()) {
    if (!b.lines.has(key)) added.push(...a.lines.get(key)!);
  }
  for (const key of [...b.lines.keys()].sort()) {
    if (!a.lines.has(key)) removed.push(...b.lines.get(key)!);
  }
  for (const key of [...b.values.keys()].sort()) {
    if (!a.values.has(key)) continue;
    const beforeValues = b.values.get(key)!;
    const afterValues = a.values.get(key)!;
    if (beforeValues.join("\u0000") === afterValues.join("\u0000")) continue;
    changed.push(`${key}: ${beforeValues.join(", ")} → ${afterValues.join(", ")}`);
  }

  return { added: added.sort(), removed: removed.sort(), changed: changed.sort() };
}

/** True when a delta carries no change at all. */
export function isEmptyRepoConfigDelta(delta: RepoConfigDelta): boolean {
  return delta.added.length === 0 && delta.removed.length === 0 && delta.changed.length === 0;
}

/** How the 4.88 Arm 1 gate treats a non-empty local-scope delta (v1.2.0,
 * design §3.1).
 *
 * - `benign-concurrent`: every row is git's own switch/checkout bookkeeping
 *   for a FOREIGN branch (`branch.<subsection>.merge` / `.remote` only) — the
 *   caller downgrades the FATAL to a LOUD WARN block listing every row.
 * - `fatal`: everything else — the caller keeps its existing FATAL path,
 *   exit code and wording verbatim. Fail-closed by construction. */
export type RepoConfigDeltaClassification = "benign-concurrent" | "fatal";

/** The only two `branch.<subsection>.*` keys git's switch/checkout writes. */
const BENIGN_BRANCH_TRACKING_KEYS = new Set(["merge", "remote"]);

/** Recovers the config key from one delta row. Added/removed rows are
 * `key=value`; changed rows are `key: <before values> → <after values>`
 * (diffRepoConfig's format). Config KEYS never contain `:` — the first colon
 * is always the separator — so a value carrying a colon cannot confuse this. */
function configKeyOfDeltaRow(row: string): string {
  const colon = row.indexOf(":");
  if (colon !== -1) return row.slice(0, colon).trim(); // changed row
  const eq = row.indexOf("=");
  return (eq === -1 ? row : row.slice(0, eq)).trim(); // added/removed row (or bare key)
}

/** True when `key` is exactly `branch.<subsection>.merge|remote` and
 * `<subsection>` is a FOREIGN branch relative to `ownBranchSection` — git's
 * own tracking bookkeeping for another branch. Subsection parsing keeps the
 * canonical git shape (`section.<subsection>.key`: the subsection is the case-
 * sensitive middle and may itself contain dots — `branch.a.b.merge` has
 * subsection `a.b`). An unknown own branch (null/"" — detached HEAD or a
 * legacy snapshot) refuses to bless ANY row (fatal-conservative, design §7). */
function isForeignBranchTrackingKey(key: string, ownBranchSection: string | null | undefined): boolean {
  if (ownBranchSection === null || ownBranchSection === undefined || ownBranchSection === "") return false;
  const parts = key.split(".");
  if (parts.length < 3) return false;
  const section = parts[0];
  const leaf = parts[parts.length - 1];
  if (section !== "branch") return false;
  if (!BENIGN_BRANCH_TRACKING_KEYS.has(leaf)) return false;
  const subsection = parts.slice(1, -1).join(".");
  if (subsection === "") return false;
  // Exact, case-sensitive subsection match — `branch.A.merge` is NOT the own
  // branch `a` (git config subsections are case-sensitive, design §3.1).
  if (subsection === ownBranchSection) return false;
  return true;
}

/**
 * Classify a non-empty local-scope config delta (v1.2.0, T-20261202-024 —
 * design docs/designs/2026-12-04-dev-sync-config-delta-classification-design.md
 * §3.1). `ownBranchSection` is the run's own branch captured at snapshot time
 * (`RepoConfigSnapshot.ownBranch`, `git branch --show-current`).
 *
 * - `benign-concurrent` — EVERY added/removed/changed row is exactly
 *   `branch.<subsection>.merge` or `branch.<subsection>.remote` with a
 *   subsection that is NOT the run's own branch. These are git's own
 *   switch/checkout rows for other branches; the caller prints a LOUD WARN
 *   block listing every row verbatim (the audit trail answers the PR #2345
 *   objection — rows are shown, never hidden) and does NOT fail.
 * - `fatal` — everything else, fail-closed: any `core.*` (core.bare,
 *   core.hooksPath, …), `user.*`, `remote.*`, `url.*`, `credential.*`,
 *   `gpg.*` / `commit.gpgsign`, `alias.*`, `extensions.*`, `include.*`, any
 *   `branch.<own-branch>.*` mutation, any `branch.<subsection>.*` key other
 *   than `.merge`/`.remote`, any `branch.*` row when the own branch is
 *   unknown, and any unrecognized namespace.
 *
 * Scope note: the caller applies this classifier to the LOCAL scope only —
 * worktree-scoped (`wt: `) deltas stay FATAL unconditionally, and there is no
 * environment skip path for either tier.
 */
export function classifyRepoConfigDelta(
  delta: RepoConfigDelta,
  ownBranchSection: string | null | undefined,
): RepoConfigDeltaClassification {
  const keys: string[] = [];
  for (const line of delta.added) keys.push(configKeyOfDeltaRow(line));
  for (const line of delta.removed) keys.push(configKeyOfDeltaRow(line));
  for (const line of delta.changed) keys.push(configKeyOfDeltaRow(line));
  for (const key of keys) {
    if (!isForeignBranchTrackingKey(key, ownBranchSection)) return "fatal";
  }
  return "benign-concurrent";
}

/** v1.2.0 (T-20261202-024 design §3.2): what kind of checkout `cwd` is, parsed
 * from `git worktree list --porcelain` output. PURE — the git spawn stays with
 * the caller, so the fresh-worktree bootstrap's detection is unit-pinable
 * without a git fixture. Porcelain shape: repeated blocks of `worktree <path>`
 * followed by `HEAD <oid>` / `detached` / `bare` / `branch <ref>` lines and
 * blank-line separators; the FIRST block is always the main worktree (git
 * guarantee). Paths are compared as exact strings — pass the caller's
 * realpath'd cwd (git records worktree paths as canonical absolutes). */
export type WorktreeCheckoutKind = "main" | "linked" | "bare-main" | "outside";

export interface WorktreeCheckoutInfo {
  kind: WorktreeCheckoutKind;
  /** The main checkout's root (first porcelain row) when this run is a linked
   * worktree AND that row is a non-bare checkout — the fresh-worktree
   * bootstrap's `mirror-store --from` source. null for every other kind. */
  mainRoot: string | null;
}

/** git C-quotes worktree paths containing unusual characters (the whole path
 * in double quotes with backslash escapes); the common escapes are JSON
 * escapes too, so JSON.parse unquotes. A parse failure falls back to the
 * raw (quoted) slice — the exact-match comparison then simply misses, which
 * degrades to "outside" (no bootstrap), never to a wrong mirror source. */
function unquoteWorktreePath(raw: string): string {
  if (raw.length >= 2 && raw.startsWith('"') && raw.endsWith('"')) {
    try {
      return JSON.parse(raw) as string;
    } catch {
      return raw.slice(1, -1);
    }
  }
  return raw;
}

export function parseWorktreeList(porcelain: string, cwd: string): WorktreeCheckoutInfo {
  const rows: Array<{ path: string; bare: boolean }> = [];
  let current: { path: string; bare: boolean } | null = null;
  for (const line of porcelain.split("\n")) {
    if (line === "") {
      current = null; // blank line closes one worktree block
      continue;
    }
    if (line.startsWith("worktree ")) {
      current = { path: unquoteWorktreePath(line.slice("worktree ".length)), bare: false };
      rows.push(current);
    } else if (current !== null && line.trim() === "bare") {
      current.bare = true;
    }
    // `HEAD <oid>` / `branch <ref>` / `detached` / `locked <reason>` lines
    // carry no path or bareness — irrelevant to the checkout-kind question.
  }
  if (rows.length === 0 || cwd === "") return { kind: "outside", mainRoot: null };
  const main = rows[0];
  if (cwd === main.path) return { kind: main.bare ? "bare-main" : "main", mainRoot: null };
  const isLinkedRow = rows.slice(1).some((r) => r.path === cwd);
  if (!isLinkedRow) return { kind: "outside", mainRoot: null };
  if (main.bare) return { kind: "bare-main", mainRoot: null }; // no main checkout to mirror from
  return { kind: "linked", mainRoot: main.path };
}

/**
 * One derivation for the operator-facing delta rows of both integrity-gate callers.
 * `scopePrefix` marks which config scope moved — the worktree section's rows are
 * printed with `'wt: '` so a `config.worktree` delta is distinguishable from a local
 * one at a glance (v1.1.0).
 */
export function formatRepoConfigDeltaRows(delta: RepoConfigDelta, scopePrefix = ""): string[] {
  return [
    ...delta.added.map((line) => `${scopePrefix}+ ${line}`),
    ...delta.removed.map((line) => `${scopePrefix}- ${line}`),
    ...delta.changed.map((line) => `${scopePrefix}~ ${line}`),
  ];
}

/**
 * Fail-closed work-tree probe. Reports a one-line refusal — with the exact repair
 * command and the incident reference — when the directory is not a usable work tree:
 *
 *   - `git rev-parse --is-inside-work-tree` does not print `true` (a non-repository
 *     directory, or a repository switched to bare mode: verified 2026-11-09 that
 *     `core.bare = true` makes this probe print `false` while still exiting 0);
 *   - the effective `core.bare` value is `true`.
 */
export function assertWorkTreeHealthy(root: string = process.cwd()): WorkTreeHealth {
  const probe = runGit(["rev-parse", "--is-inside-work-tree"], root);
  const insideWorkTree = probe.status === 0 && probe.stdout.trim() === "true";

  const bare = runGit(["config", "--bool", "--get", "core.bare"], root);
  const coreBare = bare.status === 0 && bare.stdout.trim() !== "" ? bare.stdout.trim() : null;

  if (insideWorkTree && coreBare !== "true") return { ok: true };

  const detail =
    coreBare === "true"
      ? `core.bare is true in ${root}/.git/config`
      : `git rev-parse --is-inside-work-tree did not return true at ${root} (exit ${probe.status}: ${probe.stderr.trim() || "not inside a git work tree"})`;

  return {
    ok: false,
    reason:
      `unusable git work tree — ${detail}. ` +
      `Repair: ${CORE_BARE_REPAIR_COMMAND}  (worktrees share the main .git/config, so one redirected write breaks every checkout). ` +
      `Ref: ${REPO_INTEGRITY_INCIDENT_REF}.`,
  };
}
