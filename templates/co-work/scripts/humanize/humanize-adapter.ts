#!/usr/bin/env bun
// @version 1.3.0
// v1.3.0 (2026-12-07 — spec docs/designs/2026-12-07-humanize-local-lint-design.md):
//          new `lint` subcommand — the SAME rules engine, loaded in-process from
//          the clone's lib/engine.mjs (loadEngine), with no HTTP server and no
//          LLM key. `analyze` stays the server-mode surface and keeps its
//          advisory degrade ("unavailable", exit 0); `lint` is the surface CI
//          and headless agent runs can rely on, because the server dependency
//          was the only reason it could silently no-op. `--gate` turns
//          findings into exit 3; the default stays advisory. Grade note
//          recorded: grade() bands on CHANGE RATE (10–25% = A), so an already
//          clean document scores B at 0% — read s1/s2 for quality, not grade.
// v1.2.0 (2026-11-29, T-20261129-001 — spec
//          docs/designs/2026-11-28-external-llm-config-design.md D3/D4):
//          external-LLM config materialization (DORMANT — the manifest
//          declares no config today, so every code path is a no-op and no
//          behavior changes). Pre-spawn step in `serve` and pre-fetch step in
//          `analyze`: when external-deps.json declares a `config` block for
//          humanize, materialize <install_dir>/.env as a RELATIVE SYMLINK to
//          the declared project file (idempotent every run — recreated
//          fresh, so a pin re-fetch cannot strand a stale link); a REAL file
//          found at .env (e.g. written by the upstream UI /env-save) is left
//          untouched with a WARNING naming both surfaces. mode required +
//          missing file → typed error naming the remediation
//          (create from external/humanize/.env.sample) with the DISTINCT
//          exit code 4; mode optional-degrade + missing → one-line degrade
//          notice, proceed. File contents are NEVER printed. Doctrine
//          amendment (narrow, recorded in docs/co-work.context.md): the
//          adapter may manage <install_dir>/.env as runtime configuration
//          state, exactly as the upstream's own /env-save does — no other
//          clone file is ever touched.
// v1.1.1 (2026-11-27, T-20261127-004): Humanize upstream v1.0.1 relocated the
//          rule engine from the clone root into engine/ (rules.js → engine/rules.js,
//          prompt.js → engine/prompt.js, chunking.js → engine/chunking.js; adds
//          engine/lexicon.js, engine/lexicon-data.js, engine/fidelity.js; serve.ts
//          unchanged at the clone root). KEY_FILES follows the new layout
//          (rules.js → engine/rules.js); paths/selftest derive from KEY_FILES and
//          need no further change. Pin moved v1.0.0 → v1.0.1 in the same
//          wave after the compat gate re-ran green (upstream test.mjs + this
//          selftest + the ppt-master svg_check gate). Path adaptation only — no
//          behaviour change. v1.1.0 (2026-11-21, T-20261121-003, spec
//          docs/designs/2026-11-21-imnotai-retirement-design.md):
//          im-not-ai arms retired per the 2026-11-21 owner ruling — epoko77-ai/im-not-ai is
//          NEVER installed as a project dependency (its rulebook and prompt are already
//          ported inside Humanize's rules.js/prompt.js), so the adapter couples to
//          external/humanize only. Dropped: IM_NOT_AI_DIR, the unused REFS constant, and the
//          4 im-not-ai KEY_FILES rows (pure existence checks on files this adapter never
//          read — no coverage lost; the real interface contract is serve.ts + rules.js,
//          still checked by the Humanize-only selftest). paths/selftest derive from
//          KEY_FILES and need no further change. v1.0.0: initial dual-clone adapter
//          (spec docs/designs/2026-11-16-humanize-external-design.md).
/**
 * humanize-adapter.ts — the ONLY coupling point between this project and the
 * Korean AI-tell clone (spec docs/designs/2026-11-16-humanize-external-design.md;
 * 2026-11-21 owner ruling per docs/designs/2026-11-21-imnotai-retirement-design.md).
 *
 * Clone (project-local, gitignored, delivered by the external-deps machinery):
 *   external/humanize/   — https://github.com/5throck/Humanize (MIT) lint server + engine/rules.js
 * Consumed AS-IS; agents call this adapter and never touch clone files.
 *
 * Usage:
 *   bun scripts/humanize/humanize-adapter.ts paths [--json]
 *   bun scripts/humanize/humanize-adapter.ts serve [--port N]
 *   bun scripts/humanize/humanize-adapter.ts analyze <file> [--url U] [--json]
 *   bun scripts/humanize/humanize-adapter.ts lint <file> [--json] [--gate]
 *   bun scripts/humanize/humanize-adapter.ts selftest
 * Global option: --project <dir> (default: process.cwd()).
 *
 * `analyze` is advisory: when the lint server is unreachable it prints
 * "humanize: lint unavailable (server unreachable)" and exits 0, so it can
 * never block a build. `lint` is the serverless counterpart: it loads the
 * clone's own engine (lib/engine.mjs) in-process and therefore works in CI and
 * in headless runs where nothing is listening on 8765. Default is advisory;
 * `--gate` exits 3 on findings.
 *
 * Grade caveat: engine `grade()` bands on the CHANGE RATE it measured during a
 * polish pass (A needs 10–25%). A document that was authored cleanly — or
 * fixed by hand before linting — scores B at 0% while having zero findings.
 * Report `s1`/`s2` (residual tells) as the quality signal; treat `grade` as a
 * change-volume badge only.
 */

import { existsSync, lstatSync, mkdirSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";

export const HUMANIZE_DIR = "external/humanize";

/** Key files the adapter relies on, relative to the project root. */
export const KEY_FILES: ReadonlyArray<{ clone: string; path: string }> = [
  { clone: "humanize", path: `${HUMANIZE_DIR}/serve.ts` },
  { clone: "humanize", path: `${HUMANIZE_DIR}/engine/rules.js` },
];

export const DEFAULT_PORT = 8765;
export const UNAVAILABLE_MSG = "humanize: lint unavailable (server unreachable)";

/** In-process engine entry shipped by the clone (v1.1.1 layout). */
export const LOCAL_ENGINE = `${HUMANIZE_DIR}/lib/engine.mjs`;

/** Gate exit code for `lint --gate` (mirrors the HWP adapter's GATE code). */
export const LINT_GATE_EXIT = 3;

export interface Finding {
  id: string;
  cat: string;
  name: string;
  severity: number;
  count: number;
}
/** Response shape of Humanize `POST /api/analyze` (engine/rules.js analyze()). */
export interface AnalyzeResult {
  findings: Finding[];
  s1: number;
  s2: number;
  total: number;
}

export function resolveKeyFiles(projectDir: string): Array<{ clone: string; path: string; present: boolean }> {
  return KEY_FILES.map((f) => ({ ...f, present: existsSync(join(projectDir, f.path)) }));
}

export function missingKeyFiles(projectDir: string): string[] {
  return resolveKeyFiles(projectDir)
    .filter((f) => !f.present)
    .map((f) => f.path);
}

// ── External-LLM config (v1.2.0, T-20261129-001 — spec
//    docs/designs/2026-11-28-external-llm-config-design.md D3/D4; DORMANT:
//    the manifest declares no config today — readConfigDeclaration returns
//    null and every path below is a no-op) ──────────────────────────────────────

/** Distinct exit code (D4) for a DECLARED-REQUIRED config being absent.
 *  0/1/2 are already taken by this adapter's contract; 4 is new. */
export const REQUIRED_CONFIG_EXIT = 4;

/** The manifest `config` declaration shape the adapter consumes. */
export interface HumanizeConfigDeclaration {
  path: string;
  requires: string[];
  mode: "required" | "optional-degrade";
}

/** D4 typed error for a required config file being absent (names the
 *  remediation: create it from the upstream .env.sample). */
export function requiredConfigErrorMessage(configPath: string): string {
  return `humanize: LLM config required by external-deps.json (config.path ${configPath}) — file absent; create it from ${HUMANIZE_DIR}/.env.sample`;
}

/** D4 one-line degrade notice for an optional-degrade config being absent. */
export function degradedConfigMessage(configPath: string): string {
  return `humanize: LLM mode unconfigured (${configPath} absent) — rules engine unaffected`;
}

/** D3 real-file warning (both surfaces named, contents NEVER printed). */
export function realFileConfigWarning(configPath: string): string {
  return `humanize: WARNING — ${HUMANIZE_DIR}/.env is a real file (likely written by the upstream UI /env-save); external-deps.json config.path declares ${configPath} — left untouched; the two surfaces may diverge`;
}

/**
 * Tolerant read of the humanize entry's optional `config` declaration in
 * external-deps.json. The manifest was strictly validated by the external-deps
 * machinery at install/upgrade time; the adapter only needs a tolerant read
 * (missing file / unreadable JSON / no entry / no config block → null — the
 * dormant no-op). Values live in the config FILE, never in the manifest.
 */
export function readConfigDeclaration(projectDir: string): HumanizeConfigDeclaration | null {
  try {
    const doc = JSON.parse(readFileSync(join(projectDir, "external-deps.json"), "utf8")) as {
      dependencies?: Array<Record<string, unknown>>;
    };
    const dep = doc.dependencies?.find((d) => d && d["id"] === "humanize");
    const cfg = dep?.["config"] as Record<string, unknown> | undefined;
    if (!cfg || typeof cfg.path !== "string" || cfg.path.length === 0 || !Array.isArray(cfg.requires)) return null;
    return {
      path: cfg.path,
      requires: cfg.requires.filter((k): k is string => typeof k === "string"),
      mode: cfg.mode === "optional-degrade" ? "optional-degrade" : "required",
    };
  } catch {
    return null;
  }
}

export type ConfigMaterialization =
  | { status: "not-declared" }
  | { status: "materialized"; envPath: string; target: string }
  | { status: "real-file"; message: string }
  | { status: "degraded"; message: string }
  | { status: "required-missing"; message: string }
  | { status: "error"; message: string };

/**
 * D3 materialization: when the manifest declares `config` for humanize and
 * the config file exists, ensure <install_dir>/.env is a RELATIVE SYMLINK to
 * it. Idempotent every run (recreated fresh, so a pin re-fetch cannot strand
 * a stale link). A real file found at .env is LEFT UNTOUCHED (D3: the
 * upstream UI's /env-save owns that state) with a warning naming both
 * surfaces. NEVER prints file contents — the returned statuses carry only
 * paths and messages.
 */
export function materializeConfig(projectDir: string): ConfigMaterialization {
  const decl = readConfigDeclaration(projectDir);
  if (!decl) return { status: "not-declared" };
  const configAbs = resolve(projectDir, decl.path);
  if (!existsSync(configAbs)) {
    if (decl.mode === "optional-degrade") {
      return { status: "degraded", message: degradedConfigMessage(decl.path) };
    }
    return { status: "required-missing", message: requiredConfigErrorMessage(decl.path) };
  }
  const cloneDir = join(projectDir, HUMANIZE_DIR);
  const envPath = join(cloneDir, ".env");
  const target = relative(cloneDir, configAbs).split("\\").join("/");
  try {
    const st = lstatSync(envPath);
    if (!st.isSymbolicLink()) {
      return { status: "real-file", message: realFileConfigWarning(decl.path) };
    }
  } catch {
    /* absent — create below */
  }
  try {
    rmSync(envPath, { force: true });
    mkdirSync(cloneDir, { recursive: true });
    symlinkSync(target, envPath);
  } catch (err) {
    // Symlink-creation can fail on restricted filesystems; degrade loudly but
    // never fatally (the lint itself is offline and unaffected).
    return {
      status: "error",
      message: `humanize: WARNING — could not materialize the config symlink (${(err as Error).message}); proceeding — LLM mode may be unconfigured`,
    };
  }
  return { status: "materialized", envPath, target };
}

/**
 * D3/D4 pre-spawn gate shared by `serve` and `analyze`: prints the degrade
 * notice / real-file warning and returns the abort exit code for a
 * required-missing config, or null to proceed.
 */
function applyConfigGate(projectDir: string): number | null {
  const mat = materializeConfig(projectDir);
  if (mat.status === "required-missing") {
    console.error(mat.message);
    return REQUIRED_CONFIG_EXIT;
  }
  if (mat.status === "degraded") console.log(mat.message);
  else if (mat.status === "real-file" || mat.status === "error") console.warn(mat.message);
  return null;
}

/** Top-N findings, highest severity (1 first) then highest count. */
export function topPatterns(result: AnalyzeResult, n = 5): Finding[] {
  return [...result.findings].sort((a, b) => a.severity - b.severity || b.count - a.count).slice(0, n);
}

function flag(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

function cmdPaths(projectDir: string, json: boolean): number {
  const rows = resolveKeyFiles(projectDir);
  if (json) console.log(JSON.stringify(rows, null, 2));
  else for (const r of rows) console.log(`${r.present ? "present" : "missing"}  ${r.path}`);
  return 0;
}

function cmdServe(projectDir: string, port: number): number {
  const cwd = join(projectDir, HUMANIZE_DIR);
  if (!existsSync(join(cwd, "serve.ts"))) {
    console.error(`humanize: clone missing at ${HUMANIZE_DIR} — run: bun scripts/external-deps.ts install --id humanize`);
    return 1;
  }
  // D3/D4 pre-spawn config gate (v1.2.0, T-20261129-001): required-missing
  // config → typed error + exit 4; optional-degrade → notice + proceed.
  const gate = applyConfigGate(projectDir);
  if (gate !== null) return gate;
  const r = spawnSync("bun", ["serve.ts", "--port", String(port)], { cwd, stdio: "inherit" });
  return r.status ?? 1;
}

async function cmdAnalyze(projectDir: string, file: string | undefined, url: string, json: boolean): Promise<number> {
  if (!file) {
    console.error("usage: analyze <file> [--url U] [--json]");
    return 2;
  }
  if (!existsSync(file)) {
    console.error(`humanize: file not found: ${file}`);
    return 2;
  }
  // D3/D4 config gate (v1.2.0, T-20261129-001) — declared-required config
  // being absent aborts loudly (exit 4) even on the --url override path; the
  // lint posture itself stays advisory and unchanged.
  const gate = applyConfigGate(projectDir);
  if (gate !== null) return gate;
  const text = readFileSync(file, "utf8");
  let result: AnalyzeResult;
  try {
    const res = await fetch(`${url.replace(/\/+$/, "")}/api/analyze`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      // Server reachable but rejected the input (empty / too long): report, never block.
      console.log(`humanize: lint skipped (HTTP ${res.status}: ${(await res.text()).slice(0, 200)})`);
      return 0;
    }
    result = (await res.json()) as AnalyzeResult;
  } catch {
    console.log(UNAVAILABLE_MSG);
    return 0;
  }
  if (json) {
    console.log(JSON.stringify(result, null, 2));
    return 0;
  }
  console.log(`humanize: ${result.total} finding(s) (S1 ${result.s1}, S2 ${result.s2})`);
  for (const f of topPatterns(result)) console.log(`  [S${f.severity}] ${f.id} ${f.name} x${f.count}`);
  return 0;
}

/**
 * Run the clone's rule engine in-process (no server, no key) and return the
 * same shape `/api/analyze` produces. Throws when the clone or its engine is
 * absent — `lint` must fail loudly, unlike `analyze`'s advisory degrade.
 */
export async function lintText(projectDir: string, text: string): Promise<AnalyzeResult> {
  const engineAbs = join(projectDir, LOCAL_ENGINE);
  if (!existsSync(engineAbs)) {
    throw new Error(
      `humanize: clone/engine missing (${LOCAL_ENGINE}) — run: bun scripts/external-deps.ts install --id humanize`,
    );
  }
  const mod = (await import(pathToFileURL(engineAbs).href)) as {
    loadEngine: () => { Rules: { analyze: (t: string) => AnalyzeResult } };
  };
  const { Rules } = mod.loadEngine();
  return Rules.analyze(text);
}

async function cmdLint(projectDir: string, file: string | undefined, json: boolean, gate: boolean): Promise<number> {
  if (!file) {
    console.error("usage: lint <file> [--json] [--gate]");
    return 2;
  }
  if (!existsSync(file)) {
    console.error(`humanize: file not found: ${file}`);
    return 2;
  }
  let result: AnalyzeResult;
  try {
    result = await lintText(projectDir, readFileSync(file, "utf8"));
  } catch (err) {
    console.error((err as Error).message);
    return 1;
  }
  if (json) {
    console.log(JSON.stringify({ file, ...result }, null, 2));
  } else {
    console.log(`humanize lint: ${result.total} finding(s) (S1 ${result.s1}, S2 ${result.s2}) — ${file}`);
    for (const f of result.findings) console.log(`  [S${f.severity}] ${f.id} ${f.name} x${f.count}`);
    if (result.total === 0) console.log("  no findings");
  }
  if (gate && result.total > 0) {
    console.error(`humanize: lint gate FAILED — ${result.total} finding(s); fix or drop --gate`);
    return LINT_GATE_EXIT;
  }
  return 0;
}

function cmdSelftest(projectDir: string): number {
  const missing = missingKeyFiles(projectDir);
  if (missing.length === 0) {
    console.log(`humanize selftest: ok (${KEY_FILES.length} key files present)`);
    return 0;
  }
  console.error("humanize selftest: FAIL — missing key files:");
  for (const m of missing) console.error(`  ${m}`);
  return 1;
}

async function main(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv;
  const projectDir = resolve(flag(rest, "--project") ?? process.cwd());
  const json = rest.includes("--json");
  switch (cmd) {
    case "paths":
      return cmdPaths(projectDir, json);
    case "serve":
      return cmdServe(projectDir, Number(flag(rest, "--port") ?? DEFAULT_PORT));
    case "analyze": {
      // First positional that is not a flag or a flag's value.
      const valueFlags = new Set(["--url", "--project"]);
      const file = rest.find((a, i) => !a.startsWith("--") && !valueFlags.has(rest[i - 1] ?? ""));
      const url = flag(rest, "--url") ?? process.env.HUMANIZE_URL ?? `http://localhost:${DEFAULT_PORT}`;
      return cmdAnalyze(projectDir, file, url, json);
    }
    case "lint": {
      const valueFlags = new Set(["--project"]);
      const file = rest.find((a, i) => !a.startsWith("--") && !valueFlags.has(rest[i - 1] ?? ""));
      return cmdLint(projectDir, file, json, rest.includes("--gate"));
    }
    case "selftest":
      return cmdSelftest(projectDir);
    default:
      console.error("usage: humanize-adapter.ts <paths|serve|analyze|lint|selftest> [options]");
      return 2;
  }
}

if (import.meta.main) {
  process.exit(await main(process.argv.slice(2)));
}
