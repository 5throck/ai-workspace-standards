// @version 1.0.0
// v1.0.0 (2026-12-23, design docs/designs/2026-12-23-co-newbiz-variant-template-design.md §3, §8.2, §9.3):
// manifest-driven export of a variant template from a pinned source commit.
// @l2-propagate: false

/**
 * One allowlist manifest selects files from one commit of a source project.
 * Files come from the git object store, never from the working directory, and no
 * content is rewritten except the JSON keys the manifest asks to strip. The
 * template is replaced only when every gate passes. Gate findings name the file,
 * the line and the rule, never the matched text.
 *
 * Variant-neutral: everything specific to one variant is data in its manifest or
 * in lib/variant-delivery.ts.
 */

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { builtinModules } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join, posix } from "node:path";
import { flattenCommonRelPath } from "../helpers/scaffold-markers.ts";
import {
  discardOverlaySnapshot,
  restoreOverlaySnapshot,
  snapshotDirForOverlay,
} from "../helpers/rollback-partial-project.ts";
import { loadCommonContractNames, loadHubTopology } from "../helpers/hub-topology.ts";
import { isPrivateMcpSurface } from "../helpers/variant-mcp-safety.ts";
import { loadCountryScopedSkills } from "./country-scoped-skill-records.ts";
import { gitCleanEnv } from "./git-env.ts";
import { classifyAssetsForPromotion } from "./hub-classification.ts";
import { PLATFORM_SKILL_BASES } from "./platforms.ts";
import { isDeniedSourcePath, listSourceFiles } from "./source-files.ts";
import { readSensitiveTerms } from "./ticket-content-config.ts";
import { baselineKeyFor, globToRegExp, parseDeliveryManifest, resolveClaim } from "./upgrade-policy.ts";
import { VARIANT_DELIVERY, type VariantDeliveryTable } from "./variant-delivery.ts";

export const MANIFEST_DIR = "docs/templates/exports";

export function manifestPathFor(workspaceRoot: string, variant: string): string {
  return join(workspaceRoot, MANIFEST_DIR, `${variant}.export.json`);
}

export function provenancePathFor(manifestPath: string): string {
  return join(
    dirname(manifestPath),
    `${basename(manifestPath).replace(/\.export\.json$|\.json$/, "")}.provenance.json`,
  );
}

export interface ExportManifest {
  schema_version: 1;
  variant: string;
  include: string[];
  exclude: Array<{ paths: string[]; reason: string }>;
  /** Kept from the previous template tree; the source version is ignored. */
  templateOwned?: string[];
  /** Top-level keys removed from a JSON file. */
  stripJsonKeys?: Record<string, string[]>;
  /** Variant-specific identifier patterns, added to the built-in ones. */
  identifierPatterns?: Array<{ id: string; pattern: string; flags?: string }>;
  /** Reviewed exceptions for identifier and closure findings, without the matched text. */
  exceptions?: Array<{ path: string; pattern: string; reason: string }>;
  /** Every path captured by group 1 of `pattern` in `files` must be in the template. */
  references?: Array<{ files: string; pattern: string }>;
  /** Paths a draft manifest could not decide. Any entry fails the export. */
  undecided?: string[];
}

export interface Finding {
  gate: "EG1" | "EG2" | "EG3" | "EG4" | "EG6";
  path: string;
  line?: number;
  rule: string;
}

export type SecretScan = (stagingDir: string) => Finding[];

export class ExportError extends Error {}

export function formatFinding(f: Finding): string {
  return `${f.gate} ${f.path}${f.line ? `:${f.line}` : ""} ${f.rule}`;
}

function compile(globs: string[]): (rel: string) => boolean {
  const patterns = globs.map((g) => globToRegExp(g));
  return (rel) => patterns.some((p) => p.test(rel));
}

const MANIFEST_KEYS = new Set([
  "$comment",
  "schema_version",
  "variant",
  "include",
  "exclude",
  "templateOwned",
  "stripJsonKeys",
  "identifierPatterns",
  "exceptions",
  "references",
  "undecided",
]);

export function parseExportManifest(raw: string): ExportManifest {
  let value: Record<string, unknown>;
  try {
    value = JSON.parse(raw.replace(/^\uFEFF/, "")) as Record<string, unknown>;
  } catch (e) {
    throw new ExportError(`export manifest is not valid JSON: ${(e as Error).message}`);
  }
  const bad = (msg: string): never => {
    throw new ExportError(`export manifest: ${msg}`);
  };
  for (const key of Object.keys(value)) if (!MANIFEST_KEYS.has(key)) bad(`unknown key "${key}"`);
  if (value.schema_version !== 1) bad("schema_version must be 1");
  if (typeof value.variant !== "string") bad("variant is required");
  const strings = (v: unknown) => Array.isArray(v) && v.every((s) => typeof s === "string" && s);
  if (!strings(value.include)) bad("include must be an array of globs");
  const exclude = value.exclude;
  if (!Array.isArray(exclude) || !exclude.every((e) => strings(e?.paths) && typeof e?.reason === "string" && e.reason))
    bad("exclude must be an array of {paths, reason}");
  if (value.templateOwned !== undefined && !strings(value.templateOwned)) bad("templateOwned must be globs");
  for (const e of (value.exceptions ?? []) as Array<Record<string, unknown>>)
    if (!e.path || !e.pattern || !e.reason) bad("every exception needs path, pattern and reason");
  return value as unknown as ExportManifest;
}

// ---------------------------------------------------------------------------
// Source commit
// ---------------------------------------------------------------------------

export interface TreeEntry {
  mode: string;
  oid: string;
  path: string;
}

function git(dir: string, args: string[], input?: string): Buffer {
  const res = spawnSync("git", ["-C", dir, ...args], {
    env: gitCleanEnv(),
    input,
    maxBuffer: 1024 * 1024 * 1024,
  });
  if (res.status !== 0)
    throw new ExportError(`git ${args[0]} failed in the source: ${String(res.stderr ?? res.error).trim()}`);
  return res.stdout;
}

/** Full sha of `ref`. The source must be a repository root and the commit on its origin/main. */
export function resolveSourceCommit(sourceDir: string, ref: string): string {
  if (git(sourceDir, ["rev-parse", "--show-prefix"]).toString().trim() !== "")
    throw new ExportError("--source must be the root of the source repository");
  const sha = git(sourceDir, ["rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`])
    .toString()
    .trim();
  const onMain = spawnSync("git", ["-C", sourceDir, "merge-base", "--is-ancestor", sha, "origin/main"], {
    env: gitCleanEnv(),
  });
  if (onMain.status !== 0)
    throw new ExportError(`source commit ${sha.slice(0, 12)} is not on the source repository's origin/main`);
  return sha;
}

export function listTree(sourceDir: string, sha: string): TreeEntry[] {
  return git(sourceDir, ["ls-tree", "-r", "-z", "--full-tree", sha])
    .toString("utf8")
    .split("\0")
    .filter(Boolean)
    .map((line) => {
      const tab = line.indexOf("\t");
      const [mode, , oid] = line.slice(0, tab).split(" ");
      return { mode: mode ?? "", oid: oid ?? "", path: line.slice(tab + 1) };
    });
}

export function readBlobs(sourceDir: string, oids: string[]): Map<string, Buffer> {
  const unique = [...new Set(oids)];
  const out = new Map<string, Buffer>();
  if (unique.length === 0) return out;
  const raw = git(sourceDir, ["cat-file", "--batch"], `${unique.join("\n")}\n`);
  let at = 0;
  for (const oid of unique) {
    const eol = raw.indexOf(10, at);
    const size = Number(raw.subarray(at, eol).toString("utf8").split(" ")[2]);
    if (!Number.isFinite(size)) throw new ExportError(`cannot read blob ${oid} from the source`);
    out.set(oid, raw.subarray(eol + 1, eol + 1 + size));
    at = eol + 1 + size + 1;
  }
  return out;
}

function promotionHeld(text: string | undefined): boolean {
  if (!text) return false;
  try {
    const value = JSON.parse(text.replace(/^\uFEFF/, "")) as { promotionHold?: { hold?: boolean } };
    return value.promotionHold?.hold === true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Selection
// ---------------------------------------------------------------------------

const KEY_FILES = /\.(p12|pfx|crt|cer|der|jks|keystore|asc|gpg|ppk)$|(^|\/)id_(rsa|ed25519|ecdsa|dsa)(\.pub)?$/i;
const DATA_FILES = /\.(db|sqlite|sqlite3)([-.][A-Za-z0-9._-]+)?$|(^|\/)backups\//i;

/** EG1: what never enters a template, whatever the manifest says. */
export function deniedByBuiltin(rel: string): boolean {
  if (/(^|\/)\.env\.sample$/.test(rel)) return false;
  return isDeniedSourcePath(rel) || KEY_FILES.test(rel) || DATA_FILES.test(rel);
}

function countryScopedRels(workspaceRoot: string): (rel: string) => boolean {
  const schema = join(workspaceRoot, "docs", "workspace-schema.json");
  const skills = existsSync(schema) ? Object.keys(loadCountryScopedSkills(schema)) : [];
  const prefixes = skills.flatMap((s) => PLATFORM_SKILL_BASES.map((base) => `${base}/${s}/`));
  const records = new Set(skills.map((s) => `docs/lifecycle/skills/${s}.md`));
  return (rel) => records.has(rel) || prefixes.some((p) => rel.startsWith(p));
}

export interface Selection {
  included: TreeEntry[];
  uncovered: string[];
  /** Allowed by the manifest but refused by a built-in deny rule. */
  refused: string[];
}

export function selectFiles(tree: TreeEntry[], manifest: ExportManifest, workspaceRoot: string): Selection {
  const include = compile(manifest.include);
  const exclude = compile(manifest.exclude.flatMap((e) => e.paths));
  const owned = compile(manifest.templateOwned ?? []);
  const scoped = countryScopedRels(workspaceRoot);
  const selection: Selection = { included: [], uncovered: [], refused: [] };
  for (const entry of tree) {
    const rel = entry.path;
    const allowed = include(rel);
    if (deniedByBuiltin(rel) || isPrivateMcpSurface(rel) || scoped(rel)) {
      if (allowed) selection.refused.push(rel);
      continue;
    }
    if (exclude(rel) || owned(rel) || rel === "variant.json") continue;
    if (!allowed) {
      selection.uncovered.push(rel);
      continue;
    }
    if (entry.mode !== "100644" && entry.mode !== "100755")
      throw new ExportError(`${rel}: symlinks and submodules cannot be exported`);
    selection.included.push(entry);
  }
  return selection;
}

// ---------------------------------------------------------------------------
// templates/common
// ---------------------------------------------------------------------------

const normalizeEol = (buf: Buffer): string => buf.toString("latin1").replace(/\r\n/g, "\n");

/** Delivered path -> source file under templates/common. */
export function commonDelivered(workspaceRoot: string): Map<string, string> {
  const commonDir = join(workspaceRoot, "templates", "common");
  const out = new Map<string, string>();
  if (!existsSync(commonDir)) return out;
  for (const rel of listSourceFiles(commonDir).files) out.set(flattenCommonRelPath(rel), join(commonDir, rel));
  return out;
}

function sameAsCommon(common: Map<string, string>, rel: string, content: Buffer): boolean {
  const abs = common.get(rel);
  return abs !== undefined && normalizeEol(readFileSync(abs)) === normalizeEol(content);
}

function stripKeys(rel: string, content: Buffer, keys: string[] | undefined): Buffer {
  if (!keys) return content;
  let value: Record<string, unknown>;
  try {
    value = JSON.parse(content.toString("utf8").replace(/^\uFEFF/, "")) as Record<string, unknown>;
  } catch {
    throw new ExportError(`${rel}: stripJsonKeys needs valid JSON`);
  }
  for (const key of keys) delete value[key];
  return Buffer.from(`${JSON.stringify(value, null, 2)}\n`, "utf8");
}

export interface SourceFiles {
  /** Path -> the bytes the template receives. */
  files: Map<string, { content: Buffer; executable: boolean }>;
  /** Dropped because templates/common already delivers the same bytes. */
  common: Map<string, Buffer>;
  selection: Selection;
}

export function exportedFiles(
  sourceDir: string,
  sha: string,
  manifest: ExportManifest,
  workspaceRoot: string,
): SourceFiles {
  const selection = selectFiles(listTree(sourceDir, sha), manifest, workspaceRoot);
  const blobs = readBlobs(
    sourceDir,
    selection.included.map((e) => e.oid),
  );
  const common = commonDelivered(workspaceRoot);
  const out: SourceFiles = { files: new Map(), common: new Map(), selection };
  const folded = new Map<string, string>();
  for (const entry of selection.included) {
    const other = folded.get(entry.path.toLowerCase());
    if (other) throw new ExportError(`paths differ only by case: ${other} and ${entry.path}`);
    folded.set(entry.path.toLowerCase(), entry.path);
    const content = stripKeys(entry.path, blobs.get(entry.oid) as Buffer, manifest.stripJsonKeys?.[entry.path]);
    if (sameAsCommon(common, entry.path, content)) out.common.set(entry.path, content);
    else out.files.set(entry.path, { content, executable: entry.mode === "100755" });
  }
  return out;
}

export function treeHash(files: SourceFiles["files"]): string {
  const hash = createHash("sha256");
  for (const rel of [...files.keys()].sort()) {
    const file = files.get(rel) as { content: Buffer };
    hash.update(`${rel}\0${createHash("sha256").update(file.content).digest("hex")}\n`);
  }
  return hash.digest("hex");
}

function walkTree(root: string, rel = ""): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(join(root, rel), { withFileTypes: true })) {
    if (entry.name === ".git" || entry.name === "node_modules") continue;
    const child = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...walkTree(root, child));
    else out.push(child);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Gates
// ---------------------------------------------------------------------------

/** EG2: gitleaks with the rule set that has no path exceptions; inline allow comments are ignored. */
export function gitleaksScan(workspaceRoot: string, bin = "gitleaks"): SecretScan {
  return (stagingDir) => {
    const config = join(workspaceRoot, ".github", "gitleaks-full.toml");
    if (!existsSync(config)) throw new ExportError("EG2: .github/gitleaks-full.toml is missing");
    if (existsSync(join(stagingDir, ".gitleaksignore")))
      return [{ gate: "EG2", path: ".gitleaksignore", rule: "ignore-file-not-allowed" }];
    const work = mkdtempSync(join(tmpdir(), "export-leaks-"));
    try {
      const report = join(work, "report.json");
      const res = spawnSync(
        bin,
        [
          "dir",
          ".",
          "--config",
          config,
          "--report-format",
          "json",
          "--report-path",
          report,
          "--redact",
          "--no-banner",
          "--ignore-gitleaks-allow",
          "--exit-code",
          "3",
        ],
        { cwd: stagingDir, encoding: "utf8", env: gitCleanEnv(), maxBuffer: 64 * 1024 * 1024 },
      );
      if (res.status === 0) return [];
      if (res.status !== 3 || !existsSync(report))
        throw new ExportError(`EG2: gitleaks did not complete (${res.error?.message ?? `exit ${res.status}`})`);
      const rows = JSON.parse(readFileSync(report, "utf8")) as Array<{
        File: string;
        StartLine: number;
        RuleID: string;
      }>;
      return rows.map((r) => ({
        gate: "EG2" as const,
        path: r.File.replace(/\\/g, "/").replace(/^\.\//, ""),
        line: r.StartLine,
        rule: r.RuleID,
      }));
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  };
}

const PLACEHOLDER_USERS = "(?!(?:you|user|username|name|me|runner|node|app|example|x+|\\.\\.\\.)(?![A-Za-z0-9._-]))";
const LAN_IP =
  "(?<![\\d.])(?:10(?:\\.\\d{1,3}){3}|192\\.168(?:\\.\\d{1,3}){2}|172\\.(?:1[6-9]|2\\d|3[01])(?:\\.\\d{1,3}){2})(?![\\d.])";
const TAILNET_IP = "(?<![\\d.])100\\.(?:6[4-9]|[7-9]\\d|1[01]\\d|12[0-7])(?:\\.\\d{1,3}){2}(?![\\d.])";

/** EG3 built-ins. Every quantifier is bounded: generated files have very long lines. */
const IDENTIFIER_PATTERNS: Array<{ id: string; pattern: RegExp }> = [
  {
    id: "home-path",
    pattern: new RegExp(`(?:/Users/|/home/|[A-Za-z]:\\\\{1,2}Users\\\\{1,2})${PLACEHOLDER_USERS}[A-Za-z0-9._-]{2,}`),
  },
  {
    id: "email",
    pattern:
      /(?<![A-Za-z0-9._%+-])(?!git@|noreply@)[A-Za-z0-9._%+-]{1,64}@(?![A-Za-z0-9.-]{0,200}(?:\bexample\.(?:com|org|net)\b|\.example\b|\.test\b|\.invalid\b|\.localhost\b|\busers\.noreply\.github\.com\b))(?:[A-Za-z0-9-]{1,63}\.){1,8}(?!(?:png|jpe?g|gif|svg|webp|md|ts|tsx|js|json|css)\b)[A-Za-z]{2,24}(?![A-Za-z0-9])/,
  },
  { id: "tailnet-host", pattern: /[A-Za-z0-9-]{1,63}\.ts\.net(?![A-Za-z0-9-])/i },
  { id: "tailnet-address", pattern: new RegExp(TAILNET_IP) },
  { id: "lan-address", pattern: new RegExp(LAN_IP) },
  {
    id: "lan-host",
    pattern:
      /(?:\/\/|@)[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63}){0,4}\.(?:local|lan|internal|home\.arpa)(?![A-Za-z0-9.-])/i,
  },
  {
    id: "tunnel-host",
    pattern:
      /[A-Za-z0-9-]{1,63}\.(?:trycloudflare\.com|cfargotunnel\.com|ngrok(?:-free)?\.(?:io|app|dev)|duckdns\.org|ddns\.net|sslip\.io|nip\.io|synology\.me|iptime\.org)(?![A-Za-z0-9-])/i,
  },
  {
    id: "public-address",
    pattern:
      /(?:(?:https?|wss?|ssh):\/\/(?:[A-Za-z0-9._-]{1,64}@)?)(?!(?:10|127|0)\.|192\.168\.|192\.0\.2\.|198\.51\.100\.|203\.0\.113\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|22[4-9]\.|2[34]\d\.|25[0-5]\.)(?:\d{1,3}\.){3}\d{1,3}(?![\d.])/i,
  },
];

const isBinary = (buf: Buffer): boolean => buf.subarray(0, 8000).includes(0);

export function scanIdentifiers(dir: string, rels: string[], manifest: ExportManifest): Finding[] {
  const patterns = [
    ...IDENTIFIER_PATTERNS,
    ...(manifest.identifierPatterns ?? []).map((p) => ({
      id: p.id,
      pattern: new RegExp(p.pattern, (p.flags ?? "").replace(/[gy]/g, "")),
    })),
  ];
  const findings: Finding[] = [];
  for (const rel of rels) {
    const content = readFileSync(join(dir, rel));
    if (isBinary(content)) continue;
    const lines = content.toString("utf8").split("\n");
    for (let i = 0; i < lines.length; i++) {
      for (const { id, pattern } of patterns) {
        if (pattern.test(lines[i] as string)) findings.push({ gate: "EG3", path: rel, line: i + 1, rule: id });
      }
    }
  }
  return findings;
}

/** EG4: the private term list of ADR-0110. A missing or empty list fails: it checks nothing. */
export function scanPrivateTerms(dir: string, rels: string[], env: NodeJS.ProcessEnv = process.env): Finding[] {
  const { terms, warning } = readSensitiveTerms(env);
  if (warning || terms.length === 0)
    throw new ExportError(
      "EG4: the private term list is missing or empty (docs/guides/ticket-content-provisioning.md)",
    );
  const fold = (s: string) => s.normalize("NFKC").toLocaleLowerCase("und");
  const matchers = terms.map(({ term }) => {
    const folded = fold(term).trim();
    const escaped = folded.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const bounded = /[\p{Script=Hangul}]/u.test(folded) ? escaped : `(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`;
    return { folded, pattern: new RegExp(bounded, "u") };
  });
  const findings: Finding[] = [];
  for (const rel of rels) {
    const foldedRel = fold(rel);
    // A matching path is not echoed: the path itself is the sensitive text.
    if (matchers.some((m) => m.pattern.test(foldedRel)))
      findings.push({
        gate: "EG4",
        path: `(path withheld, sha256 ${createHash("sha256").update(rel).digest("hex").slice(0, 12)})`,
        rule: "private-term-in-path",
      });
    const text = fold(readFileSync(join(dir, rel)).toString("utf8"));
    const present = matchers.filter((m) => m.folded && text.includes(m.folded));
    if (present.length === 0) continue;
    const lines = text.split("\n");
    for (let i = 0; i < lines.length; i++) {
      if (present.some((m) => m.pattern.test(lines[i] as string)))
        findings.push({ gate: "EG4", path: rel, line: i + 1, rule: "private-term" });
    }
  }
  return findings;
}

const CODE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const RESOLVE_SUFFIXES = ["", ".ts", ".tsx", ".d.ts", ".mts", ".js", ".jsx", ".mjs", ".cjs", ".json"];

export function scanImportPaths(rel: string, code: string): string[] | null {
  const loader = /x$/.test(rel) ? "tsx" : /\.[cm]?ts$/.test(rel) ? "ts" : "jsx";
  let paths: string[];
  try {
    paths = new Bun.Transpiler({ loader }).scanImports(code).map((i) => i.path);
  } catch {
    return null;
  }
  // Type-only statements are elided by the transpiler; they still need their target.
  for (const m of code.matchAll(/^\s*(?:import|export)\s+type\s[^;'"]{0,2000}?from\s+["']([^"']+)["']/gm))
    paths.push(m[1] as string);
  return paths;
}

/** Project-relative file a relative import of `from` lands on, or null. */
export function resolveImport(from: string, spec: string, has: (rel: string) => boolean): string | null {
  const base = posix.normalize(posix.join(posix.dirname(from), spec.split("?")[0] as string));
  const stems = [base];
  if (/\.[cm]?jsx?$/.test(base)) stems.push(base.replace(/\.[cm]?jsx?$/, ""));
  for (const stem of stems) {
    for (const suffix of RESOLVE_SUFFIXES) if (has(stem + suffix)) return stem + suffix;
    for (const suffix of RESOLVE_SUFFIXES.slice(1)) if (has(`${stem}/index${suffix}`)) return `${stem}/index${suffix}`;
  }
  return null;
}

/** Template files plus everything a scaffold has: path -> absolute file. */
function scaffoldView(staging: string, workspaceRoot: string, variant: string, delivery: VariantDeliveryTable) {
  const view = commonDelivered(workspaceRoot);
  for (const rel of walkTree(staging)) view.set(rel, join(staging, rel));
  // new-project removes these from every scaffold (§3.5).
  for (const rel of view.keys()) {
    if (rel.startsWith("docs/adr/") && resolveClaim(rel, variant, delivery).policy === "TEMPLATE_ONLY")
      view.delete(rel);
  }
  return view;
}

function copySources(dockerfile: string): Array<{ source: string; line: number }> {
  const out: Array<{ source: string; line: number }> = [];
  const lines = dockerfile.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    let text = lines[i] as string;
    const at = i + 1;
    while (/\\\s*$/.test(text) && i + 1 < lines.length) text = text.replace(/\\\s*$/, " ") + lines[++i];
    const m = text.match(/^\s*(?:COPY|ADD)\s+(.*)$/i);
    if (!m || /(^|\s)--from=/.test(m[1] as string)) continue;
    const rest = (m[1] as string).replace(/(^|\s)--\S+/g, " ").trim();
    let parts: string[];
    try {
      parts = rest.startsWith("[") ? (JSON.parse(rest) as string[]) : rest.split(/\s+/);
    } catch {
      parts = rest.split(/\s+/);
    }
    for (const source of parts.slice(0, -1)) {
      if (!/^(https?:|<<|\$)/.test(source) && !source.includes("${")) out.push({ source, line: at });
    }
  }
  return out;
}

/** §3.5: relative imports, Dockerfile COPY sources and manifest-declared references resolve. */
export function checkClosures(
  staging: string,
  workspaceRoot: string,
  manifest: ExportManifest,
  delivery: VariantDeliveryTable = VARIANT_DELIVERY,
): Finding[] {
  const view = scaffoldView(staging, workspaceRoot, manifest.variant, delivery);
  const has = (rel: string) => view.has(rel);
  const hasPath = (source: string): boolean => {
    const clean = posix.normalize(source.replace(/^\.?\//, "")).replace(/\/$/, "");
    if (clean === "." || clean === "") return true;
    if (/[*?]/.test(clean)) {
      const pattern = globToRegExp(clean);
      return [...view.keys()].some((rel) => pattern.test(rel) || pattern.test(rel.split("/")[0] as string));
    }
    return has(clean) || [...view.keys()].some((rel) => rel.startsWith(`${clean}/`));
  };
  const references = (manifest.references ?? []).map((r) => ({
    files: globToRegExp(r.files),
    pattern: new RegExp(r.pattern, "g"),
  }));
  const findings: Finding[] = [];
  for (const rel of walkTree(staging)) {
    const read = () => readFileSync(join(staging, rel), "utf8");
    if (CODE.test(rel)) {
      const code = read();
      const paths = scanImportPaths(rel, code);
      if (paths === null) findings.push({ gate: "EG6", path: rel, rule: "unparseable" });
      for (const spec of paths ?? []) {
        if (!spec.startsWith("./") && !spec.startsWith("../") && spec !== "." && spec !== "..") continue;
        if (resolveImport(rel, spec, has)) continue;
        const line = code.split("\n").findIndex((l) => l.includes(spec)) + 1;
        findings.push({ gate: "EG6", path: rel, line: line || undefined, rule: "unresolved-import" });
      }
    }
    if (/(^|\/)(Dockerfile(\.[\w-]+)?|[\w-]+\.Dockerfile)$/.test(rel)) {
      for (const { source, line } of copySources(read())) {
        if (!hasPath(source)) findings.push({ gate: "EG6", path: rel, line, rule: "docker-copy" });
      }
    }
    for (const reference of references) {
      if (!reference.files.test(rel)) continue;
      read()
        .split("\n")
        .forEach((text, index) => {
          for (const m of text.matchAll(reference.pattern)) {
            if (m[1] && !hasPath(m[1]))
              findings.push({ gate: "EG6", path: rel, line: index + 1, rule: "missing-reference" });
          }
        });
    }
  }
  return findings;
}

const APP_ROOTS = ["app", "db", "mcp", "packages", "python", "docker"];
const APP_LITERAL = new RegExp(`["'\`](?:\\.{1,2}/)*(?:${APP_ROOTS.join("|")})(?:/|["'\`])`);
const inApp = (rel: string) => APP_ROOTS.includes(rel.split("/")[0] as string);

/** §5: a variant script named upgrade-managed must not be coupled to the app. */
export function checkUpgradeManagedScripts(
  staging: string,
  workspaceRoot: string,
  variant: string,
  delivery: VariantDeliveryTable = VARIANT_DELIVERY,
): Finding[] {
  const named = Object.entries(delivery[variant] ?? {})
    .filter(([key, cls]) => cls === "upgrade-managed" && key.startsWith("scripts/") && !key.endsWith("/"))
    .map(([key]) => key);
  if (named.length === 0) return [];
  const common = commonDelivered(workspaceRoot);
  const files = new Set(walkTree(staging));
  const has = (rel: string) => files.has(rel) || common.has(rel);
  const readRel = (rel: string) =>
    readFileSync(files.has(rel) ? join(staging, rel) : (common.get(rel) as string), "utf8");
  const imports = new Map<string, string[]>();
  const importsOf = (rel: string): string[] => {
    let cached = imports.get(rel);
    if (!cached) {
      cached = CODE.test(rel) ? (scanImportPaths(rel, readRel(rel)) ?? []) : [];
      imports.set(rel, cached);
    }
    return cached;
  };
  const closure = (start: string): Set<string> => {
    const seen = new Set<string>([start]);
    for (const rel of seen) {
      for (const spec of importsOf(rel)) {
        const target = spec.startsWith(".") ? resolveImport(rel, spec, has) : null;
        if (target) seen.add(target);
      }
    }
    return seen;
  };
  const usedByApp = new Set<string>();
  for (const rel of files) if (inApp(rel) && CODE.test(rel)) for (const dep of closure(rel)) usedByApp.add(dep);
  let dependencies = new Set<string>();
  const pkgFile = join(workspaceRoot, "templates", "common", "package.json");
  if (existsSync(pkgFile)) {
    const pkg = JSON.parse(readFileSync(pkgFile, "utf8")) as Record<string, Record<string, string> | undefined>;
    dependencies = new Set(Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }));
  }
  const findings: Finding[] = [];
  const fail = (path: string, rule: string) =>
    findings.push({ gate: "EG6", path, rule: `script-not-upgrade-safe:${rule}` });
  for (const script of named) {
    if (!files.has(script)) continue;
    const text = readRel(script);
    if ([...closure(script)].some(inApp)) fail(script, "imports-app");
    const code = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");
    if (APP_LITERAL.test(code)) fail(script, "app-path-literal");
    if (usedByApp.has(script)) fail(script, "imported-by-app");
    if (!/@version\s+\d/.test(text)) fail(script, "no-version-header");
    for (const spec of importsOf(script)) {
      if (/^(node|bun):/.test(spec) || spec === "bun") continue;
      if (spec.startsWith(".")) {
        const target = resolveImport(script, spec, has);
        if (target && (common.has(target) || named.includes(target))) continue;
      } else {
        const pkg = spec
          .split("/")
          .slice(0, spec.startsWith("@") ? 2 : 1)
          .join("/");
        if (dependencies.has(pkg) || builtinModules.includes(pkg)) continue;
      }
      fail(script, "non-common-import");
    }
  }
  return findings;
}

/** A hub asset another variant owns must not be copied (design §10.1). */
export function checkHubAssets(staging: string, workspaceRoot: string, variant: string): Finding[] {
  const topology = loadHubTopology(workspaceRoot);
  if (!topology.ok || !topology.topology) {
    if (topology.error === "absent-file") return [];
    throw new ExportError(`hub_topology registry is not usable (${topology.error})`);
  }
  const files = walkTree(staging);
  const assets = files.flatMap((rel): Array<{ name: string; kind: "skill" | "agent"; rel: string }> => {
    const skill = rel.match(/^skills\/([^/]+)\/SKILL\.md$/);
    if (skill) return [{ name: skill[1] as string, kind: "skill" as const, rel }];
    const agent = rel.match(/^agents\/(?:.*\/)?(?!README)([^/]+)\.md$/);
    return agent && agent[1] !== "pm" ? [{ name: agent[1] as string, kind: "agent" as const, rel }] : [];
  });
  const verdicts = classifyAssetsForPromotion({
    assets,
    entries: Array.isArray(topology.topology.entries) ? topology.topology.entries : [],
    targetVariant: variant,
    commonNames: loadCommonContractNames(workspaceRoot),
  });
  return verdicts.flatMap((v, i) =>
    v.action === "refuse" || v.action === "skip"
      ? [{ gate: "EG6" as const, path: assets[i]?.rel as string, rule: "hub-asset" }]
      : [],
  );
}

export function applyExceptions(findings: Finding[], manifest: ExportManifest): { open: Finding[]; excepted: number } {
  const exceptions = (manifest.exceptions ?? []).map((e) => ({ path: globToRegExp(e.path), rule: e.pattern }));
  const open = findings.filter(
    (f) =>
      // Secrets, private terms and denied paths have no exception.
      (f.gate !== "EG3" && f.gate !== "EG6") || !exceptions.some((e) => e.rule === f.rule && e.path.test(f.path)),
  );
  return { open, excepted: findings.length - open.length };
}

export interface GateOptions {
  workspaceRoot: string;
  manifest: ExportManifest;
  secretScan?: SecretScan;
  env?: NodeJS.ProcessEnv;
  delivery?: VariantDeliveryTable;
}

export function runGates(staging: string, options: GateOptions): { open: Finding[]; excepted: number } {
  const { workspaceRoot, manifest } = options;
  const rels = walkTree(staging).sort();
  const findings: Finding[] = [
    ...rels.filter(deniedByBuiltin).map((path) => ({ gate: "EG1" as const, path, rule: "denied-path" })),
    ...(options.secretScan ?? gitleaksScan(workspaceRoot))(staging),
    ...scanIdentifiers(staging, rels, manifest),
    ...scanPrivateTerms(staging, rels, options.env),
    ...checkClosures(staging, workspaceRoot, manifest, options.delivery),
    ...checkUpgradeManagedScripts(staging, workspaceRoot, manifest.variant, options.delivery),
    ...checkHubAssets(staging, workspaceRoot, manifest.variant),
  ];
  return applyExceptions(findings, manifest);
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

export interface Provenance {
  schema_version: 1;
  variant: string;
  sourceCommit: string;
  manifestHash: string;
  fileCount: number;
  byteCount: number;
  treeHash: string;
  gates: Record<string, string>;
  exceptedFindings: number;
}

export interface ExportOptions {
  workspaceRoot: string;
  sourceDir: string;
  sourceRef: string;
  manifestPath: string;
  variant: string;
  dryRun?: boolean;
  secretScan?: SecretScan;
  env?: NodeJS.ProcessEnv;
  delivery?: VariantDeliveryTable;
}

export interface ExportResult {
  sourceCommit: string;
  uncovered: string[];
  refused: string[];
  findings: Finding[];
  excepted: number;
  files: number;
  dropped: number;
  written: boolean;
}

const manifestHashOf = (raw: string) => createHash("sha256").update(raw.replace(/\r\n/g, "\n")).digest("hex");

function readManifestFor(manifestPath: string, variant: string): { raw: string; manifest: ExportManifest } {
  if (!existsSync(manifestPath)) throw new ExportError(`no export manifest at ${manifestPath}`);
  const raw = readFileSync(manifestPath, "utf8");
  const manifest = parseExportManifest(raw);
  if (manifest.variant !== variant) throw new ExportError(`manifest is for "${manifest.variant}", not "${variant}"`);
  if (manifest.undecided?.length)
    throw new ExportError(
      `manifest has ${manifest.undecided.length} undecided path(s): ${manifest.undecided.join(", ")}`,
    );
  return { raw, manifest };
}

/** variant.json of a first export: the source's, with a template identity and no project-side fields. */
function newTemplateVariantJson(source: Buffer | undefined, variant: string, date: string): Buffer {
  const value = source
    ? (JSON.parse(source.toString("utf8").replace(/^\uFEFF/, "")) as Record<string, unknown>)
    : { extends: "common", agents: [], skills: [], description: `TODO: Describe the ${variant} variant` };
  delete value.promotionHold;
  delete value.template_role;
  Object.assign(value, {
    name: variant,
    status: "beta",
    version: "0.1.0",
    lifecycle: { statusSince: date, lastTransition: `initial → beta on ${date}`, stablePromotedOn: null },
  });
  return Buffer.from(`${JSON.stringify(value, null, 2)}\n`, "utf8");
}

export function exportVariant(options: ExportOptions): ExportResult {
  const { workspaceRoot, sourceDir, variant } = options;
  const { raw, manifest } = readManifestFor(options.manifestPath, variant);
  const sha = resolveSourceCommit(sourceDir, options.sourceRef);
  const tree = listTree(sourceDir, sha);
  const variantEntry = tree.find((e) => e.path === "variant.json");
  const sourceVariantJson = variantEntry ? readBlobs(sourceDir, [variantEntry.oid]).get(variantEntry.oid) : undefined;
  if (promotionHeld(sourceVariantJson?.toString("utf8")))
    throw new ExportError("PROMOTION HOLD in variant.json at the source commit — explicit user permission is needed");

  const source = exportedFiles(sourceDir, sha, manifest, workspaceRoot);
  const result: ExportResult = {
    sourceCommit: sha,
    uncovered: source.selection.uncovered,
    refused: source.selection.refused,
    findings: [],
    excepted: 0,
    files: source.files.size,
    dropped: source.common.size,
    written: false,
  };
  if (result.uncovered.length > 0) return result;

  const targetDir = join(workspaceRoot, "templates", variant);
  const staging = realpathSync(mkdtempSync(join(tmpdir(), "variant-export-")));
  try {
    const put = (rel: string, content: Buffer, executable = false) => {
      const dest = join(staging, rel);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, content);
      if (executable) chmodSync(dest, 0o755);
    };
    for (const [rel, file] of source.files) put(rel, file.content, file.executable);
    if (existsSync(targetDir)) {
      const owned = compile(manifest.templateOwned ?? []);
      for (const rel of walkTree(targetDir)) {
        if (deniedByBuiltin(rel)) continue;
        if (owned(rel) || rel === "variant.json" || isPrivateMcpSurface(rel))
          put(rel, readFileSync(join(targetDir, rel)));
      }
    }
    if (!existsSync(join(staging, "variant.json"))) {
      const date = git(sourceDir, ["show", "-s", "--format=%cs", sha]).toString().trim();
      put("variant.json", newTemplateVariantJson(sourceVariantJson, variant, date));
    }
    const staged = JSON.parse(readFileSync(join(staging, "variant.json"), "utf8")) as Record<string, unknown>;
    if ("template_role" in staged || "promotionHold" in staged)
      throw new ExportError("the template variant.json must not carry template_role or promotionHold");

    const gates = runGates(staging, {
      workspaceRoot,
      manifest,
      secretScan: options.secretScan,
      env: options.env,
      delivery: options.delivery,
    });
    result.findings = gates.open;
    result.excepted = gates.excepted;
    if (gates.open.length > 0 || options.dryRun) return result;

    replaceTree(staging, targetDir, workspaceRoot);
    const provenance: Provenance = {
      schema_version: 1,
      variant,
      sourceCommit: sha,
      manifestHash: manifestHashOf(raw),
      fileCount: source.files.size,
      byteCount: [...source.files.values()].reduce((n, f) => n + f.content.length, 0),
      treeHash: treeHash(source.files),
      gates: {
        EG1: "pass",
        EG2: "pass",
        EG3: "pass",
        EG4: "pass",
        EG5: "manual review in the pull request",
        EG6: "pass",
      },
      exceptedFindings: gates.excepted,
    };
    writeFileSync(provenancePathFor(options.manifestPath), `${JSON.stringify(provenance, null, 2)}\n`, "utf8");
    result.written = true;
    return result;
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

/** Replace the template tree; the previous one is restored if the copy fails. */
function replaceTree(staging: string, targetDir: string, workspaceRoot: string): void {
  let backup: string | undefined;
  if (existsSync(targetDir)) {
    const snapshot = snapshotDirForOverlay(targetDir, workspaceRoot);
    if (!snapshot.snapshotted || !snapshot.backupPath)
      throw new ExportError(`could not snapshot the existing template: ${snapshot.reason ?? "unknown error"}`);
    backup = snapshot.backupPath;
  }
  try {
    mkdirSync(dirname(targetDir), { recursive: true });
    cpSync(staging, targetDir, { recursive: true });
  } catch (error) {
    if (backup) restoreOverlaySnapshot(backup, targetDir, workspaceRoot);
    else rmSync(targetDir, { recursive: true, force: true });
    throw error;
  }
  if (backup) discardOverlaySnapshot(backup, workspaceRoot);
}

// ---------------------------------------------------------------------------
// Delivery baseline for the source project (§9.3 step 1)
// ---------------------------------------------------------------------------

export interface SeedResult {
  baselines: number;
  fromExport: number;
  fromTemplate: number;
  written: boolean;
}

/**
 * Record, in the source project's delivery manifest, a baseline for every file the
 * template delivers that the source has: the bytes as exported from the recorded
 * commit. A later upgrade then preserves what the source changed instead of
 * overwriting it. Never baselines the project's working copy.
 */
export function seedSourceBaseline(options: {
  workspaceRoot: string;
  sourceDir: string;
  manifestPath: string;
  variant: string;
  dryRun?: boolean;
  now?: string;
}): SeedResult {
  const { workspaceRoot, sourceDir, variant } = options;
  const { raw, manifest } = readManifestFor(options.manifestPath, variant);
  const provenanceFile = provenancePathFor(options.manifestPath);
  if (!existsSync(provenanceFile)) throw new ExportError("no provenance record: export the template first");
  const provenance = JSON.parse(readFileSync(provenanceFile, "utf8")) as Provenance;
  if (provenance.manifestHash !== manifestHashOf(raw))
    throw new ExportError("the manifest changed since the export; export again before seeding");
  const source = exportedFiles(sourceDir, provenance.sourceCommit, manifest, workspaceRoot);
  if (treeHash(source.files) !== provenance.treeHash)
    throw new ExportError(
      "the selection from the recorded commit does not match the provenance tree hash (did templates/common move?)",
    );
  const targetDir = join(workspaceRoot, "templates", variant);
  if (!existsSync(targetDir)) throw new ExportError(`templates/${variant} does not exist`);

  const manifestFile = join(sourceDir, ".claude", "last-upgrade-delivery.json");
  const prior = existsSync(manifestFile)
    ? (parseDeliveryManifest(readFileSync(manifestFile, "utf8")) as unknown as Record<string, unknown>)
    : null;
  const versionFile = join(workspaceRoot, "templates", "VERSION");
  const templateVersion = existsSync(versionFile) ? readFileSync(versionFile, "utf8").trim() : "unknown";
  const atCommit = new Set(listTree(sourceDir, provenance.sourceCommit).map((e) => e.path));
  const baselines = { ...((prior?.baselines ?? {}) as Record<string, { hash: string; templateVersion: string }>) };
  const result: SeedResult = { baselines: 0, fromExport: 0, fromTemplate: 0, written: false };
  const seed = (rel: string, content: Buffer) => {
    baselines[rel] = { hash: baselineKeyFor(rel, content.toString("utf8")), templateVersion };
    result.baselines++;
  };
  for (const rel of walkTree(targetDir).sort()) {
    if (rel === "variant.json" || (!atCommit.has(rel) && !existsSync(join(sourceDir, rel)))) continue;
    const exported = source.files.get(rel);
    if (exported) result.fromExport++;
    else result.fromTemplate++;
    seed(rel, exported ? exported.content : readFileSync(join(targetDir, rel)));
  }
  for (const [rel, content] of source.common) {
    if (!baselines[rel]) {
      result.fromExport++;
      seed(rel, content);
    }
  }
  if (options.dryRun) return result;
  const next = prior
    ? { ...prior, baselines }
    : {
        schemaVersion: 2,
        timestamp: options.now ?? new Date().toISOString(),
        project: basename(realpathSync(sourceDir)),
        templateVersion,
        templateSha: "",
        baseSha: provenance.sourceCommit,
        files: [],
        baselines,
        decisions: [],
      };
  mkdirSync(dirname(manifestFile), { recursive: true });
  writeFileSync(manifestFile, `${JSON.stringify(next, null, 2)}\n`, "utf8");
  result.written = true;
  return result;
}

// ---------------------------------------------------------------------------
// Draft manifest
// ---------------------------------------------------------------------------

const DRAFT_EXCLUDES = [
  { paths: ["memory/**", ".trail/**", ".pipeline-state/**", "tickets/**"], reason: "project state" },
  { paths: ["CHANGELOG.md"], reason: "history of one project" },
  { paths: ["workspace/**", "docs/reports/**", "docs/designs/**", "docs/specs/**"], reason: "project output" },
  {
    paths: [".claude/skills/**", ".gemini/skills/**", ".agents/skills/**", ".codex/**", ".hermes/skills/**"],
    reason: "platform mirrors, regenerated from skills/",
  },
];

/** Draft from the tracked files. Anything that is not clearly in or out is undecided. */
export function draftManifest(sourceDir: string, variant: string, workspaceRoot: string): ExportManifest {
  const listed = listSourceFiles(sourceDir);
  if (!listed.tracked) throw new ExportError("--init-manifest needs a git checkout with tracked files");
  const excluded = compile(DRAFT_EXCLUDES.flatMap((e) => e.paths));
  const common = commonDelivered(workspaceRoot);
  const include = new Set(["agents/**", "skills/**"]);
  const groups = new Map<string, string[]>();
  for (const rel of listed.files.map((f) => f.replace(/\\/g, "/"))) {
    if (excluded(rel) || compile([...include])(rel) || rel === "variant.json") continue;
    const slash = rel.indexOf("/");
    const key = slash === -1 ? rel : `${rel.slice(0, slash)}/**`;
    groups.set(key, [...(groups.get(key) ?? []), rel]);
  }
  const undecided: string[] = [];
  for (const [key, rels] of groups) {
    if (rels.every((rel) => sameAsCommon(common, rel, readFileSync(join(sourceDir, rel))))) include.add(key);
    else undecided.push(key);
  }
  return {
    schema_version: 1,
    variant,
    include: [...include].sort(),
    exclude: DRAFT_EXCLUDES,
    templateOwned: ["README.md", "README_ko.md", "AGENTS.md", "PROMOTION_CHECKLIST.md", "agents/pm.md"],
    undecided: undecided.sort(),
  };
}
