#!/usr/bin/env bun
// @version 1.0.0
// trail-mcp-doctor.ts — diagnose Trail MCP stdio server fan-out, orphaned servers,
// duplicate installations and config drift.
//
// Trail MCP is stdio-only: each live client session/workspace legitimately spawns its
// own `trail mcp` process. This doctor distinguishes expected fan-out from real
// problems: duplicate servers under the same parent + cwd, orphaned servers, multiple
// physical trail installations on PATH, and global/project config drift.
//
// Usage:
//   bun scripts/trail-mcp-doctor.ts [--json] [--strict]
//
// Exit codes: 0 report-only (or no findings), 1 findings with --strict, 2 usage error.
// @l2-propagate: false

import { existsSync, readFileSync, readlinkSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, isAbsolute, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export interface TrailProcess {
  pid: number;
  ppid: number;
  elapsed: string;
  rssKb: number;
  command: string;
  cwd?: string;
  parentCommand?: string;
}

export interface DoctorFinding {
  code: "duplicate-process" | "orphan-process" | "duplicate-binary" | "config-drift";
  severity: "warn" | "info";
  message: string;
}

export interface TrailBinary {
  path: string;
  realPath: string;
}

const CANONICAL_ARGS = ["mcp"];

export function parsePsRows(text: string): Array<Omit<TrailProcess, "cwd" | "parentCommand">> {
  const out: Array<Omit<TrailProcess, "cwd" | "parentCommand">> = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(\d+)\s+(.*)$/.exec(line);
    if (!m) continue;
    out.push({ pid: Number(m[1]), ppid: Number(m[2]), elapsed: m[3], rssKb: Number(m[4]), command: m[5].trim() });
  }
  return out;
}

export function isTrailMcpCommand(command: string): boolean {
  const tokens = command.trim().split(/\s+/);
  if (tokens.length < 2) return false;
  const isTrail = (token: string) => /(?:^|\/)trail(?:\.js)?$/.test(token);
  const isRuntime = (token: string) => /(?:^|\/)(?:node|bun)$/.test(token);
  if (isTrail(tokens[0])) return tokens[1] === "mcp";
  if (isRuntime(tokens[0])) {
    const scriptIndex = tokens.findIndex((token, index) => index > 0 && !token.startsWith("-") && isTrail(token));
    return scriptIndex > 0 && tokens[scriptIndex + 1] === "mcp";
  }
  return false;
}

export function parseLsofCwd(output: string): string | undefined {
  for (const line of output.split(/\r?\n/)) {
    if (line.startsWith("n") && line.length > 1) return line.slice(1);
  }
  return undefined;
}

export function selectTrailProcesses(
  rows: Array<Omit<TrailProcess, "cwd" | "parentCommand">>,
  cwdOf: (pid: number) => string | undefined,
): TrailProcess[] {
  const byPid = new Map(rows.map((r) => [r.pid, r]));
  return rows
    .filter((r) => isTrailMcpCommand(r.command))
    .map((r) => ({
      ...r,
      cwd: cwdOf(r.pid),
      parentCommand: byPid.get(r.ppid)?.command,
    }));
}

function pidAliveDefault(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

export function analyzeProcesses(
  processes: TrailProcess[],
  isAlive: (pid: number) => boolean = pidAliveDefault,
): DoctorFinding[] {
  const findings: DoctorFinding[] = [];
  const groups = new Map<string, TrailProcess[]>();
  for (const p of processes) {
    if (!p.cwd) continue;
    const key = `${p.ppid}\u0000${p.cwd}`;
    const list = groups.get(key) ?? [];
    list.push(p);
    groups.set(key, list);
  }
  for (const [key, list] of groups) {
    if (list.length < 2) continue;
    const [ppid, cwd] = key.split("\u0000");
    findings.push({
      code: "duplicate-process",
      severity: "warn",
      message: `duplicate trail mcp under parent pid ${ppid} in ${cwd}: pid ${list.map((p) => p.pid).join(", ")} — restart the client session instead of keeping both`,
    });
  }
  for (const p of processes) {
    if (p.ppid <= 1 || !isAlive(p.ppid)) {
      findings.push({
        code: "orphan-process",
        severity: "warn",
        message: `orphaned trail mcp pid ${p.pid} (parent pid ${p.ppid} is gone) — its client session ended without closing the server`,
      });
    }
  }
  return findings;
}

export function collectTrailBinaries(pathEnv = process.env.PATH ?? ""): TrailBinary[] {
  const found: TrailBinary[] = [];
  const seen = new Set<string>();
  for (const dir of pathEnv.split(delimiter)) {
    if (!dir) continue;
    const candidate = join(dir, "trail");
    if (!existsSync(candidate)) continue;
    if (seen.has(candidate)) continue;
    seen.add(candidate);
    let realPath = candidate;
    try {
      realPath = realpathSync(candidate);
    } catch {
      /* keep the PATH spelling when realpath is unavailable */
    }
    found.push({ path: candidate, realPath });
  }
  return found;
}

export function analyzeBinaries(binaries: TrailBinary[]): DoctorFinding[] {
  const findings: DoctorFinding[] = [];
  const realPaths = [...new Set(binaries.map((b) => b.realPath))];
  if (realPaths.length > 1) {
    findings.push({
      code: "duplicate-binary",
      severity: "warn",
      message: `multiple physical trail installations on PATH: ${realPaths.join(", ")} — keep one install and point other PATH entries at it`,
    });
  }
  return findings;
}

function readText(path: string): string | null {
  try {
    return readFileSync(path, "utf-8");
  } catch {
    return null;
  }
}

export function jsonTrailEntry(text: string | null): { present: boolean; args: string[] | null; valid: boolean } {
  if (text === null) return { present: false, args: null, valid: true };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { present: false, args: null, valid: false };
  }
  const servers = (parsed as { mcpServers?: unknown })?.mcpServers;
  if (!servers || typeof servers !== "object" || Array.isArray(servers))
    return { present: false, args: null, valid: true };
  const entry = (servers as Record<string, unknown>).trail as { args?: unknown } | undefined;
  if (!entry || typeof entry !== "object") return { present: false, args: null, valid: true };
  const args = Array.isArray(entry.args) ? entry.args.map(String) : [];
  return { present: true, args, valid: true };
}

export function hasTrailTomlSection(text: string | null): boolean {
  if (text === null) return false;
  return /^\s*\[mcp_servers\.trail\]\s*$/m.test(text);
}

export function hermesTrailBlock(text: string | null): { present: boolean; args: string[] } {
  if (text === null) return { present: false, args: [] };
  const m = /^\s{2}trail:\s*\n((?:\s{4}.*\n?)*)/m.exec(text);
  if (!m) return { present: false, args: [] };
  const block = m[1];
  const argsMatch = /^\s{4}args:\s*\n((?:\s{6}-.*\n?)*)/m.exec(block);
  if (!argsMatch) return { present: true, args: [] };
  const args = argsMatch[1]
    .split(/\r?\n/)
    .map((line) => /^\s*-\s*(.+?)\s*$/.exec(line)?.[1]?.replace(/^["']|["']$/g, ""))
    .filter((value): value is string => value !== undefined);
  return { present: true, args };
}

/** Config-drift findings across user-scope and workspace-root registration surfaces. */
export function configFindings(home: string, workspaceRoot: string): DoctorFinding[] {
  const findings: DoctorFinding[] = [];

  const claude = jsonTrailEntry(readText(join(home, ".claude.json")));
  if (!claude.valid) {
    findings.push({ code: "config-drift", severity: "warn", message: "~/.claude.json is not valid JSON" });
  } else if (claude.present && JSON.stringify(claude.args) !== JSON.stringify(CANONICAL_ARGS)) {
    findings.push({
      code: "config-drift",
      severity: "warn",
      message: `~/.claude.json trail args are [${claude.args?.join(", ")}] — expected [${CANONICAL_ARGS.join(", ")}] (canonical project command)`,
    });
  }

  const geminiGlobal = jsonTrailEntry(readText(join(home, ".gemini", "settings.json")));
  if (geminiGlobal.present) {
    findings.push({
      code: "config-drift",
      severity: "warn",
      message: "~/.gemini/settings.json registers trail — project .gemini/settings.json is canonical in this workspace",
    });
  }

  const codexGlobal = hasTrailTomlSection(readText(join(home, ".codex", "config.toml")));
  const codexProject = hasTrailTomlSection(readText(join(workspaceRoot, ".codex", "config.toml")));
  if (codexGlobal && codexProject) {
    findings.push({
      code: "config-drift",
      severity: "warn",
      message:
        "trail is registered in both ~/.codex/config.toml and the workspace .codex/config.toml — keep project-scoped registration",
    });
  }

  const hermes = hermesTrailBlock(readText(join(home, ".hermes", "config.yaml")));
  if (hermes.present) {
    const dirArg = hermes.args.find((a) => isAbsolute(a));
    if (!dirArg) {
      findings.push({
        code: "config-drift",
        severity: "warn",
        message:
          '~/.hermes/config.yaml trail entry has no absolute repo path — Hermes spawns from home, so args must be ["mcp", "<abs repo>"]',
      });
    }
  }

  return findings;
}

function processCwd(pid: number): string | undefined {
  try {
    const link = readlinkSync(`/proc/${pid}/cwd`);
    return link;
  } catch {
    /* not Linux or unavailable */
  }
  try {
    const res = spawnSync("lsof", ["-a", "-p", String(pid), "-d", "cwd", "-Fn"], { encoding: "utf-8" });
    if (res.status === 0) return parseLsofCwd(res.stdout ?? "");
  } catch {
    /* ignore */
  }
  return undefined;
}

function snapshotProcesses(): TrailProcess[] {
  let psText = "";
  try {
    const res = spawnSync("ps", ["-axo", "pid=,ppid=,etime=,rss=,command="], { encoding: "utf-8" });
    if (res.status === 0) psText = res.stdout ?? "";
  } catch {
    return [];
  }
  return selectTrailProcesses(parsePsRows(psText), processCwd);
}

export interface DoctorReport {
  processes: TrailProcess[];
  totalRssKb: number;
  binaries: TrailBinary[];
  findings: DoctorFinding[];
}

export function buildReport(options: {
  processes: TrailProcess[];
  binaries: TrailBinary[];
  findings: DoctorFinding[];
}): DoctorReport {
  return {
    processes: options.processes,
    totalRssKb: options.processes.reduce((sum, p) => sum + p.rssKb, 0),
    binaries: options.binaries,
    findings: options.findings,
  };
}

function printReport(report: DoctorReport): void {
  const mb = (kb: number) => `${(kb / 1024).toFixed(1)} MB`;
  console.log(
    `Trail MCP doctor — ${report.processes.length} trail mcp process(es), ${mb(report.totalRssKb)} RSS total`,
  );
  for (const p of report.processes) {
    const parent = p.parentCommand ? p.parentCommand.split(/\s+/).slice(0, 3).join(" ") : `pid ${p.ppid}`;
    console.log(`  pid ${p.pid} <- parent ${p.ppid} (${parent}) ${p.elapsed} ${mb(p.rssKb)} cwd=${p.cwd ?? "unknown"}`);
  }
  const uniqueReal = [...new Set(report.binaries.map((b) => b.realPath))];
  console.log(`trail binaries on PATH: ${report.binaries.length} path(s), ${uniqueReal.length} physical install(s)`);
  for (const b of report.binaries) console.log(`  ${b.path} -> ${b.realPath}`);
  if (report.findings.length === 0) {
    console.log("✅ no findings");
    return;
  }
  for (const f of report.findings) console.log(`  [${f.severity}] ${f.code}: ${f.message}`);
}

function run(): number {
  const args = process.argv.slice(2);
  const unknown = args.filter((a) => !["--json", "--strict", "--help"].includes(a));
  if (args.includes("--help")) {
    console.log("usage: bun scripts/trail-mcp-doctor.ts [--json] [--strict]");
    return 0;
  }
  if (unknown.length > 0) {
    console.error(`trail-mcp-doctor: unknown argument(s): ${unknown.join(" ")}`);
    return 2;
  }
  const workspaceRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const home = process.env.HOME ?? homedir();
  const processes = snapshotProcesses();
  const binaries = collectTrailBinaries();
  const findings = [
    ...analyzeProcesses(processes),
    ...analyzeBinaries(binaries),
    ...configFindings(home, workspaceRoot),
  ];
  const report = buildReport({ processes, binaries, findings });
  if (args.includes("--json")) console.log(JSON.stringify(report, null, 2));
  else printReport(report);
  if (args.includes("--strict") && findings.some((f) => f.severity === "warn")) return 1;
  return 0;
}

if (import.meta.main) process.exit(run());
