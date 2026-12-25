/**
 * Converts one team of `templates/` into LibreChat agents and skills plus the script bundle.
 *
 *   bun services/co-workspace/scripts/convert-team.ts <variant> [--apply] [--remove] [--force-edited] [--adopt] [--group <name>]
 *
 * Without --apply it only prints the plan. An object in LibreChat is the team's only when the
 * state file records its id; --adopt takes over objects that match by name, for example after the
 * state file was lost. It uses the LibreChat management API with an OAuth
 * client-credentials token. --group prints the manual sharing steps: that API has no permission
 * route, so the converter shares nothing. Settings come from the environment: LIBRECHAT_URL,
 * LIBRECHAT_TOKEN_URL, LIBRECHAT_CLIENT_ID, LIBRECHAT_CLIENT_SECRET, LIBRECHAT_AGENT_PROVIDER,
 * LIBRECHAT_AGENT_MODEL, WORKSPACE_DATA_DIR; optional LIBRECHAT_TOKEN_SCOPE,
 * LIBRECHAT_TOKEN_AUDIENCE, LIBRECHAT_MCP_SERVER (default workspace-<variant>),
 * LIBRECHAT_MAX_CONTEXT_TOKENS (128000) and TEMPLATES_DIR. Both URLs are HTTPS or loopback.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { shareSteps } from "../src/converter/access";
import { clientCredentials, LibreChatClient, secureUrl } from "../src/converter/librechat";
import { applySync, loadRemote, planSync, unsendableFiles, verifyTeam, type AgentSettings, type SyncState } from "../src/converter/sync";
import { readTeam } from "../src/converter/template";

const USAGE = "usage: convert-team.ts <variant> [--apply] [--remove] [--force-edited] [--adopt] [--group <name>]";
const REQUIRED = [
  "LIBRECHAT_URL",
  "LIBRECHAT_TOKEN_URL",
  "LIBRECHAT_CLIENT_ID",
  "LIBRECHAT_CLIENT_SECRET",
  "LIBRECHAT_AGENT_PROVIDER",
  "LIBRECHAT_AGENT_MODEL",
  "WORKSPACE_DATA_DIR",
];

function parseArgs(argv: string[]) {
  const flags = { apply: false, remove: false, forceEdited: false, adopt: false, group: undefined as string | undefined };
  let variant = "";
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--apply") flags.apply = true;
    else if (a === "--remove") flags.remove = true;
    else if (a === "--force-edited") flags.forceEdited = true;
    else if (a === "--adopt") flags.adopt = true;
    else if (a === "--group" && /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,79}$/u.test(argv[i + 1] ?? "")) flags.group = argv[++i];
    else if (!variant && /^co-[a-z0-9-]{1,40}$/.test(a)) variant = a;
    else return null;
  }
  return variant ? { variant, ...flags } : null;
}

export async function main(
  argv: string[],
  env: Record<string, string | undefined> = process.env,
  log: (line: string) => void = console.log,
): Promise<number> {
  const args = parseArgs(argv);
  if (!args) return log(USAGE), 2;
  const missing = REQUIRED.filter((name) => !env[name]);
  if (missing.length) return log(`[FAIL] not set: ${missing.join(", ")}`), 2;
  for (const name of ["LIBRECHAT_URL", "LIBRECHAT_TOKEN_URL"]) {
    if (!secureUrl(env[name]!)) return log(`[FAIL] ${name} must be HTTPS, or HTTP to this machine, without credentials in the URL`), 2;
  }
  const dataDir = env.WORKSPACE_DATA_DIR!;
  if (!isAbsolute(dataDir)) return log("[FAIL] WORKSPACE_DATA_DIR must be an absolute path"), 2;
  const maxContextTokens = Number(env.LIBRECHAT_MAX_CONTEXT_TOKENS ?? 128_000);
  if (!Number.isInteger(maxContextTokens) || maxContextTokens <= 0) return log("[FAIL] LIBRECHAT_MAX_CONTEXT_TOKENS must be a positive integer"), 2;
  const settings: AgentSettings = {
    provider: env.LIBRECHAT_AGENT_PROVIDER!,
    model: env.LIBRECHAT_AGENT_MODEL!,
    mcpServer: env.LIBRECHAT_MCP_SERVER || `workspace-${args.variant}`,
    maxContextTokens,
  };

  try {
    const team = await readTeam(env.TEMPLATES_DIR || resolve(import.meta.dir, "../../../templates"), args.variant);
    for (const w of team.warnings) log(`[WARN] ${w}`);
    const unsendable = unsendableFiles(team);
    if (unsendable.length) {
      log(`[FAIL] the management API takes UTF-8 text files up to 1 MiB only; nothing was written: ${unsendable.join(", ")}`);
      return 1;
    }
    const stateFile = join(dataDir, "teams", args.variant, "sync-state.json");
    const state: SyncState = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, "utf8")) : { variant: args.variant, objects: {} };
    const save = (s: SyncState) => {
      mkdirSync(dirname(stateFile), { recursive: true });
      writeFileSync(`${stateFile}.tmp`, JSON.stringify(s, null, 2), { mode: 0o600 });
      renameSync(`${stateFile}.tmp`, stateFile);
    };

    const client = new LibreChatClient(
      env.LIBRECHAT_URL!,
      clientCredentials({
        tokenUrl: env.LIBRECHAT_TOKEN_URL!,
        clientId: env.LIBRECHAT_CLIENT_ID!,
        clientSecret: env.LIBRECHAT_CLIENT_SECRET!,
        scope: env.LIBRECHAT_TOKEN_SCOPE,
        audience: env.LIBRECHAT_TOKEN_AUDIENCE,
      }),
    );
    const plan = planSync(team, state, await loadRemote(client, team, state, dataDir), settings, args.adopt);
    const changes = plan.filter((c) => c.op !== "same");
    for (const c of changes) log(`${c.op.padEnd(7)} ${c.kind.padEnd(6)} ${c.name}`);
    log(`${changes.length} change(s), ${plan.length - changes.length} unchanged`);
    if (changes.some((c) => c.op === "edited") && !args.forceEdited) log("edited objects are kept; --force-edited overwrites them");
    if (changes.some((c) => c.op === "remove") && !args.remove) log("removed sources are kept; --remove deletes their objects");
    const unadopted = plan.filter((c) => c.op === "unadopted");
    if (unadopted.length) {
      log("objects of these names exist that the state file does not record; --adopt takes them over, after you have checked them");
    }
    if (args.apply && unadopted.length) {
      log(`[FAIL] nothing was written: ${unadopted.map((c) => c.name).join(", ")}`);
      return 1;
    }
    if (!args.apply) {
      log("plan only; --apply writes it");
      if (args.group) shareSteps(team, state, args.group, env.LIBRECHAT_URL!).forEach(log);
      return 0;
    }
    const next = await applySync(plan, team, state, client, { ...args, settings, dataDir, save });
    save(next);
    const problems = await verifyTeam(team, next, client);
    if (problems.length) {
      log(`[FAIL] applied, but the check found: ${problems.join("; ")}`);
      return 1;
    }
    log(`[OK] ${args.variant} applied; checked: ${team.agents.length} agents and ${team.skills.length} skills exist, and the lead names every specialist`);
    if (args.group) shareSteps(team, next, args.group, env.LIBRECHAT_URL!).forEach(log);
    return 0;
  } catch (e) {
    log(`[FAIL] ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
