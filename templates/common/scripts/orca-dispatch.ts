#!/usr/bin/env bun
/**
 * orca-dispatch.ts — launch an Orca-hosted agent on the model its TIER calls for
 * (design docs/designs/2026-12-04-orca-tier-model-dispatch-design.md, PR-1).
 * @version 1.0.0
 *
 * The 3-Tier strategy (AGENTS.md §3.6) only works when the model that actually runs matches
 * the agent's tier. `agent-model-gate.ts` enforces that for Claude Code's Agent() tool; this
 * wrapper does it for agents started through Orca (`orca agent launch`, `orca orchestration
 * worker-start`, `orca worktree create --agent`), which are plain shell commands.
 *
 * Usage:
 *   bun scripts/orca-dispatch.ts <agent-name> --platform claude|codex|antigravity \
 *       [--mode launch|worker|worktree] [--worktree <selector>] [--repo <selector>] [--name <worktree-name>] \
 *       [--surface terminal|chat] [--effort <level>] [--allow-lower] [--dry-run] -- "<prompt>"
 *
 * Steps: read the agent's tier (agents/<name>.md), look up the model in docs/workspace-schema.json
 * (models.<platform>.<tier>), check it against the platform's own catalog at dispatch time
 * (`agy models`, `codex debug models`; Claude has no catalog command, so its registry id is used
 * unchecked and the evidence line says so), then run Orca with --agent/--model/--effort.
 * An unavailable tier model is replaced only by a HIGHER-tier model; otherwise the dispatch is
 * refused unless --allow-lower is passed. Every real dispatch appends one JSON line to
 * .pipeline-state/orca-dispatch.jsonl (Orca's agent list carries no model field, so this is the
 * only record of which model a worker was given).
 *
 * Environment: ORCA_BIN overrides the Orca CLI path (default: `orca` on PATH, then the macOS app bundle).
 * Exit codes: 0 launched (or dry-run resolved), 1 Orca failed, 2 refused / usage error.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  EFFORT_BY_TIER,
  ORCA_AGENT_ID,
  PLATFORMS,
  buildOrcaArgs,
  parseAgentTier,
  parseAgyModels,
  parseCodexCatalog,
  registryModels,
  resolveModel,
  type Catalog,
  type Mode,
  type Platform,
} from "./lib/orca-dispatch-lib.ts";

const ROOT = resolve(import.meta.dir, "..");
const MAC_ORCA = "/Applications/Orca.app/Contents/Resources/bin/orca";

function usage(msg?: string): never {
  if (msg) console.error(`[FAIL] ${msg}`);
  console.error(
    'usage: bun scripts/orca-dispatch.ts <agent-name> --platform claude|codex|antigravity [--mode launch|worker|worktree] [--worktree <sel>] [--repo <sel>] [--name <name>] [--surface terminal|chat] [--effort <level>] [--allow-lower] [--dry-run] -- "<prompt>"',
  );
  process.exit(2);
}

interface Parsed {
  agent: string;
  platform: Platform;
  mode: Mode;
  worktree?: string;
  repo?: string;
  name?: string;
  surface?: string;
  effort?: string;
  allowLower: boolean;
  dryRun: boolean;
  prompt: string;
}

function parseArgs(argv: string[]): Parsed {
  const sep = argv.indexOf("--");
  const head = sep === -1 ? argv : argv.slice(0, sep);
  const prompt = sep === -1 ? "" : argv.slice(sep + 1).join(" ");
  const flags: Record<string, string | boolean> = {};
  const positional: string[] = [];
  for (let i = 0; i < head.length; i++) {
    const a = head[i] as string;
    if (a === "--allow-lower" || a === "--dry-run") flags[a.slice(2)] = true;
    else if (a.startsWith("--")) {
      const v = head[i + 1];
      if (v === undefined || v.startsWith("--")) usage(`${a} requires a value`);
      flags[a.slice(2)] = v;
      i++;
    } else positional.push(a);
  }
  const agent = positional[0];
  if (!agent || positional.length !== 1) usage("exactly one <agent-name> is required");
  if (!/^[a-z0-9][a-z0-9-]*$/.test(agent as string)) usage(`invalid agent name "${agent}"`);
  const platform = flags.platform as string | undefined;
  if (!platform || !(PLATFORMS as string[]).includes(platform)) {
    usage(`--platform must be one of ${PLATFORMS.join(", ")} (got ${platform ?? "nothing"})`);
  }
  const mode = (flags.mode as string | undefined) ?? "launch";
  if (!["launch", "worker", "worktree"].includes(mode)) usage(`--mode must be launch, worker or worktree`);
  if (!prompt.trim()) usage('a prompt is required after "--"');
  return {
    agent: agent as string,
    platform: platform as Platform,
    mode: mode as Mode,
    worktree: flags.worktree as string | undefined,
    repo: flags.repo as string | undefined,
    name: flags.name as string | undefined,
    surface: flags.surface as string | undefined,
    effort: flags.effort as string | undefined,
    allowLower: flags["allow-lower"] === true,
    dryRun: flags["dry-run"] === true,
    prompt,
  };
}

/** Run a program with an argv array (no shell). Missing binaries come back as status 127. */
function run(program: string, args: string[], timeoutMs = 60_000): { status: number; stdout: string; stderr: string } {
  try {
    const r = Bun.spawnSync([program, ...args], { stdout: "pipe", stderr: "pipe", timeout: timeoutMs });
    return { status: r.exitCode ?? 1, stdout: r.stdout.toString(), stderr: r.stderr.toString() };
  } catch (e) {
    return { status: 127, stdout: "", stderr: String((e as Error).message) };
  }
}

/** The platform's own model catalog, read at dispatch time. null = no catalog command (Claude). */
function loadCatalog(platform: Platform): Catalog | null {
  if (platform === "claude") return null;
  if (platform === "antigravity") {
    const r = run("agy", ["models"]);
    if (r.status !== 0) {
      console.error(
        `[FAIL] cannot list Antigravity models (\`agy models\` exit ${r.status}): ${r.stderr.trim().split("\n")[0] ?? ""}`,
      );
      process.exit(2);
    }
    const catalog = parseAgyModels(r.stdout);
    if (catalog.size === 0) {
      console.error("[FAIL] `agy models` returned no models (not signed in?)");
      process.exit(2);
    }
    return catalog;
  }
  const r = run("codex", ["debug", "models"]);
  if (r.status !== 0) {
    console.error(
      `[FAIL] cannot list Codex models (\`codex debug models\` exit ${r.status}): ${r.stderr.trim().split("\n")[0] ?? ""}`,
    );
    process.exit(2);
  }
  try {
    const catalog = parseCodexCatalog(JSON.parse(r.stdout));
    if (catalog.size === 0) throw new Error("empty catalog");
    return catalog;
  } catch (e) {
    console.error(`[FAIL] \`codex debug models\` output is not a model catalog: ${(e as Error).message}`);
    process.exit(2);
  }
}

function orcaBinary(): string {
  if (process.env.ORCA_BIN) return process.env.ORCA_BIN;
  const which = run("orca", ["--help"], 15_000);
  return which.status === 127 && existsSync(MAC_ORCA) ? MAC_ORCA : "orca";
}

const parsed = parseArgs(process.argv.slice(2));

// 1. tier
const agentFile = join(ROOT, "agents", `${parsed.agent}.md`);
if (!existsSync(agentFile)) usage(`agent file not found: agents/${parsed.agent}.md`);
const tier = parseAgentTier(readFileSync(agentFile, "utf8"));
if (!tier) {
  console.error(
    `[FAIL] agents/${parsed.agent}.md has no usable tier (scalar tier: high|medium|low, or a uniform legacy block) — refusing instead of falling back to a default model`,
  );
  process.exit(2);
}

// 2. registry
const schemaPath = join(ROOT, "docs", "workspace-schema.json");
if (!existsSync(schemaPath)) usage("docs/workspace-schema.json not found");
const registry = registryModels(JSON.parse(readFileSync(schemaPath, "utf8")), parsed.platform);
if (!registry) {
  console.error(`[FAIL] docs/workspace-schema.json has no complete models.${parsed.platform} tier mapping — refusing`);
  process.exit(2);
}

// 3. dispatch-time availability
const resolution = resolveModel({
  tier,
  registry,
  catalog: loadCatalog(parsed.platform),
  allowLower: parsed.allowLower,
  effort: parsed.effort,
});
if (!resolution.ok || !resolution.model || !resolution.effort) {
  console.error(`[REFUSED] ${parsed.agent} (tier ${tier}, ${parsed.platform}): ${resolution.reason}`);
  process.exit(2);
}

const orcaArgs = buildOrcaArgs({
  mode: parsed.mode,
  agentId: ORCA_AGENT_ID[parsed.platform],
  model: resolution.model,
  effort: resolution.effort,
  prompt: parsed.prompt,
  surface: parsed.surface,
  worktree: parsed.worktree,
  repo: parsed.repo,
  name: parsed.name,
});

console.log(
  `[orca-dispatch] ${parsed.agent}: tier ${tier} -> ${parsed.platform} model ${resolution.model} effort ${resolution.effort} (${resolution.source}${resolution.reason ? `: ${resolution.reason}` : ""})`,
);
if (resolution.source === "unchecked") {
  console.log(
    "[orca-dispatch] note: this platform has no model catalog command; the registry id was used without an availability check",
  );
}
if (parsed.dryRun) {
  console.log(`[orca-dispatch] dry run: orca ${orcaArgs.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(" ")}`);
  process.exit(0);
}

// 4. launch + evidence
const result = run(orcaBinary(), orcaArgs, 120_000);
let operationId: string | null = null;
try {
  operationId = (JSON.parse(result.stdout) as { result?: { operationId?: string } })?.result?.operationId ?? null;
} catch {
  // non-JSON output: keep operationId null
}
const evidenceDir = join(ROOT, ".pipeline-state");
mkdirSync(evidenceDir, { recursive: true });
appendFileSync(
  join(evidenceDir, "orca-dispatch.jsonl"),
  `${JSON.stringify({
    at: new Date().toISOString(),
    agent: parsed.agent,
    tier,
    platform: parsed.platform,
    mode: parsed.mode,
    requestedModel: resolution.requestedModel,
    model: resolution.model,
    effort: resolution.effort,
    source: resolution.source,
    reason: resolution.reason ?? null,
    orcaExit: result.status,
    operationId,
  })}\n`,
);
if (result.status !== 0) {
  console.error(`[FAIL] orca exited ${result.status}: ${(result.stderr || result.stdout).trim().split("\n")[0] ?? ""}`);
  process.exit(1);
}
console.log(result.stdout.trim());
