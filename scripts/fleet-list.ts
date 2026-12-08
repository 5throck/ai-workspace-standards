#!/usr/bin/env bun
/**
 * fleet-list.ts — fleet membership SSOT wrapper CLI (project-resync runner
 * input; design docs/designs/2026-11-07-fleet-membership-ssot-design.md §5, §7).
 * @version 1.2.0
 *
 * v1.2.0 (2026-12-09, T-20261209-001 — design
 *          docs/designs/2026-12-09-fleet-delivery-integrity-design.md D3):
 *          reports EVERY rejected Projects/ directory, not just linked worktrees
 *          — a `.git`-less directory (Projects/co-security-worktrees) is now a
 *          reported skip with kind "no-git" instead of a phantom member. stdout
 *          stays the pure one-path-per-line runner contract; each skip is one
 *          `SKIP <path> — <reason>` line on STDERR, and `--json` skipped[] rows
 *          carry {id, path, kind, reason}.
 * v1.1.0 (2026-12-07, T-20261207-020 — spec
 *          docs/designs/2026-12-07-fleet-worktree-exclusion-design.md §4):
 *          linked-worktree husks under Projects/ are excluded from the member
 *          set by lib/fleet.ts and REPORTED here — one `SKIP <path> — <reason>`
 *          line on STDERR per skip (stdout stays the pure one-path-per-line
 *          runner contract), plus a `skipped` array in --json. Reporting is the
 *          requirement: a silent skip is what let the 17-vs-16 membership drift
 *          hide (Projects/co-security-wt-<slug>, a live worktree of
 *          co-security on another session's branch).
 * v1.0.0 (2026-11-07, spec
 *          docs/designs/2026-11-07-fleet-membership-ssot-design.md §5,
 *          DEC-20261107-01): initial — prints the derived fleet member set.
 *
 * The daily fleet runner derives its project set from THIS script, never
 * from a raw `Projects/co-*` glob (design §7 wording). Membership =
 * Projects/co-* directories minus the exclusions recorded in
 * docs/fleet-membership.json and minus linked git worktrees — derived
 * exclusively through lib/fleet.ts.
 *
 * Usage:
 *   bun scripts/fleet-list.ts              # one member path per line (sorted)
 *   bun scripts/fleet-list.ts --json      # {"root",count,projects,excluded,skipped}
 *   bun scripts/fleet-list.ts --root <path>  # workspace root override (fixtures / read-only inspection)
 *
 * Exit codes: 0 on success (including the registry-absent historical
 * behavior — zero exclusions); 1 when the registry file is MALFORMED
 * (fail-closed: the runner must STOP Phase II and file an urgent ticket —
 * design §7 — never fall back to a raw glob). A skipped linked worktree is
 * NOT an error — it is a reported, non-fatal exclusion.
 */

import { resolve } from "node:path";
import { fleetExclusions, listFleetProjects, skippedFleetDirs } from "./lib/fleet.ts";

function parseArgs(argv: string[]): { json: boolean; root?: string; help: boolean } {
  const out: { json: boolean; root?: string; help: boolean } = { json: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--json") out.json = true;
    else if (argv[i] === "--root") out.root = argv[++i];
    else if (argv[i] === "--help" || argv[i] === "-h") out.help = true;
    else {
      console.error(`fleet-list.ts: unknown argument '${argv[i]}' (accepted: --json, --root <path>, --help)`);
      process.exit(2);
    }
  }
  return out;
}

function main(): void {
  const { json, root: rootArg, help } = parseArgs(process.argv.slice(2));
  const root = resolve(rootArg ?? resolve(import.meta.dir, ".."));
  if (help) {
    console.log(`fleet-list.ts — fleet membership SSOT (docs/fleet-membership.json)

Usage: bun scripts/fleet-list.ts [--json] [--root <path>]

Prints the fleet member set: Projects/co-* directories minus recorded
exclusions and minus any directory that is not an independent git checkout
(a .git FILE = linked worktree/submodule; no .git at all = a husk). Each
skipped directory is reported on stderr as "SKIP <path> — <reason>".
--json emits {"root","count","projects","excluded","skipped"} (skipped rows
carry {id,path,kind,reason}; kind is "linked-worktree" or "no-git").`);
    return;
  }
  let projects: string[];
  let skipped: ReturnType<typeof skippedFleetDirs>;
  try {
    projects = listFleetProjects(root);
    // Same derivation pass as the member set (lib/fleet.ts deriveFleet) — a
    // path can be a member or a reported skip, never silently neither.
    skipped = skippedFleetDirs(root);
  } catch (err) {
    // Fail-closed (design §4/§7): a malformed registry must STOP the runner,
    // never degrade to a raw Projects/co-* glob.
    console.error(`fleet-list.ts: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
  // LOUD by design: stderr keeps stdout the pure path-per-line runner contract,
  // while an operator still sees every directory the membership rule rejected.
  for (const s of skipped) console.error(`fleet-list.ts: SKIP ${s.path} — ${s.reason}`);
  if (json) {
    const excluded = fleetExclusions(root).map((e) => ({
      id: e.id,
      decided: e.decided,
      decision_ref: e.decision_ref,
    }));
    console.log(JSON.stringify({ root, count: projects.length, projects, excluded, skipped }, null, 2));
    return;
  }
  for (const p of projects) console.log(p);
}

if (import.meta.main) main();
