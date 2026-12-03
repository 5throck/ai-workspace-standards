#!/usr/bin/env bun
// @version 1.0.0
// @l2-propagate: false
// Read-only comparison of the current worktree's governance tickets with a
// pinned Git commit. A history-prefix label describes evidence, not permission
// to overwrite or merge a ticket. See the accompanying design.
import { execFileSync } from "node:child_process";
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, readdirSync } from "node:fs";
import type { Dirent, Stats } from "node:fs";
import { join, resolve } from "node:path";
import { gitCleanEnv } from "./lib/git-env.ts";

type Ticket = { id: string; status: string; history: unknown[] };
type Entry = { bytes: Buffer; ticket: Ticket };
export type Verdict =
  | "identical"
  | "local-only"
  | "remote-only"
  | "local-history-extends"
  | "remote-history-extends"
  | "divergent";
export type Row = {
  path: string;
  id: string;
  verdict: Verdict;
  localStatus: string | null;
  remoteStatus: string | null;
  metadataDiffers: boolean | null;
  stableMetadataDiffers: boolean | null;
};
const ticketPath = /^tickets\/governance\/(?:archive\/[^\0]*\/)?(?:archive\/)?([TU]-\d{8}-\d{3,4})\.yaml$/;
const MAX_TICKET_BYTES = 64 * 1024;
const STATUSES = ["backlog", "waiting", "running", "review", "done", "failed"];
// Legacy transitions used this spelling before the current workflow adopted running.
const HISTORY_STATUSES = [...STATUSES, "in-progress"];

/** Reject calendar-invalid timestamps instead of allowing Date.parse rollover. */
function validTimestamp(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!m || Number.isNaN(Date.parse(value))) return false;
  const [, year, month, day, hour, minute, second] = m.map(Number);
  if (month < 1 || month > 12 || day < 1 || hour > 23 || minute > 59 || second > 59) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= days[month - 1];
}

function git(root: string, args: string[], input?: string): Buffer {
  return execFileSync("git", ["-C", root, ...args], {
    input,
    env: gitCleanEnv(),
    maxBuffer: 128 * 1024 * 1024,
    stdio: ["pipe", "pipe", "pipe"],
  });
}
function parse(bytes: Buffer, path: string, expectedId: string): Ticket {
  if (bytes.length > MAX_TICKET_BYTES) throw new Error(`oversized ticket: ${path}`);
  let value: unknown;
  try {
    value = Bun.YAML.parse(bytes.toString("utf8"));
  } catch {
    throw new Error(`invalid YAML: ${path}`);
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`invalid ticket: ${path}`);
  const ticket = value as Partial<Ticket>;
  if (
    ticket.id !== expectedId ||
    typeof ticket.status !== "string" ||
    !STATUSES.includes(ticket.status) ||
    !Array.isArray(ticket.history)
  )
    throw new Error(`invalid ticket identity, status or history: ${path}`);
  for (const [index, item] of ticket.history.entries()) {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`invalid history entry: ${path}`);
    const entry = item as Record<string, unknown>;
    if (!validTimestamp(entry.at)) throw new Error(`invalid history entry: ${path}`);
    if (typeof entry.action === "string") {
      if (index === 0) throw new Error(`invalid history entry: ${path}`);
      if (
        !entry.action.trim() ||
        typeof entry.actor !== "string" ||
        !entry.actor.trim() ||
        typeof entry.from !== "string" ||
        typeof entry.to !== "string"
      )
        throw new Error(`invalid history entry: ${path}`);
    } else if (
      (entry.from !== null && (typeof entry.from !== "string" || !HISTORY_STATUSES.includes(entry.from))) ||
      typeof entry.to !== "string" ||
      !HISTORY_STATUSES.includes(entry.to)
    ) {
      throw new Error(`invalid history entry: ${path}`);
    }
  }
  // Reject non-JSON YAML values and alias cycles rather than collapsing them
  // into misleading equal metadata. Ticket values are never printed.
  canonical(ticket);
  return ticket as Ticket;
}
function canonical(value: unknown, ancestors = new Set<object>()): string {
  if (value === null) return "null";
  if (typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number" && Number.isFinite(value)) return JSON.stringify(value);
  if (typeof value !== "object" || ancestors.has(value)) throw new Error("unsupported or cyclic YAML value");
  if (
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) !== Object.prototype &&
    Object.getPrototypeOf(value) !== null
  )
    throw new Error("unsupported YAML object");
  ancestors.add(value);
  const encoded = Array.isArray(value)
    ? `[${value.map((item) => canonical(item, ancestors)).join(",")}]`
    : `{${Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item, ancestors)}`)
        .join(",")}}`;
  ancestors.delete(value);
  return encoded;
}
function prefix(a: unknown[], b: unknown[]): boolean {
  return a.length < b.length && a.every((v, i) => canonical(v) === canonical(b[i]));
}
function localEntries(root: string): Map<string, Entry> {
  const result = new Map<string, Entry>();
  const ticketsDir = join(root, "tickets");
  const base = join(root, "tickets", "governance");
  // Check both ancestors: lstat on governance alone follows a symlinked tickets
  // parent. Guard each visited directory before and after its entries are read.
  const checkDirectory = (dir: string) => {
    const stat = lstatSync(dir);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("refusing non-directory or symlinked store path");
    return stat;
  };
  const unchangedDirectory = (dir: string, before: Stats) => {
    const after = checkDirectory(dir);
    if (before.dev !== after.dev || before.ino !== after.ino || before.mtimeMs !== after.mtimeMs)
      throw new Error("store directory changed during read");
  };
  const rootBefore = checkDirectory(root);
  const ticketsBefore = checkDirectory(ticketsDir);
  function walk(dir: string, relative: string): void {
    const dirBefore = checkDirectory(dir);
    let entries: Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT" && relative.endsWith("/archive")) return;
      throw error;
    }
    for (const item of entries) {
      const path = `${relative}/${item.name}`;
      if (/[\x00-\x1f\x7f]/.test(path)) throw new Error("refusing non-printable local path");
      if (item.isSymbolicLink()) throw new Error(`refusing symlink: ${path}`);
      if (item.isDirectory()) {
        if (
          (relative === "tickets/governance" && item.name === "archive") ||
          relative.startsWith("tickets/governance/archive")
        )
          walk(join(dir, item.name), path);
        continue;
      }
      const match = ticketPath.exec(path);
      if (!match) continue;
      if (!item.isFile()) throw new Error(`not a regular file: ${path}`);
      const absolute = join(dir, item.name);
      const before = lstatSync(absolute);
      if (!before.isFile()) throw new Error(`not a regular file: ${path}`);
      if (before.size > MAX_TICKET_BYTES) throw new Error(`oversized ticket: ${path}`);
      const fd = openSync(absolute, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
      let bytes: Buffer;
      try {
        const opened = fstatSync(fd);
        if (!opened.isFile() || before.ino !== opened.ino || before.dev !== opened.dev)
          throw new Error(`ticket changed before read: ${path}`);
        const buffer = Buffer.alloc(MAX_TICKET_BYTES + 1);
        let used = 0;
        while (used < buffer.length) {
          const count = readSync(fd, buffer, used, buffer.length - used, null);
          if (count === 0) break;
          used += count;
        }
        if (used > MAX_TICKET_BYTES) throw new Error(`oversized ticket: ${path}`);
        bytes = buffer.subarray(0, used);
        const read = fstatSync(fd);
        if (opened.size !== read.size || opened.mtimeMs !== read.mtimeMs)
          throw new Error(`ticket changed during read: ${path}`);
      } finally {
        closeSync(fd);
      }
      const after = lstatSync(absolute);
      if (!after.isFile() || before.ino !== after.ino || before.size !== after.size || before.mtimeMs !== after.mtimeMs)
        throw new Error(`ticket changed during read: ${path}`);
      result.set(path, { bytes, ticket: parse(bytes, path, match[1]) });
    }
    unchangedDirectory(dir, dirBefore);
  }
  walk(base, "tickets/governance");
  unchangedDirectory(ticketsDir, ticketsBefore);
  unchangedDirectory(root, rootBefore);
  return result;
}
function remoteEntries(root: string, commit: string): Map<string, Entry> {
  const result = new Map<string, Entry>();
  const list = git(root, ["ls-tree", "-rz", "--full-tree", commit, "--", "tickets/governance"])
    .toString("utf8")
    .split("\0")
    .filter(Boolean);
  const objects: Array<{ path: string; id: string; sha: string }> = [];
  for (const item of list) {
    const match = /^(\d+) (\w+) ([a-f0-9]+)\t(.+)$/.exec(item);
    if (!match) throw new Error("invalid git ls-tree output");
    if (/[\x00-\x1f\x7f]/.test(match[4])) throw new Error("refusing non-printable reference path");
    const pathMatch = ticketPath.exec(match[4]);
    if (!pathMatch) continue;
    if ((match[1] !== "100644" && match[1] !== "100755") || match[2] !== "blob")
      throw new Error(`refusing non-regular git object: ${match[4]}`);
    objects.push({ path: match[4], id: pathMatch[1], sha: match[3] });
  }
  if (!objects.length) throw new Error("reference contains no governance tickets");
  const input = `${objects.map((o) => o.sha).join("\n")}\n`;
  const checks = git(root, ["cat-file", "--batch-check=%(objectname) %(objecttype) %(objectsize)"], input)
    .toString("utf8")
    .trimEnd()
    .split("\n");
  if (checks.length !== objects.length) throw new Error("invalid git cat-file size response");
  for (let i = 0; i < checks.length; i++) {
    const row = /^([a-f0-9]+) blob (\d+)$/.exec(checks[i]);
    if (!row || row[1] !== objects[i].sha || !Number.isSafeInteger(Number(row[2])) || Number(row[2]) > MAX_TICKET_BYTES)
      throw new Error(`invalid or oversized reference ticket: ${objects[i].path}`);
  }
  const output = git(root, ["cat-file", "--batch"], input);
  let offset = 0;
  for (const object of objects) {
    const newline = output.indexOf(10, offset);
    if (newline < 0) throw new Error("invalid git cat-file response");
    const header = /^([a-f0-9]+) blob (\d+)$/.exec(output.subarray(offset, newline).toString());
    if (!header || header[1] !== object.sha) throw new Error("unexpected git cat-file response");
    const size = Number(header[2]);
    const end = newline + 1 + size;
    if (!Number.isSafeInteger(size) || end >= output.length || output[end] !== 10)
      throw new Error("truncated git cat-file response");
    const bytes = output.subarray(newline + 1, end);
    result.set(object.path, { bytes, ticket: parse(bytes, object.path, object.id) });
    offset = end + 1;
  }
  if (offset !== output.length) throw new Error("extra git cat-file output");
  return result;
}
export function compareTicketStores(root: string, ref: string): { commit: string; warnings: string[]; rows: Row[] } {
  const commit = git(root, ["rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`])
    .toString()
    .trim();
  if (!/^[a-f0-9]{40,64}$/.test(commit)) throw new Error("invalid commit identifier");
  const local = localEntries(root);
  const remote = remoteEntries(root, commit);
  const paths = [...new Set([...local.keys(), ...remote.keys()])].sort();
  const rows = paths.map((path): Row => {
    const a = local.get(path);
    const b = remote.get(path);
    let verdict: Verdict;
    if (!a) verdict = "remote-only";
    else if (!b) verdict = "local-only";
    else if (a.bytes.equals(b.bytes)) verdict = "identical";
    else if (prefix(a.ticket.history, b.ticket.history)) verdict = "remote-history-extends";
    else if (prefix(b.ticket.history, a.ticket.history)) verdict = "local-history-extends";
    else verdict = "divergent";
    // Every non-history, non-status field matters: for example a remote
    // privacy redaction must not be silently lost just because histories form
    // a prefix. Values themselves are never exposed in the report.
    const metadata = (ticket: Ticket) =>
      Object.fromEntries(Object.entries(ticket).filter(([key]) => key !== "history" && key !== "status"));
    const metadataDiffers = a && b ? canonical(metadata(a.ticket)) !== canonical(metadata(b.ticket)) : null;
    // Workflow state fields (including result) can change with later history.
    // This separate indication does not make replacing the local evidence safe.
    const stateFields = new Set(["history", "status", "result", "error", "attempts", "updated_at"]);
    const stableMetadata = (ticket: Ticket) =>
      Object.fromEntries(Object.entries(ticket).filter(([key]) => !stateFields.has(key)));
    const stableMetadataDiffers =
      a && b ? canonical(stableMetadata(a.ticket)) !== canonical(stableMetadata(b.ticket)) : null;
    return {
      path,
      id: (a ?? b)!.ticket.id,
      verdict,
      localStatus: a?.ticket.status ?? null,
      remoteStatus: b?.ticket.status ?? null,
      metadataDiffers,
      stableMetadataDiffers,
    };
  });
  return {
    commit,
    warnings: [
      "Local files are a best-effort snapshot, not an atomic store transaction; use a trusted, quiescent workspace.",
      "The reference is local; fetch separately to verify remote freshness.",
      "Service tickets are excluded; archive moves appear as separate paths.",
      "History prefixes never authorize overwrites, even if other metadata matches.",
      "Stable metadata excludes workflow fields including result; those fields can still contain unique evidence.",
      "History checks cover basic structure only, not chain correctness or domain-specific action meaning.",
    ],
    rows,
  };
}

if (import.meta.main) {
  try {
    const args = process.argv.slice(2);
    let ref = "origin/main";
    let root = resolve(import.meta.dir, "..");
    let json = false;
    const seen = new Set<string>();
    for (let i = 0; i < args.length; i++) {
      const flag = args[i];
      if (seen.has(flag)) throw new Error(`duplicate option: ${flag}`);
      seen.add(flag);
      if (flag === "--json") {
        json = true;
        continue;
      }
      if (flag !== "--ref" && flag !== "--workspace") throw new Error(`unknown option: ${flag}`);
      const value = args[++i];
      if (!value || value.startsWith("--")) throw new Error(`missing value for ${flag}`);
      if (flag === "--ref") ref = value;
      else root = resolve(value);
    }
    const report = compareTicketStores(root, ref);
    if (json) console.log(JSON.stringify(report, null, 2));
    else {
      console.log(`Compared against ${report.commit}`);
      for (const warning of report.warnings) console.log(`WARNING: ${warning}`);
      for (const row of report.rows.filter((r) => r.verdict !== "identical"))
        console.log(
          `${row.verdict}\t${row.path}\tlocal=${row.localStatus ?? "absent"}\tref=${row.remoteStatus ?? "absent"}\tmetadata-differs=${row.metadataDiffers ?? "n/a"}\tstable-metadata-differs=${row.stableMetadataDiffers ?? "n/a"}`,
        );
      console.log(
        `Totals: ${report.rows.length} paths, ${report.rows.filter((r) => r.verdict !== "identical").length} differences. History prefix is evidence only; never auto-overwrite.`,
      );
    }
  } catch (error) {
    console.error(`ticket-reconcile-report: ${error instanceof Error ? error.message : "unknown error"}`);
    process.exitCode = 1;
  }
}
