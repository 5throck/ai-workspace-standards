#!/usr/bin/env bun
// @version 1.7.0
// v1.7.0 (2026-12-22, spec docs/designs/2026-12-22-runner-automation-reliability-design.md):
//   - `gate-step-i` canonical findings verification: on ledger v2, after the
//     fresh review pass and scope-closure checks, the gate independently checks
//     the tracked governance ticket store (`tickets/governance/T-*.yaml`) for
//     any non-closed high/urgent ticket naming the project. No such ticket and
//     a readable store admits the project; an open finding ticket or an
//     unreadable/absent store fails closed (the ticket store is the canonical
//     project-to-findings index). Previously every ledger-v2 project failed
//     unconditionally ("cannot be independently verified"), deferring all STEP I
//     waves forever.
// v1.6.0 (2026-12-18, T-20261218-006 + T-20261218-005):
//   - `session-start --run <id>` captures the session-start clock once into
//     `<state-dir>/session-start.json` (prints the ISO timestamp); `init` consumes
//     it and `--require-session-start` fails closed when it is absent or mismatched.
//   - `step --status complete` requires one or more non-empty `--evidence <path>`
//     artifacts and every preceding pipeline component must already be terminal;
//     STEP_C additionally requires its daily review report path as evidence.
//   - `carryover` persists runner overflow (carried-wave / learning-extraction)
//     in `<state-dir>/runner-carryover.json`; `--action list --json` returns the
//     mechanically ordered next-run worklist with computed dueDate/overdue flags,
//     `add` appends and `done` resolves.
//   - `scope-check --project <p>` validates STEP I scope closure against
//     `templates/<variant>` or the declared classes in `docs/scope-closure.json`,
//     recording a `scopeChecks[]` row; new ledgers initialize `scopeChecks: []`
//     and `gate-step-i` requires a passing scope-check row when that array exists.
// v1.5.0 (2026-12-15, canary hardening — spec
//   docs/designs/2026-12-15-runner-canary-shared-state-design.md): global
//   `--state-dir <absolute-path>` option (accepted anywhere in argv, also
//   `--state-dir=<path>`). When present the ledger state directory is that
//   absolute path instead of the CWD-relative `.pipeline-state`, so the runner
//   executing in an isolated per-run Orca worktree reads and writes the same
//   shared ledger directory as the lock owner and watchdog. The option is
//   stripped before subcommand flag parsing; a relative or missing path fails
//   closed with exit 1. Absent the flag, behavior is byte-identical to v1.4.0.
// v1.4.0: New ledgers record merge intents separately from confirmed remote
//   merges. `merge` records an intent, `confirm-merge` queries GitHub and only
//   records a merged PR whose head matches the intent. `verify --require-merged`
//   reconciles this run's intents with GitHub; an empty run is valid. Legacy
//   historic ledgers require an explicit --legacy-read-only verification flag.
// run-manifest.ts — run ledger for the unified batch runner (meeting 2026-11-20, issue A)
//
// v1.3.0 (2026-11-30, T-20261130-002 — design
//   docs/designs/2026-11-30-run-manifest-date-family-design.md): DATE-FAMILY.
//   manifestPath keys ONE plain ledger per calendar date (run-manifest-<date>.json;
//   --run never enters the name), so a second train on the same date shadowed the
//   earlier run's file: on 2026-11-29 the 03:00 runner's ledger survived only as
//   run-manifest-2026-11-29-unified.json while merge-train-20261129c's init re-keyed
//   the plain name, and `verify --date 2026-11-29 --profile full` false-alarmed on
//   all 10 components.
//   (a) `verify` scans the date family: the plain file (still STRICT — unparsable or
//   schema-invalid exits 2 exactly as v1.0.0 did; the merge predicate relies on it)
//   plus every run-manifest-<date>-<suffix>.json sibling (explicit-suffix runs and
//   .archived.json archives; .tmp- writes excluded; a broken sibling is reported and
//   excluded, never fatal). Arm semantics: --require-merged and §4.2 gate coverage
//   are satisfied by ANY single member (gate arithmetic is only coherent within one
//   ledger); §4.3 component coverage is the UNION of steps/skippedBudget rows across
//   valid members; §4.3 missed nights check family existence per night. Every arm
//   reports which file satisfied it.
//   (b) `init` refuses (exit 1) to re-key a plain date file owned by a DIFFERENT run
//   id — the message names the owning run and the remedies (explicit
//   --date <D>-<runid> suffix, archive-first move, --force-rekey). `--force-rekey`
//   archives the prior ledger to run-manifest-<date>-<owner>.archived.json (never
//   overwrites an existing archive) and then writes the new ledger — the sanctioned
//   archive-first flow the b-train agent performed by hand.
//
// v1.2.0 (2026-11-25, T-20261124-008 + T-20261123-008 — design
//   docs/designs/2026-11-25-upgrade-runner-machinery-batch-design.md §4.2, §4.3):
//   `verify` compares the gate rows with the work done, and covers components
//   and missed nights. On 2026-11-24 it passed with zero `gateChecks` rows
//   while 8 projects entered STEP I, and battery components could be skipped
//   without a ledger row.
//   §4.2 GATE COVERAGE (always on): reviewed projects = the distinct projects in
//   `projectReviews[]`; STEP I skips = `skippedBudget[]` rows whose step is
//   `STEP_I`; expected gate rows = reviewed minus STEP I skips (floor 0). When
//   the distinct projects with a `gateChecks[]` row of gate STEP_I_PRE_REVIEW
//   number fewer than that, `verify` exits 4. It fails; a warning is the
//   2026-11-24 outcome.
//   §4.3 CHANGE 1 COMPONENT COVERAGE (`--profile full|fast`): a fixed component
//   table per profile (COMPONENTS_BY_PROFILE). A component is covered when
//   `steps[]` holds a row for it (any status, including failed) or
//   `skippedBudget[]` holds a row whose step is the component name. An uncovered
//   component makes `verify` exit 5. The names are ledger labels only — the
//   commands behind them stay with battery.ts.
//   §4.3 CHANGE 2 MISSED NIGHTS (`--nights N`): the schedule is Monday to
//   Friday, 03:00 KST (owner ruling 2026-11-25, design §13 question 2). `verify`
//   looks for a run manifest for each of the N scheduled nights before the
//   verified date. A scheduled night without a manifest makes `verify` exit 6.
//   The window excludes the verified date itself: that manifest must exist for
//   `verify` to read it, so the night that leaves nothing behind is detected by
//   the next night's run.
// v1.1.0 (2026-11-20, T-20261119-010 — DEC-20261120-03; spec
//   docs/designs/2026-11-20-runner-hardening-integrity-design.md §3.1): new
//   `gate-step-i` subcommand — the STEP I review-admission gate as a ledger
//   verdict. Freshness semantics govern (the owner directive supersedes the
//   2026-11-18 option-2 same-run STEP E coupling; that coupling permanently
//   starved STEP I under STEP E's hard 2 h budget — meeting Issue D
//   arithmetic). Admission per project from `projectReviews[]`: a fresh pass
//   row is one whose `basis` HEAD equals the submitted dry-run basis, OR whose
//   `at` timestamp falls within `--window-days` (default 2, i.e. the last 2
//   nights). The no-unresolved-Critical/High condition of the freshness
//   definition is carried by `outcome: pass` itself — the ledger row is the
//   record that the review completed with nothing Critical/High left open
//   (the gate reads the ledger, per DEC-03 alternative B: a skill-text or
//   side-channel gate cannot see the run-wide ledger). One `gateChecks[]` row
//   `{gate: "STEP_I_PRE_REVIEW", project, verdict, detail, at}` is written per
//   submitted project BEFORE any dry-run — a gate that does not fire still
//   writes a row (meeting rule). Zero submitted projects → one explicit
//   not-applicable row, exit 0. Any project failing → exit 1; the runner then
//   SKIPs those projects (`skip --step STEP_I`) and the waves defer
//   per-project under the carried-wave-first rule (R7) — a battery-only
//   STEP E night yields zero fresh rows and exactly that deferral, preserving
//   option 2's degradation outcome without the starvation coupling.
//   `gateChecks` joins REQUIRED_ARRAYS (schema verify exit 2 when absent) and
//   the verify summary line.
// v1.0.0 (2026-11-20, meeting-2026-11-20-batch-runner-hardening): the runner's
//   manifest was a pre-run HEAD census (`prerunHeads` only) while the REVERT rule
//   claimed reversibility "from the run manifest" and AC-4 claimed auditable merge
//   history. Two consecutive nights (2026-11-19, 2026-11-20) produced manifests with
//   zero merge rows, so a revert could not be reconstructed and the run was not
//   auditable. This CLI makes the manifest a write-on-merge ledger with a schema
//   verify that FAILS (exit 2) when a required array is absent or unparsable, so the
//   merge predicate can require a successful write (condition 7, ADR-0105 Decision 2
//   amendment).
//
// Usage:
//   bun scripts/run-manifest.ts session-start --run <id> [--at <ISO>]
//   bun scripts/run-manifest.ts init   --run <id> [--repo <path> ...] [--date YYYY-MM-DD] [--force-rekey] [--require-session-start]
//   bun scripts/run-manifest.ts step   --step <NAME> --status <begin|complete|failed|skipped-budget> [--reason <text>] [--evidence <path> ...]
//   bun scripts/run-manifest.ts carryover --action <add|list|done> [--kind <kind> --subject <text> --reason <text>] [--deadline-days N] [--id <id>] [--json]
//   bun scripts/run-manifest.ts scope-check --project <name> [--root <path>]
//   bun scripts/run-manifest.ts merge  --pr <number> --repo <owner/repo> --sha <head-sha> [--kind real|wall-exception]
//   bun scripts/run-manifest.ts confirm-merge --pr <number> --repo <owner/repo>
//   bun scripts/run-manifest.ts skip   --step <NAME> --reason <text>
//   bun scripts/run-manifest.ts repair --file <path> --reason <text>
//   bun scripts/run-manifest.ts review --project <name> --tier <baseline-only|scoped|full> --outcome <pass|fail> [--basis <head>]
//   bun scripts/run-manifest.ts gate-step-i --project <p> --basis <head> [--window-days 2] ...
//                                      (repeatable --project/--basis pairs, one pair per wave project)
//   bun scripts/run-manifest.ts verify [--require-merged] [--profile full|fast] [--nights N] [--date YYYY-MM-DD]
//
// Exit codes: 0 ok · 1 usage/IO (incl. init date collision, §v1.3.0b) · 2 schema verify failed ·
//             3 no merges recorded while --require-merged
//             4 fewer STEP I gate rows than reviewed projects (§4.2) · 5 a profile component has no
//             steps row and no skippedBudget row (§4.3) · 6 a scheduled night has no manifest (§4.3)
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { execFileSync } from "node:child_process";

let STATE_DIR = ".pipeline-state";
const REQUIRED_ARRAYS = [
  "mergedPRs",
  "sanctionedRepairs",
  "billingWallEvidence",
  "skippedBudget",
  "steps",
  "projectReviews",
  "gateChecks",
] as const;

/** Ledger components per verify profile (design §4.3 change 1). `full` is the whole pipeline
 *  (PIPELINE ORDER of the runner prompt: STEP A … STEP J); `fast` is the every-night minimum —
 *  the ticket batch, the fleet reviews and the ledger close. A renamed component fails every
 *  night until this table is updated; that failure is the purpose of the check. */
const COMPONENTS_BY_PROFILE: Record<string, readonly string[]> = {
  full: ["STEP_A", "STEP_B", "STEP_C", "STEP_D", "STEP_E", "STEP_F", "STEP_G", "STEP_H", "STEP_I", "STEP_J"],
  fast: ["STEP_A", "STEP_E", "STEP_J"],
};

/** Scheduled nights: Monday to Friday (design §13 question 2, owner ruling 2026-11-25). */
function isScheduledNight(dateIso: string): boolean {
  const day = new Date(`${dateIso}T00:00:00Z`).getUTCDay();
  return day >= 1 && day <= 5;
}

/** The N scheduled nights strictly before `dateIso`, oldest first. */
function scheduledNightsBefore(dateIso: string, count: number): string[] {
  const out: string[] = [];
  let ms = Date.parse(`${dateIso}T00:00:00Z`);
  if (!Number.isFinite(ms)) return out;
  while (out.length < count) {
    ms -= 24 * 60 * 60 * 1000;
    const iso = new Date(ms).toISOString().slice(0, 10);
    if (isScheduledNight(iso)) out.push(iso);
  }
  return out;
}

/** §4.2: reviewed minus STEP I skips, and the projects that carry a STEP I gate row. */
function gateCoverage(m: Pick<Manifest, "projectReviews" | "skippedBudget" | "gateChecks">): {
  expected: number;
  gated: number;
} {
  const name = (row: unknown): string => String((row as { project?: unknown }).project ?? "");
  const reviewed = new Set(m.projectReviews.map(name)).size;
  const stepISkips = m.skippedBudget.filter((row) => (row as { step?: unknown }).step === "STEP_I").length;
  const gated = new Set(
    m.gateChecks.filter((row) => (row as { gate?: unknown }).gate === STEP_I_GATE && name(row) !== "(none)").map(name),
  ).size;
  return { expected: Math.max(reviewed - stepISkips, 0), gated };
}

/** Gate id stamped on every gate-step-i row (one required array per DEC-20261120-03). */
const STEP_I_GATE = "STEP_I_PRE_REVIEW";

type Manifest = Record<string, unknown> & {
  run: string;
  started: string;
  prerunHeads: Record<string, unknown>;
  mergedPRs: unknown[];
  sanctionedRepairs: unknown[];
  billingWallEvidence: unknown[];
  skippedBudget: unknown[];
  steps: unknown[];
  projectReviews: unknown[];
  gateChecks: unknown[];
  mergeIntents?: unknown[];
  scopeChecks?: unknown[];
  ledgerVersion?: number;
};

function die(msg: string, code = 1): never {
  console.error(`✗ run-manifest: ${msg}`);
  process.exit(code);
}

function todayLocal(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function parseArgs(argv: string[]): { cmd: string; flags: Record<string, string[]> } {
  const [cmd, ...rest] = argv;
  const flags: Record<string, string[]> = {};
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (!a.startsWith("--")) die(`unexpected argument '${a}'`);
    const key = a.slice(2);
    const val = rest[i + 1] && !rest[i + 1].startsWith("--") ? rest[++i] : "true";
    if (!flags[key]) flags[key] = [];
    flags[key].push(val);
  }
  return { cmd: cmd ?? "", flags };
}

function one(flags: Record<string, string[]>, k: string): string | undefined {
  return flags[k]?.[0];
}

function manifestPath(flags: Record<string, string[]>): string {
  const date = one(flags, "date") ?? todayLocal();
  return join(STATE_DIR, `run-manifest-${date}.json`);
}

/** One ledger file in a date family, as loaded for `verify` (T-20261130-002). */
type FamilyMember = {
  path: string;
  name: string;
  plain: boolean;
  m?: Manifest;
  problems: string[];
  unparsable?: string;
};

/** Date-family ledger files for calendar date `date` (T-20261130-002): the plain
 *  run-manifest-<date>.json plus every run-manifest-<date>-<suffix>.json sibling —
 *  explicit-suffix runs and .archived.json archives alike; atomic-write temps
 *  (.tmp-) excluded. Plain first, siblings sorted. Paths are NOT checked for
 *  existence; the prefix is anchored on the full YYYY-MM-DD string, so it cannot
 *  swallow a different plain date. */
function familyPaths(date: string): string[] {
  const prefix = `run-manifest-${date}-`;
  const siblings = existsSync(STATE_DIR)
    ? readdirSync(STATE_DIR)
        .filter((n) => n.startsWith(prefix) && n.endsWith(".json") && !n.includes(".tmp-"))
        .sort()
    : [];
  return [join(STATE_DIR, `run-manifest-${date}.json`), ...siblings.map((n) => join(STATE_DIR, n))];
}

/** Schema problems of one manifest (the v1.0.0 REQUIRED_ARRAYS + identity fields). */
function schemaProblems(m: Manifest): string[] {
  const problems: string[] = [];
  for (const key of REQUIRED_ARRAYS) if (!Array.isArray(m[key])) problems.push(`missing required array '${key}'`);
  if ("mergeIntents" in m && !Array.isArray(m.mergeIntents)) problems.push("mergeIntents must be an array");
  if ("scopeChecks" in m && !Array.isArray(m.scopeChecks)) problems.push("scopeChecks must be an array");
  if ("ledgerVersion" in m && m.ledgerVersion !== 2) problems.push("unsupported ledgerVersion");
  if (m.ledgerVersion === 2 && !Array.isArray(m.mergeIntents)) problems.push("ledgerVersion 2 requires mergeIntents");
  if (Array.isArray(m.mergeIntents) && m.ledgerVersion !== 2) problems.push("mergeIntents requires ledgerVersion 2");
  if (m.ledgerVersion === 2) {
    for (const [field, rows] of [
      ["mergeIntents", m.mergeIntents],
      ["mergedPRs", m.mergedPRs],
    ] as const) {
      if (!Array.isArray(rows)) continue;
      const seen = new Set<string>();
      for (const row of rows) {
        if (!row || typeof row !== "object" || Array.isArray(row)) {
          problems.push(`${field} contains a non-object row`);
          continue;
        }
        const r = row as Record<string, unknown>;
        const key = `${r.repo}#${r.pr}`;
        if (
          typeof r.pr !== "string" ||
          !/^[1-9][0-9]*$/.test(r.pr) ||
          typeof r.repo !== "string" ||
          !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(r.repo) ||
          typeof r.sha !== "string" ||
          !/^[0-9a-f]{40}$/.test(r.sha) ||
          !["real", "wall-exception"].includes(String(r.kind)) ||
          typeof r.at !== "string" ||
          !Number.isFinite(Date.parse(r.at))
        )
          problems.push(`invalid ${field} row ${key}`);
        if (
          field === "mergedPRs" &&
          (typeof r.mergeSha !== "string" ||
            !/^[0-9a-f]{40}$/i.test(r.mergeSha) ||
            !Number.isInteger(r.order) ||
            Number(r.order) < 1)
        )
          problems.push(`invalid confirmed merge ${key}`);
        if (seen.has(key)) problems.push(`duplicate ${field} row ${key}`);
        seen.add(key);
      }
    }
  }
  if (typeof m.run !== "string" || !m.run) problems.push("missing 'run'");
  if (typeof m.started !== "string" || !m.started) problems.push("missing 'started'");
  if (!m.prerunHeads || typeof m.prerunHeads !== "object") problems.push("missing 'prerunHeads'");
  return problems;
}

function readManifest(p: string): Manifest {
  if (!existsSync(p)) die(`no manifest at ${p} — run 'init' first`);
  try {
    const manifest = JSON.parse(readFileSync(p, "utf8")) as Manifest;
    const problems = schemaProblems(manifest);
    if (problems.length) die(`manifest schema invalid: ${problems.join(", ")}`, 2);
    return manifest;
  } catch (e) {
    die(`manifest unparsable: ${(e as Error).message}`, 2);
  }
}

/** Atomic write: temp + rename, so a killed run cannot leave a half-written ledger. */
function writeManifest(p: string, m: Manifest): void {
  const tmp = `${p}.tmp-${process.pid}`;
  writeFileSync(tmp, `${JSON.stringify(m, null, 1)}\n`);
  renameSync(tmp, p);
}

function writeJsonAtomic(p: string, data: unknown): void {
  const tmp = `${p}.tmp-${process.pid}`;
  writeFileSync(tmp, `${JSON.stringify(data, null, 1)}\n`);
  renameSync(tmp, p);
}

/** KST calendar date (Asia/Seoul) for a capture instant. */
function kstDate(iso: string = new Date().toISOString()): string {
  const d = new Date(iso);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(d);
  const pick = (t: string): string => parts.find((p) => p.type === t)?.value ?? "";
  return `${pick("year")}-${pick("month")}-${pick("day")}`;
}

function addDays(dateStr: string, n: number): string {
  const ms = Date.parse(`${dateStr}T00:00:00Z`);
  if (!Number.isFinite(ms)) die(`bad date '${dateStr}'`);
  return new Date(ms + n * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function assertDateShape(date: string, what: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(`${date}T00:00:00Z`))) {
    die(`bad ${what} '${date}' (expected YYYY-MM-DD)`);
  }
}

function sessionStartPath(): string {
  return join(STATE_DIR, "session-start.json");
}

function carryoverPath(): string {
  return join(STATE_DIR, "runner-carryover.json");
}

type CarryoverItem = {
  id: string;
  kind: string;
  subject: string;
  reason: string;
  createdAt: string;
  createdDate: string;
  deadlineDays: number;
  dueDate: string;
  order: number;
  status: "open" | "done";
  resolvedAt?: string;
  resolvedRun?: string | null;
};
type CarryoverState = { version: 1; updatedAt: string; items: CarryoverItem[] };

function readCarryover(): CarryoverState {
  const p = carryoverPath();
  if (!existsSync(p)) return { version: 1, updatedAt: new Date().toISOString(), items: [] };
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(p, "utf8"));
  } catch (e) {
    die(`carryover state unparsable at ${p}: ${(e as Error).message}`);
  }
  const obj = parsed as Partial<CarryoverState>;
  if (!obj || obj.version !== 1 || !Array.isArray(obj.items)) die(`carryover state malformed at ${p}`);
  return { version: 1, updatedAt: String(obj.updatedAt ?? ""), items: obj.items as CarryoverItem[] };
}

/** Next-run ordering and due status are computed from persisted rows, never prose. */
function orderedCarryover(items: CarryoverItem[], asOf: string): Array<CarryoverItem & { overdue: boolean }> {
  return [...items]
    .sort((a, b) => {
      if (a.status !== b.status) return a.status === "open" ? -1 : 1;
      if (a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate);
      return a.order - b.order;
    })
    .map((it) => ({ ...it, overdue: it.status === "open" && it.dueDate < asOf }));
}

const SCOPE_CLASSES = new Set(["worktree-mirror", "host-only", "phase-a-prototype"]);

type ScopeClosureRow = {
  project: string;
  variant?: string;
  class: string;
  reason?: string;
  decision_ref?: string;
};
type ScopeClosureRegistry = {
  version: number;
  classes?: Record<string, string>;
  exclusions?: ScopeClosureRow[];
};

function resolveScopeClosure(
  root: string,
  project: string,
): { verdict: "pass" | "fail"; variant: string; className: string; detail: string } {
  const projectDir = join(root, "Projects", project);
  let variant = "";
  try {
    const v = JSON.parse(readFileSync(join(projectDir, "variant.json"), "utf8")) as { name?: unknown };
    if (typeof v.name === "string" && v.name.trim()) variant = v.name.trim();
  } catch {
    /* fall through to template-version.txt */
  }
  if (!variant) {
    try {
      const txt = readFileSync(join(projectDir, "template-version.txt"), "utf8");
      const m = txt.match(/^variant=(.+)$/m);
      if (m && m[1].trim()) variant = m[1].trim();
    } catch {
      /* unresolved below */
    }
  }
  if (!variant) {
    return {
      verdict: "fail",
      variant: "",
      className: "unclassified",
      detail: `scope closure: cannot determine declared variant for Projects/${project}`,
    };
  }
  if (existsSync(join(root, "templates", variant))) {
    return {
      verdict: "pass",
      variant,
      className: "template",
      detail: `scope closure: templates/${variant} present`,
    };
  }
  const registryPath = join(root, "docs", "scope-closure.json");
  if (!existsSync(registryPath)) {
    return {
      verdict: "fail",
      variant,
      className: "unclassified",
      detail: `scope closure: no templates/${variant} and no docs/scope-closure.json declaration`,
    };
  }
  let registry: ScopeClosureRegistry;
  try {
    registry = JSON.parse(readFileSync(registryPath, "utf8")) as ScopeClosureRegistry;
  } catch (e) {
    return {
      verdict: "fail",
      variant,
      className: "invalid",
      detail: `scope closure: docs/scope-closure.json unparsable (${(e as Error).message})`,
    };
  }
  if (!registry || registry.version !== 1 || !Array.isArray(registry.exclusions)) {
    return {
      verdict: "fail",
      variant,
      className: "invalid",
      detail: "scope closure: docs/scope-closure.json malformed (version 1 + exclusions[] required)",
    };
  }
  const row = registry.exclusions.find((r) => r && r.project === project && (!r.variant || r.variant === variant));
  if (!row) {
    return {
      verdict: "fail",
      variant,
      className: "unclassified",
      detail: `scope closure: no templates/${variant} and no declared exclusion class for ${project}`,
    };
  }
  if (!SCOPE_CLASSES.has(row.class)) {
    return {
      verdict: "fail",
      variant,
      className: String(row.class),
      detail: `scope closure: declared class '${String(row.class)}' is not an allowed class (${[...SCOPE_CLASSES].join(", ")})`,
    };
  }
  return {
    verdict: "pass",
    variant,
    className: row.class,
    detail: `scope closure: declared class ${row.class}${row.decision_ref ? ` (${row.decision_ref})` : ""}`,
  };
}

function gitHead(repo: string): string {
  try {
    return execFileSync("git", ["-C", repo, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
}

type MergeRow = { pr: string; repo: string; sha: string; kind: string; at: string; order?: number; mergeSha?: string };

/** A remote read is mandatory: caller-supplied merge claims are not evidence. */
function remoteMerged(pr: string, repo: string, expectedHead: string): { mergeSha: string } {
  if (!/^[1-9][0-9]*$/.test(pr) || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
    die("remote confirmation requires a positive PR number and owner/repo");
  }
  let info: { state?: string; headRefOid?: string; mergeCommit?: { oid?: string } | null };
  try {
    info = JSON.parse(
      execFileSync("gh", ["pr", "view", pr, "--repo", repo, "--json", "state,headRefOid,mergeCommit"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      }),
    );
  } catch {
    die(`cannot verify remote state for ${repo}#${pr}`);
  }
  if (
    info.state !== "MERGED" ||
    info.headRefOid?.toLowerCase() !== expectedHead.toLowerCase() ||
    !/^[0-9a-f]{40}$/i.test(info.mergeCommit?.oid ?? "")
  ) {
    die(`remote merge confirmation failed for ${repo}#${pr}: state, head or merge SHA does not match`);
  }
  return { mergeSha: info.mergeCommit!.oid! };
}

// ── STEP I canonical findings verification (v1.7.0) ─────────────────────────
//
// The governance ticket store is the canonical project-to-findings index:
// STEP E files every project finding as a ticket in tickets/governance/. An
// open (non-closed) high/urgent ticket that names the project is an unresolved
// Critical/High finding; absence of one (with a readable store) is independent
// evidence that the fresh review pass admits the project. Fail closed when the
// store is missing, unreadable or malformed rather than assuming no findings.
const TICKET_CLOSED_STATUSES = new Set(["done", "closed", "archived", "cancelled", "canceled"]);
const TICKET_BLOCKING_PRIORITIES = new Set(["high", "urgent"]);

function blockingFindingTickets(project: string): { verified: boolean; tickets: string[]; reason?: string } {
  const dir = join(process.cwd(), "tickets", "governance");
  if (!existsSync(dir)) {
    return { verified: false, tickets: [], reason: `tickets/governance not found at ${dir}` };
  }
  let files: string[];
  try {
    files = readdirSync(dir)
      .filter((n) => /^T-.*\.yaml$/.test(n))
      .sort();
  } catch (e) {
    return { verified: false, tickets: [], reason: `cannot read ticket store: ${(e as Error).message}` };
  }
  const escaped = project.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const mention = new RegExp(`(^|[^a-z0-9-])${escaped}([^a-z0-9-]|$)`);
  const tickets: string[] = [];
  for (const file of files) {
    let text: string;
    try {
      text = readFileSync(join(dir, file), "utf8");
    } catch (e) {
      return { verified: false, tickets: [], reason: `unreadable ticket ${file}: ${(e as Error).message}` };
    }
    const status = (text.match(/^status:\s*['"]?([A-Za-z0-9_-]+)/m)?.[1] ?? "").toLowerCase();
    const priority = (text.match(/^priority:\s*['"]?([A-Za-z0-9_-]+)/m)?.[1] ?? "").toLowerCase();
    if (!status || !priority) {
      return {
        verified: false,
        tickets: [],
        reason: `ticket ${file} missing status/priority — cannot verify findings`,
      };
    }
    if (TICKET_CLOSED_STATUSES.has(status)) continue;
    if (!TICKET_BLOCKING_PRIORITIES.has(priority)) continue;
    if (mention.test(text.toLowerCase())) tickets.push(file.replace(/\.yaml$/, ""));
  }
  return { verified: true, tickets };
}

/** Pull the global `--state-dir <abs>` / `--state-dir=<abs>` option out of argv
 *  (v1.5.0) before subcommand flag parsing. Relative or missing paths fail closed. */
function extractStateDir(argv: string[]): { rest: string[]; stateDir?: string } {
  const rest: string[] = [];
  let stateDir: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--state-dir" || a.startsWith("--state-dir=")) {
      const value = a === "--state-dir" ? argv[++i] : a.slice("--state-dir=".length);
      if (!value || !isAbsolute(value)) die("--state-dir requires an absolute path");
      stateDir = value;
    } else {
      rest.push(a);
    }
  }
  return { rest, stateDir };
}

const extracted = extractStateDir(process.argv.slice(2));
if (extracted.stateDir) STATE_DIR = extracted.stateDir;
const { cmd, flags } = parseArgs(extracted.rest);
const path = manifestPath(flags);

switch (cmd) {
  case "session-start": {
    const run = one(flags, "run");
    if (!run) die("session-start requires --run <id>");
    const atRaw = one(flags, "at");
    let startedAt: string;
    if (atRaw) {
      if (!Number.isFinite(Date.parse(atRaw))) die(`bad --at '${atRaw}' (expected ISO timestamp)`);
      startedAt = new Date(atRaw).toISOString();
    } else {
      startedAt = new Date().toISOString();
    }
    mkdirSync(STATE_DIR, { recursive: true });
    writeJsonAtomic(sessionStartPath(), {
      run,
      startedAt,
      host: hostname(),
      capturedAt: new Date().toISOString(),
    });
    // stdout is the machine-readable captured ISO so STEP 0 can pass it to stop-gate.
    console.log(startedAt);
    break;
  }

  case "init": {
    const run = one(flags, "run");
    if (!run) die("init requires --run <id>");
    mkdirSync(STATE_DIR, { recursive: true });
    const repos = flags.repo ?? ["."];
    const prerunHeads: Record<string, unknown> = {};
    for (const r of repos) {
      let branch = "?";
      try {
        branch = execFileSync("git", ["-C", r, "branch", "--show-current"], { encoding: "utf8" }).trim();
      } catch {
        /* non-repo path — recorded as unknown, not fatal */
      }
      prerunHeads[r] = { branch, head: gitHead(r) };
    }
    let started = new Date().toISOString();
    let startedSource = "init";
    if (existsSync(sessionStartPath())) {
      try {
        const ss = JSON.parse(readFileSync(sessionStartPath(), "utf8")) as {
          run?: unknown;
          startedAt?: unknown;
        };
        if (ss.run === run && typeof ss.startedAt === "string" && Number.isFinite(Date.parse(ss.startedAt))) {
          started = new Date(ss.startedAt).toISOString();
          startedSource = "session-start";
        }
      } catch {
        if (flags["require-session-start"]) die("session-start.json is unparsable — re-run session-start");
      }
    }
    if (flags["require-session-start"] && startedSource !== "session-start") {
      die(
        `init --require-session-start: no matching session-start capture for run '${run}' — ` +
          `run 'session-start --run ${run}' first`,
      );
    }
    const m: Manifest = {
      ledgerVersion: 2,
      run,
      started,
      startedSource,
      prerunHeads,
      mergedPRs: [],
      sanctionedRepairs: [],
      billingWallEvidence: [],
      skippedBudget: [],
      steps: [],
      projectReviews: [],
      gateChecks: [],
      scopeChecks: [],
      mergeIntents: [],
    };
    if (existsSync(path)) {
      // Date collision guard (T-20261130-002): one calendar date keys ONE plain
      // ledger. A second train must not shadow the first run's file — refuse with
      // the owning run named, or archive it aside under --force-rekey.
      let owner: string;
      try {
        const prior = JSON.parse(readFileSync(path, "utf8")) as { run?: unknown };
        owner = prior && typeof prior.run === "string" && prior.run ? prior.run : "(unidentified ledger)";
      } catch {
        owner = "(unidentified ledger)";
      }
      const dateUsed = one(flags, "date") ?? todayLocal();
      if (owner === run) {
        die(
          `manifest already exists at ${path} for run '${run}' — refusing to overwrite a live ledger ` +
            `(append with step/merge; move it aside if it is stale)`,
        );
      }
      if (flags["force-rekey"]) {
        const ownerSafe = owner === "(unidentified ledger)" ? "unknown-run" : owner.replace(/[^A-Za-z0-9._-]+/g, "-");
        const archive = `${path.replace(/\.json$/, "")}-${ownerSafe}.archived.json`;
        if (existsSync(archive)) {
          die(
            `--force-rekey: archive target already exists at ${archive} — move it aside first (archives are never overwritten)`,
          );
        }
        renameSync(path, archive);
        console.log(`✓ archived prior ledger: ${path} → ${archive} (owner run '${owner}')`);
      } else {
        die(
          `date collision: ${path} already belongs to run '${owner}' — a second train on the same date must not ` +
            `re-key it. Remedies: (1) init with an explicit suffix: --date ${dateUsed}-${run}; ` +
            `(2) archive-first: move the prior ledger to run-manifest-${dateUsed}-${owner}.archived.json, then init; ` +
            `(3) re-run with --force-rekey to archive the prior ledger automatically`,
        );
      }
    }
    writeManifest(path, m);
    console.log(`✓ manifest initialized: ${path} (${repos.length} repo(s))`);
    break;
  }

  case "step": {
    const m = readManifest(path);
    const step = one(flags, "step");
    const status = one(flags, "status");
    if (!step || !status) die("step requires --step <NAME> --status <begin|complete|failed|skipped-budget>");
    if (!["begin", "complete", "failed", "skipped-budget"].includes(status)) die(`bad status '${status}'`);
    const evidence = (flags.evidence ?? []).filter((e) => e.length > 0);
    if (status === "complete") {
      if (evidence.length === 0) {
        die(
          "step --status complete requires --evidence <path> [--evidence ...] — " +
            "a step completes only after its evidence exists",
        );
      }
      for (const e of evidence) {
        const full = isAbsolute(e) ? e : resolve(process.cwd(), e);
        if (!existsSync(full) || !statSync(full).isFile() || statSync(full).size === 0) {
          die(`step ${step} evidence missing or empty: ${e}`);
        }
      }
      const idx = COMPONENTS_BY_PROFILE.full.indexOf(step);
      if (idx > 0) {
        const prev = COMPONENTS_BY_PROFILE.full[idx - 1];
        const prevTerminal =
          m.steps.some(
            (r) =>
              (r as { step?: unknown }).step === prev &&
              ["complete", "failed", "skipped-budget"].includes(String((r as { status?: unknown }).status)),
          ) ||
          m.skippedBudget.some(
            (r) => (r as { step?: unknown }).step === prev && ((r as { project?: unknown }).project ?? null) === null,
          );
        if (!prevTerminal) {
          die(`step ${step} cannot complete before preceding ${prev} is terminal (complete/failed/skipped-budget)`);
        }
      }
      if (step === "STEP_C") {
        const date = one(flags, "date") ?? todayLocal();
        const report = resolve(process.cwd(), "docs", "reports", `${date}-project-review-daily.md`);
        const named = evidence.some((e) => (isAbsolute(e) ? resolve(e) : resolve(process.cwd(), e)) === report);
        if (!named) {
          die(
            `step STEP_C complete requires --evidence docs/reports/${date}-project-review-daily.md ` +
              `(collect the reviews and write the report before completing the step)`,
          );
        }
      }
    }
    const row: Record<string, unknown> = {
      step,
      status,
      at: new Date().toISOString(),
      reason: one(flags, "reason") ?? null,
    };
    if (evidence.length > 0) row.evidence = evidence;
    m.steps.push(row);
    writeManifest(path, m);
    console.log(`✓ step ${step} → ${status}`);
    break;
  }

  case "carryover": {
    const action = one(flags, "action") ?? "list";
    const state = readCarryover();
    if (action === "add") {
      const kind = one(flags, "kind");
      const subject = one(flags, "subject");
      const reason = one(flags, "reason");
      if (!kind || !subject || !reason) {
        die("carryover --action add requires --kind <kind> --subject <text> --reason <text>");
      }
      if (!/^[a-z0-9][a-z0-9-]*$/.test(kind)) die(`bad carryover --kind '${kind}'`);
      const createdAt = new Date().toISOString();
      const createdDate = one(flags, "date") ?? kstDate(createdAt);
      assertDateShape(createdDate, "carryover --date");
      const daysRaw = one(flags, "deadline-days") ?? "1";
      const deadlineDays = Number(daysRaw);
      if (!Number.isInteger(deadlineDays) || deadlineDays < 0 || deadlineDays > 60) {
        die(`bad --deadline-days '${daysRaw}' (integer 0..60)`);
      }
      const dueDate = addDays(createdDate, deadlineDays);
      const dateCompact = createdDate.replace(/-/g, "");
      const seq = state.items.filter((it) => it.id.startsWith(`C-${dateCompact}-`)).length + 1;
      const id = `C-${dateCompact}-${String(seq).padStart(2, "0")}`;
      const order = state.items.reduce((mx, it) => Math.max(mx, Number(it.order) || 0), 0) + 1;
      const item: CarryoverItem = {
        id,
        kind,
        subject,
        reason,
        createdAt,
        createdDate,
        deadlineDays,
        dueDate,
        order,
        status: "open",
      };
      state.items.push(item);
      state.updatedAt = createdAt;
      mkdirSync(STATE_DIR, { recursive: true });
      writeJsonAtomic(carryoverPath(), state);
      console.log(`✓ carryover added: ${id} (${kind}) due ${dueDate} (#${order})`);
      break;
    }
    if (action === "done") {
      const id = one(flags, "id");
      if (!id) die("carryover --action done requires --id <id>");
      const item = state.items.find((it) => it.id === id);
      if (!item) die(`carryover item '${id}' not found`);
      if (item.status !== "done") {
        item.status = "done";
        item.resolvedAt = new Date().toISOString();
        item.resolvedRun = one(flags, "run") ?? null;
        state.updatedAt = item.resolvedAt;
        mkdirSync(STATE_DIR, { recursive: true });
        writeJsonAtomic(carryoverPath(), state);
      }
      console.log(`✓ carryover resolved: ${id}`);
      break;
    }
    if (action === "list") {
      const asOfRaw = one(flags, "as-of") ?? kstDate();
      assertDateShape(asOfRaw, "carryover --as-of");
      const items = orderedCarryover(state.items, asOfRaw);
      if (flags.json) {
        console.log(
          JSON.stringify({ version: state.version, updatedAt: state.updatedAt, asOf: asOfRaw, items }, null, 2),
        );
      } else {
        if (items.length === 0) console.log("carryover: empty");
        for (const it of items) {
          console.log(
            `#${it.order} [${it.status}${it.overdue ? ",overdue" : ""}] due=${it.dueDate} ` +
              `${it.id} (${it.kind}) ${it.subject} — ${it.reason}`,
          );
        }
      }
      break;
    }
    die(`unknown carryover --action '${action}' (add|list|done)`);
    break;
  }

  case "scope-check": {
    const project = one(flags, "project");
    if (!project) die("scope-check requires --project <name>");
    if (!/^co-[a-z0-9-]{1,40}$/.test(project)) die(`bad project '${project}' (expected co-*)`);
    const root = one(flags, "root") ? resolve(one(flags, "root")!) : resolve(import.meta.dir, "..");
    const result = resolveScopeClosure(root, project);
    const m = readManifest(path);
    if (!Array.isArray(m.scopeChecks)) m.scopeChecks = [];
    m.scopeChecks.push({
      project,
      variant: result.variant || null,
      className: result.className,
      verdict: result.verdict,
      detail: result.detail,
      at: new Date().toISOString(),
    });
    writeManifest(path, m);
    if (result.verdict === "pass") {
      console.log(`✓ scope-check ${project}: ${result.detail}`);
      break;
    }
    console.error(`✗ scope-check ${project}: ${result.detail}`);
    console.error(
      `SKIP ${project} in STEP I and file a ticket (or declare an exclusion class in docs/scope-closure.json)`,
    );
    process.exit(1);
  }

  case "merge": {
    const m = readManifest(path);
    const pr = one(flags, "pr");
    const repo = one(flags, "repo");
    const sha = one(flags, "sha");
    if (!pr || !repo || !sha) die("merge requires --pr <n> --repo <name> --sha <sha>");
    if (!/^[0-9a-f]{40}$/.test(sha)) die(`sha '${sha}' must be a full lowercase git sha`);
    if (!/^[1-9][0-9]*$/.test(pr) || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo))
      die("merge requires positive PR number and owner/repo");
    const kind = one(flags, "kind") ?? "real";
    if (!["real", "wall-exception"].includes(kind)) die(`bad --kind '${kind}'`);
    if (!Array.isArray(m.mergeIntents))
      die("legacy ledger has no mergeIntents; start a new ledger before recording merges");
    const existing = (m.mergeIntents as MergeRow[]).find((x) => x.pr === pr && x.repo === repo);
    if (existing) {
      if (existing.sha !== sha || existing.kind !== kind) die(`conflicting merge intent for ${repo}#${pr}`);
      console.log(`= merge intent ${repo}#${pr} already recorded`);
      break;
    }
    if (kind === "wall-exception" && !one(flags, "evidence")) die("wall-exception intent requires evidence");
    m.mergeIntents.push({
      pr,
      repo,
      sha,
      kind,
      at: new Date().toISOString(),
      evidence: one(flags, "evidence") ?? null,
    });
    writeManifest(path, m);
    console.log(`✓ merge intent recorded: ${repo}#${pr} @ ${sha.slice(0, 10)} (${kind})`);
    break;
  }

  case "confirm-merge": {
    const m = readManifest(path);
    const pr = one(flags, "pr");
    const repo = one(flags, "repo");
    if (!pr || !repo || !Array.isArray(m.mergeIntents))
      die("confirm-merge requires --pr, --repo and a new-format ledger");
    const intent = (m.mergeIntents as MergeRow[]).find((r) => r.pr === pr && r.repo === repo);
    if (!intent) die(`no merge intent for ${repo}#${pr}`);
    const remote = remoteMerged(pr, repo, intent.sha);
    const existing = (m.mergedPRs as MergeRow[]).find((r) => r.pr === pr && r.repo === repo);
    if (existing) {
      if (existing.sha !== intent.sha || existing.mergeSha !== remote.mergeSha)
        die(`conflicting confirmed merge for ${repo}#${pr}`);
      console.log(`= confirmed merge ${repo}#${pr} already recorded`);
      break;
    }
    m.mergedPRs.push({
      ...intent,
      at: new Date().toISOString(),
      mergeSha: remote.mergeSha,
      order: m.mergedPRs.length + 1,
    });
    if (intent.kind === "wall-exception")
      m.billingWallEvidence.push({
        pr,
        repo,
        at: new Date().toISOString(),
        evidence: (intent as MergeRow & { evidence?: unknown }).evidence ?? null,
      });
    writeManifest(path, m);
    console.log(`✓ remote merge confirmed: ${repo}#${pr} @ ${remote.mergeSha}`);
    break;
  }

  case "skip": {
    const m = readManifest(path);
    const step = one(flags, "step");
    const reason = one(flags, "reason");
    if (!step || !reason) die("skip requires --step <NAME> --reason <text>");
    m.skippedBudget.push({ step, reason, project: one(flags, "project") ?? null, at: new Date().toISOString() });
    writeManifest(path, m);
    console.log(`✓ skip recorded: ${step} — ${reason}`);
    break;
  }

  case "repair": {
    const m = readManifest(path);
    const file = one(flags, "file");
    const reason = one(flags, "reason");
    if (!file || !reason) die("repair requires --file <path> --reason <text>");
    m.sanctionedRepairs.push({ file, reason, at: new Date().toISOString() });
    writeManifest(path, m);
    console.log(`✓ sanctioned repair recorded: ${file}`);
    break;
  }

  case "review": {
    const m = readManifest(path);
    const project = one(flags, "project");
    const tier = one(flags, "tier");
    const outcome = one(flags, "outcome");
    if (!project || !tier || !outcome) die("review requires --project <name> --tier <tier> --outcome <pass|fail>");
    if (!["baseline-only", "scoped", "full"].includes(tier)) die(`bad --tier '${tier}'`);
    if (!["pass", "fail"].includes(outcome)) die(`bad --outcome '${outcome}'`);
    m.projectReviews.push({
      project,
      tier,
      outcome,
      basis: one(flags, "basis") ?? null,
      at: new Date().toISOString(),
    });
    writeManifest(path, m);
    console.log(`✓ review recorded: ${project} (${tier}, ${outcome})`);
    break;
  }

  case "gate-step-i": {
    const m = readManifest(path);
    const projects = flags.project ?? [];
    const bases = flags.basis ?? [];
    if (projects.length !== bases.length) {
      die("gate-step-i requires PAIRED --project <p> --basis <head> flags (one pair per wave project)");
    }
    const windowRaw = one(flags, "window-days") ?? "2";
    const windowDays = Number(windowRaw);
    if (!Number.isFinite(windowDays) || windowDays < 0) die(`bad --window-days '${windowRaw}'`);
    const windowMs = windowDays * 24 * 60 * 60 * 1000;
    const nowMs = Date.now();

    if (projects.length === 0) {
      // Zero projects: the gate ran and found nothing to admit — still one
      // explicit row (a gate that does not fire still writes a row), exit 0.
      m.gateChecks.push({
        gate: STEP_I_GATE,
        project: "(none)",
        verdict: "pass",
        detail: `not-applicable — no projects submitted (window ${windowDays}d); gate evaluated, nothing to admit`,
        at: new Date().toISOString(),
      });
      writeManifest(path, m);
      console.log("✓ gate-step-i: no projects submitted — not-applicable gateChecks row written (exit 0)");
      break;
    }

    let failed = 0;
    for (let i = 0; i < projects.length; i++) {
      const project = projects[i];
      const basis = (bases[i] ?? "").trim().toLowerCase();
      const reviews = m.projectReviews.filter((r) => (r as { project?: unknown }).project === project) as Array<{
        outcome?: unknown;
        basis?: unknown;
        at?: unknown;
      }>;
      if (Array.isArray(m.mergeIntents)) {
        // Consult recent runs, but do not silently turn review history into
        // evidence that there are no later open Critical/High findings. Until
        // a canonical findings source exists, new runs fail closed below.
        const files = existsSync(STATE_DIR)
          ? readdirSync(STATE_DIR).filter((n) => /^run-manifest-\d{4}-\d\d-\d\d(?:-[^.]+)?\.json$/.test(n))
          : [];
        for (const file of files) {
          if (join(STATE_DIR, file) === path) continue;
          try {
            const prior = JSON.parse(readFileSync(join(STATE_DIR, file), "utf8")) as Manifest;
            if (schemaProblems(prior).length) continue;
            for (const row of prior.projectReviews as Array<{
              project?: unknown;
              outcome?: unknown;
              basis?: unknown;
              at?: unknown;
            }>) {
              const at = typeof row.at === "string" ? Date.parse(row.at) : NaN;
              if (row.project === project && Number.isFinite(at) && at <= nowMs && nowMs - at <= windowMs)
                reviews.push(row);
            }
          } catch {
            /* An unreadable historical ledger is not evidence. */
          }
        }
        reviews.sort((a, b) => Date.parse(String(a.at)) - Date.parse(String(b.at)));
      }
      const latest = reviews[reviews.length - 1];
      let verdict: "pass" | "fail";
      let detail: string;
      if (!latest) {
        verdict = "fail";
        detail = "no projectReviews row for this project — STEP E never recorded a review pass";
      } else if (latest.outcome !== "pass") {
        verdict = "fail";
        detail = `latest review outcome '${String(latest.outcome)}' is not 'pass' (unresolved findings block admission)`;
      } else {
        const rowBasis = typeof latest.basis === "string" ? latest.basis.trim().toLowerCase() : "";
        const basisMatch = rowBasis !== "" && rowBasis === basis;
        const ageMs =
          typeof latest.at === "string" && Number.isFinite(Date.parse(latest.at)) ? nowMs - Date.parse(latest.at) : NaN;
        if (basisMatch) {
          // Same HEAD the review passed on — fresh regardless of row age
          // (test (b): a 2-night-old pass on the same HEAD admits).
          verdict = "pass";
          detail = `fresh pass: basis matches ledger review HEAD ${rowBasis.slice(0, 10) || "(recorded)"}`;
        } else if (Number.isNaN(ageMs)) {
          verdict = "fail";
          detail = "latest pass row carries no parsable timestamp — freshness cannot be proven";
        } else {
          const ageDays = Math.max(ageMs, 0) / (24 * 60 * 60 * 1000); // negative skew clamps to "just now"
          if (ageMs <= windowMs) {
            verdict = "pass";
            detail =
              `fresh pass: review ${ageDays.toFixed(1)}d old, within window ${windowDays}d; ` +
              `basis differs (ledger ${rowBasis.slice(0, 10) || "(none)"} vs submitted ${basis.slice(0, 10)})`;
          } else {
            verdict = "fail";
            detail =
              `stale: basis mismatch (ledger ${rowBasis.slice(0, 10) || "(none)"} vs submitted ${basis.slice(0, 10)}) ` +
              `and review ${ageDays.toFixed(1)}d old exceeds window ${windowDays}d`;
          }
        }
      }
      if (verdict === "pass" && Array.isArray(m.mergeIntents)) {
        // A ledger pass only describes findings at review time, not findings
        // discovered afterward. Independently verify the canonical findings
        // source (tickets/governance: non-closed high/urgent tickets naming the
        // project) — v1.7.0; an absent/unreadable store fails closed.
        const findings = blockingFindingTickets(project);
        if (!findings.verified) {
          verdict = "fail";
          detail = `review found (${detail}), but current unresolved Critical/High findings cannot be independently verified (${findings.reason})`;
        } else if (findings.tickets.length > 0) {
          verdict = "fail";
          detail = `review found (${detail}), but unresolved high/urgent governance finding ticket(s) name this project: ${findings.tickets.join(", ")}`;
        }
      }
      if (verdict === "pass" && Array.isArray(m.scopeChecks)) {
        const rows = m.scopeChecks.filter((r) => (r as { project?: unknown }).project === project) as Array<{
          verdict?: unknown;
          detail?: unknown;
        }>;
        const scope = rows[rows.length - 1];
        if (!scope) {
          verdict = "fail";
          detail = "scope closure: no scope-check row for this project — run scope-check before gate-step-i";
        } else if (scope.verdict !== "pass") {
          verdict = "fail";
          detail = `scope closure: ${String(scope.detail ?? "scope-check failed")}`;
        }
      }
      m.gateChecks.push({
        gate: STEP_I_GATE,
        project,
        verdict,
        detail,
        at: new Date().toISOString(),
      });
      if (verdict === "fail") failed++;
      console.log(`${verdict === "pass" ? "✓" : "✗"} gate-step-i ${project}: ${verdict} — ${detail}`);
    }
    writeManifest(path, m);
    if (failed > 0) {
      console.error(
        `✗ gate-step-i: ${failed}/${projects.length} project(s) lack a fresh review pass — ` +
          `SKIP those projects tonight (skip --step STEP_I), waves defer per carried-wave-first (R7)`,
      );
      process.exit(1);
    }
    console.log(`✓ gate-step-i: ${projects.length}/${projects.length} project(s) admitted on fresh review passes`);
    break;
  }

  case "verify": {
    // Date-family scan (T-20261130-002). The plain ledger stays STRICT — it is the
    // live file the merge predicate relies on, so unparsable/schema-invalid plain
    // exits 2 exactly as v1.0.0 did. Siblings (explicit-suffix runs and .archived
    // archives) contribute when valid; a broken sibling is reported and excluded,
    // never fatal to the night it merely corroborates.
    const date = one(flags, "date") ?? todayLocal();
    const plainPath = join(STATE_DIR, `run-manifest-${date}.json`);
    const members: FamilyMember[] = familyPaths(date)
      .filter((p) => existsSync(p))
      .map((p) => {
        let m: Manifest | undefined;
        let unparsable: string | undefined;
        try {
          m = JSON.parse(readFileSync(p, "utf8")) as Manifest;
          if (!m || typeof m !== "object" || Array.isArray(m)) {
            m = undefined;
            unparsable = "ledger is not a JSON object";
          }
        } catch (e) {
          unparsable = (e as Error).message;
        }
        return { path: p, name: p.slice(STATE_DIR.length + 1), plain: p === plainPath, m, problems: [], unparsable };
      });
    if (members.length === 0) die(`no manifest at ${plainPath} — run 'init' first`);

    const plainMember = members.find((f) => f.plain);
    if (plainMember) {
      if (plainMember.unparsable) {
        console.error(`✗ manifest schema verify FAILED (${plainMember.path}): unparsable — ${plainMember.unparsable}`);
        process.exit(2);
      }
      plainMember.problems = schemaProblems(plainMember.m!);
      if (plainMember.problems.length > 0) {
        console.error(`✗ manifest schema verify FAILED (${plainMember.path})`);
        for (const p of plainMember.problems) console.error(`   - ${p}`);
        process.exit(2);
      }
    }
    for (const f of members) {
      if (f.plain) continue;
      if (f.unparsable) {
        console.error(`⚠ sibling ${f.name} unparsable — excluded from the date family (${f.unparsable})`);
        continue;
      }
      f.problems = schemaProblems(f.m!);
      if (f.problems.length > 0) {
        console.error(
          `⚠ sibling ${f.name} failed schema verify — excluded from the date family (${f.problems.join("; ")})`,
        );
      }
    }
    const valid = members.filter((f) => f.m && f.problems.length === 0);
    if (valid.length === 0) {
      console.error(
        `✗ manifest schema verify FAILED (${plainPath}): no parsable, schema-valid ledger in the date family ` +
          `(${members.length} file(s) scanned)`,
      );
      process.exit(2);
    }

    // Historic inspection must be explicit. Without this rule deleting both
    // the version discriminator and mergeIntents would downgrade a new run.
    const actual = valid.find((f) => f.path === path);
    if ((!actual || actual.m!.ledgerVersion !== 2) && !flags["legacy-read-only"]) {
      die("current ledger is not version 2: --legacy-read-only is reserved for historical inspection", 2);
    }

    // --require-merged — ANY family member may satisfy it.
    let mergedArm = "";
    if (flags["require-merged"]) {
      const current = valid.find((f) => f.path === path);
      if (current?.m!.ledgerVersion === 2 && Array.isArray(current.m!.mergeIntents)) {
        const intents = current.m!.mergeIntents as MergeRow[];
        const merges = current.m!.mergedPRs as MergeRow[];
        for (const intent of intents) {
          const row = merges.find((r) => r.pr === intent.pr && r.repo === intent.repo);
          if (!row || row.sha !== intent.sha || !row.mergeSha)
            die(`unresolved merge intent: ${intent.repo}#${intent.pr}`, 3);
          const remote = remoteMerged(intent.pr, intent.repo, intent.sha);
          if (remote.mergeSha !== row.mergeSha) die(`remote merge SHA changed: ${intent.repo}#${intent.pr}`, 3);
        }
        for (const row of merges) {
          if (!intents.some((r) => r.pr === row.pr && r.repo === row.repo && r.sha === row.sha))
            die(`confirmed merge has no intent: ${row.repo}#${row.pr}`, 3);
        }
        mergedArm = `this run: ${merges.length} remote-confirmed merge(s), ${intents.length} reconciled intent(s)`;
      } else {
        if (!flags["legacy-read-only"])
          die("current ledger is not version 2: use --legacy-read-only only for historical inspection", 2);
        const hit = valid.find((f) => f.m!.mergedPRs.length > 0);
        if (!hit) {
          console.error(
            `✗ manifest has zero mergedPRs rows across the whole date family while --require-merged was passed ` +
              `(${plainPath}; ${valid.length} valid member(s))`,
          );
          process.exit(3);
        }
        mergedArm = `satisfied by ${hit.name} (${hit.m!.mergedPRs.length} merge(s))`;
      }
    }

    // §4.2 — one STEP I gate row per reviewed project (minus STEP I skips); the
    // arithmetic is per-ledger coherent, so ANY single member may satisfy it.
    const selected = valid.find((f) => f.path === path);
    if (selected && Array.isArray(selected.m!.mergeIntents)) {
      const ledger = selected.m!;
      const projectNames = new Set(
        ledger.projectReviews.map((r) => (r as { project?: string }).project).filter(Boolean),
      );
      for (const project of projectNames) {
        const skipped = ledger.skippedBudget.some(
          (r) =>
            (r as { step?: string; project?: string }).step === "STEP_I" &&
            (r as { project?: string }).project === project,
        );
        const rows = ledger.gateChecks.filter(
          (r) =>
            (r as { gate?: string; project?: string }).gate === STEP_I_GATE &&
            (r as { project?: string }).project === project,
        ) as Array<{ verdict?: string }>;
        if (!skipped && rows.at(-1)?.verdict !== "pass")
          die(`STEP I coverage missing passing gate or project-specific skip: ${project}`, 4);
      }
    }
    const gateArms = valid.map((f) => ({ f, cov: gateCoverage(f.m!) }));
    // The legacy arithmetic remains only for historical ledgers. New runs are
    // checked by identity and verdict above, against this run alone.
    if (selected && Array.isArray(selected.m!.mergeIntents)) {
      const n = new Set(selected.m!.projectReviews.map((r) => (r as { project?: string }).project).filter(Boolean))
        .size;
      gateArms.splice(0, gateArms.length, { f: selected, cov: { gated: n, expected: n } });
    }
    const gateHit = gateArms.find((x) => x.cov.gated >= x.cov.expected);
    if (!gateHit) {
      console.error(
        `✗ STEP I gate coverage FAILED across the date family (${plainPath}): no family member carries enough ` +
          `${STEP_I_GATE} rows for its reviewed projects — the pre-review gate did not run per project`,
      );
      for (const x of gateArms) {
        console.error(
          `   - ${x.f.name}: ${x.cov.gated} project(s) carry a ${STEP_I_GATE} row, ${x.cov.expected} expected`,
        );
      }
      process.exit(4);
    }
    const gateArmText =
      `${gateHit.cov.gated}/${gateHit.cov.expected} project(s) gate-covered — ` +
      `satisfied by ${gateHit.f.name} (run '${String(gateHit.f.m!.run)}')`;

    // §4.3 change 1 — component coverage as the UNION across the family (only
    // when a profile is named).
    const profile = one(flags, "profile");
    let componentArmText = "";
    if (profile !== undefined) {
      const components = COMPONENTS_BY_PROFILE[profile];
      if (!components) die(`bad --profile '${profile}' (full|fast)`);
      const coveredBy = new Map<string, string[]>(components.map((c) => [c, []]));
      const profileMembers = selected && Array.isArray(selected.m!.mergeIntents) ? [selected] : valid;
      for (const f of profileMembers) {
        const terminalSteps = Array.isArray(f.m!.mergeIntents)
          ? f.m!.steps.filter((row) =>
              ["complete", "skipped-budget"].includes(String((row as { status?: unknown }).status)),
            )
          : f.m!.steps;
        const recorded = new Set(
          [...terminalSteps, ...f.m!.skippedBudget.filter((row) => !(row as { project?: unknown }).project)].map(
            (row) => (row as { step?: unknown }).step,
          ),
        );
        for (const c of components) if (recorded.has(c)) coveredBy.get(c)!.push(f.name);
      }
      const uncovered = components.filter((c) => coveredBy.get(c)!.length === 0);
      if (uncovered.length > 0) {
        console.error(
          `✗ component coverage FAILED (${plainPath}, profile ${profile}): ${uncovered.length} component(s) of ` +
            `${components.length} have neither a steps row nor a skippedBudget row in ANY of the ` +
            `${valid.length} date-family ledger(s): ${uncovered.join(", ")}`,
        );
        process.exit(5);
      }
      const contributors = valid
        .map((f) => ({ name: f.name, n: components.filter((c) => coveredBy.get(c)!.includes(f.name)).length }))
        .filter((x) => x.n > 0)
        .map((x) => `${x.name} (${x.n}/${components.length})`)
        .join(", ");
      componentArmText =
        `${components.length}/${components.length} component(s) covered ` + `(union across family: ${contributors})`;
    }

    // §4.3 change 2 — missed nights as family existence (only when a window is named).
    const nightsRaw = one(flags, "nights");
    let nightsArmText = "";
    if (nightsRaw !== undefined) {
      const nights = Number(nightsRaw);
      if (!Number.isInteger(nights) || nights < 0) die(`bad --nights '${nightsRaw}'`);
      const missing: string[] = [];
      const proven: string[] = [];
      for (const d of scheduledNightsBefore(date, nights)) {
        const hit = familyPaths(d).find((p) => existsSync(p));
        if (!hit) missing.push(d);
        else proven.push(`${d} ← ${hit.slice(STATE_DIR.length + 1)}`);
      }
      if (missing.length > 0) {
        console.error(
          `✗ missed-night check FAILED (${plainPath}): ${missing.length} scheduled night(s) before ${date} have no ` +
            `run manifest in their date family: ${missing.join(", ")} (schedule Monday to Friday)`,
        );
        process.exit(6);
      }
      nightsArmText = `${nightsRaw} scheduled night(s) present: ${proven.join(", ")}`;
    }

    const runLabel = (f: FamilyMember): string =>
      f.m && typeof f.m.run === "string" && f.m.run ? ` (run '${f.m.run}')` : "";
    // Row counts over the family union (v1.1.0 keeps them in the summary);
    // merges deduped by repo#pr so a PR recorded in two family ledgers counts once.
    const distinctMerges = new Set(
      valid.flatMap((f) =>
        f.m!.mergedPRs.map((r) => `${(r as { repo?: unknown }).repo}#${(r as { pr?: unknown }).pr}`),
      ),
    ).size;
    const rows = (arr: "sanctionedRepairs" | "skippedBudget" | "projectReviews" | "gateChecks"): number =>
      valid.reduce((n, f) => n + f.m![arr].length, 0);
    console.log(
      `✓ manifest verify passed: date family ${members.length} file(s) — ` +
        members.map((f) => `${f.name}${runLabel(f)}${valid.includes(f) ? "" : " (excluded)"}`).join(", "),
    );
    console.log(`  · schema: ${valid.length}/${members.length} valid`);
    console.log(
      `  · rows: ${distinctMerges} distinct merge(s), ${rows("skippedBudget")} skip(s), ` +
        `${rows("sanctionedRepairs")} repair(s), ${rows("projectReviews")} review(s), ` +
        `${rows("gateChecks")} gate check(s)`,
    );
    if (mergedArm) console.log(`  · require-merged: ${mergedArm}`);
    console.log(`  · gate coverage: ${gateArmText}`);
    if (componentArmText) console.log(`  · profile ${profile}: ${componentArmText}`);
    if (nightsArmText) console.log(`  · ${nightsArmText}`);
    break;
  }

  default:
    die(
      `unknown command '${cmd}' (session-start|init|step|carryover|scope-check|merge|confirm-merge|skip|repair|review|gate-step-i|verify)`,
    );
}
