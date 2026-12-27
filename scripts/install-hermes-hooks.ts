#!/usr/bin/env bun
/**
 * install-hermes-hooks.ts — idempotent user-settings installer for the Hermes
 * GateGuard `pre_tool_call` shell hook (T-20261227-016).
 *
 * Hermes shell hooks live in the user's `~/.hermes/config.yaml`, not in the
 * project, so a repository cannot deliver them. This installer adds (and
 * removes) one `pre_tool_call` entry with matcher `write_file|patch` that runs
 * `scripts/hooks/gateguard-fact-force.ts --platform hermes`.
 *
 * The user must approve the hook on first use in Hermes (per-(event, command)
 * consent allowlist); this installer never touches that allowlist.
 *
 * Usage:
 *   bun scripts/install-hermes-hooks.ts --dry-run
 *   bun scripts/install-hermes-hooks.ts --apply
 *   bun scripts/install-hermes-hooks.ts --dry-run --uninstall
 *   bun scripts/install-hermes-hooks.ts --apply --uninstall
 *
 * NEVER RUN AUTOMATICALLY; user approval required.
 * Env: HERMES_HOME overrides ~/.hermes for the test seam.
 *
 * @version 1.0.0
 * v1.0.0 (2026-12-27, T-20261227-016 — design docs/designs/2026-12-27-gateguard-platform-coverage-design.md):
 *          initial installer. Vendor source: hermes-agent 0.19.0 shell hooks
 *          (apps/docs/content/en/user-guide/features/hooks.md, agent/shell_hooks/).
 */

import {
  chmodSync,
  copyFileSync,
  existsSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import {
  hasHermesGateguardHook,
  removeHermesGateguardHook,
  setHermesGateguardHook,
} from "./helpers/hermes-hooks-edit.ts";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const WORKSPACE_ROOT = resolve(SCRIPT_DIR, "..");
const HOOK_SCRIPT = join(WORKSPACE_ROOT, "scripts", "hooks", "gateguard-fact-force.ts");

interface HermesPathOptions {
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  homedir?: () => string;
}

/** Hermes config path: HERMES_HOME/config.yaml, else ~/.hermes/config.yaml. */
export function hermesConfigPath(opts: HermesPathOptions = {}): string {
  const env = opts.env ?? process.env;
  const home = (opts.homedir ?? homedir)();
  if (env.HERMES_HOME) return join(env.HERMES_HOME, "config.yaml");
  return join(home, ".hermes", "config.yaml");
}

function findBun(): string {
  const base = basename(process.execPath).toLowerCase();
  if (base === "bun" || base === "bun.exe") return process.execPath;
  const found = Bun.which("bun");
  if (found && isAbsolute(found)) return found;
  throw new Error("bun not found: cannot determine an absolute path for the Hermes hook command");
}

/** Build the shell-hook command Hermes runs via shlex.split (shell=false). */
export function buildHermesHookCommand(bunPath: string, scriptPath: string = HOOK_SCRIPT): string {
  const quote = (p: string) => (/\s/.test(p) ? `"${p}"` : p);
  return `${quote(bunPath)} ${quote(scriptPath)} --platform hermes`;
}

function backupAndWrite(configPath: string, next: string): void {
  const mode = statSync(configPath).mode;
  const backup = `${configPath}.bak`;
  try {
    copyFileSync(configPath, backup);
    chmodSync(backup, 0o600);
  } catch {
    // A backup is best-effort; the atomic rename below is the write contract.
  }
  const tmp = `${configPath}.tmp-${process.pid}-${Date.now()}`;
  try {
    writeFileSync(tmp, next, "utf-8");
    try {
      chmodSync(tmp, mode);
    } catch {
      // chmod is best-effort on platforms without POSIX modes.
    }
    renameSync(tmp, configPath);
  } catch (err) {
    try {
      unlinkSync(tmp);
    } catch {
      // ignore cleanup failure
    }
    throw err;
  }
}

function usage(): void {
  console.log(`Usage: bun scripts/install-hermes-hooks.ts [--dry-run | --apply] [--uninstall]

  --dry-run     Report the planned change without writing (exit 0)
  --apply       Write the change to the Hermes user config
  --uninstall   Remove the GateGuard pre_tool_call entry instead of adding it

Config: $HERMES_HOME/config.yaml, else ~/.hermes/config.yaml.
The hook itself is approved on first use inside Hermes; this installer never edits that allowlist.`);
}

function main(): number {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    usage();
    return 0;
  }
  const known = new Set(["--dry-run", "--apply", "--uninstall", "--help", "-h"]);
  const unknown = args.filter((a) => !known.has(a));
  if (unknown.length > 0) {
    console.error(`Unknown argument(s): ${unknown.join(", ")}`);
    usage();
    return 2;
  }
  const dryRun = args.includes("--dry-run");
  const apply = args.includes("--apply");
  const uninstall = args.includes("--uninstall");
  if (dryRun && apply) {
    console.error("Choose either --dry-run or --apply, not both.");
    return 2;
  }
  if (!dryRun && !apply) {
    usage();
    const configPath = hermesConfigPath();
    if (!existsSync(configPath)) {
      console.log(`\nHermes config not found at ${configPath} — nothing to do.`);
    } else {
      const text = readFileSync(configPath, "utf-8");
      console.log(
        `\nCurrent state: ${hasHermesGateguardHook(text) ? "GateGuard hook configured" : "GateGuard hook not configured"} (${configPath})`,
      );
    }
    return 2;
  }

  const configPath = hermesConfigPath();
  if (!existsSync(configPath)) {
    console.log(`Hermes config not found at ${configPath} — skipped (this installer never creates a client config).`);
    return 0;
  }
  const before = readFileSync(configPath, "utf-8");
  let after: string;
  try {
    after = uninstall
      ? removeHermesGateguardHook(before)
      : setHermesGateguardHook(before, { command: buildHermesHookCommand(findBun()) });
  } catch (err) {
    console.error(`ERROR: ${(err as Error).message}`);
    return 1;
  }
  if (after === before) {
    console.log(`Already ${uninstall ? "absent" : "configured"} in ${configPath} — no change.`);
    return 0;
  }
  if (dryRun) {
    console.log(`${uninstall ? "Would remove" : "Would configure"} the GateGuard pre_tool_call hook in ${configPath}.`);
    return 0;
  }
  backupAndWrite(configPath, after);
  console.log(`${uninstall ? "Removed" : "Configured"} the GateGuard pre_tool_call hook in ${configPath}.`);
  if (!uninstall) {
    console.log("Approve the hook on first use inside Hermes (per-(event, command) consent prompt).");
  }
  return 0;
}

if (import.meta.main) process.exit(main());
