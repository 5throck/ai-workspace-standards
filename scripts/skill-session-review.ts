// @version 1.5.2
// v1.5.2 (2026-12-22, spec docs/designs/2026-12-22-runner-automation-reliability-design.md):
//           default-branch guard admits a detached HEAD that points at the fetched
//           origin default branch commit (origin/main or origin/master). The batch
//           runner's isolated per-run worktree starts detached at origin/main (the
//           shared root already owns branch main); its final dev-sync must write the
//           previous-day aggregate. Detached HEADs not identical to the origin default
//           commit still fail closed (detached_head), and non-default branches still
//           refuse (not_default_branch) — one writer per date on the default branch.
// v1.5.1 (2026-12-14, U-20261214-001 + U-20261214-003): (1) aggregate
//           re-derivation preserves what an earlier run wrote — when a re-run
//           derives NO structural findings, the `## Structural Findings
//           (session-modified skills)` section of the prior same-date block is
//           carried forward verbatim instead of being dropped (the touched-skill
//           set is recomputed from the working tree on every run, so a re-run
//           after the change is committed sees an empty set); a block that DOES
//           have findings never duplicates the carried section. Appended
//           non-block text was already preserved and stays untouched.
//           (2) The governance-record version-mention check applies only when
//           the record actually carries a `## Changelog` or `## Version
//           History` heading — the generator writes neither, so 108/109 records
//           used to WARN on every touch, hiding a record that genuinely omits a
//           version bump; records without such a section now report at most one
//           INFO line per run.
// v1.5.0 (2026-12-14, spec docs/designs/2026-12-14-skill-review-single-writer-design.md,
//           T-20261207-010 + T-20261207-015 follow-up): ONE WRITER, ONE FILE PER
//           DATE. The v1.4.x write is idempotent per (date, branch) but still
//           lets N parallel branches read-modify-write the same
//           memory/skill-review/<date>.md region, so each parallel merge
//           conflicts (2026-12-07 held 54 blocks). The script is now
//           REPORT-ONLY by default: it parses evidence, derives symptoms, runs
//           the structural checks, and emits console/JSON output without
//           creating, modifying, or deleting anything under memory/skill-review/.
//           `--aggregate` opts into the single write and fails closed (exit 2)
//           unless HEAD is the repository default branch (main/master, with
//           origin/HEAD corroboration when it resolves). The aggregate target is
//           `--date D` when supplied, otherwise the PREVIOUS local day — never
//           "today". Aggregation collapses every generated block for that date
//           into one block at the first block's position, deletes the later
//           same-date segments with their preceding separator, keeps every other
//           segment byte-identical, harvests human triage from ALL same-date
//           blocks (first non-empty value in file order wins), and reports
//           created|collapsed|appended|unchanged. Idempotent and byte-stable: a
//           second run over unchanged inputs writes nothing. An append to a file
//           that already ends on a `---` separator reuses it instead of emitting
//           a second one (`---\n\n---\n\n#`, which left an empty segment). The
//           generated block keeps the H1 + attribution header
//           evaluateSkillReviewAppend pins and carries a date-only marker `<!--
//           skill-session-review:block date=<date> aggregate=1 -->`. `--branch` /
//           SKILL_SESSION_REVIEW_BRANCH stay accepted but affect only the
//           report-only diagnostic and the JSON branch field. Exit codes: 0 ok,
//           1 internal error, 2 aggregate authorization/date refusal.
// v1.4.1 (2026-12-07, T-20261207-015): marker placement aligned with the
//           merge-gate carve-out that landed under T-20261207-010 (merge-gate
//           v1.3.0 evaluateSkillReviewAppend): the generated block's FIRST
//           content line must be `# Skill Session Review — <date>`, so the
//           identity marker moves below the H1 + attribution header (v1.4.0
//           put it first, which the gate reads as not_generated_block). The
//           segment regex is re-anchored at the H1 and cannot cross a `---`
//           boundary, so replacement still targets exactly this branch's block.
//           Cross-check tests feed the block through evaluateSkillReviewAppend.
// v1.4.0 (2026-12-07, T-20261207-015): the memory write is IDEMPOTENT per
//           (date, branch). v1.3.1 appended a fresh block on every run, so one
//           file accumulated 20 identical blocks in a day (observed
//           2026-12-07); because memory/skill-review/** is a protected path
//           with no merge-gate carve-out (T-20261207-010), every /sync mutated
//           a protected file and held its PR. Each block now carries
//           `<!-- skill-session-review:block date=<date> branch=<branch> -->`
//           inside it and a re-run REPLACES its own marker-keyed segment in
//           place; a different branch's segment is never touched. Filled human
//           triage (diagnosis/candidate) inside the replaced segment is carried
//           forward, and triaged entries no longer derived are kept verbatim.
//           The H1 + `> Auto-generated by ...` header stays FIRST and unchanged
//           because T-20261207-010's merge-gate carve-out (v1.3.0,
//           evaluateSkillReviewAppend) requires the added block's first content
//           line to be that H1; the marker follows the header.
// v1.3.1 (2026-12-05, CodeQL js/incomplete-sanitization):
//           the observed_symptom.description YAML string escaped `"` without first
//           escaping `\`, so a description ending in a backslash could swallow the
//           closing quote; escapeQuotedString() (helpers/sanitize-strings.ts) escapes
//           backslashes first.
// v1.3.0 (2026-10-31, spec docs/designs/2026-10-31-template-security-hardening-design.md
//           R2.1, U-20261031-001): input handling hardening — (1) touched skill names must
//           match SKILL_NAME_RE (^[A-Za-z0-9][A-Za-z0-9._-]*$); non-conforming names are
//           WARN-skipped and never reach any downstream check; (2) the metadata.triggers
//           `bun -e` payload is a constant (TRIGGERS_READ_PAYLOAD) — the SKILL.md path now
//           arrives as a positional argv element instead of being interpolated into the JS
//           string (a `'` in a name previously broke out of the JS literal and executed);
//           (3) manifestVersion() regex-escapes the name (defense in depth). CLI surface
//           and behavior for conforming names unchanged; main flow wrapped in
//           import.meta.main so the helpers are importable for tests.
// v1.2.0 (2026-10-08, skill-graph v2 E3, design docs/designs/2026-10-08-skill-graph-v2-scoped-identity-design.md):
//           parseSkillsUsed/SkillEvidence/USAGES/OUTCOMES extracted verbatim to scripts/lib/skills-used.ts
//           (shared with generate-skill-graph.ts); this script imports them. No behaviour change.
// v1.1.0: fix(reporting) — Q3 2026 skill review findings: (1) renderMarkdown now
//           distinguishes "no evidence" from "evidence parsed, zero symptoms
//           classified" instead of always claiming the section is absent/empty;
//           (2) parseSkillsUsed dedupes the tail section by prefix so the final
//           `## Skills Used` body is parsed once, not twice (identity comparison
//           never fired because the tail match extends past the `---` boundary).
//           Evidence schema, classifier, and CLI surface unchanged.
//           Design doc: docs/designs/2026-09-20-skill-session-review-reporting-fixes-design.md
// feat(skills): session-evidence skill review loop (SkillHone-inspired).
// Design doc: docs/designs/2026-09-06-skill-session-review-design.md
//
// Parses the `## Skills Used` structured evidence in memory/YYYY-MM-DD.md plus
// git skill-file changes, then generates Observed Symptom + Evidence records
// to memory/skill-review/YYYY-MM-DD.md. Diagnosis / candidate blocks are left
// EMPTY — they are filled at human triage time (PM / lifecycle-manager).
// This script never modifies skills; it accumulates evidence only.
//
// Also performs structural checks on skills modified this session:
//   - SKILL.md version vs docs/VERSION_MANIFEST.md
//   - governance record (docs/lifecycle/skills/<name>.md) Changelog touched
//   - description-vs-triggers keyword consistency
//   - re-runs skill-dependency-analysis.ts --skill <name> per touched skill
//
// Usage:
//   bun scripts/skill-session-review.ts                    # today, report-only
//   bun scripts/skill-session-review.ts --date 2026-09-06
//   bun scripts/skill-session-review.ts --json             # machine-readable
//   bun scripts/skill-session-review.ts --dry-run          # no file writes
//   bun scripts/skill-session-review.ts --aggregate        # write YESTERDAY's aggregate (default branch only)
//   bun scripts/skill-session-review.ts --aggregate --date 2026-12-14
//
// Write mode (v1.5.0, single writer): only `--aggregate` writes, and only when
// HEAD is the default branch. The file holds exactly ONE generated block per
// date, keyed by its `# Skill Session Review — <date>` heading. Aggregation
// replaces the first same-date block in place, collapses later same-date blocks
// into it, and never touches another date's block or hand-written prose.
//
// Exit codes: 0 always for evidence-accumulation issues (WARN-only by design,
// ADR-0055 WARN-first playbook); 1 on internal errors only; 2 when an
// `--aggregate` run is refused (non-default branch, detached HEAD, or an
// invalid --date). A refusal never creates, truncates, or partially writes.
import { $ } from "bun";
import * as fs from "node:fs";
import * as path from "node:path";
import { parseSkillsUsed, type SkillEvidence } from "./lib/skills-used.ts";
import { localDateISO } from "./lib/local-date.ts";
import { escapeQuotedString } from "./helpers/sanitize-strings.ts";

const VERSION = "1.5.2";
const GREEN = "\x1b[32m";
const YELLOW = "\x1b[33m";
const CYAN = "\x1b[36m";
const RESET = "\x1b[0m";

const args = process.argv.slice(2);
const JSON_MODE = args.includes("--json");
const DRY_RUN = args.includes("--dry-run");
/** v1.5.0: opt into the single-writer aggregate. Default is report-only. */
const AGGREGATE = args.includes("--aggregate");
const BRANCH_ENV = "SKILL_SESSION_REVIEW_BRANCH";
const branchArgIdx = args.indexOf("--branch");
const BRANCH_ARG = branchArgIdx !== -1 ? (args[branchArgIdx + 1] ?? "") : "";
const dateArgIdx = args.indexOf("--date");
/**
 * v1.5.0: the aggregate target defaults to the PREVIOUS local day (the nightly
 * runner's close-out sync reports on the day whose evidence is complete), while
 * the report-only default stays "today" (a feature-branch sync reports on the
 * evidence it just wrote). An invalid --date refuses in aggregate mode and
 * falls back to the default otherwise.
 */
const DATE_ARG = dateArgIdx !== -1 && args[dateArgIdx + 1] ? args[dateArgIdx + 1]! : "";
const date = DATE_ARG || (AGGREGATE ? previousLocalDateISO() : localDateISO());

/** Local calendar date `YYYY-MM-DD` for the previous day. */
export function previousLocalDateISO(now: Date = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  d.setDate(d.getDate() - 1);
  return localDateISO(d);
}

/** True when `value` is `YYYY-MM-DD` AND a date that exists on the calendar. */
export function isRealCalendarDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const dt = new Date(year, month - 1, day);
  return dt.getFullYear() === year && dt.getMonth() === month - 1 && dt.getDate() === day;
}

/**
 * Resolve the aggregate target date: `--date D` when supplied (validated), the
 * previous local day otherwise. Never "today" (design 2026-12-14 §Mode split).
 */
export function resolveAggregateTargetDate(
  dateArg: string,
  now: Date = new Date(),
): { ok: true; date: string } | { ok: false; why: string } {
  const raw = dateArg.trim();
  if (!raw) return { ok: true, date: previousLocalDateISO(now) };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return { ok: false, why: "date_malformed" };
  if (!isRealCalendarDate(raw)) return { ok: false, why: "date_not_calendar_date" };
  return { ok: true, date: raw };
}

const SYMPTOM_TYPES = new Set([
  "description_trigger_mismatch",
  "missing_procedure",
  "repeated_manual_intervention",
  "outcome_failure",
]);

export interface ReviewRecord {
  skill: string;
  observed_symptom: { type: string; description: string };
  evidence: { sessions: number; occurrences: number; sessions_list: string[] };
  diagnosis: { likely_cause: string };
  candidate: {
    priority: string;
    confidence: string;
    suggested_action: string;
    status: string;
  };
}

function localSkillNames(): Set<string> {
  const names = new Set<string>();
  for (const dir of ["skills", path.join(".agents", "skills")]) {
    const p = path.join(import.meta.dir, "..", dir);
    if (!fs.existsSync(p)) continue;
    for (const e of fs.readdirSync(p, { withFileTypes: true })) {
      if (e.isDirectory() && fs.existsSync(path.join(p, e.name, "SKILL.md"))) {
        names.add(e.name);
      }
    }
  }
  return names;
}

// ── 1. Parse `## Skills Used` — see scripts/lib/skills-used.ts (shared parser) ──

// ── 2. Derive Observed Symptoms from evidence ────────────────────────────────
function deriveSymptoms(evidence: SkillEvidence[]): Map<string, ReviewRecord> {
  const records = new Map<string, ReviewRecord>();
  const add = (skill: string, type: string, description: string) => {
    const key = `${skill}::${type}`;
    const existing = records.get(key);
    if (existing) {
      existing.evidence.occurrences += 1;
      if (!existing.evidence.sessions_list.includes(date)) {
        existing.evidence.sessions_list.push(date);
      }
      existing.evidence.sessions = existing.evidence.sessions_list.length;
    } else {
      records.set(key, {
        skill,
        observed_symptom: { type, description },
        evidence: { sessions: 1, occurrences: 1, sessions_list: [date] },
        diagnosis: { likely_cause: "" },
        candidate: { priority: "", confidence: "", suggested_action: "", status: "proposed" },
      });
    }
  };

  for (const e of evidence) {
    if (e.outcome === "failed" || e.outcome === "abandoned") {
      add(e.skill, "outcome_failure", `Session ${date}: skill used with outcome=${e.outcome}`);
    }
    for (const obs of e.observations) {
      // Classification heuristic (structural keyword match, WARN-class —
      // misclassification is corrected at triage, not automated away).
      const lower = obs.toLowerCase();
      const type = /manual(ly)?|by hand|separate(ly)? search|workaround/.test(lower)
        ? "repeated_manual_intervention"
        : /no procedure|lacks?a (step|procedure)|missing step/.test(lower)
          ? "missing_procedure"
          : /trigger|should have (used|matched)|wrong skill|didn'?t fire/.test(lower)
            ? "description_trigger_mismatch"
            : null;
      if (type) add(e.skill, type, obs);
    }
  }
  return records;
}

// ── 3. Structural checks on skills modified this session ────────────────────

// U-20261031-001 (design R2.1): touched skill names come from `git status`
// output — a hostile working-tree directory name (quotes, `$()`, whitespace)
// must never reach a command string or regex. The allowlist accepts exactly
// what legitimate skill directory names in this workspace look like:
// kebab-case ASCII (dots, underscores, dashes allowed after the first char).
// A failing name is WARN-skipped and excluded from every downstream check.
export const SKILL_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

// U-20261031-001 (design R2.1): the JavaScript executed by `bun -e` is a
// CONSTANT — no part of a skill name is ever interpolated into it. The
// SKILL.md path is passed as a positional argument and read from
// process.argv[1] inside the payload (Bun `$` passes the interpolated chunk
// as one shell-escaped argv element).
export const TRIGGERS_READ_PAYLOAD =
  "const m=require('js-yaml');const f=require('fs');const p=process.argv[1];const t=f.readFileSync(p,'utf8');const fm=t.split('---')[1];const y=m.load(fm);console.log(JSON.stringify((y.metadata&&y.metadata.triggers)||[]))";

async function touchedSkills(): Promise<string[]> {
  const res = await $`git status --porcelain`.quiet().nothrow();
  const names = new Set<string>();
  for (const line of res.stdout.toString().split("\n").filter(Boolean)) {
    const f = line.replace(/^.{3}/, "").trim();
    const m = /^(?:skills|\.agents\/skills)\/([^/]+)\/SKILL\.md$/.exec(f);
    if (m) names.add(m[1]);
  }
  return [...names];
}

function readFrontmatterField(skill: string, field: string): string | null {
  const p = path.join(import.meta.dir, "..", "skills", skill, "SKILL.md");
  if (!fs.existsSync(p)) return null;
  const m = new RegExp(`^${field}:\\s*(.+)$`, "m").exec(fs.readFileSync(p, "utf-8"));
  return m ? m[1].trim() : null;
}

/** Headings a governance record uses to carry its own version history. */
const VERSION_HISTORY_HEADING_RE = /^##\s+(Changelog|Version History)\s*$/im;

/**
 * True when a governance record carries a version-history section.
 * `generate-skill-lifecycle-records.ts` writes neither heading today, so the
 * version-mention check below is only meaningful on records that do
 * (U-20261214-003).
 */
export function hasVersionHistorySection(record: string): boolean {
  return VERSION_HISTORY_HEADING_RE.test(record);
}

export interface GovernanceVersionCheck {
  /** False when the record has no section the check could read. */
  applies: boolean;
  /** True when the record text contains the skill's current version. */
  mentioned: boolean;
}

/**
 * Decision core for the governance-record version check: the version-mention
 * requirement applies ONLY to a record that actually carries a `## Changelog`
 * or `## Version History` heading. A record with neither heading is skipped —
 * warning on it would fire on nearly every touched skill and hide the real
 * signal (a record that omits a version bump it should carry).
 */
export function checkGovernanceVersionMention(record: string, version: string): GovernanceVersionCheck {
  return {
    applies: hasVersionHistorySection(record),
    mentioned: version !== "" && record.includes(version),
  };
}

export function manifestVersion(skill: string): string | null {
  const p = path.join(import.meta.dir, "..", "docs", "VERSION_MANIFEST.md");
  if (!fs.existsSync(p)) return null;
  // U-20261031-001 (design R2.1, defense in depth): the name is allowlisted
  // before this point, but escape it anyway so a future caller cannot turn
  // this into a regex injection.
  const escaped = skill.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = new RegExp(`^\\|\\s*${escaped}\\s*\\|\\s*([0-9.]+)\\s*\\|`, "m").exec(fs.readFileSync(p, "utf-8"));
  return m ? m[1] : null;
}

export async function runStructuralChecks(skills: string[]): Promise<string[]> {
  const findings: string[] = [];
  let recordsWithoutVersionHistory = 0;
  for (const skill of skills) {
    // U-20261031-001 (design R2.1): strict name allowlist — reject before
    // any downstream use (fs paths, `bun -e`, new RegExp, subprocess args).
    if (!SKILL_NAME_RE.test(skill)) {
      findings.push(`WARN ${skill}: skipped — skill directory name contains characters outside [A-Za-z0-9._-]`);
      continue;
    }
    const fmVersion = readFrontmatterField(skill, "version");
    const manifestV = manifestVersion(skill);
    if (fmVersion && manifestV && fmVersion !== manifestV) {
      findings.push(
        `WARN ${skill}: SKILL.md version ${fmVersion} != VERSION_MANIFEST ${manifestV} (regenerate manifest)`,
      );
    }
    const gov = path.join(import.meta.dir, "..", "docs", "lifecycle", "skills", `${skill}.md`);
    if (fs.existsSync(gov)) {
      const govContent = fs.readFileSync(gov, "utf-8");
      const versionCheck = checkGovernanceVersionMention(govContent, fmVersion ?? "");
      if (versionCheck.applies) {
        if (fmVersion && !versionCheck.mentioned) {
          findings.push(`WARN ${skill}: governance record Changelog does not mention version ${fmVersion}`);
        }
      } else {
        // U-20261214-003: the generator writes no version-history section, so a
        // missing mention is not evidence of a missed bump. Counted, reported
        // once below — not one WARN per skill.
        recordsWithoutVersionHistory++;
      }
    } else {
      findings.push(`WARN ${skill}: no governance record at docs/lifecycle/skills/${skill}.md`);
    }
    const description = (readFrontmatterField(skill, "description") ?? "").toLowerCase();
    // U-20261031-001 (design R2.1): payload is the constant TRIGGERS_READ_PAYLOAD;
    // the skill's SKILL.md path travels as one shell-escaped argv element.
    const triggers = await $`bun -e "${TRIGGERS_READ_PAYLOAD}" "${path.join("skills", skill, "SKILL.md")}"`
      .quiet()
      .nothrow();
    try {
      const triggersArr: string[] = JSON.parse(triggers.stdout.toString().trim() || "[]");
      if (description && triggersArr.length === 0) {
        findings.push(`WARN ${skill}: description present but metadata.triggers is empty`);
      }
    } catch {
      /* trigger parse issues are validate-skills' domain */
    }
    // Dependency re-check per touched skill. skill-dependency-analysis.ts is
    // L0-only — in L1/L3 projects (this script is L0+L1) it is absent, so the
    // check degrades to a skip rather than a false failure (ADR-0067 §Decision 5).
    if (fs.existsSync(path.join(import.meta.dir, "skill-dependency-analysis.ts"))) {
      const depRes = await $`bun scripts/skill-dependency-analysis.ts --skill ${skill}`.quiet().nothrow();
      if (depRes.exitCode !== 0) {
        findings.push(`WARN ${skill}: skill-dependency-analysis reported issues (exit ${depRes.exitCode})`);
      }
    }
  }
  if (recordsWithoutVersionHistory > 0) {
    findings.push(
      `INFO: ${recordsWithoutVersionHistory} governance record(s) carry no '## Changelog' or '## Version History' section — version mention not checked (the record generator writes none)`,
    );
  }
  return findings;
}

// ── 3b. Block identity and idempotent write (v1.4.x, T-20261207-015) ────────
// One generated block per (date, branch). The marker is the replace key and the
// identity T-20261207-010's merge-gate carve-out matches.
//
// Placement is dictated by that carve-out (merge-gate v1.3.0,
// evaluateSkillReviewAppend): the added block's FIRST content line must be
// `# Skill Session Review — <date>`. The marker therefore sits inside the block,
// after the H1 + attribution header, never before them. Moving it above the H1
// would read as `not_generated_block` and hold the PR.
//
// Legacy markerless blocks are never matched: they may carry human triage and
// cannot be attributed to a branch, so they are left in place.
export const REVIEW_BLOCK_MARKER = "skill-session-review:block";

function escapeRe(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Marker line that identifies a generated block and keys its replacement. */
export function reviewBlockMarker(date: string, branch: string): string {
  return `<!-- ${REVIEW_BLOCK_MARKER} date=${date} branch=${branch} -->`;
}

/**
 * v1.5.0 date-only marker for an aggregate block. The marker is not the key
 * (legacy markerless blocks collapse too, and the merge gate never reads it); it
 * exists so a human and a test can tell an aggregate block from a legacy
 * branch-keyed one.
 */
export function reviewAggregateMarker(date: string): string {
  return `<!-- ${REVIEW_BLOCK_MARKER} date=${date} aggregate=1 -->`;
}

/** True when the file uses `main`/`master` as its checked-out default branch. */
export interface AggregateGuard {
  ok: boolean;
  branch: string | null;
  why: string;
}

/**
 * Fail-closed default-branch guard (design 2026-12-14 §Default-branch guard).
 * Read-only: resolves HEAD's branch name, requires exactly `main`/`master`, and
 * corroborates against `origin/HEAD` when that ref resolves. A detached HEAD is
 * accepted ONLY when its commit equals the fetched origin default branch ref
 * (v1.5.2, runner detached-at-origin-main worktree). There is no override flag
 * and no environment bypass.
 */
export async function checkAggregateGuard(): Promise<AggregateGuard> {
  const head = await $`git symbolic-ref --quiet --short HEAD`.quiet().nothrow();
  const branch = head.exitCode === 0 ? head.stdout.toString().trim() : "";
  const origin = await $`git symbolic-ref --quiet --short refs/remotes/origin/HEAD`.quiet().nothrow();
  const originRef = origin.exitCode === 0 ? origin.stdout.toString().trim() : "";
  if (!branch) {
    const candidates = [originRef, "origin/main", "origin/master"].filter((r) => r !== "");
    for (const candidate of candidates) {
      const originSha = await $`git rev-parse --verify --quiet ${candidate}`.quiet().nothrow();
      if (originSha.exitCode !== 0) continue;
      const headSha = await $`git rev-parse --verify --quiet HEAD`.quiet().nothrow();
      if (headSha.exitCode !== 0) break;
      if (originSha.stdout.toString().trim() === headSha.stdout.toString().trim()) {
        return { ok: true, branch: null, why: "" };
      }
    }
    return { ok: false, branch: null, why: "detached_head" };
  }
  if (branch !== "main" && branch !== "master") {
    return { ok: false, branch, why: `not_default_branch:${branch}` };
  }
  if (originRef) {
    const originDefault = originRef.replace(/^origin\//, "");
    if (originDefault !== branch) {
      return { ok: false, branch, why: `default_branch_mismatch:${branch}!=${originDefault}` };
    }
  }
  return { ok: true, branch, why: "" };
}

/**
 * Segment regex for one (date, branch) block. The segment starts at the block's
 * H1 (so a replace cannot leave an orphan header behind), is not allowed to
 * cross a `\n---\n` boundary while looking for the marker (so it can never
 * swallow the next block), and ends at the next separator or end of file —
 * the same boundary dev-sync's B2 replace uses.
 */
export function reviewBlockSegmentRe(date: string, branch: string): RegExp {
  const d = escapeRe(date);
  return new RegExp(
    `# Skill Session Review — ${d}\\n(?:(?!\\n---\\n)[\\s\\S])*?<!-- ${REVIEW_BLOCK_MARKER} date=${d} branch=${escapeRe(branch)} -->[\\s\\S]*?(?=\\n---\\n|$)`,
    "g",
  );
}

/** The branch that keys this run's block. Explicit arg > env > git. */
export async function resolveBranch(): Promise<string> {
  if (BRANCH_ARG.trim()) return BRANCH_ARG.trim();
  const env = process.env[BRANCH_ENV]?.trim();
  if (env) return env;
  try {
    const symbolic = await $`git symbolic-ref --short -q HEAD`.quiet().nothrow();
    if (symbolic.exitCode === 0) {
      const name = symbolic.stdout.toString().trim();
      if (name) return name;
    }
    const rev = await $`git rev-parse --abbrev-ref HEAD`.quiet().nothrow();
    const name = rev.stdout.toString().trim();
    // Detached HEAD reports "HEAD"; an empty git failure reports "". Both are a
    // stable per-run key, which keeps the write idempotent (replacement still
    // works) instead of falling back to the unbounded append this version fixes.
    return name || "unknown";
  } catch {
    return "unknown";
  }
}

export type MergeAction = "created" | "appended" | "replaced" | "unchanged";

/**
 * Upsert one generated block into the file content.
 *
 * - no file → the block becomes the file;
 * - no segment for this (date, branch) → append after a `---` separator;
 * - one or more segments for this (date, branch) → replace the first in place
 *   and drop the extras (the duplicate-stacking defect this version fixes),
 *   without touching any other segment.
 *
 * Byte-stability: replacing a segment with the identical block returns the
 * input unchanged, so a second run reports `unchanged` and never rewrites.
 */
export function mergeReviewBlock(
  existing: string | null,
  block: string,
  date: string,
  branch: string,
): { content: string; action: MergeAction } {
  if (existing === null || existing === "") return { content: block, action: "created" };
  if (existing === block) return { content: existing, action: "unchanged" };

  const matches = [...existing.matchAll(reviewBlockSegmentRe(date, branch))];
  if (matches.length === 0) {
    const separator = existing.endsWith("\n") ? "\n---\n\n" : "\n\n---\n\n";
    return { content: existing + separator + block, action: "appended" };
  }

  let out = "";
  let cursor = 0;
  let first = true;
  for (const match of matches) {
    const start = match.index ?? 0;
    const gap = existing.slice(cursor, start);
    if (first) {
      // Everything before our own segment (other blocks + their separators) stays.
      out += gap + block;
      first = false;
    } else if (!/^\s*(---\s*)?$/.test(gap)) {
      // A pure separator belonged to the duplicate we are collapsing; anything
      // else (unexpected content) is preserved rather than silently dropped.
      out += gap;
    }
    cursor = start + match[0].length;
  }
  out += existing.slice(cursor);
  // Replacement that reproduces the file exactly is a no-op — main then leaves
  // the path untouched, so the sync pipeline sees no diff at all.
  if (out === existing) return { content: existing, action: "unchanged" };
  return { content: out, action: "replaced" };
}

// ── 4. Report rendering ──────────────────────────────────────────────────────

/**
 * Triage content a human filled inside a previously generated block. Keyed by
 * `skill::type` (the same key deriveSymptoms uses). Values are kept verbatim so
 * a re-run reproduces exactly what the human wrote.
 */
type Triage = {
  likely_cause: string;
  priority: string;
  confidence: string;
  suggested_action: string;
  status: string;
  raw: string;
};

export function extractTriage(block: string | null): Map<string, Triage> {
  const triage = new Map<string, Triage>();
  if (!block) return triage;
  const chunks = block.split(/^## Skill Review Entry — /m).slice(1);
  for (const chunk of chunks) {
    const skill = /^skill:\s*(.+)$/m.exec(chunk)?.[1]?.trim() ?? "";
    const type = /^ {2}type:\s*(\S+)$/m.exec(chunk)?.[1] ?? "";
    if (!skill || !type) continue;
    const quoted = (field: string) =>
      new RegExp(`^ {2}${field}:\\s*"((?:[^"\\\\]|\\\\.)*)"`, "m").exec(chunk)?.[1] ?? "";
    triage.set(`${skill}::${type}`, {
      likely_cause: quoted("likely_cause"),
      priority: quoted("priority"),
      confidence: quoted("confidence"),
      suggested_action: quoted("suggested_action"),
      status: /^ {2}status:\s*(\S+)$/m.exec(chunk)?.[1] ?? "proposed",
      // The split consumed the heading; restore it so a kept entry stays a
      // valid `## Skill Review Entry — <skill>` section.
      raw: `## Skill Review Entry — ${chunk.trimEnd()}`,
    });
  }
  return triage;
}

/** True when a human filled anything in this entry beyond the generated defaults. */
function hasTriage(t: Triage): boolean {
  return (
    t.likely_cause !== "" ||
    t.priority !== "" ||
    t.confidence !== "" ||
    t.suggested_action !== "" ||
    (t.status !== "" && t.status !== "proposed")
  );
}

export function renderEntry(r: ReviewRecord, t?: Triage, entryDate: string = date): string[] {
  // Triage is applied on the way out, never by mutating the caller's records —
  // renderMarkdown must stay a pure function of its inputs.
  const likely = t && t.likely_cause !== "" ? t.likely_cause : r.diagnosis.likely_cause;
  const priority = t && t.priority !== "" ? t.priority : r.candidate.priority;
  const confidence = t && t.confidence !== "" ? t.confidence : r.candidate.confidence;
  const suggested = t && t.suggested_action !== "" ? t.suggested_action : r.candidate.suggested_action;
  const status = t && t.status !== "" && t.status !== "proposed" ? t.status : r.candidate.status || "proposed";
  const lines: string[] = [];
  lines.push(`## Skill Review Entry — ${r.skill}`, "", "```yaml");
  lines.push(`skill: ${r.skill}`);
  lines.push(`date: ${entryDate}`);
  lines.push(`observed_symptom:`);
  lines.push(`  type: ${r.observed_symptom.type}`);
  lines.push(`  description: "${escapeQuotedString(r.observed_symptom.description)}"`);
  lines.push(`evidence:`);
  lines.push(`  sessions: ${r.evidence.sessions}`);
  lines.push(`  occurrences: ${r.evidence.occurrences}`);
  lines.push(`  sessions_list: [${r.evidence.sessions_list.join(", ")}]`);
  lines.push(`diagnosis:`);
  lines.push(likely === "" ? `  likely_cause: ""   # triage-time` : `  likely_cause: "${likely}"`);
  lines.push(`candidate:`);
  lines.push(`  priority: "${priority}"`);
  lines.push(`  confidence: "${confidence}"`);
  lines.push(
    suggested === ""
      ? `  suggested_action: ""  # revise | add_procedure | update_triggers | deprecate | monitor`
      : `  suggested_action: "${suggested}"`,
  );
  lines.push(`  status: ${status}`);
  lines.push("```", "");
  return lines;
}

/**
 * Render one generated block. `priorOwnBlock` is the same (date, branch) block
 * already on disk, if any: its filled human triage is carried forward so a
 * replace never destroys triage work, and triaged entries the evidence no
 * longer derives are kept verbatim.
 *
 * v1.5.0 `opts` (additive, defaults preserve the v1.4.x call shape):
 *  - `date`     — target date (aggregate may render a different day than the
 *                 module's report-only default);
 *  - `aggregate`— emit the date-only aggregate marker instead of the
 *                 branch-keyed one;
 *  - `triage`   — a pre-merged triage map (all same-date blocks harvested by
 *                 `mergeTriage`); overrides `priorOwnBlock` when supplied.
 *  - `carriedFindings` — a prior same-date block's Structural Findings section
 *                 to re-emit when this run derived none (U-20261214-001).
 */
export function renderMarkdown(
  records: Map<string, ReviewRecord>,
  evidence: SkillEvidence[],
  findings: string[],
  branch = "unknown",
  priorOwnBlock: string | null = null,
  opts: { date?: string; aggregate?: boolean; triage?: Map<string, Triage>; carriedFindings?: string | null } = {},
): string {
  const targetDate = opts.date ?? date;
  const triage = opts.triage ?? extractTriage(priorOwnBlock);
  // Triaged entries that are no longer derived stay in the file verbatim —
  // deliberate human adjudication is not silently deleted by a later run.
  const retired = [...triage.entries()].filter(([key, t]) => !records.has(key) && hasTriage(t));

  const typeCounts = new Map<string, number>();
  for (const r of records.values()) {
    typeCounts.set(r.observed_symptom.type, (typeCounts.get(r.observed_symptom.type) ?? 0) + 1);
  }
  const sessionsSet = new Set<string>();
  for (const r of records.values()) for (const s of r.evidence.sessions_list) sessionsSet.add(s);

  const lines: string[] = [];
  // Header shape is FIXED by the merge-gate carve-out (T-20261207-010,
  // evaluateSkillReviewAppend): the first content line is the H1, the
  // attribution line follows, then the identity marker. It stays inside the
  // block so the aggregate path can replace it.
  lines.push(`# Skill Session Review — ${targetDate}`, "");
  lines.push(`> Auto-generated by scripts/skill-session-review.ts v${VERSION}.`);
  lines.push(`> \`observed_symptom\` + \`evidence\` are automatic. \`diagnosis\` and \`candidate\``);
  lines.push(`> are filled at human triage (PM / lifecycle-manager). Never auto-applied.`, "");
  lines.push(opts.aggregate ? reviewAggregateMarker(targetDate) : reviewBlockMarker(targetDate, branch), "");
  lines.push("## Summary", "");
  lines.push(`- observation_count: ${records.size}`);
  lines.push(`- evidence_sessions: ${sessionsSet.size}`);
  lines.push(`- symptom_types: ${[...typeCounts.entries()].map(([t, c]) => `${t}=${c}`).join(", ") || "none"}`, "");

  if (records.size === 0) {
    // v1.1.0: distinguish "no evidence at all" from "evidence parsed, zero
    // symptoms classified" — the old message blamed an absent/empty section
    // even when entries existed (Q3 2026 review finding #1).
    if (evidence.length === 0) {
      lines.push(`No skill usage evidence found in memory/${targetDate}.md (\`## Skills Used\` absent or empty).`, "");
    } else {
      lines.push(
        `${evidence.length} evidence entries found in memory/${targetDate}.md; none classified as symptoms (no actionable observations matched classifier heuristics).`,
        "",
      );
    }
  }
  for (const [key, r] of records) {
    const t = triage.get(key);
    lines.push(...renderEntry(r, t && hasTriage(t) ? t : undefined, targetDate));
  }
  for (const [, t] of retired) lines.push(t.raw, "");
  if (findings.length > 0) {
    lines.push(STRUCTURAL_FINDINGS_HEADING, "");
    for (const f of findings) lines.push(`- ${f}`);
    lines.push("");
  } else if (opts.carriedFindings) {
    // U-20261214-001: this run derived no findings (the touched-skill set is
    // recomputed from the working tree, so a re-run after the change is
    // committed sees none) — keep what the earlier run of the same pipeline
    // wrote instead of silently dropping it.
    lines.push(opts.carriedFindings, "");
  }
  return lines.join("\n");
}

// ── 5. Aggregate (v1.5.0, spec 2026-12-14-skill-review-single-writer-design) ─
export type AggregateAction = "created" | "collapsed" | "appended" | "unchanged";

/**
 * Harvest triage across every same-date block. Per field the FIRST non-empty
 * value in file order wins; `status` takes the first value that is neither `""`
 * nor `proposed` (falling back to `proposed`). A deterministic rule rather than
 * a merge prompt (design §Compatibility & Migration).
 */
export function mergeTriage(sources: string[]): Map<string, Triage> {
  const merged = new Map<string, Triage>();
  for (const source of sources) {
    for (const [key, incoming] of extractTriage(source)) {
      const current = merged.get(key);
      if (!current) {
        merged.set(key, { ...incoming });
        continue;
      }
      current.likely_cause = current.likely_cause !== "" ? current.likely_cause : incoming.likely_cause;
      current.priority = current.priority !== "" ? current.priority : incoming.priority;
      current.confidence = current.confidence !== "" ? current.confidence : incoming.confidence;
      current.suggested_action = current.suggested_action !== "" ? current.suggested_action : incoming.suggested_action;
      if (current.status === "" || current.status === "proposed") {
        if (incoming.status !== "" && incoming.status !== "proposed") current.status = incoming.status;
        else if (current.status === "") current.status = incoming.status || "proposed";
      }
      // `raw` is what a kept-but-no-longer-derived entry is emitted verbatim as:
      // prefer the block that actually carries human triage.
      if (!hasTriage(current) && hasTriage(incoming)) current.raw = incoming.raw;
    }
  }
  return merged;
}

interface ReviewSegment {
  bodyStart: number;
  bodyEnd: number;
  /** Start of the separator line that precedes this segment (null for the first). */
  sepStart: number | null;
}

/**
 * Split a review file into separator-delimited segments. Ranges index the RAW
 * string so untouched segments are copied byte-for-byte on reconstruction.
 * Boundaries: a segment body starts right after the previous separator line's
 * newline and ends before the newline that precedes the next separator.
 */
function splitReviewSegments(content: string): ReviewSegment[] {
  const separators: Array<{ start: number; end: number }> = [];
  const re = /^---[ \t]*$/gm;
  for (let match = re.exec(content); match !== null; match = re.exec(content)) {
    separators.push({ start: match.index, end: match.index + match[0].length });
  }
  const segments: ReviewSegment[] = [];
  for (let i = 0; i <= separators.length; i++) {
    const prev = i > 0 ? separators[i - 1]! : null;
    const bodyStart = prev ? prev.end + 1 : 0;
    let bodyEnd: number;
    if (i < separators.length) {
      const start = separators[i]!.start;
      bodyEnd = start > 0 && content[start - 1] === "\n" ? start - 1 : start;
    } else {
      bodyEnd = content.length;
    }
    segments.push({ bodyStart, bodyEnd, sepStart: prev ? prev.start : null });
  }
  return segments;
}

function segmentBody(content: string, segment: ReviewSegment): string {
  if (segment.bodyEnd <= segment.bodyStart) return "";
  return content.slice(segment.bodyStart, segment.bodyEnd);
}

/** The heading `renderMarkdown` emits for a non-empty findings list. */
export const STRUCTURAL_FINDINGS_HEADING = "## Structural Findings (session-modified skills)";

/**
 * The `## Structural Findings (session-modified skills)` section of a rendered
 * block, verbatim and without trailing blank lines — or null when absent.
 * U-20261214-001: a re-run whose touched-skill set is empty (the change is
 * already committed) must not drop what the earlier run wrote.
 */
export function extractStructuralFindingsSection(block: string): string | null {
  const lines = block.split("\n");
  const start = lines.findIndex((line) => line.replace(/\r$/, "").trim() === STRUCTURAL_FINDINGS_HEADING);
  if (start === -1) return null;
  const section: string[] = [lines[start]!];
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const trimmed = line.replace(/\r$/, "").trim();
    if (/^##\s/.test(trimmed) || trimmed === "---") break;
    section.push(line);
  }
  while (section.length > 0 && (section[section.length - 1] ?? "").trim() === "") section.pop();
  return section.join("\n");
}

/**
 * Collapse every generated block for `date` into one, at the first block's
 * position, leaving every other segment byte-identical (design §Aggregate
 * algorithm). Pure: returns the content to write plus the reported action.
 */
export function planAggregate(
  existing: string | null,
  targetDate: string,
  records: Map<string, ReviewRecord>,
  evidence: SkillEvidence[],
  findings: string[],
): { content: string; action: AggregateAction; collapsed_blocks: number } {
  const heading = `# Skill Session Review — ${targetDate}`;
  if (existing === null || existing === "") {
    const block = renderMarkdown(records, evidence, findings, "aggregate", null, { date: targetDate, aggregate: true });
    return { content: block, action: "created", collapsed_blocks: 0 };
  }

  const segments = splitReviewSegments(existing);
  const sameDate = segments.filter((segment) => {
    const firstLine = segmentBody(existing, segment)
      .split("\n")
      .find((line) => line.trim() !== "");
    return firstLine?.trim() === heading;
  });

  if (sameDate.length === 0) {
    const block = renderMarkdown(records, evidence, findings, "aggregate", null, { date: targetDate, aggregate: true });
    // v1.5.0: a file that already ends on a `---` separator must not get a
    // second one — `---\n\n---\n\n#` would leave an empty segment between them.
    const trailingLine = [...existing.split("\n")].reverse().find((line) => line.trim() !== "");
    const separator = trailingLine?.trim() === "---" ? "\n\n" : existing.endsWith("\n") ? "\n---\n\n" : "\n\n---\n\n";
    return { content: existing + separator + block, action: "appended", collapsed_blocks: 0 };
  }

  const triage = mergeTriage(sameDate.map((segment) => segmentBody(existing, segment)));
  // U-20261214-001: an empty new findings list must not erase the prior block's
  // Structural Findings section. Non-empty findings win (no duplication).
  const carriedFindings =
    findings.length === 0
      ? (sameDate
          .map((segment) => extractStructuralFindingsSection(segmentBody(existing, segment)))
          .find((s) => s !== null) ?? null)
      : null;
  const block = renderMarkdown(records, evidence, findings, "aggregate", null, {
    date: targetDate,
    aggregate: true,
    triage,
    carriedFindings,
  });

  // Delete every LATER same-date segment together with the separator
  // immediately preceding it. Descending order keeps earlier offsets valid and
  // guarantees no two separators become adjacent.
  let out = existing;
  for (const segment of [...sameDate.slice(1)].reverse()) {
    const sepStart = segment.sepStart ?? 0;
    const removeStart = sepStart > 0 && existing[sepStart - 1] === "\n" ? sepStart - 1 : sepStart;
    out = out.slice(0, removeStart) + out.slice(segment.bodyEnd);
  }

  // Replace the first same-date segment in place, preserving its leading blank
  // line so the block keeps the file's `---`-then-blank-line convention.
  const first = sameDate[0]!;
  const lead = /^\n{1,2}/.exec(segmentBody(existing, first))?.[0] ?? "";
  out = out.slice(0, first.bodyStart) + lead + block + out.slice(first.bodyEnd);

  if (out === existing) return { content: existing, action: "unchanged", collapsed_blocks: sameDate.length };
  return { content: out, action: "collapsed", collapsed_blocks: sameDate.length };
}

// ── Main ─────────────────────────────────────────────────────────────────────
// v1.3.0: CLI dispatch is guarded by import.meta.main so the structural-check
// helpers stay importable for unit tests (same pattern as lifecycle-sync-audit).
if (import.meta.main) {
  // v1.5.0: an aggregate authorization/date refusal is exit 2, prints one
  // actionable line, and touches no file. `--json` still emits one object
  // carrying the refusal (guard.why) so a machine consumer sees the reason.
  const refuse = (why: string, guard: AggregateGuard, remedy = "check out the default branch and re-run"): never => {
    console.error(`✗ aggregate refused (${why}) — ${remedy}`);
    if (JSON_MODE) {
      console.log(
        JSON.stringify(
          {
            date,
            branch: guard.branch,
            mode: "aggregate",
            action: "refused",
            target_date: date,
            collapsed_blocks: 0,
            guard: { ok: guard.ok, branch: guard.branch, why: guard.why },
          },
          null,
          2,
        ),
      );
    }
    process.exit(2);
  };

  // Read-only guard state, evaluated on every run so the JSON `guard` block is
  // honest in report-only mode too ("would aggregation be authorized?").
  const guard: AggregateGuard = await checkAggregateGuard();
  if (AGGREGATE) {
    const resolved = resolveAggregateTargetDate(DATE_ARG);
    if (!resolved.ok) {
      refuse(
        `${resolved.why}:${DATE_ARG}`,
        { ok: false, branch: guard.branch, why: `${resolved.why}:${DATE_ARG}` },
        "pass a real calendar date (YYYY-MM-DD) or omit --date",
      );
    }
    if (!guard.ok) refuse(guard.why, guard);
  }

  const memoryFile = path.join(import.meta.dir, "..", "memory", `${date}.md`);
  let evidence: SkillEvidence[] = [];
  if (fs.existsSync(memoryFile)) {
    evidence = parseSkillsUsed(fs.readFileSync(memoryFile, "utf-8"));
  }

  const records = deriveSymptoms(evidence);
  const touched = await touchedSkills();
  const findings = touched.length > 0 ? await runStructuralChecks(touched) : [];

  if (!JSON_MODE) {
    console.log(`${CYAN}📋 Skill Session Review (${date})${RESET}`);
    console.log(
      `   Evidence entries: ${evidence.length}, review records: ${records.size}, touched skills: ${touched.length}`,
    );
    for (const e of evidence) {
      for (const w of e.schemaWarnings) {
        console.log(`${YELLOW}   ⚠️  ${e.skill}: ${w}${RESET}`);
      }
    }
    for (const f of findings) console.log(`${YELLOW}   ⚠️  ${f}${RESET}`);
    if (records.size === 0) {
      console.log(
        `${GREEN}   ✓ No symptoms to record (no Skills Used evidence or no classifiable observations)${RESET}`,
      );
    }
  }

  const reviewDir = path.join(import.meta.dir, "..", "memory", "skill-review");
  const reviewFile = path.join(reviewDir, `${date}.md`);
  // Diagnostic only in v1.5.0: aggregate keying is by date, so --branch and
  // SKILL_SESSION_REVIEW_BRANCH no longer influence the write.
  const branch = await resolveBranch();

  let action: AggregateAction | "refused" | null = null;
  let collapsedBlocks = 0;

  if (AGGREGATE) {
    const existing = fs.existsSync(reviewFile) ? fs.readFileSync(reviewFile, "utf8") : null;
    const plan = planAggregate(existing, date, records, evidence, findings);
    action = plan.action;
    collapsedBlocks = plan.collapsed_blocks;
    const target = `memory/skill-review/${date}.md`;
    if (DRY_RUN) {
      if (!JSON_MODE) console.log(`${GREEN}✓ Review report would be ${action} (dry-run): ${target}${RESET}`);
    } else if (action === "unchanged") {
      // Byte-stable second run: no writeFileSync, no mkdirSync — no diff at all.
      if (!JSON_MODE) console.log(`${GREEN}✓ Review report unchanged: ${target}${RESET}`);
    } else {
      if (!fs.existsSync(reviewDir)) fs.mkdirSync(reviewDir, { recursive: true });
      fs.writeFileSync(reviewFile, plan.content, "utf8");
      const detail = action === "collapsed" ? ` (${collapsedBlocks} block${collapsedBlocks === 1 ? "" : "s"} → 1)` : "";
      if (!JSON_MODE) console.log(`${GREEN}✓ Review report ${action}: ${target}${detail}${RESET}`);
    }
  } else if (!JSON_MODE) {
    console.log(`${CYAN}   Report-only (no write). Aggregate on the default branch with --aggregate.${RESET}`);
  }

  if (JSON_MODE) {
    console.log(
      JSON.stringify(
        {
          date,
          branch,
          evidence_entries: evidence.length,
          schema_warnings: evidence.flatMap((e) => e.schemaWarnings.map((w) => ({ skill: e.skill, warning: w }))),
          records: [...records.values()],
          touched_skills: touched,
          structural_findings: findings,
          dry_run: DRY_RUN,
          // v1.5.0 additive fields; every v1.4.x key keeps its name and meaning.
          mode: AGGREGATE ? "aggregate" : "report-only",
          action,
          target_date: date,
          collapsed_blocks: collapsedBlocks,
          guard: { ok: guard.ok, branch: guard.branch, why: guard.why || null },
        },
        null,
        2,
      ),
    );
  }
}
