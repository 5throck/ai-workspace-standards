/**
 * Hook-entry dedupe + drift analysis for `.claude/settings.json` (L0+L1).
 *
 * U-20261031-008 (spec docs/designs/2026-10-31-template-security-hardening-design.md
 * R2.6): variant `.claude/settings.json` files accumulated duplicate hook entries —
 * `graft install` appends hook blocks and the upgrade JSON_MERGE pass (array union)
 * does not dedupe (co-consult / co-deck carried 5 SessionStart entries where the
 * template has 2). Two consumers:
 *
 *   1. `dedupeClaudeSettingsHooks()` — upgrade-project's JSON_MERGE pass collapses
 *      exact-duplicate (event, matcher, command) entries before the merged payload
 *      lands, so the merge can no longer accumulate. First occurrence wins; distinct
 *      commands are preserved. This also heals already-accumulated files on their
 *      next upgrade visit.
 *   2. `analyzeClaudeHookDrift()` — lifecycle-sync-audit (Check I) reports, WARN-first
 *      per ADR-0055: (a) an exact-duplicate (event, matcher, command) pair within one
 *      event, and (b) an event whose entry count exceeds the common-template count.
 *
 * Deduplication is WITHIN-EVENT only: the intentional cross-event pairs (SessionStart
 * vs WorktreeCreate both carrying `git config core.hooksPath .githooks`; PostToolUse vs
 * TeammateIdle both carrying post-write-lifecycle-check) are never flagged or merged.
 *
 * Key semantics: matcher is normalized to '' when absent; an entry is identified by
 * its (matcher, command-sequence) — only byte-equal repeats are exact duplicates.
 *
 * v1.2.0 (2026-11-16, T-20261114-004 arm (a) — spec
 *          docs/designs/2026-11-16-governance-batch-design.md): command-key guard —
 *          dropMissingPathCommandEntries() extends the pre-merge filter from
 *          hooks to any command-bearing top-level key (statusLine,
 *          subagentStatusLine, and future {command} shapes): the whole key is
 *          dropped when its command references a repo-relative path absent
 *          from the project, with a GUARD row per drop. Same existsSync-style
 *          contract and fixture-testable purity as the hooks guard.
 *
 * v1.3.0 (2026-11-16, T-20261114-009 item 4 — spec
 *          docs/designs/2026-11-16-governance-batch-design.md): governance-hook
 *          presence arm — analyzeClaudeHookDrift gains missing + matcherMismatch
 *          arrays derived from the TEMPLATE side: every template hook command
 *          referencing scripts/hooks/<name>.ts is a governance hook the local
 *          settings must invoke under the same event+matcher (auto-derived set,
 *          no hardcoding). lifecycle-sync-audit Check I reports them at error
 *          level; variant-side drift is additionally caught by
 *          sync-variant-settings --check (MANAGED_SUBSTRINGS now includes
 *          agent-model-gate).
 *
 * @version 1.5.0
 *
 * v1.5.0 (2026-12-27, T-20261227-019): commandPathRefs strips the cross-shell
 *           `$GEMINI_PROJECT_DIR/`, `$CLAUDE_PROJECT_DIR/` and `$GEMINI_CWD/`
 *           project-root tokens used by Gemini hook commands (PowerShell-safe).
 *
 * v1.1.0 (2026-10-31, design docs/designs/2026-10-31-graft-trail-migration-design.md
 *           R2.4 arm (a), U-20261031-009): dropMissingPathHookEntries() — the
 *           trail-migration guard for the upgrade JSON_MERGE pass. Template hook
 *           entries whose command references a repo-relative path that does not
 *           exist in the project are dropped from the TEMPLATE side before the
 *           deep merge, so a trail-init-rewritten project (`.claude/helpers/
 *           graft-hooks.cjs` deliberately deleted, hooks re-pointed at
 *           `.trail/hook.cjs`) never gets graft-era hook entries re-added. The
 *           guard is inert for healthy projects: every path a current template
 *           hook references (`scripts/hooks/*.ts`) is delivered everywhere. Pure
 *           in (template, exists-predicate); the exists predicate is injectable
 *           for fixture tests.
 */

/** One duplicated hook command, located by event + normalized matcher. */
export interface HookRef {
  /** Hook event name, e.g. `SessionStart`. */
  event: string;
  /** Normalized matcher ('' when the entry declares none). */
  matcher: string;
  /** The duplicated command string. */
  command: string;
}

export interface DedupeResult {
  /** The settings object with exact-duplicate hook entries collapsed. */
  settings: Record<string, unknown>;
  /** One ref per command carried by a removed (duplicate) entry. */
  removed: HookRef[];
}

export interface HookDuplicateGroup {
  /** Hook event name. */
  event: string;
  /** Commands that appear more than once within this event (deduped, first-seen order). */
  commands: string[];
}

export interface HookOverCount {
  /** Hook event name. */
  event: string;
  /** Entry count in the local (project/workspace) settings. */
  localCount: number;
  /** Entry count in the common template (0 when the event is template-absent). */
  templateCount: number;
  /** Commands present locally whose (matcher, command) the template lacks. */
  excessCommands: string[];
}

export interface HookDriftReport {
  /** Arm (a): events carrying exact-duplicate (matcher, command) pairs. */
  duplicates: HookDuplicateGroup[];
  /** Arm (b): events whose entry count exceeds the template count (template known only). */
  overCount: HookOverCount[];
  /** Arm (c): governance hooks the template invokes that the local settings never invoke. */
  missing: Array<{ name: string; event: string; matcher: string }>;
  /** Arm (c): governance hooks invoked locally under a different event+matcher than the template. */
  matcherMismatch: Array<{ name: string; expected: string; found: string }>;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

interface NormalizedHookEntry {
  matcher: string;
  /** Command strings of the entry's inner hooks, in order ('' for hooks without a command). */
  commands: string[];
}

function normalizeEntries(eventValue: unknown): NormalizedHookEntry[] {
  if (!Array.isArray(eventValue)) return [];
  const entries: NormalizedHookEntry[] = [];
  for (const entry of eventValue) {
    if (!isPlainObject(entry)) continue;
    const matcher = typeof entry.matcher === "string" ? entry.matcher : "";
    const inner = Array.isArray(entry.hooks) ? entry.hooks : [];
    const commands = inner.map((h) => (isPlainObject(h) && typeof h.command === "string" ? h.command : ""));
    entries.push({ matcher, commands });
  }
  return entries;
}

/** Identity of one entry: matcher + full command sequence (exact duplicates only). */
function entrySignature(e: NormalizedHookEntry): string {
  return JSON.stringify([e.matcher, e.commands]);
}

/** Identity of one command within an event (arm-(a) duplicate key). */
function commandKey(matcher: string, command: string): string {
  return JSON.stringify([matcher, command]);
}

/**
 * Collapse exact-duplicate hook entries in a parsed `.claude/settings.json`.
 * Keyed on (event, matcher, command sequence); first occurrence wins; distinct
 * commands are preserved. Everything outside `hooks` is returned untouched.
 * Pure — returns a new object; never mutates the input.
 */
export function dedupeClaudeSettingsHooks(settings: unknown): DedupeResult {
  const removed: HookRef[] = [];
  if (!isPlainObject(settings) || !isPlainObject(settings.hooks)) {
    return { settings: isPlainObject(settings) ? settings : {}, removed };
  }
  const hooks = settings.hooks;
  const nextHooks: Record<string, unknown> = { ...hooks };
  for (const [event, eventValue] of Object.entries(hooks)) {
    if (!Array.isArray(eventValue)) continue;
    const seen = new Set<string>();
    const kept: unknown[] = [];
    for (const entry of eventValue) {
      if (!isPlainObject(entry)) {
        kept.push(entry);
        continue;
      }
      const matcher = typeof entry.matcher === "string" ? entry.matcher : "";
      const inner = Array.isArray(entry.hooks) ? entry.hooks : [];
      const commands = inner.map((h) => (isPlainObject(h) && typeof h.command === "string" ? h.command : ""));
      const sig = entrySignature({ matcher, commands });
      if (seen.has(sig)) {
        for (const command of commands) removed.push({ event, matcher, command });
        continue; // exact duplicate — first occurrence wins
      }
      seen.add(sig);
      kept.push(entry);
    }
    nextHooks[event] = kept;
  }
  return { settings: { ...settings, hooks: nextHooks }, removed };
}

/**
 * Retired hook commands, keyed by event. The upgrade JSON merge only adds entries, so a
 * hook the templates stopped shipping would otherwise live on in deployed projects.
 * WorktreeCreate + `git config core.hooksPath .githooks` prints no worktree path, so Claude
 * Code worktree creation fails with "WorktreeCreate hook failed". The same command under
 * SessionStart is legitimate and must stay.
 */
export const RETIRED_HOOK_COMMANDS: ReadonlyArray<{ event: string; command: string }> = [
  { event: "WorktreeCreate", command: "git config core.hooksPath .githooks" },
];

/**
 * Remove retired hook commands from a parsed `.claude/settings.json` (pure; no input mutation).
 * Matches event + exact command; an inner hook is removed, an entry left with no hooks is
 * removed, and an event left with no entries is removed. Other commands are untouched.
 */
export function removeRetiredHookCommands(
  settings: unknown,
  retired: ReadonlyArray<{ event: string; command: string }> = RETIRED_HOOK_COMMANDS,
): DedupeResult {
  const removed: HookRef[] = [];
  if (!isPlainObject(settings) || !isPlainObject(settings.hooks)) {
    return { settings: isPlainObject(settings) ? settings : {}, removed };
  }
  const nextHooks: Record<string, unknown> = { ...settings.hooks };
  for (const [event, eventValue] of Object.entries(settings.hooks)) {
    const retiredHere = retired.filter((r) => r.event === event).map((r) => r.command);
    if (retiredHere.length === 0 || !Array.isArray(eventValue)) continue;
    const keptEntries: unknown[] = [];
    for (const entry of eventValue) {
      if (!isPlainObject(entry) || !Array.isArray(entry.hooks)) {
        keptEntries.push(entry);
        continue;
      }
      const matcher = typeof entry.matcher === "string" ? entry.matcher : "";
      const keptInner = entry.hooks.filter((h) => {
        const command = isPlainObject(h) && typeof h.command === "string" ? h.command : null;
        if (command !== null && retiredHere.includes(command)) {
          removed.push({ event, matcher, command });
          return false;
        }
        return true;
      });
      if (keptInner.length === entry.hooks.length) keptEntries.push(entry);
      else if (keptInner.length > 0) keptEntries.push({ ...entry, hooks: keptInner });
    }
    if (keptEntries.length > 0) nextHooks[event] = keptEntries;
    else delete nextHooks[event];
  }
  return { settings: { ...settings, hooks: nextHooks }, removed };
}

/** One template hook entry dropped by the trail-migration guard, located by event + command. */
export interface DroppedPathHookRef {
  /** Hook event name, e.g. `SessionStart`. */
  event: string;
  /** Normalized matcher ('' when the entry declares none). */
  matcher: string;
  /** The referenced repo-relative path that does not exist in the project. */
  missingPath: string;
  /** The command string carrying the reference. */
  command: string;
}

export interface PathGuardResult {
  /** The template settings with missing-path hook entries removed. */
  settings: Record<string, unknown>;
  /** One ref per dropped entry (first missing path of the entry). */
  dropped: DroppedPathHookRef[];
}

/** Script/config extensions a hook command's file reference may carry. */
const COMMAND_PATH_EXTENSIONS = /\.(cjs|mjs|js|ts|json)$/;

/**
 * Repo-relative file-path references inside a hook command: the command is split
 * on whitespace/quote boundaries (shell-token semantics), and every token ending
 * in a script/config extension is a candidate — optionally prefixed with the
 * `${CLAUDE_PROJECT_DIR:-.}/` project-root interpolation
 * (`node "${CLAUDE_PROJECT_DIR:-.}/.claude/helpers/graft-hooks.cjs" post-edit`,
 * `bun scripts/hooks/pm-dispatch-gate.ts`). Extensionless tokens (`git config
 * core.hooksPath .githooks`) are never candidates; absolute paths and `..`
 * escapes are not project-resolvable, so they are ignored.
 */
function commandPathRefs(command: string): string[] {
  const refs: string[] = [];
  for (const rawToken of command.split(/[\s"'`]+/)) {
    const token = rawToken.trim();
    if (!token || !COMMAND_PATH_EXTENSIONS.test(token)) continue;
    if (token.startsWith("/") || token.includes("..")) continue;
    const stripped = token
      .replace(/^\$\{CLAUDE_PROJECT_DIR:-\.\}\//, "")
      .replace(/^\$(?:CLAUDE_PROJECT_DIR|GEMINI_PROJECT_DIR|GEMINI_CWD)\//, "");
    refs.push(stripped);
  }
  return refs;
}

/**
 * Trail-migration guard for the upgrade JSON_MERGE pass (pure; fixture-testable).
 *
 * Walks the TEMPLATE's `hooks` object; an entry is dropped when ANY of its
 * commands references a repo-relative path that the `exists` predicate reports
 * missing from the project (existsSync-style guard on the helper path — design
 * 2026-10-31-graft-trail-migration R2.4 arm (a)). Everything outside `hooks` is
 * returned untouched. Never mutates the input.
 */
export function dropMissingPathHookEntries(
  template: unknown,
  exists: (repoRelPath: string) => boolean,
): PathGuardResult {
  const dropped: DroppedPathHookRef[] = [];
  if (!isPlainObject(template) || !isPlainObject(template.hooks)) {
    return { settings: isPlainObject(template) ? template : {}, dropped };
  }
  const nextHooks: Record<string, unknown> = { ...template.hooks };
  for (const [event, eventValue] of Object.entries(template.hooks)) {
    if (!Array.isArray(eventValue)) continue;
    const kept: unknown[] = [];
    for (const entry of eventValue) {
      if (!isPlainObject(entry)) {
        kept.push(entry);
        continue;
      }
      const matcher = typeof entry.matcher === "string" ? entry.matcher : "";
      const inner = Array.isArray(entry.hooks) ? entry.hooks : [];
      let dropWith: DroppedPathHookRef | null = null;
      for (const h of inner) {
        if (!isPlainObject(h) || typeof h.command !== "string") continue;
        const command = h.command;
        for (const rel of commandPathRefs(command)) {
          if (!exists(rel)) {
            dropWith = { event, matcher, missingPath: rel, command };
            break;
          }
        }
        if (dropWith) break;
      }
      if (dropWith) {
        dropped.push(dropWith);
        continue; // entry references a path absent from the project — not merged
      }
      kept.push(entry);
    }
    nextHooks[event] = kept;
  }
  return { settings: { ...template, hooks: nextHooks }, dropped };
}

/**
 * Drift analysis for lifecycle-sync-audit Check I (pure; fixture-testable).
 *
 * Arm (a) — `duplicates`: per event, any (matcher, command) appearing in more
 * than one place within the event. Cross-event repeats are intentional and
 * never reported.
 *
 * Arm (b) — `overCount`: per event, the local entry count vs the template
 * entry count; reported when local exceeds template. Pass `template = null`
 * when no common-template settings file exists (L1 context) — arm (b) is then
 * skipped entirely and only arm (a) runs.
 */
export function analyzeClaudeHookDrift(local: unknown, template: unknown | null): HookDriftReport {
  const report: HookDriftReport = { duplicates: [], overCount: [], missing: [], matcherMismatch: [] };
  if (!isPlainObject(local) || !isPlainObject(local.hooks)) return report;

  // Arm (a): within-event exact-duplicate (matcher, command) pairs.
  for (const [event, eventValue] of Object.entries(local.hooks)) {
    const entries = normalizeEntries(eventValue);
    const counts = new Map<string, { n: number; command: string }>();
    for (const e of entries) {
      for (const command of e.commands) {
        const key = commandKey(e.matcher, command);
        const hit = counts.get(key);
        if (hit) hit.n += 1;
        else counts.set(key, { n: 1, command });
      }
    }
    const dupCommands = [...counts.values()].filter((c) => c.n > 1).map((c) => c.command);
    if (dupCommands.length > 0) {
      report.duplicates.push({ event, commands: dupCommands });
    }
  }

  // Arm (b): per-event entry count exceeding the common-template count.
  if (template !== null && isPlainObject(template) && isPlainObject(template.hooks)) {
    for (const [event, eventValue] of Object.entries(local.hooks)) {
      const localEntries = normalizeEntries(eventValue);
      if (localEntries.length === 0) continue;
      const templateEntries = normalizeEntries(template.hooks[event]);
      if (localEntries.length <= templateEntries.length) continue;
      const templateKeys = new Set(templateEntries.flatMap((e) => e.commands.map((c) => commandKey(e.matcher, c))));
      const excess = [
        ...new Set(localEntries.flatMap((e) => e.commands.filter((c) => !templateKeys.has(commandKey(e.matcher, c))))),
      ];
      report.overCount.push({
        event,
        localCount: localEntries.length,
        templateCount: templateEntries.length,
        excessCommands: excess,
      });
    }
  }

  // Arm (c) (T-20261114-009): governance-hook presence — every template hook
  // command referencing scripts/hooks/<name>.ts must be invoked locally under the
  // same event+matcher. The governance set is auto-derived from the template side
  // (no hardcoded hook list).
  if (template !== null && isPlainObject(template) && isPlainObject(template.hooks)) {
    const localIndex = new Map<string, Set<string>>();
    for (const [event, eventValue] of Object.entries(local.hooks)) {
      for (const e of normalizeEntries(eventValue)) {
        for (const command of e.commands) {
          const m = /scripts\/hooks\/([A-Za-z0-9_-]+\.ts)/.exec(command);
          if (!m) continue;
          const set = localIndex.get(m[1]) ?? new Set<string>();
          set.add(`${event}/${e.matcher}`);
          localIndex.set(m[1], set);
        }
      }
    }
    for (const [event, eventValue] of Object.entries(template.hooks)) {
      for (const e of normalizeEntries(eventValue)) {
        for (const command of e.commands) {
          const m = /scripts\/hooks\/([A-Za-z0-9_-]+\.ts)/.exec(command);
          if (!m) continue;
          const name = m[1];
          const expected = `${event}/${e.matcher}`;
          const found = localIndex.get(name);
          if (found === undefined) report.missing.push({ name, event, matcher: e.matcher });
          else if (!found.has(expected)) {
            // multi-entry hooks (post-write-lifecycle-check fires at two events)
            // pass when the expected wiring is one of the local wirings
            report.matcherMismatch.push({ name, expected, found: [...found].join(" + ") });
          }
        }
      }
    }
  }

  return report;
}

export interface DroppedPathCommandRef {
  /** Top-level settings key carrying the command, e.g. `statusLine`. */
  key: string;
  /** The referenced repo-relative path that does not exist in the project. */
  missingPath: string;
  /** The command string carrying the reference. */
  command: string;
}

export interface CommandGuardResult {
  /** Template settings with dropped command keys removed. */
  settings: Record<string, unknown>;
  /** One row per dropped key (first missing path wins). */
  dropped: DroppedPathCommandRef[];
}

/**
 * Command-key guard for the upgrade JSON_MERGE pass (pure; fixture-testable;
 * T-20261114-004 arm (a)). Walks the TEMPLATE's top-level entries whose value is
 * a plain object carrying a string `command` (`statusLine`,
 * `subagentStatusLine`, and any future {command} shape); the whole key is
 * dropped when the command references a repo-relative path the `exists`
 * predicate reports missing from the project — the same existsSync-style
 * contract as dropMissingPathHookEntries, applied outside `hooks`. Keys
 * without a command shape pass through untouched. Never mutates the input.
 */
export function dropMissingPathCommandEntries(
  template: unknown,
  exists: (repoRelPath: string) => boolean,
): CommandGuardResult {
  const dropped: DroppedPathCommandRef[] = [];
  if (!isPlainObject(template)) {
    return { settings: {}, dropped };
  }
  const out: Record<string, unknown> = { ...template };
  for (const [key, value] of Object.entries(template)) {
    if (!isPlainObject(value) || typeof value.command !== "string") continue;
    for (const rel of commandPathRefs(value.command)) {
      if (!exists(rel)) {
        dropped.push({ key, missingPath: rel, command: value.command });
        delete out[key];
        break;
      }
    }
  }
  return { settings: out, dropped };
}
