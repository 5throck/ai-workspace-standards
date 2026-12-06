#!/usr/bin/env bun
// @version 1.2.0
// v1.2.0 (2026-12-06, Windows CI): check 3 compares canonical paths, not raw
//          realpath strings. On win32 `realpathSync` can return an 8.3 short
//          name (the mkdtemp fixture) or a drive-letter casing that differs
//          from `import.meta.dir`, so a legitimate root was refused with exit 2.
//          `canonicalPath()` tries `realpathSync.native` first (the OS resolver
//          expands short names), falls back to `realpathSync`, and case-folds on
//          win32 only — the same repair precedent as
//          `retract-delivery-tombstone.ts` (PR #2398). The exact-root check is
//          unchanged: parents and children are still rejected.
// v1.1.0 (2026-12-06, spec
//          docs/designs/2026-12-06-spoke-delegation-improvement-gate-design.md
//          §4.8): `approval-verify <ticket-id> [--project <co-spoke>] [--sha
//          <hex>]` joins the spoke command set as a passthrough to the root CLI.
//          The requester stamped from this shim's own location IS the project
//          the spoke proves: --project is optional (stamped when omitted) and a
//          typed value that disagrees with the stamp is refused here with exit 2
//          — a spoke verifies only its own approval.
// v1.0.0 (2026-12-06, spec
//          docs/designs/2026-12-06-spoke-delegation-improvement-gate-design.md
//          §2.3/§2.4): the single documented filing command for every fleet
//          spoke. A thin shim, delivered to each project (Layer L0+L1+L2): it
//          resolves the workspace root with the three fail-closed checks
//          (candidate/scripts/ticket.ts + candidate/docs/workspace-schema.json
//          exist, and the caller's project is physically a child of the
//          candidate root after realpath), stamps the requesting project from
//          its OWN filesystem location (never an operator-typed flag), and execs
//          the root CLI. It never sets TICKET_WORKSPACE_ROOT — that variable
//          redirects ticket.ts's store and is a test seam; a spoke-local store
//          is exactly the per-hub store ADR-0103 forbids — and it refuses to
//          run when the variable is already set. `--root <path>` is the explicit
//          operator escape; the wrapper never guesses a second candidate.
//          Subcommands: create (adds --requester), change-request (passthrough),
//          status (read-only passthrough to `show`), approval-verify (v1.1.0).
// delegate.ts — spoke-side delegation shim. No relative imports: the file must
// run from a delivered project where only the root CLI is authoritative.
// Design: docs/adr/0103-hub-delegation-channel-n2-exception.md (single root store),
//         docs/designs/2026-12-06-spoke-delegation-improvement-gate-design.md §2.

import { existsSync, readFileSync, realpathSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

/** Exit 2 is the wrapper's own refusal (the root CLI's exit codes pass through
 * unchanged): a spoke can tell "no workspace root here" from "ticket.ts said no". */
function die(message: string): never {
  console.error(`delegate: ${message}`);
  process.exit(2);
}

/** Extracts the explicit `--root <path>` escape from the argv list; everything
 * else passes through to the root CLI untouched. */
function extractRoot(args: string[]): { root: string | null; rest: string[] } {
  const rest: string[] = [];
  let root: string | null = null;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--root") {
      const value = args[i + 1];
      if (value === undefined || value.startsWith("--")) die("--root requires a path: --root <workspace-root>");
      root = value;
      i++;
      continue;
    }
    rest.push(args[i]);
  }
  return { root, rest };
}

/** hub_topology.hubs[] names, read straight from the root's schema (no import —
 * the shim must not depend on delivered helpers). An absent registry is a clean
 * no; the root CLI still runs check 1 on its own. */
function registryHubNames(workspaceRoot: string): string[] {
  const schemaPath = join(workspaceRoot, "docs", "workspace-schema.json");
  if (!existsSync(schemaPath)) return [];
  let schema: Record<string, unknown>;
  try {
    schema = JSON.parse(readFileSync(schemaPath, "utf-8")) as Record<string, unknown>;
  } catch {
    return [];
  }
  const hubs = (schema["hub_topology"] as Record<string, unknown> | undefined)?.["hubs"];
  if (!Array.isArray(hubs)) return [];
  return hubs
    .map((row) => (row && typeof row === "object" ? (row as Record<string, unknown>)["name"] : undefined))
    .filter((name): name is string => typeof name === "string");
}

/** Canonical form for path comparison (v1.2.0). On win32 the OS resolver
 * (`realpathSync.native`) expands the 8.3 short names a mkdtemp fixture and a
 * TemporaryDirectory can carry, and `import.meta.dir` may spell the drive letter
 * in another casing than the operator's `--root`; neither difference means a
 * different directory. Case-folding applies on win32 only. */
function canonicalPath(path: string): string | null {
  const attempts: Array<() => string> = [() => realpathSync.native(path), () => realpathSync(path)];
  for (const attempt of attempts) {
    try {
      const resolved = attempt();
      return process.platform === "win32" ? resolved.toLowerCase() : resolved;
    } catch {
      // try the next resolver
    }
  }
  return null;
}

function runRootCli(ticketCli: string, args: string[]): never {
  const proc = spawnSync(process.execPath, [ticketCli, ...args], { stdio: "inherit" });
  if (proc.error) die(`could not run ${ticketCli}: ${proc.error.message}`);
  process.exit(proc.status ?? 1);
}

const [, , sub, ...rawArgs] = process.argv;

// §2.4: the variable is a test seam. If it is already set the wrapper cannot
// know which store the CLI would write, and honouring it is the per-hub-store
// defect ADR-0103 names — refuse and explain.
if (process.env.TICKET_WORKSPACE_ROOT !== undefined && process.env.TICKET_WORKSPACE_ROOT !== "") {
  die(
    `TICKET_WORKSPACE_ROOT is set (${process.env.TICKET_WORKSPACE_ROOT}) — that variable redirects ticket.ts's store and is a test seam only; a spoke-local store is the per-hub store ADR-0103 forbids. Unset it and re-run`,
  );
}

const { root: rootArg, rest: args } = extractRoot(rawArgs);
// The shim lives at <root>/Projects/<spoke>/scripts/delegate.ts: the project dir
// is one level up and the workspace root three. (The design's §2.4 sketch writes
// resolve(import.meta.dir, "..", ".."); from .../scripts that stops at Projects/,
// which cannot satisfy check 3 — the intent, and this implementation, is the root.)
const ownDir = resolve(import.meta.dir, "..");
const candidate = rootArg !== null ? resolve(rootArg) : resolve(import.meta.dir, "..", "..", "..");
const ticketCli = join(candidate, "scripts", "ticket.ts");
const fallback = "run bun <workspace-root>/scripts/ticket.ts directly";

// Three checks, all required, fail closed (§2.4). All path comparisons run on
// realpath, matching the attach-mode constraint precedent.
if (!existsSync(ticketCli) || !existsSync(join(candidate, "docs", "workspace-schema.json"))) {
  die(`not inside a workspace root (checked ${candidate}); ${fallback}`);
}
const ownReal = canonicalPath(ownDir);
const projectReal = canonicalPath(join(candidate, "Projects", basename(ownDir)));
if (ownReal === null || projectReal === null || ownReal !== projectReal) {
  die(`not inside a workspace root (checked ${candidate}); ${fallback}`);
}

// Requester stamping: the project is this shim's own parent directory, so a
// local operator cannot type a different one through the documented command.
const requester = basename(ownDir);
if (!/^co-[a-z0-9-]{1,40}$/.test(requester)) {
  die(
    `requesting project ${JSON.stringify(requester)} does not match co-<slug> — is this shim inside Projects/<spoke>/scripts/?`,
  );
}

if (sub === "create") {
  const hubIndex = args.indexOf("--hub");
  if (hubIndex >= 0) {
    const hub = args[hubIndex + 1];
    if (hub === undefined || hub.startsWith("--")) die("--hub requires a hub name: --hub co-<slug>");
    if (!/^co-[a-z0-9-]{1,40}$/.test(hub)) die(`--hub must match co-<slug> (got ${hub})`);
    const names = registryHubNames(candidate);
    if (names.length > 0 && !names.includes(hub)) {
      die(
        `'${hub}' is not a hub_topology.hubs[] hub (registry: ${names.join(", ")}) — delegation routes only to a hub`,
      );
    }
  }
  runRootCli(ticketCli, ["create", ...args, "--requester", requester]);
} else if (sub === "change-request") {
  // Passthrough: the root CLI owns hub identity, actor rules and refusal codes.
  runRootCli(ticketCli, ["change-request", ...args]);
} else if (sub === "status") {
  const id = args[0];
  if (id === undefined || id.startsWith("--")) die("usage: delegate.ts status <ticket-id>");
  runRootCli(ticketCli, ["show", id, ...args.slice(1)]);
} else if (sub === "approval-verify") {
  // §4.8: the spoke proves approval before the next work step. --project is
  // optional — the shim's own location already states the project — and a
  // typed value that disagrees with the stamp is refused here.
  const id = args[0];
  if (id === undefined || id.startsWith("--")) {
    die("usage: delegate.ts approval-verify <ticket-id> [--project <co-spoke>] [--sha <hex>]");
  }
  const verifyArgs = args.slice(1);
  const projectIndex = verifyArgs.indexOf("--project");
  if (projectIndex >= 0) {
    const typed = verifyArgs[projectIndex + 1];
    if (typed === undefined || typed.startsWith("--")) die("--project requires a project id: --project co-<slug>");
    if (typed !== requester) {
      die(
        `--project '${typed}' does not match this checkout's project '${requester}' — a spoke verifies only its own approval`,
      );
    }
    runRootCli(ticketCli, ["approval-verify", id, ...verifyArgs]);
  }
  runRootCli(ticketCli, ["approval-verify", id, "--project", requester, ...verifyArgs]);
} else {
  die(
    'usage: bun scripts/delegate.ts <create --manual "<title>" --hub <hub> [--priority-alias P2] | change-request <file|review|approve|reject|supersede> <ticket-id> … | status <ticket-id> | approval-verify <ticket-id> [--sha <hex>]> [--root <workspace-root>]',
  );
}
