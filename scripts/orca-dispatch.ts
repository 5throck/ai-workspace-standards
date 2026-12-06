#!/usr/bin/env bun
/**
 * orca-dispatch.ts — launch an Orca-hosted agent on the model its TIER calls for
 * (designs: docs/designs/2026-12-04-orca-tier-model-dispatch-design.md and
 * docs/designs/2026-12-07-orca-multi-tool-tier-routing-design.md).
 * @version 2.1.1
 * v2.1.1 (2026-12-07, ADR-0114 renumber): citation-only update — the Orca ADR moved from 0113 to 0114 when a different ADR-0113 landed on main first; no behavior change.
 *
 * 2.1.0 (2026-12-07, QA findings on the same design): H2 — after a successful launch the
 * wrapper reads `result.outcome.kind` / `result.receipt.detail`; when a `effort_surface:
 * "chat"` route actually ran on another surface it records `effort: null`, the observed
 * `surface` and `surfaceFallback`, warns loudly and exits 2 (launched-but-unverified)
 * instead of certifying an effort Orca dropped. M1 — the surface is computed after route
 * resolution, so a cross-route fallback no longer inherits the pre-fallback route's chat
 * surface. L1 — `--surface` is validated against terminal|chat in parseArgs. L2 — worker
 * mode records `surface: null` (worker-start takes no --surface). L3 — a pre-routes schema
 * missing the platform's registry row names upgrade-project. L7 — an --allow-unpinned
 * route whose evidence is model_catalog_unavailable re-probes and prints Orca's exact
 * message before launching.
 *
 * 2.0.0 (2026-12-07, design docs/designs/2026-12-07-orca-multi-tool-tier-routing-design.md
 * §2/§3/§7/§9/§11/§12 — ADR-0114): the wrapper speaks the full platform vocabulary
 * and resolves a *route* before it resolves a model. One catalog command for every
 * route (`orca agent models --agent <id> --json`, replacing `agy models` /
 * `codex debug models` and the `unchecked` Claude path); `--route <id>` (alias
 * `--agent <id>`) selects a non-default route and disables cross-route fallback;
 * `--allow-unpinned` is the sanctioned path for harnesses Orca cannot pin (records
 * source `unpinned`, model null); a `effort_surface: "chat"` route (dsh) refuses a
 * terminal surface and worker mode instead of silently dropping --effort; a platform
 * with no route (gemini / gemini-cli) refuses with a pointer to --platform
 * antigravity. Usage text is generated from PLATFORMS + the schema's route ids; the
 * evidence line carries route/agentId/provider/catalogSource/pinnable/
 * effortRequested/effortPolicy/effortSubstituted (§12).
 *
 * 1.1.0 (2026-12-04, T-20261204-004 — design
 * docs/designs/2026-12-04-orca-codex-unattended-launch-design.md §3.2/§3.3): Codex
 * unattended-launch trust handling — post-launch blocked-launch detection (exit 3
 * BLOCKED_NEEDS_HUMAN), --launch-timeout-ms with timeout reclassification, evidence
 * fields blocked/evidenceKind/hooksHash, and the pre-flight hooks re-arm warning.
 *
 * The 3-Tier strategy (AGENTS.md §3.6) only works when the model that actually runs matches
 * the agent's tier. `agent-model-gate.ts` enforces that for Claude Code's Agent() tool; this
 * wrapper does it for agents started through Orca (`orca agent launch`, `orca orchestration
 * worker-start`, `orca worktree create --agent`), which are plain shell commands.
 *
 * Usage: generated from the platform vocabulary and the workspace route table — see
 * `usage()` below (run without arguments, or with a bad flag, to print it).
 *
 * Steps: read the agent's tier (agents/<name>.md), resolve the platform's Orca route
 * (docs/workspace-schema.json `orca_routes`, design §3), translate the registry id
 * (models.<platform>.<tier>) into the route's native id, check it against that agent's
 * catalog (`orca agent models --agent <id> --json`), then run Orca with
 * --agent/--model/--effort. An unavailable tier model is replaced only by a HIGHER-tier
 * model (or by another pinnable route of the same platform that lists it); otherwise the
 * dispatch is refused unless --allow-lower is passed. An unpinnable harness is refused
 * unless --allow-unpinned is passed. Every real dispatch appends one JSON line to
 * .pipeline-state/orca-dispatch.jsonl (Orca's agent list carries no model field, so this
 * is the only record of which model a worker was given). When the dispatch yields an
 * operationId, the wrapper then polls `orca orchestration worker-show --dispatch <id>
 * --json` (3 probes spread over ~30 s): a launch parked on Codex's "Hooks need review"
 * trust dialog exits 3 (BLOCKED_NEEDS_HUMAN) with the one-time fix — a person approves
 * the dialog once in Orca's Codex tab; the approval persists keyed to the hook content
 * until Orca's managed hooks change, verify with `orca agent hooks status`. agentWait null
 * proceeds normally; an absent agentWait field (older host) keeps the old behavior — never
 * guessed. On a launch timeout the probe runs BEFORE the failure report so a parked launch
 * reclassifies to exit 3.
 *
 * Environment: ORCA_BIN overrides the Orca CLI path (default: `orca` on PATH, then the macOS app bundle).
 * CODEX_HOME overrides the Codex config dir read by the hooks re-arm detector (default ~/.codex;
 * only hashes of hooks.json entries and graft file names/sizes are used — never hook contents).
 * ORCA_DISPATCH_PROBE_SPREAD_MS overrides the post-launch probe spread in ms (test hook; default 30000).
 * Exit codes: 0 launched (or dry-run resolved), 1 Orca failed, 2 refused / usage error,
 * 3 launched but parked on the Codex "Hooks need review" trust dialog (BLOCKED_NEEDS_HUMAN).
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import {
  EFFORT_BY_TIER,
  EXIT_BLOCKED,
  PLATFORMS,
  PROBE_SPREAD_MS,
  TIERS,
  buildOrcaArgs,
  classifyWorkerShowOutput,
  computeHooksHash,
  effortPolicyOf,
  lastTrustedHooksHash,
  legacyRoutes,
  parseAgentTier,
  parseOrcaModels,
  probeSchedule,
  registryModels,
  resolveModelInRoute,
  resolveRoute,
  routesForPlatform,
  translateModelId,
  unpinnedResolution,
  type Catalog,
  type Mode,
  type OrcaCatalogResult,
  type OrcaRoute,
  type Platform,
  type ProbeOutcome,
  type RouteResolution,
  type Tier,
} from "./lib/orca-dispatch-lib.ts";

const ROOT = resolve(import.meta.dir, "..");
const MAC_ORCA = "/Applications/Orca.app/Contents/Resources/bin/orca";
const SCHEMA_PATH = join(ROOT, "docs", "workspace-schema.json");

// ── usage (generated from PLATFORMS + the route table — design §11) ──────────

/** Best-effort schema read for usage text (never fatal: usage must always print). */
function schemaForUsage(): unknown {
  try {
    return JSON.parse(readFileSync(SCHEMA_PATH, "utf8"));
  } catch {
    return null;
  }
}

/** `platform: route, route` for every platform, or the legacy three when the block is absent. */
export function routeSummary(schema: unknown): string {
  return PLATFORMS.map((p) => {
    const routed = routesForPlatform(schema, p);
    const routes = routed ?? legacyRoutes(p) ?? [];
    return `${p}: ${routes.length > 0 ? routes.map((r) => r.route).join(", ") : "none"}`;
  }).join("; ");
}

function usage(msg?: string): never {
  if (msg) console.error(`[FAIL] ${msg}`);
  const routeIds = routeSummary(schemaForUsage());
  console.error(
    `usage: bun scripts/orca-dispatch.ts <agent-name> --platform ${PLATFORMS.join("|")} ` +
      "[--route <route-id> | --agent <route-id>] [--mode launch|worker|worktree] [--worktree <sel>] " +
      "[--repo <sel>] [--name <name>] [--surface terminal|chat] [--effort <level>] " +
      '[--allow-lower] [--allow-unpinned] [--launch-timeout-ms <ms>] [--dry-run] -- "<prompt>"',
  );
  console.error(`routes: ${routeIds}`);
  console.error("`--route` is only needed when the platform has several routes (default: the first pinnable one).");
  process.exit(2);
}

interface Parsed {
  agent: string;
  platform: Platform;
  route?: string;
  mode: Mode;
  worktree?: string;
  repo?: string;
  name?: string;
  surface?: string;
  effort?: string;
  allowLower: boolean;
  allowUnpinned: boolean;
  launchTimeoutMs: number;
  dryRun: boolean;
  prompt: string;
}

const BOOLEAN_FLAGS = new Set(["allow-lower", "allow-unpinned", "dry-run"]);

function parseArgs(argv: string[]): Parsed {
  const sep = argv.indexOf("--");
  const head = sep === -1 ? argv : argv.slice(0, sep);
  const prompt = sep === -1 ? "" : argv.slice(sep + 1).join(" ");
  const flags: Record<string, string | boolean> = {};
  const positional: string[] = [];
  for (let i = 0; i < head.length; i++) {
    const a = head[i] as string;
    if (a.startsWith("--") && BOOLEAN_FLAGS.has(a.slice(2))) flags[a.slice(2)] = true;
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
  if (!platform || !(PLATFORMS as readonly string[]).includes(platform)) {
    usage(`--platform must be one of ${PLATFORMS.join(", ")} (got ${platform ?? "nothing"})`);
  }
  // `--agent` is the owner's wording for `--route` (design §11). The workspace agent
  // name stays positional, so the two can never collide.
  const route = flags.route as string | undefined;
  const routeAlias = flags.agent as string | undefined;
  if (route !== undefined && routeAlias !== undefined && route !== routeAlias) {
    usage(`--route ${route} and --agent ${routeAlias} name different routes`);
  }
  const mode = (flags.mode as string | undefined) ?? "launch";
  if (!["launch", "worker", "worktree"].includes(mode)) usage(`--mode must be launch, worker or worktree`);
  const surface = flags.surface as string | undefined;
  // L1: validate the vocabulary here, not just in the dsh guard — `--surface Chat`
  // used to slip past the exact-match `=== "chat"` check and reach Orca.
  if (surface !== undefined && surface !== "terminal" && surface !== "chat") {
    usage(`--surface must be terminal or chat (got ${surface})`);
  }
  let launchTimeoutMs = 120_000;
  const launchTimeoutRaw = flags["launch-timeout-ms"] as string | undefined;
  if (launchTimeoutRaw !== undefined) {
    const n = Number(launchTimeoutRaw);
    if (!Number.isInteger(n) || n <= 0) usage("--launch-timeout-ms requires a positive integer (milliseconds)");
    launchTimeoutMs = n;
  }
  if (!prompt.trim()) usage('a prompt is required after "--"');
  return {
    agent: agent as string,
    platform: platform as Platform,
    route: route ?? routeAlias,
    mode: mode as Mode,
    worktree: flags.worktree as string | undefined,
    repo: flags.repo as string | undefined,
    name: flags.name as string | undefined,
    surface,
    effort: flags.effort as string | undefined,
    allowLower: flags["allow-lower"] === true,
    allowUnpinned: flags["allow-unpinned"] === true,
    launchTimeoutMs,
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

/**
 * The route's own model catalog, read at dispatch time: `orca agent models --agent <id>
 * --json` for every route (design §2 D1). Typed failures are returned, never swallowed
 * into a default model.
 */
function loadCatalog(agentId: string): OrcaCatalogResult {
  const r = run(orcaBinary(), ["agent", "models", "--agent", agentId, "--json"], 60_000);
  let parsed: unknown;
  try {
    parsed = JSON.parse(r.stdout);
  } catch {
    const detail = (r.stderr || r.stdout).trim().split("\n")[0] || `exit ${r.status}`;
    return {
      ok: false,
      error: { kind: "malformed", code: null, message: `orca agent models returned no JSON (${detail})` },
    };
  }
  return parseOrcaModels(parsed);
}

function orcaBinary(): string {
  if (process.env.ORCA_BIN) return process.env.ORCA_BIN;
  const which = run("orca", ["--help"], 15_000);
  return which.status === 127 && existsSync(MAC_ORCA) ? MAC_ORCA : "orca";
}

/** Codex config dir for the hooks re-arm detector (design §3.3). Only hashes leave this path. */
function codexHome(): string {
  return process.env.CODEX_HOME ?? join(homedir(), ".codex");
}

/** §3.3 inputs: ~/.codex/hooks.json text + the ~/.codex/hooks/graft/ listing (names and sizes only). Unreadable paths degrade to "missing". */
function collectHooksInputs(): { hooksJsonText: string | null; graft: Array<{ name: string; size: number }> | null } {
  const home = codexHome();
  let hooksJsonText: string | null = null;
  try {
    hooksJsonText = readFileSync(join(home, "hooks.json"), "utf8");
  } catch {
    hooksJsonText = null;
  }
  let graft: Array<{ name: string; size: number }> | null = null;
  try {
    const graftDir = join(home, "hooks", "graft");
    graft = readdirSync(graftDir, { withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => ({ name: e.name, size: statSync(join(graftDir, e.name)).size }));
  } catch {
    graft = null;
  }
  return { hooksJsonText, graft };
}

/**
 * §3.2: poll `orca orchestration worker-show --dispatch <id> --json` over the probe schedule.
 * Stops early on a blocked verdict, on an unrecognized (waitSeen) shape, and — in the timeout
 * path (stopOnClear) — on the first decisive non-blocked verdict. Unknown/failed probes keep
 * polling; the last outcome stands.
 */
function probeForBlock(orca: string, dispatchId: string, opts: { stopOnClear: boolean }): ProbeOutcome {
  const spreadRaw = Number(process.env.ORCA_DISPATCH_PROBE_SPREAD_MS ?? PROBE_SPREAD_MS);
  const schedule = probeSchedule(Number.isFinite(spreadRaw) && spreadRaw >= 0 ? spreadRaw : PROBE_SPREAD_MS);
  const started = Date.now();
  let last: ProbeOutcome = {
    verdict: "unknown",
    kind: null,
    prompt: null,
    raw: null,
    waitSeen: false,
    absentField: true,
  };
  for (const offset of schedule) {
    const wait = offset - (Date.now() - started);
    if (wait > 0) Bun.sleepSync(wait);
    const r = run(orca, ["orchestration", "worker-show", "--dispatch", dispatchId, "--json"], 15_000);
    if (r.status !== 0) {
      last = { verdict: "unknown", kind: null, prompt: null, raw: null, waitSeen: false, absentField: false };
      continue;
    }
    const outcome = classifyWorkerShowOutput(r.stdout);
    last = outcome;
    if (outcome.verdict === "blocked") return outcome;
    if (outcome.waitSeen) return outcome; // unrecognized shape: warn once, keep the launch verdict
    if (opts.stopOnClear && outcome.verdict === "clear") return outcome;
  }
  return last;
}

/** §3.2: the actionable BLOCKED_NEEDS_HUMAN report — dispatch id, parked prompt, one-time fix. */
function blockedMessage(agent: string, dispatchId: string | null, probe: ProbeOutcome): string {
  return [
    `[BLOCKED_NEEDS_HUMAN] ${agent} is parked on the Codex "Hooks need review" trust dialog (dispatch ${dispatchId ?? "unknown"}).`,
    `Parked prompt: ${probe.prompt ?? "(not reported by worker-show)"}`,
    'One-time fix (a person must do this once): open the Codex tab in Orca and approve the "Hooks need review" dialog.',
    "The approval persists keyed to the hook content until Orca's managed hooks change (design §3.1); verify with: orca agent hooks status",
  ].join("\n");
}

// ── dispatch ────────────────────────────────────────────────────────────────

/** The Orca error code carried by a `pinnable:false` route's evidence string (design §3.1). */
function unpinnableCode(route: OrcaRoute): string {
  return route.evidence && /model_catalog_unavailable/.test(route.evidence)
    ? "model_catalog_unavailable"
    : "capability_unsupported";
}

/** The literal harness message quoted out of an evidence string, when it carries one. */
function unpinnableQuote(route: OrcaRoute): string | null {
  const m = route.evidence?.match(/:\s*((?:Agent|The)\s[^.]*\.)/);
  return m?.[1] ?? null;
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

// 2. registry + route table
if (!existsSync(SCHEMA_PATH)) usage("docs/workspace-schema.json not found");
const schema = JSON.parse(readFileSync(SCHEMA_PATH, "utf8")) as unknown;
const registry = registryModels(schema, parsed.platform);
if (!registry) {
  // L3: on a workspace that predates the route era, a missing registry row is the
  // same upgrade situation as a missing orca_routes block — say so instead of
  // leaving the operator with a dead end.
  const predatesRoutes = routesForPlatform(schema, parsed.platform) === null;
  console.error(
    `[FAIL] docs/workspace-schema.json has no complete models.${parsed.platform} tier mapping — refusing` +
      (predatesRoutes
        ? "; this schema predates both this platform's registry row and the orca_routes block — run `bun scripts/upgrade-project.ts` to receive them"
        : ""),
  );
  process.exit(2);
}

const declared = routesForPlatform(schema, parsed.platform);
if (declared === null) {
  // §17.2: a workspace that has not taken the route table keeps the 2026-12-04
  // behaviour for claude/codex/antigravity and refuses the rest by name.
  const legacy = legacyRoutes(parsed.platform);
  if (!legacy) {
    console.error(
      `[REFUSED] ${parsed.agent} (tier ${tier}, ${parsed.platform}): this workspace's docs/workspace-schema.json has no orca_routes block; run \`bun scripts/upgrade-project.ts\` to receive it.`,
    );
    process.exit(2);
  }
}
const routes: OrcaRoute[] = declared ?? legacyRoutes(parsed.platform) ?? [];

const geminiPointer =
  parsed.platform === "gemini" || parsed.platform === "gemini-cli"
    ? ' Gemini models run through --platform antigravity (Orca has no "gemini" TUI agent: invalid_argument: Unknown TUI agent "gemini").'
    : "";

if (routes.length === 0) {
  console.error(
    `[REFUSED] ${parsed.agent} (tier ${tier}, ${parsed.platform}): no Orca route is defined for this platform (orca_routes.platforms.${parsed.platform} is empty).${geminiPointer}`,
  );
  process.exit(2);
}

const selection = resolveRoute(routes, parsed.route);
if (!selection.ok && selection.kind === "unknown-route") {
  usage(
    `--route "${parsed.route}" is not a route of --platform ${parsed.platform} (routes: ${selection.available.join(", ") || "none"})`,
  );
}
if (!selection.ok && selection.kind === "no-route") {
  console.error(
    `[REFUSED] ${parsed.agent} (tier ${tier}, ${parsed.platform}): no Orca route is defined for this platform.${geminiPointer}`,
  );
  process.exit(2);
}

// An all-unpinnable platform still names its route so the refusal can be acted on.
let route: OrcaRoute;
let explicit = false;
if (selection.ok) {
  route = selection.route;
  explicit = selection.explicit;
} else if (!selection.ok && selection.kind === "unpinnable") {
  route = selection.routes[0] as OrcaRoute;
} else {
  // Unreachable: every RouteSelection arm is handled above.
  throw new Error("route selection failed");
}

/** Refuse an unpinnable route (design §7 step 2) with the tier's intended model named. */
function refuseUnpinned(target: OrcaRoute): never {
  const reg = registry as Record<Tier, string>;
  const t = tier as Tier;
  const alternative = routes.find((r) => r.pinnable && r.route !== target.route);
  const altModel = alternative ? translateModelId(alternative, reg[t]) : null;
  const quote = unpinnableQuote(target);
  const code = unpinnableCode(target);
  console.error(
    `[REFUSED] ${parsed.agent} (tier ${tier}, ${parsed.platform} via route ${target.route}): ` +
      `Orca cannot pin a model on ${target.agent} (${code}${quote ? `: "${quote}"` : ""}). ` +
      `The tier would use ${reg[t]}. ` +
      (alternative && altModel ? `Use --route ${alternative.route} to pin ${altModel}, or ` : "Use ") +
      `--allow-unpinned to launch ${target.agent} on its own configured model (recorded as unpinned).`,
  );
  process.exit(2);
}

if (!route.pinnable && !parsed.allowUnpinned) refuseUnpinned(route);

// L7: an unpinnable route whose evidence is `model_catalog_unavailable` is also
// "unusable" (design §7) — Orca cannot even say which model the harness would take,
// so the operator must see the exact message before the launch proceeds.
if (!route.pinnable && parsed.allowUnpinned && unpinnableCode(route) === "model_catalog_unavailable") {
  const probe = loadCatalog(route.agent);
  const exact = probe.ok
    ? "the catalog now answers — Orca may accept --model on this route; update orca_routes and re-run without --allow-unpinned"
    : `${probe.error?.code ?? probe.error?.kind ?? "unknown"}: "${probe.error?.message ?? "(no message)"}"`;
  console.error(
    `[orca-dispatch] WARNING: route ${route.route} is declared unpinnable with model_catalog_unavailable (orca agent models --agent ${route.agent} --json) — Orca reports ${exact}`,
  );
}

// 3. dsh applies --effort in chat mode only (design §9)
const wantedEffort = parsed.effort ?? effortPolicyOf(route).fixed ?? EFFORT_BY_TIER[tier];
if (route.effort_surface === "chat") {
  const terminalRoute = routes.find((r) => r.route !== route.route && r.effort_surface !== "chat" && r.pinnable);
  if (parsed.mode === "worker") {
    console.error(
      `[REFUSED] ${parsed.agent} (tier ${tier}, ${parsed.platform} via route ${route.route}): Orca applies --effort on ${route.agent} in Chat mode only, and \`orca orchestration worker-start\` has no --surface flag — the launch would silently drop effort ${wantedEffort} while the evidence line claimed it.` +
        (terminalRoute
          ? ` Use --route ${terminalRoute.route} or --mode launch --surface chat.`
          : ` Use --mode launch --surface chat.`),
    );
    process.exit(2);
  }
  if (parsed.surface === "terminal") {
    console.error(
      `[REFUSED] ${parsed.agent} (tier ${tier}, ${parsed.platform} via route ${route.route}): Orca applies --effort on ${route.agent} in Chat mode only, and a terminal-surface launch would silently drop effort ${wantedEffort} while the evidence line claimed it. Re-run with --surface chat` +
        (terminalRoute ? `, or use --route ${terminalRoute.route} (terminal surface supported).` : `.`),
    );
    process.exit(2);
  }
}

// 4. endpoint: an unpinned launch, or a pinned resolution against the route's catalog
let resolution: RouteResolution;
let catalogSource = "none";
let catalogFetchedAt: number | null = null;
let routeFrom: string | null = null;

if (!route.pinnable) {
  resolution = unpinnedResolution({ tier, registry, route, effort: parsed.effort });
} else {
  const probe = loadCatalog(route.agent);
  if (!probe.ok || !probe.catalog) {
    const err = probe.error ?? { kind: "malformed", code: null, message: "unknown catalog error" };
    const where = `orca agent models --agent ${route.agent} --json`;
    const detail = `${err.code ?? err.kind}${err.message ? `: "${err.message}"` : ""}`;
    if (err.kind === "unknown-agent") {
      console.error(
        `[REFUSED] ${parsed.agent} (tier ${tier}, ${parsed.platform} via route ${route.route}): Orca does not know the agent "${route.agent}" (${detail}). Run \`orca agent installed\` and fix orca_routes.platforms.${parsed.platform} in docs/workspace-schema.json.`,
      );
    } else if (err.kind === "unpinnable") {
      console.error(
        `[REFUSED] ${parsed.agent} (tier ${tier}, ${parsed.platform} via route ${route.route}): Orca reports ${route.agent} as unpinnable (${detail}), but orca_routes marks route ${route.route} pinnable:true. Set pinnable:false with that evidence (and re-run with --allow-unpinned), or use another route.`,
      );
    } else if (err.kind === "catalog-unavailable") {
      console.error(
        `[REFUSED] ${parsed.agent} (tier ${tier}, ${parsed.platform} via route ${route.route}): the model catalog for ${route.agent} is unavailable (${detail}) — refusing instead of launching an unknown model (\`${where}\`).`,
      );
    } else {
      console.error(
        `[REFUSED] ${parsed.agent} (tier ${tier}, ${parsed.platform} via route ${route.route}): could not read the model catalog for ${route.agent} (\`${where}\`): ${err.message}. Refusing instead of launching an unchecked model.`,
      );
    }
    process.exit(2);
  }
  catalogSource = "orca-agent-models";
  catalogFetchedAt = probe.catalog.fetchedAt;
  resolution = resolveModelInRoute({
    tier,
    registry,
    route,
    catalog: probe.catalog.models,
    allowLower: parsed.allowLower,
    effort: parsed.effort,
    defaultEffort: probe.catalog.defaultEffort,
  });

  // §3.2 step 3: cross-route fallback, only when the operator named no route, and only
  // when the other route's catalog actually lists a model the tier floor accepts.
  if (!resolution.ok && !explicit) {
    const candidates = routes.filter((r) => r.pinnable && r.route !== route.route);
    for (const candidate of candidates) {
      const fallbackProbe = loadCatalog(candidate.agent);
      if (!fallbackProbe.ok || !fallbackProbe.catalog) continue;
      const catalog = fallbackProbe.catalog.models;
      const acceptable = [registry[tier], ...TIERS.slice(0, TIERS.indexOf(tier)).map((t) => registry[t])];
      if (!acceptable.some((id) => catalog.has(translateModelId(candidate, id)))) continue;
      const retry = resolveModelInRoute({
        tier,
        registry,
        route: candidate,
        catalog,
        allowLower: parsed.allowLower,
        effort: parsed.effort,
        defaultEffort: fallbackProbe.catalog.defaultEffort,
      });
      if (!retry.ok) continue;
      routeFrom = route.route;
      route = candidate;
      resolution = {
        ...retry,
        source: "route-fallback",
        reason: `route ${routeFrom} does not list ${translateModelId(retry.route, registry[tier])}; route ${retry.route.route} does (${retry.reason ?? "tier model present"})`,
      };
      catalogFetchedAt = fallbackProbe.catalog.fetchedAt;
      break;
    }
  }

  if (!resolution.ok) {
    const available = (resolution.available ?? [])
      .map(
        (a) =>
          `${a.model}${a.efforts && a.efforts.length > 0 ? ` (efforts: ${a.efforts.join(", ")}${resolution.defaultEffort ? `; default ${resolution.defaultEffort}` : ""})` : ""}`,
      )
      .join(", ");
    const first = resolution.available?.[0]?.model ?? "(none)";
    console.error(
      `[REFUSED] ${parsed.agent} (tier ${tier}, ${parsed.platform} via route ${route.route}): ${translateModelId(route, registry[tier])} is not in this account's catalog (orca agent models --agent ${route.agent} --json). Available: ${available || "(none)"}. A lower model is never substituted for a higher tier, and no effort level substitutes for a missing model. Re-run with --allow-lower to run ${first} at effort ${wantedEffort} (recorded as degraded in .pipeline-state/orca-dispatch.jsonl).`,
    );
    process.exit(2);
  }
}

/**
 * M1: the surface is a property of the route that will actually launch, so it is
 * computed AFTER the fallback loop reassigns `route` — not from the pre-fallback
 * route (a deepseek fallback to `opencode-deepseek` used to still send
 * `--surface chat`). `worker-start` takes no `--surface` at all (L2).
 */
const surface =
  parsed.mode === "worker" ? null : (parsed.surface ?? (route.effort_surface === "chat" ? "chat" : "terminal"));

const orcaArgs = buildOrcaArgs({
  mode: parsed.mode,
  agentId: route.agent,
  model: resolution.model,
  effort: resolution.effort,
  prompt: parsed.prompt,
  surface: surface ?? undefined,
  worktree: parsed.worktree,
  repo: parsed.repo,
  name: parsed.name,
});
console.log(
  `[orca-dispatch] ${parsed.agent}: tier ${tier} -> ${parsed.platform} route ${route.route} (agent ${route.agent}) ` +
    `model ${resolution.model ?? "(unpinned)"} effort ${resolution.effort ?? "(none)"} (${resolution.source}${resolution.reason ? `: ${resolution.reason}` : ""})`,
);
if (!route.pinnable) {
  console.error(
    `[orca-dispatch] WARNING: route ${route.route} is unpinnable — the tier is advisory for this launch and .pipeline-state/orca-dispatch.jsonl cannot prove which model ran`,
  );
}
if (parsed.dryRun) {
  console.log(`[orca-dispatch] dry run: orca ${orcaArgs.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(" ")}`);
  process.exit(0);
}

// 5. pre-flight: Codex hooks re-arm detector (design §3.3 — hashes only, never contents)
const { hooksJsonText, graft } = collectHooksInputs();
const hooksHash = computeHooksHash(hooksJsonText, graft);
const evidencePath = join(ROOT, ".pipeline-state", "orca-dispatch.jsonl");
let trustedHash: string | null = null;
try {
  trustedHash = lastTrustedHooksHash(readFileSync(evidencePath, "utf8").split("\n"));
} catch {
  // no evidence file yet: no baseline, no warning
}
if (trustedHash !== null && trustedHash !== hooksHash) {
  console.log(
    "[orca-dispatch] warning: Codex hooks changed since the last trusted launch — the first launch may park on the hooks review dialog.",
  );
}

// 6. launch + blocked-launch detection + evidence (design §3.2)
const result = run(orcaBinary(), orcaArgs, parsed.launchTimeoutMs);
let operationId: string | null = null;
/** H2: the surface Orca actually used, when the response says (design §9; `--surface chat`
 * may fall back to terminal when Orca cannot verify chat support). */
let observedSurface: string | null = null;
let surfaceFallbackDetail: string | null = null;
try {
  const body = JSON.parse(result.stdout) as {
    result?: { operationId?: string; outcome?: { kind?: unknown }; receipt?: { detail?: unknown } };
  };
  operationId = body?.result?.operationId ?? null;
  const kind = body?.result?.outcome?.kind;
  observedSurface = typeof kind === "string" && kind.trim() !== "" ? kind.trim() : null;
  const detail = body?.result?.receipt?.detail;
  surfaceFallbackDetail = typeof detail === "string" && detail.trim() !== "" ? detail.trim() : null;
} catch {
  // non-JSON output: keep operationId/observedSurface null
}
let probe: ProbeOutcome | null = null;
if (operationId) {
  // Post-success: poll the full schedule (the dialog can appear seconds after launch).
  // Launch timeout: probe BEFORE reporting FAIL so a parked launch reclassifies to exit 3.
  probe = probeForBlock(orcaBinary(), operationId, { stopOnClear: result.status !== 0 });
}
const blocked: boolean | "unknown" =
  probe === null || probe.verdict === "unknown" ? "unknown" : probe.verdict === "blocked";

// H2: a chat-only route that actually launched on another surface has dropped the
// effort Orca was given. Record `effort: null` + the observed surface, and never let
// the evidence line certify an effort that did not run.
const surfaceDroppedEffort =
  route.effort_surface === "chat" && parsed.mode !== "worker" && observedSurface !== null && observedSurface !== "chat";
const effectiveEffort = surfaceDroppedEffort ? null : (resolution.effort ?? null);

const evidenceDir = join(ROOT, ".pipeline-state");
mkdirSync(evidenceDir, { recursive: true });
appendFileSync(
  evidencePath,
  `${JSON.stringify({
    at: new Date().toISOString(),
    agent: parsed.agent,
    tier,
    platform: parsed.platform,
    route: route.route,
    agentId: route.agent,
    provider: route.provider ?? null,
    catalogSource,
    catalogFetchedAt,
    pinnable: route.pinnable,
    requestedModel: resolution.requestedModel,
    model: resolution.model ?? null,
    effortRequested: resolution.effortRequested,
    effort: effectiveEffort,
    effortPolicy: resolution.effortPolicy,
    effortSubstituted: surfaceDroppedEffort ? false : resolution.effortSubstituted,
    source: resolution.source,
    reason: resolution.reason ?? null,
    routeFrom,
    mode: parsed.mode,
    // L2: `worker-start` has no --surface flag, so there is no surface to certify.
    surface: parsed.mode === "worker" ? null : (observedSurface ?? surface),
    surfaceFallback: surfaceDroppedEffort
      ? (surfaceFallbackDetail ?? `Orca reported surface "${observedSurface}"`)
      : null,
    orcaExit: result.status,
    operationId,
    blocked,
    evidenceKind: probe?.kind ?? null,
    hooksHash,
  })}\n`,
);
if (probe?.verdict === "blocked") {
  console.error(blockedMessage(parsed.agent, operationId, probe));
  process.exit(EXIT_BLOCKED);
}
if (result.status !== 0) {
  const hint =
    probe === null
      ? ""
      : " (worker-show found no hooks-review park; treating this as a hung launch — see .pipeline-state/orca-dispatch.jsonl)";
  console.error(
    `[FAIL] orca exited ${result.status}: ${(result.stderr || result.stdout).trim().split("\n")[0] ?? ""}${hint}`,
  );
  process.exit(1);
}
if (surfaceDroppedEffort) {
  // H2: launched, but not on the surface that carries the effort — the model ran
  // without the tier's effort, so the dispatch is launched-but-unverified (exit 2).
  console.error(
    `[orca-dispatch] WARNING: ${route.agent} launched on the "${observedSurface}" surface, not chat — Orca dropped effort ${resolution.effortRequested} (${surfaceFallbackDetail ?? "no receipt detail"}). Evidence records effort: null, surface: ${observedSurface}, surfaceFallback: set. This dispatch is launched but unverified.`,
  );
  process.exit(2);
}
if (probe?.verdict === "unknown" && probe.waitSeen) {
  console.error(
    `[orca-dispatch] warning: worker-show reported an unrecognized agentWait shape — not classifying as blocked; evidence: ${probe.raw}`,
  );
}
console.log(result.stdout.trim());
