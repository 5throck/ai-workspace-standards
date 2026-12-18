#!/usr/bin/env bun
// @version 1.2.0
// automation-lock.ts — file-based exclusivity lock for unattended local
// automations (T-20260926-021; design docs/designs/2026-09-26-runner-lock-retry-enforcement-design.md D1).
//
// v1.2.0 (2026-12-18, design docs/designs/2026-12-18-automation-lock-state-dir-release-fix-design.md):
// `status`, `acquire` and `release` now accept `--state-dir <absolute-path>` (same
// flag shape as `run`/`hold`); a relative or missing value fails closed with exit
// 1. Before this, `status` always read the script-relative default directory, so a
// runner in an isolated per-run worktree verified "free" against an empty local
// `.pipeline-state` while the shared lock stayed held. `releaseLock` also refuses
// a foreign-host lock without `--force` (fail closed: never break a foreign-host
// lock by default). Model-level release/acquire/status behavior for the default
// state directory is unchanged.
//
// v1.1.0 (2026-12-15, owner-authorized Orca runner production activation;
// DEC-20261215-01): add the long-lived `hold` subcommand. An unattended agent
// runner cannot wrap itself in `run <name> -- <command>`, so `hold` acquires the
// lock in its own long-lived process, verifies ownership, stays alive, re-checks
// ownership periodically (exiting 1 without releasing another owner's lock if
// the record changes or disappears), and releases only its own lock on
// SIGINT/SIGTERM. `hold` never breaks stale/foreign/corrupt/held locks; it
// accepts unified-automation (the `acquire` refusal for that name stays).
//
// v1.0.0 (2026-09-26): the 01:30 fleet-review and 03:00 governance-ticket
// runners documented collision safety as prompt prose only. This script makes
// exclusivity mechanical: a lock records pid + hostname + acquired-at under
// .pipeline-state/ (gitignored), `acquire` fails while a LIVE same-host holder
// exists, and a dead-pid / foreign-host / corrupt record is reported and —
// with --break-stale — removed atomically so an unattended run can recover
// without a human.
//
// Usage:
//   bun scripts/automation-lock.ts acquire <name> [--break-stale] [--state-dir <absolute-path>]
//   bun scripts/automation-lock.ts release <name> [--force] [--state-dir <absolute-path>]
//   bun scripts/automation-lock.ts status [name] [--state-dir <absolute-path>]
//   bun scripts/automation-lock.ts run <name> --state-dir <shared-absolute-path> -- <command> [args...]
//   bun scripts/automation-lock.ts hold <name> --state-dir <shared-absolute-path>
//
// Exit codes: 0 (acquired / released / reported / hold released on signal),
// 1 (lock held, stale lock without --break-stale, hold could not acquire,
// ownership lost while holding, release failure, or usage error). Runners wire
// the empty-queue fast path lock-free and call `acquire` right before batch
// work; a non-zero exit means "defer this run, report only". `hold` stays alive
// for the whole run and releases only its own lock.
//
// Non-goals (design D4): no cross-host advisory locking — a foreign-host
// record is treated as stale and breakable, matching the single-operator
// workspace reality.

import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join, resolve, dirname, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const WORKSPACE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_STATE_DIR = join(WORKSPACE_ROOT, ".pipeline-state");

export interface LockRecord {
  name: string;
  pid: number;
  hostname: string;
  acquiredAt: string;
}

export interface LockOptions {
  /** Override the state directory (tests). Defaults to <workspace>/.pipeline-state. */
  stateDir?: string;
  breakStale?: boolean;
  force?: boolean;
}

export type LockOutcome =
  | {
      ok: true;
      state: "acquired" | "broke-stale" | "released" | "free" | "held" | "missing" | "stale";
      record?: LockRecord;
      message: string;
    }
  | { ok: false; state: "held-live" | "stale" | "corrupt" | "foreign" | "error"; record?: LockRecord; message: string };

function lockPath(name: string, stateDir: string): string {
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(name)) throw new Error(`invalid lock name: ${name}`);
  return join(stateDir, `automation-${name}.lock`);
}

/** True when `pid` refers to a live process (EPERM = alive but not ours). */
export function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

export function readLock(name: string, opts: LockOptions = {}): LockRecord | null {
  try {
    const raw = readFileSync(lockPath(name, opts.stateDir ?? DEFAULT_STATE_DIR), "utf-8");
    const parsed = JSON.parse(raw) as LockRecord;
    if (typeof parsed.pid !== "number" || typeof parsed.hostname !== "string") return null; // corrupt shape
    return parsed;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    return null; // unparseable → corrupt
  }
}

function tryCreate(name: string, stateDir: string): boolean {
  try {
    const record: LockRecord = { name, pid: process.pid, hostname: hostname(), acquiredAt: new Date().toISOString() };
    // 'wx' = fail if the file exists → atomic-enough create on a local FS.
    writeFileSync(lockPath(name, stateDir), JSON.stringify(record, null, 2) + "\n", { flag: "wx" });
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw err;
  }
}

export function acquireLock(name: string, opts: LockOptions = {}): LockOutcome {
  const stateDir = opts.stateDir ?? DEFAULT_STATE_DIR;
  mkdirSync(stateDir, { recursive: true });
  if (tryCreate(name, stateDir)) {
    return { ok: true, state: "acquired", message: `lock '${name}' acquired (pid ${process.pid})` };
  }
  const record = readLock(name, opts);
  if (record === null) {
    // Corrupt record: a real holder cannot be proven — breakable per design R2.
    if (opts.breakStale) {
      rmSync(lockPath(name, stateDir));
      if (tryCreate(name, stateDir))
        return { ok: true, state: "broke-stale", message: `corrupt lock '${name}' broken and re-acquired` };
    }
    return { ok: false, state: "corrupt", message: `lock '${name}' is corrupt — re-run with --break-stale to recover` };
  }
  const sameHost = record.hostname === hostname();
  if (sameHost && pidAlive(record.pid)) {
    return {
      ok: false,
      state: "held-live",
      record,
      message: `lock '${name}' is HELD by live pid ${record.pid} (since ${record.acquiredAt}) — defer this run`,
    };
  }
  if (sameHost) {
    if (!opts.breakStale) {
      return {
        ok: false,
        state: "stale",
        record,
        message: `lock '${name}' is STALE (pid ${record.pid} is dead, since ${record.acquiredAt}) — re-run with --break-stale`,
      };
    }
  } else if (!opts.breakStale) {
    return {
      ok: false,
      state: "foreign",
      record,
      message: `lock '${name}' was left by foreign host ${record.hostname} — re-run with --break-stale`,
    };
  }
  rmSync(lockPath(name, stateDir));
  if (tryCreate(name, stateDir)) {
    return {
      ok: true,
      state: "broke-stale",
      record,
      message: `stale lock '${name}' broken (dead pid ${record.pid}${sameHost ? "" : `, host ${record.hostname}`}) and re-acquired`,
    };
  }
  return { ok: false, state: "error", message: `lock '${name}' could not be re-acquired after break` };
}

export function releaseLock(name: string, opts: LockOptions = {}): LockOutcome {
  const stateDir = opts.stateDir ?? DEFAULT_STATE_DIR;
  const record = readLock(name, opts);
  if (record === null) {
    return { ok: true, state: "missing", message: `no lock '${name}' to release` };
  }
  const sameHost = record.hostname === hostname();
  if (!opts.force && !sameHost) {
    return {
      ok: false,
      state: "foreign",
      record,
      message: `lock '${name}' was left by foreign host ${record.hostname} — refusing to release without --force`,
    };
  }
  if (!opts.force && sameHost && pidAlive(record.pid) && record.pid !== process.pid) {
    return {
      ok: false,
      state: "held-live",
      record,
      message: `lock '${name}' is held by another live process (pid ${record.pid}) — not releasing without --force`,
    };
  }
  rmSync(lockPath(name, stateDir));
  return { ok: true, state: "released", record, message: `lock '${name}' released` };
}

export function lockStatus(name: string, opts: LockOptions = {}): LockOutcome {
  const record = readLock(name, opts);
  if (record === null) return { ok: true, state: "free", message: `lock '${name}' is free` };
  const alive = record.hostname === hostname() && pidAlive(record.pid);
  return {
    ok: true,
    state: alive ? "held" : "stale",
    record,
    message: `lock '${name}' ${alive ? "HELD" : "STALE"} — pid ${record.pid} on ${record.hostname}, since ${record.acquiredAt}`,
  };
}

// ── CLI (import-safe: logic is exported for tests) ───────────────────────────

function print(outcome: LockOutcome): number {
  const icon = outcome.ok ? "✅" : "❌";
  console.log(`${icon} ${outcome.message}`);
  return outcome.ok ? 0 : 1;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const cmd = args[0];
  if (cmd === "run") {
    // Keep the lock owner alive for the full child lifetime. In contrast to
    // acquire, this command MUST NOT take over an unverifiable stale lock.
    const separator = args.indexOf("--");
    const options = args.slice(1, separator < 0 ? args.length : separator);
    const name = options[0];
    const stateIndex = options.indexOf("--state-dir");
    const stateDir = stateIndex >= 0 ? options[stateIndex + 1] : undefined;
    const command = separator < 0 ? [] : args.slice(separator + 1);
    if (!name || !stateDir || !command.length || options.length !== 3 || stateIndex !== 1) {
      console.error(
        "usage: bun scripts/automation-lock.ts run <name> --state-dir <shared-absolute-path> -- <command> [args...]",
      );
      process.exit(1);
    }
    if (!isAbsolute(stateDir)) {
      console.error("lock state directory must be an absolute shared path");
      process.exit(1);
    }
    const acquired = acquireLock(name, { stateDir });
    if (!acquired.ok) process.exit(print(acquired));
    const owner = readLock(name, { stateDir });
    if (!owner || owner.pid !== process.pid || owner.hostname !== hostname()) {
      console.error("unable to verify lock ownership; refusing to launch");
      process.exit(1);
    }
    print(acquired);
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(command[0]!, command.slice(1), { stdio: "inherit" });
    } catch (error) {
      releaseLock(name, { stateDir });
      console.error(`could not launch supervised command: ${String(error)}`);
      process.exit(1);
    }
    for (const signal of ["SIGINT", "SIGTERM"] as const) {
      process.on(signal, () => {
        child.kill(signal);
      });
    }
    const result = await new Promise<number>((resolveResult) => {
      child.once("error", (error) => {
        console.error(`supervised command failed: ${error.message}`);
        resolveResult(1);
      });
      child.once("exit", (code, signal) => resolveResult(code ?? (signal ? 1 : 1)));
    });
    const current = readLock(name, { stateDir });
    if (
      !current ||
      current.pid !== owner.pid ||
      current.hostname !== owner.hostname ||
      current.acquiredAt !== owner.acquiredAt
    ) {
      console.error("lock ownership changed; refusing to release another owner's lock");
      process.exit(1);
    }
    const released = releaseLock(name, { stateDir });
    if (!released.ok) {
      console.error(`lock release failed: ${released.message}`);
      process.exit(1);
    }
    process.exit(result);
  }
  if (cmd === "hold") {
    // Long-lived lock owner for agent runners that cannot wrap themselves in
    // `run`. Fail closed: never break stale/foreign/corrupt locks; release only
    // this process's own lock on signal.
    const options = args.slice(1);
    const name = options[0];
    const stateIndex = options.indexOf("--state-dir");
    const stateDir = stateIndex >= 0 ? options[stateIndex + 1] : undefined;
    if (!name || !stateDir || options.length !== 3 || stateIndex !== 1) {
      console.error("usage: bun scripts/automation-lock.ts hold <name> --state-dir <shared-absolute-path>");
      process.exit(1);
    }
    if (!isAbsolute(stateDir)) {
      console.error("lock state directory must be an absolute shared path");
      process.exit(1);
    }
    const acquired = acquireLock(name, { stateDir });
    if (!acquired.ok) process.exit(print(acquired));
    const owner = readLock(name, { stateDir });
    if (!owner || owner.pid !== process.pid || owner.hostname !== hostname()) {
      console.error("unable to verify lock ownership; refusing to hold");
      process.exit(1);
    }
    print(acquired);
    const stillOwns = (): boolean => {
      const current = readLock(name, { stateDir });
      return (
        current !== null &&
        current.pid === owner.pid &&
        current.hostname === owner.hostname &&
        current.acquiredAt === owner.acquiredAt
      );
    };
    let exiting = false;
    const releaseOwnLock = (): never => {
      if (exiting) process.exit(1);
      exiting = true;
      if (!stillOwns()) {
        console.error("lock ownership changed; refusing to release another owner's lock");
        process.exit(1);
      }
      const released = releaseLock(name, { stateDir });
      if (!released.ok) {
        console.error(`lock release failed: ${released.message}`);
        process.exit(1);
      }
      process.exit(print(released));
    };
    for (const signal of ["SIGINT", "SIGTERM"] as const) {
      process.on(signal, () => {
        releaseOwnLock();
      });
    }
    setInterval(() => {
      if (!stillOwns()) {
        console.error("lock ownership lost (record changed or disappeared); exiting without releasing");
        process.exit(1);
      }
    }, 2000);
    await new Promise<never>(() => {});
  }
  // Global `--state-dir <absolute-path>` for the plain (non-run/hold) subcommands.
  // `run`/`hold` keep their own strict option parsing above (their args include a
  // child command after `--`, which must never be scanned for this flag).
  const plainArgs: string[] = [];
  let cliStateDir: string | undefined;
  for (let i = 1; i < args.length; i++) {
    const a = args[i]!;
    if (a === "--state-dir" || a.startsWith("--state-dir=")) {
      const value = a === "--state-dir" ? args[++i] : a.slice("--state-dir=".length);
      if (!value || !isAbsolute(value)) {
        console.error("lock state directory must be an absolute shared path");
        process.exit(1);
      }
      cliStateDir = value;
    } else {
      plainArgs.push(a);
    }
  }
  const name = plainArgs.find((a) => !a.startsWith("--"));
  const breakStale = plainArgs.includes("--break-stale");
  const force = plainArgs.includes("--force");
  if ((cmd === "acquire" || cmd === "release") && !name) {
    console.error(
      `usage: bun scripts/automation-lock.ts ${cmd} <name> ${cmd === "acquire" ? "[--break-stale]" : "[--force]"} [--state-dir <absolute-path>]`,
    );
    process.exit(1);
  }
  if (cmd === "acquire" && name === "unified-automation") {
    console.error(
      "unified-automation requires the long-lived 'run' command; acquire exits immediately and cannot own the batch lock",
    );
    process.exit(1);
  }
  if (cmd === "acquire" && name) process.exit(print(acquireLock(name, { breakStale, stateDir: cliStateDir })));
  if (cmd === "release" && name) process.exit(print(releaseLock(name, { force, stateDir: cliStateDir })));
  if (cmd === "status") {
    if (name) process.exit(print(lockStatus(name, { stateDir: cliStateDir })));
    // No name → report every lock file in the state dir (explicit or default).
    const { readdirSync, existsSync } = await import("node:fs");
    const stateDir = cliStateDir ?? DEFAULT_STATE_DIR;
    if (!existsSync(stateDir)) process.exit(0);
    const locks = readdirSync(stateDir).filter((f) => f.startsWith("automation-") && f.endsWith(".lock"));
    if (locks.length === 0) {
      console.log("✅ no automation locks present");
      process.exit(0);
    }
    let code = 0;
    for (const f of locks) {
      const outcome = lockStatus(f.replace(/^automation-/, "").replace(/\.lock$/, ""), { stateDir });
      console.log(outcome.ok ? `ℹ️  ${outcome.message}` : `❌ ${outcome.message}`);
    }
    process.exit(code);
  }
  console.error(
    "usage: bun scripts/automation-lock.ts <acquire|release|status|run|hold> [name] [--break-stale|--force] [--state-dir <absolute-path>]",
  );
  process.exit(1);
}
