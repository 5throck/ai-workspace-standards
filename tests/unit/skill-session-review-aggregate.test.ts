/**
 * Unit tests for scripts/skill-session-review.ts v1.5.2.single-writer
 * aggregation (spec docs/designs/2026-12-14-skill-review-single-writer-design.md,
 * T-20261207-010 / T-20261207-015 follow-up).
 *
 * The defect: v1.4.x made the write idempotent per (date, branch) but still let
 * N parallel branches read-modify-write the SAME
 * memory/skill-review/<date>.md region, so each parallel merge conflicted
 * (2026-12-07 held 54 blocks). v1.5.0 is report-only by default; `--aggregate`
 * writes exactly one block per date on the default branch for one completed day.
 *
 * Acceptance-criterion coverage:
 *  - A1  default / --json / --dry-run write nothing (and create no directory)
 *  - A2  --aggregate on a non-default branch refuses (exit 2, no write)
 *  - A3  --aggregate on a detached HEAD refuses (exit 2, no write)
 *  - A4  target date = --date D, else the previous local day (never today)
 *  - A5  N legacy same-date blocks collapse to one, non-date content byte-identical
 *  - A6  triage from a non-first block survives; a non-derived triaged entry is
 *        kept verbatim
 *  - A7  a second aggregate run is byte-identical, reports `unchanged`, no write
 *  - A8  a fresh file has H1 / attribution / date-only marker / ## Summary and
 *        is admitted by evaluateSkillReviewAppend
 *  - A9  an aggregate REPLACEMENT of a landed file is refused with has_deletions
 *  - A10 dev-sync step 3.96c wiring (argv array + env names)
 *  - A11 templates/{common,co-deck} .gitattributes carry the nested union rule
 *
 * @version 1.0.0
 */
import { afterEach, describe, expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { gitCleanEnvForShell } from "../../scripts/lib/git-env.ts";
import { assertCallerEnvSafeForGitFixtures, assertFixtureGitIdentity } from "../helpers/fixture-git.ts";
import {
  checkGovernanceVersionMention,
  hasVersionHistorySection,
  isRealCalendarDate,
  planAggregate,
  previousLocalDateISO,
  resolveAggregateTargetDate,
  type ReviewRecord,
} from "../../scripts/skill-session-review.ts";
import { evaluateSkillReviewAppend, parseUnifiedDiff } from "../../scripts/merge-gate.ts";

const SCRIPT = resolve(import.meta.dir, "../../scripts/skill-session-review.ts");
const DATE = "2026-12-13";
const OTHER_DATE = "2026-12-12";
const REVIEW_PATH = `memory/skill-review/${DATE}.md`;

const roots: string[] = [];

/** Create a fixture repo on `branch` with the script and the modules it imports. */
function setupRepo(branch: string): string {
  const root = mkdtempSync(join(tmpdir(), "ssr-aggregate-"));
  roots.push(root);
  mkdirSync(join(root, "scripts", "lib"), { recursive: true });
  mkdirSync(join(root, "scripts", "helpers"), { recursive: true });
  mkdirSync(join(root, "memory"), { recursive: true });
  cpSync(SCRIPT, join(root, "scripts", "skill-session-review.ts"));
  cpSync(resolve(import.meta.dir, "../../scripts/lib/skills-used.ts"), join(root, "scripts", "lib", "skills-used.ts"));
  cpSync(resolve(import.meta.dir, "../../scripts/lib/local-date.ts"), join(root, "scripts", "lib", "local-date.ts"));
  cpSync(
    resolve(import.meta.dir, "../../scripts/helpers/sanitize-strings.ts"),
    join(root, "scripts", "helpers", "sanitize-strings.ts"),
  );
  assertCallerEnvSafeForGitFixtures(root);
  const git = (...args: string[]) => {
    const proc = Bun.spawnSync(["git", ...args], {
      cwd: root,
      stdout: "pipe",
      stderr: "pipe",
      env: gitCleanEnvForShell(),
    });
    if (proc.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed: ${proc.stderr.toString()}`);
  };
  git("init", "-q", "-b", branch);
  git("config", "user.email", "fixture@example.com");
  git("config", "user.name", "Fixture");
  writeFileSync(join(root, "README.md"), "fixture\n", "utf8");
  git("add", "-A");
  git("commit", "-qm", "base");
  assertFixtureGitIdentity(root);
  return root;
}

function gitIn(root: string, ...args: string[]): void {
  const proc = Bun.spawnSync(["git", ...args], {
    cwd: root,
    stdout: "pipe",
    stderr: "pipe",
    env: gitCleanEnvForShell(),
  });
  if (proc.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed: ${proc.stderr.toString()}`);
}

function run(root: string, ...args: string[]): { code: number; out: string; err: string } {
  const proc = Bun.spawnSync(["bun", join(root, "scripts", "skill-session-review.ts"), ...args], {
    cwd: root,
    stdout: "pipe",
    stderr: "pipe",
    env: { ...gitCleanEnvForShell(), SKILL_SESSION_REVIEW_BRANCH: "" },
  });
  return { code: proc.exitCode ?? 1, out: proc.stdout.toString(), err: proc.stderr.toString() };
}

function reviewFile(root: string, date = DATE): string {
  return join(root, "memory", "skill-review", `${date}.md`);
}

function writeEvidence(root: string, observation: string, date = DATE): void {
  writeFileSync(
    join(root, "memory", `${date}.md`),
    [
      `# ${date}`,
      "",
      "## Skills Used",
      "- skill: sync",
      "  usage: primary",
      "  outcome: completed",
      "  observations:",
      `    - "${observation}"`,
      "",
    ].join("\n"),
    "utf8",
  );
}

/** One `## Skill Review Entry` section, shaped exactly as renderEntry emits it. */
function entry(
  skill: string,
  type: string,
  fields: { likely?: string; priority?: string; status?: string } = {},
  date = DATE,
): string {
  return [
    `## Skill Review Entry — ${skill}`,
    "",
    "```yaml",
    `skill: ${skill}`,
    `date: ${date}`,
    "observed_symptom:",
    `  type: ${type}`,
    `  description: "observed"`,
    "evidence:",
    "  sessions: 1",
    "  occurrences: 1",
    `  sessions_list: [${date}]`,
    "diagnosis:",
    fields.likely ? `  likely_cause: "${fields.likely}"` : `  likely_cause: ""   # triage-time`,
    "candidate:",
    `  priority: "${fields.priority ?? ""}"`,
    '  confidence: ""',
    '  suggested_action: ""  # revise | add_procedure | update_triggers | deprecate | monitor',
    `  status: ${fields.status ?? "proposed"}`,
    "```",
    "",
  ].join("\n");
}

/** A legacy v1.4.x branch-keyed block (the shape the rollout must collapse). */
function legacyBlock(index: number, extraEntries = ""): string {
  return [
    `# Skill Session Review — ${DATE}`,
    "",
    "> Auto-generated by scripts/skill-session-review.ts v1.4.1.",
    "",
    `<!-- skill-session-review:block date=${DATE} branch=pr/legacy-${index} -->`,
    "",
    "## Summary",
    "",
    "- observation_count: 1",
    "",
    extraEntries,
  ].join("\n");
}

function countHeadings(content: string, date = DATE): number {
  return content.split(`# Skill Session Review — ${date}\n`).length - 1;
}

/** A single-hunk whole-file replacement diff (old lines then new lines). */
function replacementDiff(path: string, before: string, after: string): string {
  const strip = (s: string) => (s.endsWith("\n") ? s.slice(0, -1) : s).split("\n");
  const oldLines = strip(before);
  const newLines = strip(after);
  return [
    `diff --git a/${path} b/${path}`,
    "index 1111111..2222222 100644",
    `--- a/${path}`,
    `+++ b/${path}`,
    `@@ -1,${oldLines.length} +1,${newLines.length} @@`,
    ...oldLines.map((l) => `-${l}`),
    ...newLines.map((l) => `+${l}`),
  ].join("\n");
}

/** A new-file diff for `content` (mirrors `git diff` for an added file). */
function newFileDiff(path: string, content: string): string {
  const lines = (content.endsWith("\n") ? content.slice(0, -1) : content).split("\n");
  return [
    `diff --git a/${path} b/${path}`,
    "new file mode 100644",
    "index 0000000..3333333",
    "--- /dev/null",
    `+++ b/${path}`,
    `@@ -0,0 +1,${lines.length} @@`,
    ...lines.map((l) => `+${l}`),
  ].join("\n");
}

afterEach(() => {
  while (roots.length > 0) rmSync(roots.pop()!, { recursive: true, force: true });
});

describe("A1 — report-only by default", () => {
  test("default, --json, and --dry-run neither write nor create the directory", () => {
    const root = setupRepo("feature/x");
    mkdirSync(join(root, "memory", "skill-review"), { recursive: true });
    const file = reviewFile(root);
    writeFileSync(file, "Hand-written prose from a human.\n", "utf8");
    const beforeBytes = readFileSync(file);
    const beforeMtime = statSync(file).mtimeMs;

    expect(run(root, "--date", DATE).code).toBe(0);
    expect(run(root, "--date", DATE, "--json").code).toBe(0);
    expect(run(root, "--date", DATE, "--dry-run").code).toBe(0);

    expect(readFileSync(file).equals(beforeBytes)).toBe(true);
    expect(statSync(file).mtimeMs).toBe(beforeMtime);
  });

  test("report-only in a repo with no skill-review directory creates nothing", () => {
    const root = setupRepo("main");
    expect(run(root, "--date", DATE).code).toBe(0);
    expect(existsSync(join(root, "memory", "skill-review"))).toBe(false);
    const json = run(root, "--date", DATE, "--json");
    expect(json.code).toBe(0);
    expect(JSON.parse(json.out).mode).toBe("report-only");
    expect(JSON.parse(json.out).action).toBeNull();
  });
});

describe("A2/A3 — aggregate authorization fails closed", () => {
  test("a non-default branch refuses with exit 2 and writes nothing", () => {
    const root = setupRepo("main");
    gitIn(root, "checkout", "-q", "-b", "feature/x");
    const result = run(root, "--aggregate", "--date", DATE);
    expect(result.code).toBe(2);
    expect(result.err).toContain("not_default_branch:feature/x");
    expect(existsSync(reviewFile(root))).toBe(false);
  });

  test("a detached HEAD refuses with detached_head and writes nothing", () => {
    const root = setupRepo("main");
    gitIn(root, "checkout", "-q", "--detach");
    const result = run(root, "--aggregate", "--date", DATE);
    expect(result.code).toBe(2);
    expect(result.err).toContain("detached_head");
    expect(existsSync(reviewFile(root))).toBe(false);
  });

  test("a detached HEAD at the fetched origin/default commit is admitted (runner worktree)", () => {
    const root = setupRepo("main");
    writeEvidence(root, "needed manual worktree setup by hand");
    gitIn(root, "update-ref", "refs/remotes/origin/main", "HEAD");
    gitIn(root, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main");
    gitIn(root, "checkout", "-q", "--detach");
    const result = run(root, "--aggregate", "--date", DATE);
    expect(result.code).toBe(0);
    expect(existsSync(reviewFile(root))).toBe(true);
  });

  test("a detached HEAD ahead of the origin/default commit still refuses", () => {
    const root = setupRepo("main");
    gitIn(root, "update-ref", "refs/remotes/origin/main", "HEAD");
    gitIn(root, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main");
    gitIn(root, "checkout", "-q", "--detach");
    writeFileSync(join(root, "README.md"), "changed\n", "utf8");
    gitIn(root, "add", "README.md");
    gitIn(root, "commit", "-qm", "local commit on detached head");
    const result = run(root, "--aggregate", "--date", DATE);
    expect(result.code).toBe(2);
    expect(result.err).toContain("detached_head");
  });

  test("--aggregate --dry-run on the default branch writes nothing", () => {
    const root = setupRepo("main");
    writeEvidence(root, "needed manual worktree setup by hand");
    const result = run(root, "--aggregate", "--date", DATE, "--dry-run");
    expect(result.code).toBe(0);
    expect(result.out).toContain("dry-run");
    expect(existsSync(join(root, "memory", "skill-review"))).toBe(false);
  });

  test("the JSON refusal object carries the guard reason", () => {
    const root = setupRepo("main");
    gitIn(root, "checkout", "-q", "-b", "feature/y");
    const result = run(root, "--aggregate", "--date", DATE, "--json");
    expect(result.code).toBe(2);
    const payload = JSON.parse(result.out);
    expect(payload.mode).toBe("aggregate");
    expect(payload.action).toBe("refused");
    expect(payload.guard).toEqual({ ok: false, branch: "feature/y", why: "not_default_branch:feature/y" });
  });
});

describe("A4 — aggregate target date", () => {
  test("no --date resolves to the previous local day", () => {
    expect(previousLocalDateISO(new Date(2026, 0, 1))).toBe("2025-12-31");
    expect(previousLocalDateISO(new Date(2026, 2, 1))).toBe("2026-02-28");
    expect(resolveAggregateTargetDate("", new Date(2026, 0, 2))).toEqual({ ok: true, date: "2026-01-01" });
  });

  test("--date D wins and is validated (pattern + real calendar date)", () => {
    expect(resolveAggregateTargetDate(DATE, new Date(2026, 0, 2))).toEqual({ ok: true, date: DATE });
    expect(resolveAggregateTargetDate("13-12-2026").ok).toBe(false);
    expect(resolveAggregateTargetDate("2026-12-32").ok).toBe(false);
    expect(resolveAggregateTargetDate("2026-02-30").ok).toBe(false);
    expect(isRealCalendarDate("2026-02-28")).toBe(true);
    expect(isRealCalendarDate("2026-02-29")).toBe(false);
  });

  test("the CLI writes yesterday's file, never today's", () => {
    const root = setupRepo("main");
    // bun test pins the test process to UTC while a spawned child keeps the host
    // zone, so the child's own clock is the only reliable reference: it reports
    // "today" in report-only JSON, and the aggregate target must differ from it.
    const childToday = JSON.parse(run(root, "--json").out).date as string;
    const result = run(root, "--aggregate");
    expect(result.code).toBe(0);
    const created = /memory\/skill-review\/(\d{4}-\d{2}-\d{2})\.md/.exec(result.out)?.[1];
    expect(created).toBeDefined();
    expect(created).not.toBe(childToday);
    expect(readdirSync(join(root, "memory", "skill-review"))).toEqual([`${created}.md`]);
    expect(existsSync(reviewFile(root, created!))).toBe(true);
  });

  test("an invalid --date refuses with exit 2 and writes nothing", () => {
    const root = setupRepo("main");
    const result = run(root, "--aggregate", "--date", "2026-02-30");
    expect(result.code).toBe(2);
    expect(result.err).toContain("date_not_calendar_date");
    expect(existsSync(join(root, "memory", "skill-review"))).toBe(false);
  });
});

describe("A5/A6 — collapse", () => {
  test("five legacy same-date blocks collapse to one at the first position", () => {
    const root = setupRepo("main");
    writeEvidence(root, "needed manual worktree setup by hand");
    const prose = "Operator note: this prose must survive byte-for-byte.\n";
    const otherDay = `# Skill Session Review — ${OTHER_DATE}\n\n> an earlier day block\n`;
    const trailing = "Trailing operator note.\n";
    const blocks = [1, 2, 3, 4, 5].map((i) => legacyBlock(i, entry("sync", "repeated_manual_intervention")));
    const before = [prose, ...blocks, otherDay, trailing].join("\n---\n\n");
    mkdirSync(join(root, "memory", "skill-review"), { recursive: true });
    writeFileSync(reviewFile(root), before, "utf8");

    const result = run(root, "--aggregate", "--date", DATE);
    expect(result.code).toBe(0);
    expect(result.out).toContain("collapsed");
    expect(result.out).toContain("5 blocks → 1");

    const after = readFileSync(reviewFile(root), "utf8");
    expect(countHeadings(after)).toBe(1);
    expect(countHeadings(after, OTHER_DATE)).toBe(1);
    // Non-date segments are byte-identical and keep their original order.
    expect(after.startsWith(prose)).toBe(true);
    expect(after).toContain(otherDay.trimEnd());
    expect(after).toContain(trailing.trimEnd());
    expect(after.indexOf(`# Skill Session Review — ${DATE}`)).toBeLessThan(after.indexOf(otherDay.trimEnd()));
    // No adjacent separators are created by deleting a later block.
    expect(after).not.toContain("\n---\n\n---\n");
    expect(after.split("\n---\n").length - 1).toBe(3);
  });

  test("a file with no same-date block is appended to, after a separator", () => {
    const root = setupRepo("main");
    writeEvidence(root, "needed manual worktree setup by hand");
    const foreign = `# Skill Session Review — ${OTHER_DATE}\n\n> an earlier day block\n`;
    mkdirSync(join(root, "memory", "skill-review"), { recursive: true });
    writeFileSync(reviewFile(root), foreign, "utf8");

    const result = run(root, "--aggregate", "--date", DATE);
    expect(result.code).toBe(0);
    expect(result.out).toContain("appended");

    const after = readFileSync(reviewFile(root), "utf8");
    expect(after.startsWith(foreign)).toBe(true);
    expect(after).toContain("\n---\n\n");
    expect(countHeadings(after)).toBe(1);
    expect(countHeadings(after, OTHER_DATE)).toBe(1);
  });

  test("appending after a file that already ends on a separator adds exactly one ---", () => {
    const root = setupRepo("main");
    writeEvidence(root, "needed manual worktree setup by hand");
    const foreign = `# Skill Session Review — ${OTHER_DATE}\n\n> an earlier day block\n\n---\n`;
    mkdirSync(join(root, "memory", "skill-review"), { recursive: true });
    writeFileSync(reviewFile(root), foreign, "utf8");

    const result = run(root, "--aggregate", "--date", DATE);
    expect(result.code).toBe(0);
    expect(result.out).toContain("appended");

    const after = readFileSync(reviewFile(root), "utf8");
    // The other-date content is byte-identical and its trailing separator is reused.
    expect(after.startsWith(foreign)).toBe(true);
    expect(after.startsWith(`${foreign}\n\n# Skill Session Review — ${DATE}`)).toBe(true);
    // Exactly one `---` sequence: no doubled separator and no empty segment.
    expect(after.split("\n---\n").length - 1).toBe(1);
    expect(after).not.toContain("\n---\n\n---\n");
    expect(after).not.toContain("\n---\n\n\n---\n");
    expect(countHeadings(after)).toBe(1);
    expect(countHeadings(after, OTHER_DATE)).toBe(1);
  });

  test("triage from block 3 survives; a non-derived triaged entry is kept verbatim", () => {
    const root = setupRepo("main");
    writeEvidence(root, "needed manual worktree setup by hand");
    const blocks = [
      legacyBlock(1, entry("sync", "repeated_manual_intervention")),
      legacyBlock(2, entry("sync", "repeated_manual_intervention")),
      legacyBlock(
        3,
        [
          entry(
            "sync",
            "repeated_manual_intervention",
            { likely: "classifier gap in the triage step", priority: "P2", status: "accepted" },
            DATE,
          ),
          entry("ghost-skill", "missing_procedure", { likely: "keep this adjudication", status: "accepted" }),
        ].join("\n"),
      ),
      legacyBlock(4, entry("sync", "repeated_manual_intervention")),
      legacyBlock(5, entry("sync", "repeated_manual_intervention")),
    ];
    const before = ["Intro.\n", ...blocks].join("\n---\n\n");
    mkdirSync(join(root, "memory", "skill-review"), { recursive: true });
    writeFileSync(reviewFile(root), before, "utf8");

    expect(run(root, "--aggregate", "--date", DATE).code).toBe(0);
    const after = readFileSync(reviewFile(root), "utf8");
    expect(countHeadings(after)).toBe(1);
    // Filled triage is applied to the derived entry (first non-empty in file order wins).
    expect(after).toContain('likely_cause: "classifier gap in the triage step"');
    expect(after).toContain('priority: "P2"');
    expect(after).toContain("status: accepted");
    // A triaged entry the evidence no longer derives is kept verbatim.
    expect(after).toContain("## Skill Review Entry — ghost-skill");
    expect(after).toContain('likely_cause: "keep this adjudication"');
    // Untriaged duplicates of the derived key are not stacked.
    expect(after.split("## Skill Review Entry — sync").length - 1).toBe(1);
  });
});

/** The one derived record the aggregate tests reuse. */
const oneRecord = (): Map<string, ReviewRecord> =>
  new Map([
    [
      "sync::repeated_manual_intervention",
      {
        skill: "sync",
        observed_symptom: { type: "repeated_manual_intervention", description: "observed" },
        evidence: { sessions: 1, occurrences: 1, sessions_list: [DATE] },
        diagnosis: { likely_cause: "" },
        candidate: { priority: "", confidence: "", suggested_action: "", status: "proposed" },
      },
    ],
  ]);

const FINDINGS_WARN = "WARN sync: governance record Changelog does not mention version 1.2.3";
const FINDINGS_HEADING = "## Structural Findings (session-modified skills)";

describe("U-20261214-001 — a re-run with no findings keeps the prior section", () => {
  test("the prior Structural Findings section survives an empty-findings re-derivation", () => {
    const first = planAggregate(null, DATE, oneRecord(), [], [FINDINGS_WARN]);
    expect(first.action).toBe("created");
    expect(first.content).toContain(FINDINGS_HEADING);
    expect(first.content).toContain(`- ${FINDINGS_WARN}`);

    // The touched-skill set is recomputed from the working tree on every run, so
    // a re-run after the change is committed derives NO findings at all.
    const second = planAggregate(first.content, DATE, oneRecord(), [], []);
    expect(second.content).toContain(FINDINGS_HEADING);
    expect(second.content).toContain(`- ${FINDINGS_WARN}`);
    // Exactly one section — carried, not duplicated.
    expect(second.content.split(FINDINGS_HEADING).length - 1).toBe(1);
  });

  test("a second empty-findings run is byte-stable and reports unchanged", () => {
    const first = planAggregate(null, DATE, oneRecord(), [], [FINDINGS_WARN]).content;
    const second = planAggregate(first, DATE, oneRecord(), [], []);
    const third = planAggregate(second.content, DATE, oneRecord(), [], []);
    expect(third.action).toBe("unchanged");
    expect(third.content).toBe(second.content);
    expect(third.content).toContain(FINDINGS_HEADING);
  });

  test("text appended below the block stays untouched across the carry-forward", () => {
    const note = "Operator note: this prose must survive a re-derivation.\n";
    const seeded = `${planAggregate(null, DATE, oneRecord(), [], [FINDINGS_WARN]).content}\n---\n\n${note}`;
    const plan = planAggregate(seeded, DATE, oneRecord(), [], []);
    expect(plan.content).toContain(FINDINGS_HEADING);
    expect(plan.content.endsWith(note)).toBe(true);
    expect(plan.content.startsWith(FINDINGS_HEADING) || plan.content.includes(FINDINGS_HEADING)).toBe(true);
  });

  test("new findings win — the carried section is not duplicated", () => {
    const first = planAggregate(null, DATE, oneRecord(), [], [FINDINGS_WARN]).content;
    const NEXT = "WARN sync: description present but metadata.triggers is empty";
    const plan = planAggregate(first, DATE, oneRecord(), [], [NEXT]);
    expect(plan.content).toContain(`- ${NEXT}`);
    expect(plan.content).not.toContain(FINDINGS_WARN);
    expect(plan.content.split(FINDINGS_HEADING).length - 1).toBe(1);
  });
});

describe("U-20261214-003 — governance record version check", () => {
  const record = (extra: string) => `# sync\n\n- **Version**: 1.2.3\n${extra}`;

  test("a record with no version-history heading is not checked", () => {
    const check = checkGovernanceVersionMention(record(""), "1.2.4");
    expect(check.applies).toBe(false);
    expect(hasVersionHistorySection(record(""))).toBe(false);
  });

  test("a record with ## Changelog IS checked (missing mention still fails)", () => {
    const content = record("\n## Changelog\n\n- 1.2.3: prior entry\n");
    const check = checkGovernanceVersionMention(content, "1.2.4");
    expect(check.applies).toBe(true);
    expect(check.mentioned).toBe(false);
    expect(hasVersionHistorySection(content)).toBe(true);
  });

  test("a record with ## Version History naming the version passes", () => {
    const content = record("\n## Version History\n\n- 1.2.4: current\n");
    expect(checkGovernanceVersionMention(content, "1.2.4")).toEqual({ applies: true, mentioned: true });
  });

  test("hasVersionHistorySection ignores a lower-level or inline mention", () => {
    expect(hasVersionHistorySection(record("\n### Changelog\n"))).toBe(false);
    expect(hasVersionHistorySection(record("mentions ## Changelog inline\n"))).toBe(false);
  });
});

describe("A7 — idempotence", () => {
  test("a second run is byte-identical, reports unchanged, and performs no write", () => {
    const root = setupRepo("main");
    writeEvidence(root, "needed manual worktree setup by hand");
    expect(run(root, "--aggregate", "--date", DATE).code).toBe(0);
    const file = reviewFile(root);
    const firstBytes = readFileSync(file);
    const firstMtime = statSync(file).mtimeMs;

    const second = run(root, "--aggregate", "--date", DATE, "--json");
    expect(second.code).toBe(0);
    expect(JSON.parse(second.out).action).toBe("unchanged");
    expect(readFileSync(file).equals(firstBytes)).toBe(true);
    expect(statSync(file).mtimeMs).toBe(firstMtime);
  });
});

describe("A8/A9 — merge-gate contract", () => {
  test("a fresh aggregate file has the pinned shape and is admitted by the gate", () => {
    const root = setupRepo("main");
    writeEvidence(root, "needed manual worktree setup by hand");
    expect(run(root, "--aggregate", "--date", DATE).code).toBe(0);

    const content = readFileSync(reviewFile(root), "utf8");
    const lines = content.split("\n");
    expect(lines[0]).toBe(`# Skill Session Review — ${DATE}`);
    expect(lines[2]).toBe("> Auto-generated by scripts/skill-session-review.ts v1.5.2.");
    expect(content).toContain(`<!-- skill-session-review:block date=${DATE} aggregate=1 -->`);
    expect(content).toContain("## Summary");

    const files = parseUnifiedDiff(newFileDiff(REVIEW_PATH, content));
    const file = files.get(REVIEW_PATH);
    expect(file).toBeDefined();
    expect(file!.isNew).toBe(true);
    expect(evaluateSkillReviewAppend(file!, REVIEW_PATH)).toEqual({
      allowed: true,
      why: "memory_skill_review_append",
    });
  });

  test("an aggregate replacement of a landed file is refused with has_deletions", () => {
    const before = [legacyBlock(1, entry("sync", "repeated_manual_intervention")), legacyBlock(2)].join("\n---\n\n");
    const plan = planAggregate(
      before,
      DATE,
      new Map([
        [
          "sync::repeated_manual_intervention",
          {
            skill: "sync",
            observed_symptom: { type: "repeated_manual_intervention", description: "observed" },
            evidence: { sessions: 1, occurrences: 1, sessions_list: [DATE] },
            diagnosis: { likely_cause: "" },
            candidate: { priority: "", confidence: "", suggested_action: "", status: "proposed" },
          },
        ],
      ]),
      [],
      [],
    );
    expect(plan.action).toBe("collapsed");

    const files = parseUnifiedDiff(replacementDiff(REVIEW_PATH, before, plan.content));
    const file = files.get(REVIEW_PATH);
    expect(file).toBeDefined();
    expect(evaluateSkillReviewAppend(file!, REVIEW_PATH)).toEqual({ allowed: false, why: "has_deletions" });
  });
});

describe("A10/A11 — wiring", () => {
  test("dev-sync step 3.96c builds an argv array and gates on SKILL_REVIEW_AGGREGATE", () => {
    const source = readFileSync(resolve(import.meta.dir, "../../scripts/dev-sync.ts"), "utf8");
    expect(source).toContain('SKILL_REVIEW_AGGREGATE === "1"');
    expect(source).toContain('reviewArgs.push("--aggregate")');
    expect(source).toContain("SKILL_SESSION_REVIEW_DATE");
    expect(source).toContain('reviewArgs.push("--date", reviewDate)');
  });

  test("templates carry the nested union rule (belt-and-braces only)", () => {
    for (const file of ["templates/common/.gitattributes", "templates/co-deck/.gitattributes"]) {
      const text = readFileSync(resolve(import.meta.dir, "../..", file), "utf8");
      expect(text).toContain("memory/skill-review/*.md merge=union");
    }
  });
});
