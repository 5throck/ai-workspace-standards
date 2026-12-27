#!/usr/bin/env bun
// @version 1.7.0
// v1.7.0 (2026-12-27, T-20261227-022 — design
//           docs/designs/2026-12-27-gateguard-platform-coverage-design.md):
//           managed entries now carry their common matcher: a variant group whose
//           hook matches but whose matcher differs is repaired in place, and a
//           missing managed entry is appended as a group with the common matcher
//           instead of a matcher-less group. Existing variant matchers are fixed
//           by the same pass.
// v1.6.0 (2026-12-04, T-20261204-002 — design
//           docs/designs/2026-12-04-orca-tier-model-dispatch-design.md §3.2):
//           MANAGED_SUBSTRINGS gains 'orca-model-gate' — the PreToolUse/Bash
//           Orca tier-model enforcement hook (templates/common/.claude/
//           settings.json) now propagates to every L2 variant's .claude/settings.json.
// v1.5.0 (2026-11-08, design docs/designs/2026-11-08-trail-fleet-standard-design.md
//           §5.2 — DEC-20261108-01 R2): MANAGED_SUBSTRINGS gains 'trail/hook.cjs'
//           — the .trail session-start learnings hook (templates/common/.claude/
//           settings.json, added by the trail fleet standard) now propagates to
//           every variant's .claude/settings.json like the pm-role-bootstrap
//           class. The command embeds `|| exit 0`, so pre-skeleton or
//           hand-deleted .trail trees fail safe (hook absent → silent pass).
// v1.5.0 (2026-11-16, T-20261114-009 — spec
//          docs/designs/2026-11-16-governance-batch-design.md): MANAGED_SUBSTRINGS
//          gains 'agent-model-gate' — the CLAUDE.md §6 tier-to-model enforcement
//          hook (templates/common/.claude/settings.json PreToolUse/Agent) now
//          propagates to every variant like the pm-dispatch-gate class, closing
//          the gap where 14/15 variant fleets never invoked the delivered script.
//          Matcher normalization (pm-dispatch-gate → Agent, delete-guard → Bash)
//          applied directly to the variant files in the same pass.
//
// v1.4.0 (2026-11-06, T-20261106-003 — delete-guard scaffold wiring asymmetry):
//          MANAGED_SUBSTRINGS gains 'delete-guard' — the Claude Code
//          PreToolUse/Bash delete-guard entry (templates/common/.claude/
//          settings.json) now propagates to every variant's .claude/settings
//          like the pm-dispatch-gate class. Closes the asymmetry where
//          scaffolds enforced recursive-delete protection on Gemini (the
//          gemini-settings propagation delivered the entry) but not on Claude
//          Code — the platform class of the 2026-11-04 rm -rf Projects
//          incident.
// v1.3.0 (2026-11-01, design docs/designs/2026-11-01-hub-consolidation-design.md Phase 0):
//           VARIANTS is no longer a hardcoded literal — the set derives from
//           templates/*/variant.json (the L2 variant set, the authoritative delivery
//           source) via deriveVariants(rootDir), sorted deterministically. This closes
//           the v1.1.1 co-learning incident class structurally: a variant added to
//           templates/ (e.g. co-architect) joins the sync automatically instead of
//           being silently missed. `--check` semantics and exit codes are unchanged;
//           `--list` prints the derived variant set without touching any file.
// v1.2.0 (2026-10-26, T-20261026-016): SyncResult gains `pruned` — empty groups left by
//           removals set changed=true without touching any entry counter, so --check read
//           them as in-sync; drifts() now counts prunes and check mode reports them.
// v1.1.1 (2026-10-22, drift repair — spec 2026-10-17-pm-dispatch-gate-design §7 Addendum):
//           VARIANTS gains 'co-learning' (variant added in 89b39266 after the v1.1.0
//           list was written, so its settings never received the managed sync; both
//           its .claude PreToolUse and .gemini BeforeTool pm-dispatch-gate entries
//           were missing). No logic changes.
// v1.1.0 (2026-10-18, PM dispatch gate propagation — spec 2026-10-17-pm-dispatch-gate-design §7):
//           MANAGED_SUBSTRINGS gains 'pm-dispatch-gate'; the managed-entry sync generalizes from
//           SessionStart/.claude-only to all managed entries across events
//           {claude: SessionStart, PreToolUse} and {gemini: SessionStart, BeforeTool} over all 13
//           variant settings files. Gemini SessionStart legitimately mixes flat hook entries and
//           group objects (identical to L0 — not drift): managed entries are group-wrapped, and
//           flat non-managed entries are preserved byte-for-value. `syncManagedSessionStart` is
//           retained as a SessionStart wrapper so the v1.0.0 test contract carries over.
// v1.0.0 (2026-10-02, T-20261002-011): sync MANAGED SessionStart hook entries from
//           templates/common/.claude/settings.json into every variant's
//           .claude/settings.json. JSON files cannot host marker zones (no comments),
//           so this is a dedicated structured sync instead of a propagation-map
//           marker-inject domain. Entries are matched by a stable command substring
//           (MANAGED_SUBSTRINGS); everything else in the variant file is untouched.
//           `--check` reports drift and exits 1 (audit gate); default applies.
// @l2-propagate: false
// Design: docs/designs/2026-10-17-pm-dispatch-gate-design.md §7 (v1.1.0);
//         docs/designs/2026-10-02-upstream-review-backlog-remediations-design.md §C2 (v1.0.0)

import { existsSync, readFileSync, readdirSync, writeFileSync, renameSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const WORKSPACE_ROOT = resolve(SCRIPT_DIR, "..");

/**
 * The variant set this script syncs: every directory under `<rootDir>/templates` that
 * carries a variant.json — i.e. the L2 variant set, the authoritative delivery source.
 * Derived, not hardcoded (v1.3.0): a variant added to templates/ joins the sync
 * automatically instead of being silently missed (the v1.1.1 co-learning repair
 * motivated this structural fix; hub-consolidation design Phase 0). Sorted
 * lexicographically — deterministic, and identical to the v1.2.0 hardcoded order.
 *
 * Projects/ is deliberately NOT the source: Projects/ holds project instances, some of
 * which are template-less (e.g. co-newbiz) — they have no templates/<name>/ delivery
 * surface and no templates/<name>/.claude|.gemini/settings.json to sync into. Template
 * settings management is a template concern; template-less projects must not enter it.
 */
export function deriveVariants(rootDir: string): string[] {
  const dir = join(rootDir, "templates");
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory() && existsSync(join(dir, entry.name, "variant.json"))) out.push(entry.name);
  }
  return out.sort();
}

type Platform = "claude" | "gemini";

/** The events this script manages, per platform. A pair (platform, event) names one
 * managed channel: common's managed entries for that event are the sync source. */
export const SYNC_TARGETS: ReadonlyArray<{ platform: Platform; event: string }> = [
  { platform: "claude", event: "SessionStart" },
  { platform: "claude", event: "PreToolUse" },
  { platform: "gemini", event: "SessionStart" },
  { platform: "gemini", event: "BeforeTool" },
];

/** A variant hook entry is "managed" when its command contains one of these
 * substrings — the stable identity used to pair common and variant entries. */
export const MANAGED_SUBSTRINGS: readonly string[] = [
  "pm-role-bootstrap",
  "pm-dispatch-gate",
  "agent-model-gate",
  "orca-model-gate",
  "delete-guard",
  "trail/hook.cjs",
];

export function isManaged(command: string): boolean {
  return MANAGED_SUBSTRINGS.some((s) => command.includes(s));
}

interface HookEntry {
  type?: string;
  command?: string;
  timeout?: number;
  [k: string]: unknown;
}
interface ManagedHookEntry {
  /** The common group's matcher; undefined when the group declares none. */
  matcher: string | undefined;
  hook: HookEntry;
}
interface HookGroup {
  matcher?: string;
  hooks?: HookEntry[];
  [k: string]: unknown;
}
interface Settings {
  hooks?: { [event: string]: unknown };
  [k: string]: unknown;
}

/** Managed hook entries living under one event channel of a settings file.
 * Only group-shaped entries (`hooks` array) are scanned: managed entries are
 * group-wrapped by contract (v1.1.0), so a flat sibling entry is never treated
 * as a managed source. */
function managedEntries(settings: Settings, event: string): ManagedHookEntry[] {
  const out: ManagedHookEntry[] = [];
  const list = settings.hooks?.[event];
  if (!Array.isArray(list)) return out;
  for (const group of list as HookGroup[]) {
    if (!Array.isArray(group.hooks)) continue; // flat entry — not a managed channel
    const matcher = typeof group.matcher === "string" ? group.matcher : undefined;
    for (const hook of group.hooks) {
      if (typeof hook.command === "string" && isManaged(hook.command)) out.push({ matcher, hook });
    }
  }
  return out;
}

function sameMatcher(a: string | undefined, b: string | undefined): boolean {
  return (a ?? "") === (b ?? "");
}

export interface SyncResult {
  changed: boolean;
  settings: Settings;
  added: number;
  updated: number;
  removed: number;
  /** T-20261026-016: group-shaped entries emptied by removals and pruned — a
   * prune changes the file without touching any entry counter, so check mode
   * must count it as drift or an emptied group stays silently unpruned. */
  pruned: number;
}

/** Stable-prefix family test kept identical to v1.0.0 (`command.slice(0, 30)`):
 * a stale managed entry is a "same family" when its command embeds the wanted
 * command's 30-char prefix. The two managed commands (`pm-role-bootstrap.ts`,
 * `pm-dispatch-gate.ts`) do not collide at that prefix length. */
function sameFamily(wanted: string, seen: string): boolean {
  return seen.includes(wanted.slice(0, 30));
}

/** Merges the common file's managed entries for ONE event channel into a variant's
 * settings: managed entries must EQUAL the source (JSON-wise); stale variants are
 * replaced in place, missing ones appended as a new matcher group, extraneous managed
 * duplicates removed. Flat entries and all non-managed content are preserved
 * byte-for-value; empty groups left by removals are pruned (flat entries never are). */
export function syncManagedEntries(common: Settings, variant: Settings, event: string): SyncResult {
  const wanted = managedEntries(common, event);
  const result: SyncResult = { changed: false, settings: variant, added: 0, updated: 0, removed: 0, pruned: 0 };
  if (!variant.hooks) variant.hooks = {};
  const hooks = variant.hooks;
  if (!Array.isArray(hooks[event])) hooks[event] = [];
  const list: HookGroup[] = hooks[event] as HookGroup[];

  for (const group of list) {
    if (!Array.isArray(group.hooks)) continue; // flat entry — preserve verbatim
    const groupMatcher = typeof group.matcher === "string" ? group.matcher : undefined;
    for (let i = group.hooks.length - 1; i >= 0; i--) {
      const hook = group.hooks[i];
      if (typeof hook.command !== "string" || !isManaged(hook.command)) continue;
      const matchIdx = wanted.findIndex(
        (w) => sameMatcher(w.matcher, groupMatcher) && JSON.stringify(w.hook) === JSON.stringify(hook),
      );
      if (matchIdx >= 0) {
        wanted.splice(matchIdx, 1); // satisfied verbatim (hook and matcher equal)
      } else {
        const familyIdx = wanted.findIndex(
          (w) => typeof w.hook.command === "string" && sameFamily(w.hook.command, hook.command!),
        );
        if (familyIdx >= 0) {
          const w = wanted[familyIdx];
          group.hooks[i] = w.hook; // stale → replace hook in place
          if (w.matcher === undefined) delete group.matcher;
          else group.matcher = w.matcher; // keep the common matcher in lockstep
          wanted.splice(familyIdx, 1);
          result.updated++;
          result.changed = true;
        } else {
          group.hooks.splice(i, 1); // managed entry with no common counterpart → drop
          result.removed++;
          result.changed = true;
        }
      }
    }
  }
  if (wanted.length > 0) {
    // Append each missing managed hook as a group carrying its common matcher, so
    // a repaired variant never gains a matcher-less catch-all group.
    const byMatcher = new Map<string | undefined, HookEntry[]>();
    for (const w of wanted) {
      const bucket = byMatcher.get(w.matcher) ?? [];
      bucket.push(w.hook);
      byMatcher.set(w.matcher, bucket);
    }
    for (const [matcher, entries] of byMatcher) {
      list.push(matcher === undefined ? { hooks: entries } : { matcher, hooks: entries });
    }
    result.added = wanted.length;
    result.changed = true;
  }
  // drop group-shaped entries the removals may have emptied; flat entries are kept
  const isLiveGroup = (g: HookGroup): boolean => !Array.isArray(g.hooks) || g.hooks.length > 0;
  const dead = list.filter((g) => !isLiveGroup(g)).length;
  if (dead > 0) {
    result.pruned = dead;
    result.changed = true;
  }
  (variant.hooks as Record<string, unknown>)[event] = (list as HookGroup[]).filter(isLiveGroup);
  return result;
}

/** v1.0.0 API retained as a wrapper: managed SessionStart entries only. */
export function syncManagedSessionStart(common: Settings, variant: Settings): SyncResult {
  return syncManagedEntries(common, variant, "SessionStart");
}

function settingsPath(rootDir: string, variant: string, platform: Platform): string {
  return join(rootDir, "templates", variant, `.${platform}`, "settings.json");
}

export function drifts(rootDir: string): string[] {
  const out: string[] = [];
  const variants = deriveVariants(rootDir);
  for (const platform of ["claude", "gemini"] as const) {
    const commonPath = settingsPath(rootDir, "common", platform);
    if (!existsSync(commonPath)) {
      out.push(`templates/common/.${platform}/settings.json missing`);
      continue;
    }
    const common = JSON.parse(readFileSync(commonPath, "utf-8")) as Settings;
    for (const v of variants) {
      const p = settingsPath(rootDir, v, platform);
      if (!existsSync(p)) {
        out.push(`templates/${v}/.${platform}/settings.json missing`);
        continue;
      }
      let total = { added: 0, updated: 0, removed: 0, pruned: 0 };
      const variant = JSON.parse(readFileSync(p, "utf-8")) as Settings;
      for (const { event } of SYNC_TARGETS.filter((t) => t.platform === platform)) {
        const merged = syncManagedEntries(common, JSON.parse(JSON.stringify(variant)), event);
        total = {
          added: total.added + merged.added,
          updated: total.updated + merged.updated,
          removed: total.removed + merged.removed,
          pruned: total.pruned + merged.pruned,
        };
      }
      if (total.added + total.updated + total.removed + total.pruned > 0) {
        out.push(
          `templates/${v}/.${platform}/settings.json drifts (added ${total.added}, updated ${total.updated}, removed ${total.removed}, pruned ${total.pruned})`,
        );
      }
    }
  }
  return out;
}

function main(): void {
  const root = process.env.TICKET_WORKSPACE_ROOT ?? WORKSPACE_ROOT; // test seam, same pattern as ticket.ts
  if (process.argv.includes("--list")) {
    // v1.3.0: print the derived variant set without touching any file (verification path).
    for (const v of deriveVariants(root)) console.log(v);
    return;
  }
  const check = process.argv.includes("--check");
  if (check) {
    const found = drifts(root);
    if (found.length > 0) {
      console.error(`❌ variant settings.json managed-hook drift (${found.length}):`);
      for (const f of found) console.error(`   ${f}`);
      console.error("   Remedy: bun scripts/sync-variant-settings.ts");
      process.exit(1);
    }
    console.log(
      `✅ variant settings.json managed hooks: ${deriveVariants(root).length} variants × ${SYNC_TARGETS.length} channels in sync with templates/common.`,
    );
    return;
  }
  const variants = deriveVariants(root);
  let touched = 0;
  for (const platform of ["claude", "gemini"] as const) {
    const commonPath = settingsPath(root, "common", platform);
    if (!existsSync(commonPath)) {
      console.log(`  ⚠️  templates/common/.${platform}/settings.json missing, skipping ${platform}`);
      continue;
    }
    const common = JSON.parse(readFileSync(commonPath, "utf-8")) as Settings;
    for (const v of variants) {
      const p = settingsPath(root, v, platform);
      if (!existsSync(p)) {
        console.log(`  ⚠️  templates/${v}/.${platform}/settings.json missing, skipping`);
        continue;
      }
      const variant = JSON.parse(readFileSync(p, "utf-8")) as Settings;
      let res = { added: 0, updated: 0, removed: 0, changed: false };
      for (const { event } of SYNC_TARGETS.filter((t) => t.platform === platform)) {
        const r = syncManagedEntries(common, variant, event);
        res = {
          added: res.added + r.added,
          updated: res.updated + r.updated,
          removed: res.removed + r.removed,
          changed: res.changed || r.changed,
        };
      }
      if (res.changed) {
        const tmp = `${p}.tmp-${process.pid}`;
        writeFileSync(tmp, JSON.stringify(variant, null, 2) + "\n", "utf-8");
        renameSync(tmp, p);
        console.log(
          `  ✓ templates/${v}/.${platform}/settings.json — added ${res.added}, updated ${res.updated}, removed ${res.removed}`,
        );
        touched++;
      } else {
        console.log(`  —  templates/${v}/.${platform}/settings.json in sync`);
      }
    }
  }
  console.log(`\n${touched === 0 ? "All variant settings in sync." : `${touched} variant file(s) updated.`}`);
}

if (import.meta.main) main();
