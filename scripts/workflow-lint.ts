#!/usr/bin/env bun
// @version 1.0.0
// @status active
// v1.0.0 (2026-12-10, spec docs/designs/2026-12-10-actionlint-workflow-lint-design.md, PR-1):
//   actionlint wrapper for GitHub Actions workflow files. A pinned, sha256- and
//   provenance-verified release binary in a per-user cache; shellcheck and pyflakes
//   integration are always OFF (ruling R2) so the verdict never depends on an
//   unpinned tool on the machine. Layer L0 in this release.
//
// workflow-lint.ts — actionlint v1.7.12 wrapper (workspace workflow linter)
//
// Usage:
//   bun scripts/workflow-lint.ts [--project <dir>] [--paths <file>...] [--mode off|shadow|enforce]
//                                [--baseline <file>] [--json]
//   bun scripts/workflow-lint.ts --update-baseline [--accept-new] [--prune]
//   bun scripts/workflow-lint.ts --install     # user-run only; downloads + verifies the pinned binary
//   bun scripts/workflow-lint.ts --status      # pin, cache path, binary hash state
//
// Exit codes: 0 no findings outside the baseline, or mode shadow/off · 1 enforce: at least one finding
//   outside the baseline · 2 usage error · 3 enforce: tool unavailable, binary hash mismatch, actionlint
//   exit 2/3, or the shellcheck/pyflakes invariant guard tripped. In shadow mode an unavailable binary prints
//   `[SKIP] workflow-lint: <reason>` and exits 0 (a skip never reads as a pass: skipped=<reason> in the summary).
//
// Manual merge of a protected-path workflow PR (including weekly Dependabot bumps): run
//   `bun scripts/workflow-lint.ts --project <checkout> --mode enforce` on the PR head and paste the
//   WORKFLOW-LINT-SUMMARY line into the PR. For a MAJOR actions/* bump the manual compatibility review
//   (release notes + action.yml at the new SHA vs the workflow `with:` inputs) is also required: actionlint
//   does not check `with:` inputs of SHA-pinned actions (design D8, ruling R3).
//
// Project extension point: a project may own `.github/actionlint.yaml` (e.g. self-hosted runner labels).
// Never run, and never trust, an `actionlint` found on PATH; it is reported and ignored.
// Audit/sync/merge-gate never call --install and never touch the network.
import { createHash } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";

export const ACTIONLINT_VERSION = "1.7.12";
export const RELEASE_BASE = `https://github.com/rhysd/actionlint/releases/download/v${ACTIONLINT_VERSION}`;
export const CHECKSUMS_NAME = `actionlint_${ACTIONLINT_VERSION}_checksums.txt`;
export const ATTEST_REPO = "rhysd/actionlint";
export const ATTEST_SIGNER_WORKFLOW = "rhysd/actionlint/.github/workflows/release.yaml";
export const DEFAULT_BASELINE = "docs/workflow-lint-baseline.json";

export type PlatformKey =
  | "darwin-arm64"
  | "darwin-amd64"
  | "linux-amd64"
  | "linux-arm64"
  | "windows-amd64"
  | "windows-arm64";
export type Mode = "off" | "shadow" | "enforce";

export interface Pin {
  archive: string;
  archiveSha256: string;
  /** sha256 of the extracted binary. null = not yet derived from a verified archive (install refuses). */
  binarySha256: string | null;
}

// Pinned archive digests: GitHub asset `digest` field, cross-checked against checksums.txt at install time.
// Only the darwin-arm64 binary digest has been derived (2026-12-10 experiment; re-hashed locally in PR-1).
// The other five are derived from verified archives by the approved install and committed in a follow-up.
export const PINS: Record<PlatformKey, Pin> = {
  "darwin-arm64": {
    archive: `actionlint_${ACTIONLINT_VERSION}_darwin_arm64.tar.gz`,
    archiveSha256: "aba9ced2dee8d27fecca3dc7feb1a7f9a52caefa1eb46f3271ea66b6e0e6953f",
    binarySha256: "8db11704dc296f096216db4db65d86cd7f0ebfdf4c38453a1da276b137b88388",
  },
  "darwin-amd64": {
    archive: `actionlint_${ACTIONLINT_VERSION}_darwin_amd64.tar.gz`,
    archiveSha256: "5b44c3bc2255115c9b69e30efc0fecdf498fdb63c5d58e17084fd5f16324c644",
    binarySha256: null,
  },
  "linux-amd64": {
    archive: `actionlint_${ACTIONLINT_VERSION}_linux_amd64.tar.gz`,
    archiveSha256: "8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8",
    binarySha256: null,
  },
  "linux-arm64": {
    archive: `actionlint_${ACTIONLINT_VERSION}_linux_arm64.tar.gz`,
    archiveSha256: "325e971b6ba9bfa504672e29be93c24981eeb1c07576d730e9f7c8805afff0c6",
    binarySha256: null,
  },
  "windows-amd64": {
    archive: `actionlint_${ACTIONLINT_VERSION}_windows_amd64.zip`,
    archiveSha256: "6e7241b51e6817ea6a047693d8e6fed13b31819c9a0dd6c5a726e1592d22f6e9",
    binarySha256: null,
  },
  "windows-arm64": {
    archive: `actionlint_${ACTIONLINT_VERSION}_windows_arm64.zip`,
    archiveSha256: "cadcf7ea4efe3a68728893813643cebe1185e5b1d4be5b96245f65c9a4d5ea41",
    binarySha256: null,
  },
};

export interface Finding {
  file: string;
  line: number;
  col: number;
  kind: string;
  message: string;
}

export interface BaselineEntry {
  file: string;
  kind: string;
  message: string;
  fingerprint: string;
}

export interface Baseline {
  version: 1;
  entries: BaselineEntry[];
}

export interface RunResult {
  status: number;
  stdout: string;
  stderr: string;
}
export type Runner = (bin: string, args: string[], cwd: string) => RunResult;

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

export function toPosix(p: string): string {
  return p.replace(/\\/g, "/");
}

export function sha256Bytes(data: Uint8Array | string): string {
  return createHash("sha256").update(data).digest("hex");
}

export function sha256File(file: string): string {
  return sha256Bytes(readFileSync(file));
}

export function platformKeyFor(platform: string, arch: string): PlatformKey | null {
  const os =
    platform === "darwin" ? "darwin" : platform === "linux" ? "linux" : platform === "win32" ? "windows" : null;
  const cpu = arch === "arm64" ? "arm64" : arch === "x64" ? "amd64" : null;
  if (!os || !cpu) return null;
  const key = `${os}-${cpu}` as PlatformKey;
  return key in PINS ? key : null;
}

export function cacheBinaryPath(
  platform: string,
  env: Record<string, string | undefined> = process.env,
  home: string = homedir(),
): string {
  if (platform === "win32") {
    const base = env.LOCALAPPDATA ?? join(home, "AppData", "Local");
    return join(base, "ai-workspace", "tools", "actionlint", ACTIONLINT_VERSION, "actionlint.exe");
  }
  const base = env.XDG_CACHE_HOME && env.XDG_CACHE_HOME.length > 0 ? env.XDG_CACHE_HOME : join(home, ".cache");
  return join(base, "ai-workspace", "tools", "actionlint", ACTIONLINT_VERSION, "actionlint");
}

/** Fixed argument vector (ruling R2): shellcheck and pyflakes are always disabled; nothing re-enables them. */
export function buildArgs(files: string[]): string[] {
  return ["-format", "{{json .}}", "-no-color", "-shellcheck=", "-pyflakes=", ...files];
}

export function fingerprintOf(f: { file: string; kind: string; message: string }): string {
  return sha256Bytes(`${f.file}\u0000${f.kind}\u0000${f.message}`);
}

function singleLine(s: string): string {
  return s.replace(/\s*\r?\n\s*/g, " ").trim();
}

export function relPosix(project: string, file: string): string {
  const abs = resolve(project, toPosix(file));
  return toPosix(relative(resolve(project), abs));
}

/** Parse `actionlint -format '{{json .}}'` output into normalized, deterministically ordered findings. */
export function parseActionlintJson(stdout: string, project: string): Finding[] {
  const text = stdout.trim();
  if (text === "" || text === "null") return [];
  const raw = JSON.parse(text);
  if (!Array.isArray(raw)) throw new Error("actionlint JSON output is not an array");
  const out: Finding[] = raw.map((r: Record<string, unknown>) => ({
    file: relPosix(project, String(r.filepath ?? "")),
    line: Number(r.line ?? 0),
    col: Number(r.column ?? 0),
    kind: String(r.kind ?? ""),
    message: singleLine(String(r.message ?? "")),
  }));
  return out.sort(
    (a, b) =>
      a.file.localeCompare(b.file) ||
      a.line - b.line ||
      a.col - b.col ||
      a.kind.localeCompare(b.kind) ||
      a.message.localeCompare(b.message),
  );
}

export function formatFinding(f: Finding): string {
  return `${f.file}:${f.line}:${f.col} [${f.kind}] ${f.message}`;
}

export function emptyBaseline(): Baseline {
  return { version: 1, entries: [] };
}

export function loadBaseline(file: string): Baseline {
  if (!existsSync(file)) return emptyBaseline();
  const raw = JSON.parse(readFileSync(file, "utf-8")) as Partial<Baseline>;
  const entries = Array.isArray(raw.entries) ? raw.entries : [];
  return { version: 1, entries: entries.map((e) => ({ ...e, fingerprint: e.fingerprint || fingerprintOf(e) })) };
}

export function serializeBaseline(b: Baseline): string {
  const entries = [...b.entries].sort(
    (x, y) => x.file.localeCompare(y.file) || x.kind.localeCompare(y.kind) || x.message.localeCompare(y.message),
  );
  return `${JSON.stringify({ version: 1, entries }, null, 2)}\n`;
}

export interface Classified {
  newFindings: Finding[];
  baselined: Finding[];
  stale: BaselineEntry[];
}

/** Multiset match on fingerprint (file, kind, message): line and column never matter. */
export function classify(findings: Finding[], baseline: Baseline): Classified {
  const pool = new Map<string, BaselineEntry[]>();
  for (const e of baseline.entries) {
    const list = pool.get(e.fingerprint) ?? [];
    list.push(e);
    pool.set(e.fingerprint, list);
  }
  const newFindings: Finding[] = [];
  const baselined: Finding[] = [];
  for (const f of findings) {
    const list = pool.get(fingerprintOf(f));
    if (list && list.length > 0) {
      list.pop();
      baselined.push(f);
    } else {
      newFindings.push(f);
    }
  }
  const stale = [...pool.values()].flat();
  return { newFindings, baselined, stale };
}

function listWorkflowFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((n) => n.endsWith(".yml") || n.endsWith(".yaml"))
    .sort()
    .map((n) => `${toPosix(dir)}/${n}`);
}

/** Path set: <project>/.github/workflows plus (at L0) templates/<variant>/.github/workflows. Repo-relative, posix. */
export function collectWorkflowFiles(project: string, explicit?: string[]): string[] {
  if (explicit && explicit.length > 0) {
    return explicit.map((p) => relPosix(project, p)).sort();
  }
  const files = listWorkflowFiles(join(project, ".github", "workflows")).map((p) => relPosix(project, p));
  if (existsSync(join(project, "templates", "common"))) {
    for (const v of readdirSync(join(project, "templates")).sort()) {
      for (const p of listWorkflowFiles(join(project, "templates", v, ".github", "workflows"))) {
        files.push(relPosix(project, p));
      }
    }
  }
  return files;
}

/** pyflakes is off: name every `shell: python` step so the gap is never silent. */
export function findPythonShellSteps(project: string, files: string[]): string[] {
  const hits: string[] = [];
  for (const f of files) {
    const abs = join(project, f);
    if (!existsSync(abs)) continue;
    readFileSync(abs, "utf-8")
      .split(/\r?\n/)
      .forEach((line, i) => {
        if (/^\s*(-\s*)?shell:\s*['"]?python/.test(line)) hits.push(`${f}:${i + 1}`);
      });
  }
  return hits;
}

export function summaryLine(s: {
  mode: Mode;
  files: number;
  findings: number;
  newCount: number;
  baselined: number;
  stale: number;
  skipped: string;
}): string {
  return (
    `WORKFLOW-LINT-SUMMARY mode=${s.mode} actionlint=${ACTIONLINT_VERSION} files=${s.files} findings=${s.findings} ` +
    `new=${s.newCount} baselined=${s.baselined} stale=${s.stale} shellcheck=off pyflakes=off skipped=${s.skipped}`
  );
}

// ---------------------------------------------------------------------------
// Binary availability + lint run (dependencies injected; tests never need the real binary)
// ---------------------------------------------------------------------------

export interface LintDeps {
  runner: Runner;
  platformKey: PlatformKey | null;
  binaryPath: string;
  /** Optional: path of an `actionlint` on PATH, reported (never executed). */
  pathActionlint?: string | null;
  /** Test seam: returns the binary sha256, or null when absent. Defaults to hashing the file on disk. */
  readBinaryHash?: (binaryPath: string) => string | null;
}

export type BinaryState = { ok: true } | { ok: false; reason: string };

export function checkBinary(deps: Pick<LintDeps, "platformKey" | "binaryPath" | "readBinaryHash">): BinaryState {
  if (!deps.platformKey) return { ok: false, reason: "unsupported-platform" };
  const pin = PINS[deps.platformKey];
  if (pin.binarySha256 === null) return { ok: false, reason: "binary-digest-not-pinned" };
  const hash = deps.readBinaryHash
    ? deps.readBinaryHash(deps.binaryPath)
    : existsSync(deps.binaryPath)
      ? sha256File(deps.binaryPath)
      : null;
  if (hash === null) return { ok: false, reason: "binary-missing" };
  if (hash !== pin.binarySha256) return { ok: false, reason: "binary-hash-mismatch" };
  return { ok: true };
}

export interface LintOptions {
  project: string;
  paths?: string[];
  mode: Mode;
  baselinePath?: string;
  json?: boolean;
}

export interface LintOutcome {
  exitCode: number;
  lines: string[];
  findings: Finding[];
  classified: Classified;
}

const FORBIDDEN_KINDS = new Set(["shellcheck", "pyflakes"]);
const ZERO: Classified = { newFindings: [], baselined: [], stale: [] };

export function resolveBaselinePath(opts: Pick<LintOptions, "project" | "baselinePath">): string {
  return opts.baselinePath ? resolve(opts.baselinePath) : join(opts.project, DEFAULT_BASELINE);
}

export function runLint(opts: LintOptions, deps: LintDeps): LintOutcome {
  const lines: string[] = [];
  const files = collectWorkflowFiles(opts.project, opts.paths);
  const enforce = opts.mode === "enforce";
  const base = { mode: opts.mode, files: files.length };

  const finish = (exitCode: number, skipped: string, c: Classified, findings: Finding[]): LintOutcome => {
    const summary = summaryLine({
      ...base,
      findings: findings.length,
      newCount: c.newFindings.length,
      baselined: c.baselined.length,
      stale: c.stale.length,
      skipped,
    });
    if (opts.json) {
      lines.length = 0;
      lines.push(
        JSON.stringify({
          findings: c.newFindings.concat(c.baselined).map((f) => ({
            ...f,
            status: c.newFindings.includes(f) ? "new" : "baselined",
          })),
          summary,
        }),
      );
    } else {
      lines.push(summary);
    }
    return { exitCode, lines, findings, classified: c };
  };

  if (opts.mode === "off") return finish(0, "mode-off", ZERO, []);

  const bin = checkBinary(deps);
  if (!bin.ok) {
    if (deps.pathActionlint) {
      lines.push(
        `[INFO] workflow-lint: actionlint on PATH (${deps.pathActionlint}) is ignored; only the pinned cache binary runs`,
      );
    }
    if (enforce) {
      lines.push(`FAIL workflow-lint: ${bin.reason} — run: bun scripts/workflow-lint.ts --install`);
      return finish(3, bin.reason, ZERO, []);
    }
    lines.push(`[SKIP] workflow-lint: ${bin.reason} — run: bun scripts/workflow-lint.ts --install`);
    return finish(0, bin.reason, ZERO, []);
  }

  for (const hit of findPythonShellSteps(opts.project, files)) {
    lines.push(`WARN workflow-lint: ${hit} uses shell: python; pyflakes is off, so it is not checked`);
  }

  if (files.length === 0) return finish(0, "none", ZERO, []);

  const toolError = (reason: string, detail: string): LintOutcome => {
    if (enforce) {
      lines.push(`FAIL workflow-lint: ${detail}`);
      return finish(3, "none", ZERO, []);
    }
    lines.push(`WARN workflow-lint: ${detail}`);
    return finish(0, reason, ZERO, []);
  };

  let res: RunResult;
  try {
    res = deps.runner(deps.binaryPath, buildArgs(files), opts.project);
  } catch (e) {
    return toolError("tool-error", `actionlint failed to start: ${(e as Error).message}`);
  }
  if (res.status !== 0 && res.status !== 1) {
    return toolError("tool-error", `actionlint exited ${res.status} (tool error): ${singleLine(res.stderr)}`);
  }
  let parsed: Finding[];
  try {
    parsed = parseActionlintJson(res.stdout, opts.project);
  } catch (e) {
    return toolError("tool-error", `actionlint output could not be parsed: ${(e as Error).message}`);
  }

  const guard = parsed.filter((f) => FORBIDDEN_KINDS.has(f.kind));
  if (guard.length > 0) {
    return toolError(
      "invariant-guard",
      `invariant guard: ${guard.length} finding(s) of kind ${[...new Set(guard.map((g) => g.kind))].join("/")}; the shellcheck/pyflakes disable flags did not apply`,
    );
  }

  let baseline: Baseline;
  try {
    baseline = loadBaseline(resolveBaselinePath(opts));
  } catch (e) {
    return toolError("tool-error", `baseline could not be read: ${(e as Error).message}`);
  }
  const c = classify(parsed, baseline);
  if (!opts.json) {
    for (const f of c.newFindings) lines.push(formatFinding(f));
    for (const e of c.stale) {
      lines.push(
        `WARN workflow-lint: stale baseline entry ${e.file} [${e.kind}] ${e.message} (remove with --update-baseline --prune)`,
      );
    }
  }
  return finish(enforce && c.newFindings.length > 0 ? 1 : 0, "none", c, parsed);
}

// ---------------------------------------------------------------------------
// Baseline maintenance
// ---------------------------------------------------------------------------

export interface UpdateBaselineResult {
  exitCode: number;
  message: string;
  written: boolean;
}

/** Shrink-only: new entries need --accept-new; stale entries are removed only with --prune. */
export function updateBaseline(
  opts: LintOptions & { acceptNew: boolean; prune: boolean },
  deps: LintDeps,
): UpdateBaselineResult {
  const bin = checkBinary(deps);
  if (!bin.ok) return { exitCode: 3, message: `workflow-lint: cannot update baseline: ${bin.reason}`, written: false };
  const files = collectWorkflowFiles(opts.project, opts.paths);
  const res = deps.runner(deps.binaryPath, buildArgs(files), opts.project);
  if (res.status !== 0 && res.status !== 1) {
    return { exitCode: 3, message: `workflow-lint: actionlint exited ${res.status}`, written: false };
  }
  const findings = parseActionlintJson(res.stdout, opts.project);
  if (findings.some((f) => FORBIDDEN_KINDS.has(f.kind))) {
    return { exitCode: 3, message: "workflow-lint: invariant guard tripped; baseline not updated", written: false };
  }
  const file = resolveBaselinePath(opts);
  const current = loadBaseline(file);
  const c = classify(findings, current);
  if (c.newFindings.length > 0 && !opts.acceptNew) {
    return {
      exitCode: 1,
      message: `workflow-lint: refused: ${c.newFindings.length} new finding(s) would grow the baseline; pass --accept-new to accept them`,
      written: false,
    };
  }
  const keep = opts.prune ? current.entries.filter((e) => !c.stale.includes(e)) : current.entries;
  const added: BaselineEntry[] = opts.acceptNew
    ? c.newFindings.map((f) => ({ file: f.file, kind: f.kind, message: f.message, fingerprint: fingerprintOf(f) }))
    : [];
  const next = serializeBaseline({ version: 1, entries: [...keep, ...added] });
  if (existsSync(file) && readFileSync(file, "utf-8") === next) {
    return { exitCode: 0, message: "workflow-lint: baseline unchanged", written: false };
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, next, "utf-8");
  return {
    exitCode: 0,
    message: `workflow-lint: baseline updated (${added.length} added, ${opts.prune ? c.stale.length : 0} pruned)`,
    written: true,
  };
}

// ---------------------------------------------------------------------------
// Install (user-run only; every network/process effect is injected so tests never touch the network)
// ---------------------------------------------------------------------------

export interface InstallDeps {
  platformKey: PlatformKey | null;
  binaryPath: string;
  download: (url: string) => Promise<Uint8Array>;
  verifyAttestation: (archiveFile: string) => { ok: boolean; reason?: string };
  extract: (archiveFile: string, destDir: string) => void;
  /** Scratch parent for staging; defaults to the OS temp dir. Never inside a repository. */
  stagingParent?: string;
  /** Test seam: replaces the pin for the platform (tests build their own archive bytes). */
  pin?: Pin;
}

export interface InstallResult {
  ok: boolean;
  message: string;
}

export function parseChecksums(text: string, archive: string): string | null {
  for (const line of text.split(/\r?\n/)) {
    const m = line.trim().match(/^([0-9a-f]{64})\s+\*?(.+)$/i);
    if (m && m[2] === archive) return m[1].toLowerCase();
  }
  return null;
}

export async function runInstall(deps: InstallDeps): Promise<InstallResult> {
  if (!deps.platformKey) return { ok: false, message: "refused: unsupported platform" };
  const pin = deps.pin ?? PINS[deps.platformKey];
  if (pin.binarySha256 === null) {
    return { ok: false, message: `refused: binary digest not pinned for ${deps.platformKey}` };
  }
  const stage = mkdtempSync(join(deps.stagingParent ?? tmpdir(), "workflow-lint-install-"));
  try {
    const archiveFile = join(stage, pin.archive);
    const archiveBytes = await deps.download(`${RELEASE_BASE}/${pin.archive}`);
    const checksumsBytes = await deps.download(`${RELEASE_BASE}/${CHECKSUMS_NAME}`);
    const archiveHash = sha256Bytes(archiveBytes);
    if (archiveHash !== pin.archiveSha256) {
      return { ok: false, message: `refused: archive sha256 ${archiveHash} does not equal the pinned digest` };
    }
    const listed = parseChecksums(new TextDecoder().decode(checksumsBytes), pin.archive);
    if (listed === null) return { ok: false, message: `refused: ${CHECKSUMS_NAME} has no line for ${pin.archive}` };
    if (listed !== pin.archiveSha256) {
      return { ok: false, message: `refused: ${CHECKSUMS_NAME} digest for ${pin.archive} does not equal the pin` };
    }
    writeFileSync(archiveFile, archiveBytes);
    const att = deps.verifyAttestation(archiveFile);
    if (!att.ok) return { ok: false, message: `refused: attestation verification failed: ${att.reason ?? "unknown"}` };
    const outDir = join(stage, "out");
    mkdirSync(outDir);
    deps.extract(archiveFile, outDir);
    const binName = deps.platformKey.startsWith("windows") ? "actionlint.exe" : "actionlint";
    const extracted = join(outDir, binName);
    if (!existsSync(extracted)) return { ok: false, message: `refused: ${binName} not found in the archive` };
    const binHash = sha256File(extracted);
    if (binHash !== pin.binarySha256) {
      return { ok: false, message: `refused: binary sha256 ${binHash} does not equal the pinned binary digest` };
    }
    mkdirSync(dirname(deps.binaryPath), { recursive: true });
    copyFileSync(extracted, deps.binaryPath);
    chmodSync(deps.binaryPath, 0o755);
    return { ok: true, message: `installed actionlint ${ACTIONLINT_VERSION} to ${deps.binaryPath}` };
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

interface Cli {
  project: string;
  paths: string[];
  mode: Mode;
  baseline?: string;
  json: boolean;
  updateBaseline: boolean;
  acceptNew: boolean;
  prune: boolean;
  install: boolean;
  status: boolean;
}

export function parseCli(argv: string[]): Cli | string {
  const cli: Cli = {
    project: process.cwd(),
    paths: [],
    mode: "shadow",
    json: false,
    updateBaseline: false,
    acceptNew: false,
    prune: false,
    install: false,
    status: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    switch (a) {
      case "--project":
        if (!argv[i + 1]) return "--project needs a directory";
        cli.project = resolve(argv[++i]);
        break;
      case "--mode": {
        const m = argv[++i];
        if (m !== "off" && m !== "shadow" && m !== "enforce") return "--mode must be off, shadow, or enforce";
        cli.mode = m;
        break;
      }
      case "--baseline":
        if (!argv[i + 1]) return "--baseline needs a file";
        cli.baseline = argv[++i];
        break;
      case "--paths":
        while (i + 1 < argv.length && !argv[i + 1].startsWith("--")) cli.paths.push(argv[++i]);
        if (cli.paths.length === 0) return "--paths needs at least one file";
        break;
      case "--json":
        cli.json = true;
        break;
      case "--update-baseline":
        cli.updateBaseline = true;
        break;
      case "--accept-new":
        cli.acceptNew = true;
        break;
      case "--prune":
        cli.prune = true;
        break;
      case "--install":
        cli.install = true;
        break;
      case "--status":
        cli.status = true;
        break;
      default:
        return `unknown argument: ${a}`;
    }
  }
  if ((cli.acceptNew || cli.prune) && !cli.updateBaseline) return "--accept-new and --prune need --update-baseline";
  return cli;
}

function realRunner(bin: string, args: string[], cwd: string): RunResult {
  const p = Bun.spawnSync([bin, ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  return { status: p.exitCode ?? 3, stdout: p.stdout.toString(), stderr: p.stderr.toString() };
}

function realExtract(archiveFile: string, destDir: string): void {
  const p = Bun.spawnSync(["tar", "-xf", archiveFile, "-C", destDir], { stdout: "pipe", stderr: "pipe" });
  if (p.exitCode !== 0) throw new Error(`tar extraction failed: ${p.stderr.toString().trim() || "tar not available"}`);
}

function realAttestation(archiveFile: string): { ok: boolean; reason?: string } {
  const p = Bun.spawnSync(
    ["gh", "attestation", "verify", archiveFile, "--repo", ATTEST_REPO, "--signer-workflow", ATTEST_SIGNER_WORKFLOW],
    { stdout: "pipe", stderr: "pipe" },
  );
  return p.exitCode === 0 ? { ok: true } : { ok: false, reason: singleLine(p.stderr.toString()) || "gh unavailable" };
}

async function realDownload(url: string): Promise<Uint8Array> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`download failed (${r.status}): ${url}`);
  return new Uint8Array(await r.arrayBuffer());
}

async function main(argv: string[]): Promise<number> {
  const cli = parseCli(argv);
  if (typeof cli === "string") {
    console.error(`workflow-lint: ${cli}`);
    return 2;
  }
  const key = platformKeyFor(process.platform, process.arch);
  const binaryPath = cacheBinaryPath(process.platform);
  const pathActionlint = Bun.which("actionlint");
  const deps: LintDeps = { runner: realRunner, platformKey: key, binaryPath, pathActionlint };

  if (cli.status) {
    const state = checkBinary(deps);
    console.log(`actionlint pin: ${ACTIONLINT_VERSION} (${key ?? "unsupported platform"})`);
    console.log(`cache path: ${toPosix(binaryPath)}`);
    console.log(`binary state: ${state.ok ? "ok (hash matches pin)" : state.reason}`);
    if (pathActionlint) console.log(`PATH actionlint (ignored, never executed): ${toPosix(pathActionlint)}`);
    return 0;
  }
  if (cli.install) {
    const r = await runInstall({
      platformKey: key,
      binaryPath,
      download: realDownload,
      verifyAttestation: realAttestation,
      extract: realExtract,
    });
    (r.ok ? console.log : console.error)(`workflow-lint: ${r.message}`);
    return r.ok ? 0 : 3;
  }
  const opts: LintOptions = {
    project: cli.project,
    paths: cli.paths,
    mode: cli.mode,
    baselinePath: cli.baseline,
    json: cli.json,
  };
  if (cli.updateBaseline) {
    const r = updateBaseline({ ...opts, acceptNew: cli.acceptNew, prune: cli.prune }, deps);
    console.log(r.message);
    return r.exitCode;
  }
  const out = runLint(opts, deps);
  for (const l of out.lines) console.log(l);
  return out.exitCode;
}

if (import.meta.main) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e) => {
      console.error(`workflow-lint: ${(e as Error).message}`);
      process.exit(3);
    },
  );
}
