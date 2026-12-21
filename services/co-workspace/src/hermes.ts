/**
 * Headless Hermes session bridge (ADR-0092 D3): `hermes chat -q --format stream-json`.
 *
 * Wire protocol, verified against the installed CLI source (hermes_cli/stream_json.py) — one
 * JSON object per stdout line, each carrying "timestamp":
 *   {"type":"system","subtype":"init","model":...,"session_id":...}
 *   {"type":"text","text":"..."}
 *   {"type":"tool_use","name":...,"tool_call_id"?,"input"?}
 *   {"type":"tool_result","name":...,"output","duration_ms","is_error"}
 *   {"type":"result","session_id","exit_code","text","tokens":{...},"duration_ms","error"?}   (terminal)
 * The parser is defensive: non-JSON lines and unknown types surface as `raw` events instead of
 * aborting the stream.
 */

import { TurnTiming } from "./timing";
import type { RedactionSet } from "./redaction";
import { StreamingTextRedactor, redactText, redactUnknown } from "./redaction";

export interface HermesEvent {
  type: string;
  [key: string]: unknown;
}
export function parseHermesLine(line: string): HermesEvent | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  try {
    const obj: unknown = JSON.parse(trimmed);
    if (typeof obj === "object" && obj !== null && !Array.isArray(obj)) {
      return obj as HermesEvent;
    }
    return { type: "raw", line: trimmed };
  } catch {
    return { type: "raw", line: trimmed };
  }
}

export interface HermesSpawnOptions {
  hermesBin: string;
  /** Interpreter prefix for hermesBin — Windows CI passes ["bun"] so a plain .ts fake
   * binary can stand in for the real executable (shebang scripts are not directly
   * exec-able there). Production never sets it. */
  binPrefix?: string[];
  /** Static provider credential (design 2026-09-29-co-workspace-provider-key-config):
   * injected into the turn env under the resolved name (docker `-e` / process env) —
   * the name comes from resolveLlmProviderKey (OPENAI_API_KEY / ANTHROPIC_API_KEY /
   * GOOGLE_API_KEY). Hermes's provider config comes from the tenant config.yaml. */
  providerKeyEnv?: { name: string; value: string };
  projectDir: string;
  hermesHome: string;
  message: string;
  /** Named conversation thread for this tenant (`--continue NAME --create-if-missing`):
   * deterministic "send to this thread, making it if needed" semantics. A named thread is
   * used instead of `--resume latest` because the MRU lookup only covers the CLI source
   * family (run_agent.CLI_FAMILY_SOURCES) and skips non-default sources. */
  sessionName: string;
  /** Wall-clock budget (seconds). Stamped into config.yaml as agent.run_budget_seconds —
   * Hermes gateway-chat rejects the old --run-budget CLI flag (v1.0.4). */
  runBudgetSeconds: number;
  maxTurns: number;
  extraArgs?: string[];
  /** Comma-separated toolsets passed as `-t` on every spawn (Phase 2 toolset scoping). */
  toolsets?: string;
  /** QA-07: called with the live child process so the server can cancel a running turn. */
  onSpawn?: (proc: { kill: (code?: number) => void }) => void;
  env?: Record<string, string | undefined>;
  /** Phase 2 isolation (design docs/designs/2026-09-27-co-workspace-phase2-hardening-design.md, D3): when set, the
   * session runs inside an ephemeral sibling container — only the tenant project dir and
   * Hermes home are mounted, at the fixed in-container paths /work/project, /work/hermes-home.
   * `hostProjectDir`/`hostHermesHome` override the `-v` source paths for the case where the
   * gateway itself runs inside a container (mount sources resolve on the HOST, so they must be
   * host-visible paths; defaults = the gateway-local paths, correct for bare-metal hosts). */
  container?: {
    image: string;
    hostProjectDir?: string;
    hostHermesHome?: string;
    hostAuthDir?: string;
    /** 2026-10-03 sibling-turns design (D5): host path of the NON-hermes runtime home
     * (claude-home/codex-home) for claude/codex container turns. Bind mode only. */
    hostRuntimeHome?: string;
    /** T-20260930-038 volume mode: named data volume + storage/<P>/<N> base inside it. When
     * set, the two tenant -v binds are replaced by --mount type=volume,...,volume-subpath=...
     * flags (no host path is named, closing the F3 bind-source TOCTOU). */
    dataVolume?: string;
    subpathBase?: string;
    memory?: string;
    cpus?: string;
    pidsLimit?: number;
    /** Docker CLI binary (CO_WORKSPACE_DOCKER_BIN); default "docker". */
    dockerBin?: string;
    /** Container name — enables kill-by-name on cancel/delete/disconnect. */
    name?: string;
    tenantId?: string;
    /** Gateway instance id label for the boot reaper. */
    instance?: string;
    /** ADR-0092 Addendum 17 attach mode: extra `-v` binds appended after the standard
     * project/home pair — currently exactly the hub ticket-queue bind from attachMountPlan
     * (source:target:rw). The broker policy validates the attach shape against
     * CO_WORKSPACE_WORKSPACE_DIR_HOST; unset there, the bind is rejected (fail closed). */
    extraBinds?: string[];
    /** Chat attachments (design 2026-12-20-co-workspace-attachments-design): bind-mode host
     * path of the per-turn staging dir, mounted read-only at /work/attachments. */
    attachmentsHostDir?: string;
    /** Volume-mode attachments: named volume + per-turn subpath (turn-*), mounted read-only
     * at /work/attachments via --mount type=volume,...,volume-subpath=...,readonly. */
    attachmentsVolume?: string;
    attachmentsSubpath?: string;
  };
  /** Shared Nous credential store (HERMES_SHARED_AUTH_DIR) — one token store across the
   * operator + all tenants, refreshed in place (ADR-0092 Addendum 4). */
  sharedAuthDir?: string;
  /** T-20260930-011: caller-owned stage timer so hermes stages join the chat.ts t0
   * timeline under one turn key; direct callers get a local timer instead. */
  timing?: TurnTiming;
  /** Per-turn secret literal set (design 2026-12-19 §3 item 10): parsed event strings,
   * finalText and stderr are redacted before they leave the runtime adapter. */
  redaction?: RedactionSet;
  /** Store-injected variables (design 2026-12-19 §3 items 4-5): values ride the child/CLI
   * env only; docker argv carries just bare `-e NAME`. */
  storeEnv?: Record<string, string>;
}

const MOUNT_PROJECT = "/work/project";
const MOUNT_HERMES_HOME = "/work/hermes-home";
const MOUNT_SHARED_AUTH = "/work/shared-auth";

/** The inner Hermes command. `paths` lets the container adapter substitute mount points for
 * host paths (`--in`) while keeping a single command contract. */
export function hermesArgs(
  o: HermesSpawnOptions,
  paths: { projectDir?: string } = {},
): string[] {
  const args = [
    ...(o.binPrefix ?? []),
    o.hermesBin,
    "chat",
    "--format",
    "stream-json",
    "--in",
    paths.projectDir ?? o.projectDir,
    "--continue",
    o.sessionName,
    "--create-if-missing",
    "--accept-hooks",
    "--max-turns",
    String(o.maxTurns),
    // Hermes v1.0.4 gateway-chat rejects `--run-budget` (it is config-only there:
    // `agent.run_budget_seconds` in config.yaml, stamped by chat.ts/tenantConfigYaml).
    "--query-file",
    "-",
  ];
  if (o.toolsets) args.push("-t", o.toolsets);
  args.push(...(o.extraArgs ?? []));
  return args;
}

/** Full spawn argv for the configured isolation mode (D3): process mode runs the inner command
 * directly; docker mode wraps it in an ephemeral sibling container (`docker run --rm -i`) with
 * only the tenant project dir and Hermes home mounted — nothing else is reachable. */
/** Unique, docker-valid container name for one turn (<= 63 chars). */
export function turnContainerName(tenantId: string): string {
  return "co-workspace-turn-" + tenantId.replace(/[^a-zA-Z0-9_.-]/g, "-").slice(0, 36) + "-" + crypto.randomUUID().slice(0, 8);
}

function stopContainer(bin: string, name: string): void {
  try {
    const p = Bun.spawn([bin, "kill", name], { stdout: "ignore", stderr: "ignore" });
    p.exited.catch(() => {});
  } catch {
    /* best effort */
  }
}

export function hermesSpawnArgv(o: HermesSpawnOptions): string[] {
  const inner = hermesArgs(o, o.container ? { projectDir: MOUNT_PROJECT } : {});
  if (!o.container) return inner;
  return turnSpawnArgv({
    entrypointBin: o.hermesBin,
    innerArgs: inner,
    container: o.container,
    projectSource: o.container.hostProjectDir ?? o.projectDir,
    homeLeaf: "hermes-home",
    homeSource: o.container.hostHermesHome ?? o.hermesHome,
    envPairs: [`HERMES_HOME=${MOUNT_HERMES_HOME}`, "HERMES_ACCEPT_HOOKS=1"],
    providerKeyEnv: o.providerKeyEnv,
    storeEnv: o.storeEnv,
    sharedAuthDir: o.sharedAuthDir,
    hostAuthDir: o.container.hostAuthDir,
  });
}

/** 2026-10-03 sibling-turns design (D5): the docker-run argv builder shared by ALL runtimes —
 * one flag contract (labels, caps, user, resource caps), per-runtime home leaf/mount/env.
 * `hermesSpawnArgv` delegates with the hermes profile; the claude/codex adapters call this
 * directly. The broker policy (RUNTIME_TURN_PROFILES) validates exactly what this builds. */
export function turnSpawnArgv(o: {
  entrypointBin: string;
  /** Full inner argv INCLUDING the binary at [0] (it moves to --entrypoint). */
  innerArgs: string[];
  container: NonNullable<HermesSpawnOptions["container"]>;
  /** Host path of the tenant project dir (container mode already resolved the host form). */
  projectSource: string;
  homeLeaf: "hermes-home" | "claude-home" | "codex-home";
  /** Host path of the per-tenant runtime home. */
  homeSource: string;
  /** Fixed NAME=value pairs (non-secret; the broker validates the exact values). */
  envPairs: string[];
  /** Secret provider key: bare `-e NAME` — docker copies the value from the CLI env. */
  providerKeyEnv?: { name: string; value: string };
  /** Store-injected variables: bare `-e NAME` for every entry (value rides the CLI env). */
  storeEnv?: Record<string, string>;
  /** Hermes-only shared credential store (never set for claude/codex). */
  sharedAuthDir?: string;
  hostAuthDir?: string;
}): string[] {
  const c = o.container;
  const homeMount = `/work/${o.homeLeaf}`;
  if (c.dataVolume && o.sharedAuthDir) throw new Error("sharedAuthDir is not supported in volume mode (use provider-key credential mode)");
  if (c.dataVolume && !c.subpathBase) throw new Error("volume mode requires container.subpathBase");
  const base = (c.subpathBase ?? "").replace(/\/+$/, "");
  return [
    c.dockerBin ?? "docker",
    "run",
    "--rm",
    "--interactive",
    // --init: without a PID-1 reaper the container ignores SIGTERM from the docker CLI.
    "--init",
    ...(c.name ? ["--name", c.name] : []),
    "--label",
    "co-workspace.turn=1",
    ...(c.tenantId
      ? ["--label", `co-workspace.tenant=${c.tenantId.replace(/[^a-zA-Z0-9_.-]/g, "-")}`]
      : []),
    ...(c.instance ? ["--label", `co-workspace.instance=${c.instance}`] : []),
    // SEC-10: resource caps + privilege hardening (network stays open — the runtime needs
    // provider egress; egress policy is the iron-proxy path).
    ...(c.memory ? ["--memory", c.memory] : []),
    ...(c.cpus ? ["--cpus", c.cpus] : []),
    ...(c.pidsLimit ? ["--pids-limit", String(c.pidsLimit)] : []),
    // Crash output: core dumps off for every turn container (design 2026-12-19 §6).
    "--ulimit",
    "core=0",
    "--security-opt",
    "no-new-privileges",
    "--cap-drop",
    "ALL",
    // Run as the hermes image's unprivileged user: its entrypoint shim short-circuits for
    // non-root, so no SETUID caps are needed under the cap-drop above.
    "--user",
    "10000:10000",
    "--entrypoint",
    o.entrypointBin,
    "--workdir",
    MOUNT_PROJECT,
    ...(c.dataVolume
      ? [
          "--mount", `type=volume,src=${c.dataVolume},dst=${MOUNT_PROJECT},volume-subpath=${base}/project`,
          "--mount", `type=volume,src=${c.dataVolume},dst=${homeMount},volume-subpath=${base}/${o.homeLeaf}`,
        ]
      : [
          "-v",
          `${c.hostProjectDir ?? o.projectSource}:${MOUNT_PROJECT}`,
          "-v",
          `${o.homeSource}:${homeMount}`,
        ]),
    // Addendum 17 attach mode: the hub ticket-queue bind (scratch IS the project mount above).
    ...(c.extraBinds ?? []).flatMap((b) => ["-v", b]),
    // Chat attachments: one read-only per-turn mount visible to the runtime.
    ...(c.attachmentsVolume && c.attachmentsSubpath
      ? ["--mount", `type=volume,src=${c.attachmentsVolume},dst=/work/attachments,volume-subpath=${c.attachmentsSubpath},readonly`]
      : c.attachmentsHostDir
        ? ["-v", `${c.attachmentsHostDir}:/work/attachments:ro`]
        : []),
    ...o.envPairs.flatMap((e) => ["-e", e]),
    ...(o.providerKeyEnv ? ["-e", o.providerKeyEnv.name] : []),
    ...(o.storeEnv
      ? Object.keys(o.storeEnv)
          .sort()
          .flatMap((name) => ["-e", name])
      : []),
    ...(o.sharedAuthDir
      ? [
          "-v",
          `${o.hostAuthDir ?? o.sharedAuthDir}:${MOUNT_SHARED_AUTH}`,
          "-e",
          `HERMES_SHARED_AUTH_DIR=${MOUNT_SHARED_AUTH}`,
        ]
      : []),
    c.image,
    ...o.innerArgs.slice(1), // drop the bin — it moved to --entrypoint
  ];
}

/** Kill handle for a containerized turn: killing the `docker run` CLI does not stop the
 * container; kill it by name too. Shared by every runtime's onSpawn wiring. */
export function containerKillHandle(
  proc: { kill: (code?: number) => void },
  c: { dockerBin?: string; name?: string },
): { kill: (code?: number) => void } {
  return {
    kill: (code?: number) => {
      proc.kill(code);
      if (c.name) stopContainer(c.dockerBin ?? "docker", c.name);
    },
  };
}

/** P2-4 (QA fair): spawned runtimes get an ALLOWLIST env — never the full gateway env, which
 * carries operator secrets (CO_WORKSPACE_API_KEYS etc.). Providers inherit their own prefixed
 * vars so each CLI reaches its own credentials. */
const ENV_ALLOW_EXACT = new Set([
  "PATH", "HOME", "USER", "SHELL", "TERM", "LANG", "LC_ALL", "TZ", "TMPDIR",
  "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY",
  "GOOGLE_API_KEY", "GEMINI_API_KEY", // gemini provider keys (exact — the GOOGLE_ prefix is NOT allowed)
]);
const ENV_ALLOW_PREFIX = /^(HERMES_|ANTHROPIC_|OPENAI_|XDG_)/i;
/** Defense in depth: gateway-only secrets are denied even if a future prefix/exact change would
 * match them (GOOGLE_CLIENT_* is the gateway's SSO secret and must never reach spawned agents). */
const ENV_DENY = /^(GOOGLE_CLIENT_ID|GOOGLE_CLIENT_SECRET|GOOGLE_REDIRECT_URI|CO_WORKSPACE_)/i;
/**
 * Windows enumerates OS-managed variables with the casing the OS chose (`Path`, `Temp`,
 * `SystemRoot`), so a case-SENSITIVE equality against ENV_ALLOW_EXACT dropped PATH from every
 * spawned turn and from the tenant upgrade plan on windows-latest (its allowlist downgraded to
 * `["CI"]`; CI 2026-11-09). Match the upper-cased name and emit the canonical spelling the
 * allowlist declares, so the child env has one `PATH` on every host. Windows env lookup is
 * case-insensitive, so the canonical key reaches the same variable.
 */
const ENV_ALLOW_CANONICAL = new Map(Array.from(ENV_ALLOW_EXACT, (k) => [k.toUpperCase(), k]));

export function allowlistedEnv(base: Record<string, string | undefined> = process.env): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(base)) {
    if (v === undefined || ENV_DENY.test(k)) continue;
    const canonical = ENV_ALLOW_CANONICAL.get(k.toUpperCase());
    if (canonical !== undefined) out[canonical] = v;
    else if (ENV_ALLOW_PREFIX.test(k)) out[k] = v;
  }
  return out;
}

/** Per-tenant isolation: HERMES_HOME points at the tenant home so config, credentials, and the
 * session store (state.db) never cross tenants (ADR-0092 D5/D6) — EXCEPT the shared Nous
 * credential store, which every tenant points at so runtime refreshes stay valid everywhere
 * (ADR-0092 Addendum 4; per-tenant auth.json copies went stale and killed the shared refresh token). */
export function hermesEnv(o: HermesSpawnOptions, base: Record<string, string | undefined> = process.env): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = {
    ...allowlistedEnv(base),
    HERMES_HOME: o.hermesHome,
    HERMES_ACCEPT_HOOKS: "1",
  };
  if (o.sharedAuthDir) env.HERMES_SHARED_AUTH_DIR = o.sharedAuthDir;
  if (o.providerKeyEnv) env[o.providerKeyEnv.name] = o.providerKeyEnv.value;
  if (o.storeEnv) Object.assign(env, o.storeEnv);
  return env;
}

/** Env of the `docker run` CLI process (any runtime). The provider key is passed as a bare
 * `-e NAME` in the argv (never `NAME=value`, which leaks via ps / docker inspect of the CLI)
 * and docker copies it from THIS env — so it is injected explicitly, independent of the
 * prefix allowlist. */
export function dockerCliEnv(
  providerKeyEnv: { name: string; value: string } | undefined,
  base: Record<string, string | undefined> = process.env,
  storeEnv?: Record<string, string>,
): Record<string, string | undefined> {
  const env = allowlistedEnv(base);
  // The docker CLI locates its daemon/config through DOCKER_* (HOST, CONTEXT, CONFIG, ...).
  for (const [k, v] of Object.entries(base)) {
    if (v !== undefined && /^DOCKER_/.test(k)) env[k] = v;
  }
  if (providerKeyEnv) env[providerKeyEnv.name] = providerKeyEnv.value;
  if (storeEnv) Object.assign(env, storeEnv);
  return env;
}

export interface HermesTurnResult {
  exitCode: number | null;
  sessionId?: string;
  finalText: string;
  result?: HermesEvent;
  /** Token counts from the terminal result envelope (chat runs emit no separate usage report —
   * `--usage-file` is a top-level `-z`-mode feature that does not propagate to `chat`). */
  tokens?: Record<string, unknown>;
  stderrTail: string;
}

/** Run one conversation turn. `onEvent` receives every parsed JSONL event as it arrives
 * (streaming); the returned summary carries the terminal result and token counts. */
export async function runHermesTurn(
  o: HermesSpawnOptions,
  onEvent?: (evt: HermesEvent) => void,
): Promise<HermesTurnResult> {
  // T-20260930-011: stage timing (research §4). With an injected timer the stages join
  // the chat.ts timeline; direct callers time from the spawn instead.
  const timing = o.timing ?? new TurnTiming(o.container?.name ?? o.sessionName);
  const tSpawn0 = Date.now();
  const proc = Bun.spawn(hermesSpawnArgv(o), {
    cwd: o.container ? undefined : o.projectDir,
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
    env: o.container
      ? dockerCliEnv(o.providerKeyEnv, o.env ?? process.env, o.storeEnv)
      : hermesEnv(o, o.env ?? process.env),
  });
  timing.mark("t_spawn", { ms_since_t0: Date.now() - tSpawn0 });
  const c = o.container;
  // Killing the `docker run` CLI does not stop the container; kill it by name too.
  o.onSpawn?.(c ? containerKillHandle(proc, c) : proc); // QA-07: cancel support — the server can kill a running turn
  proc.stdin.write(o.message);
  proc.stdin.end();

  let sessionId: string | undefined;
  let result: HermesEvent | undefined;
  let finalText = "";
  let buffer = "";
  let sawFirstByte = false;
  let sawSystem = false;
  let sawFirstTool = false;
  let sawFirstText = false;
  let sawResult = false;
  const decoder = new TextDecoder();
  const reader = (proc.stdout as ReadableStream<Uint8Array>).getReader();
  const textRedactor = o.redaction ? new StreamingTextRedactor(o.redaction) : undefined;

  // When redaction is active the `raw` field (the original parsed JSON object) is omitted:
  // no src consumer reads it, and for split text deltas its nested strings would carry the
  // unredacted fragments.
  const withoutRaw = (evt: HermesEvent): HermesEvent => {
    if (!("raw" in evt)) return evt;
    const { raw: _raw, ...rest } = evt;
    return rest as HermesEvent;
  };

  const emitText = (text: string, rest?: Record<string, unknown>) => {
    if (text.length === 0) return;
    finalText += text;
    if (!sawFirstText) {
      sawFirstText = true;
      timing.mark("t_first_text");
    }
    onEvent?.({ ...(rest ?? {}), type: "text", text } as HermesEvent);
  };

  const flushText = () => {
    if (!textRedactor) return;
    const tail = textRedactor.flush();
    if (tail.length > 0) emitText(tail);
  };

  const handleLine = (line: string) => {
    const parsed = parseHermesLine(line);
    if (!parsed) return;
    if (parsed.type === "text" && typeof parsed.text === "string") {
      if (textRedactor) {
        const emitted = textRedactor.push(parsed.text);
        if (emitted.length === 0) return; // held: could be a prefix of a literal split across deltas
        const { raw: _raw, text: _text, ...rest } = parsed;
        const safeRest = redactUnknown(rest, o.redaction);
        emitText(emitted, safeRest as Record<string, unknown>);
      } else {
        emitText(parsed.text, parsed as Record<string, unknown>);
      }
      return;
    }
    const evt = o.redaction ? withoutRaw(redactUnknown(parsed, o.redaction)) : parsed;
    if (evt.type === "result") flushText();
    if (evt.type === "system" && typeof evt.session_id === "string") {
      sessionId = evt.session_id;
      if (!sawSystem) {
        sawSystem = true;
        timing.mark("t_system", { model: evt.model, session_id: evt.session_id });
      }
    } else if (evt.type === "text" && typeof evt.text === "string") {
      // A parser that returns a non-string text never reaches here; handled above.
    } else if (evt.type === "tool_use" && !sawFirstTool) {
      sawFirstTool = true;
      timing.mark("t_first_tool", { name: evt.name });
    } else if (evt.type === "result") {
      result = evt;
      if (typeof evt.session_id === "string") sessionId = evt.session_id;
      if (!sawResult) {
        sawResult = true;
        timing.mark("t_result", {
          exit_code: evt.exit_code,
          duration_ms: evt.duration_ms,
        });
      }
    }
    onEvent?.(evt);
  };

  const readLoop = (async () => {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!sawFirstByte) {
        sawFirstByte = true;
        timing.mark("t_first_byte");
      }
      buffer += decoder.decode(value, { stream: true });
      let idx: number;
      while ((idx = buffer.indexOf("\n")) >= 0) {
        handleLine(buffer.slice(0, idx));
        buffer = buffer.slice(idx + 1);
      }
    }
    if (buffer.trim()) handleLine(buffer);
  })();

  const [stderrRaw, exitCode] = await Promise.all([
    new Response(proc.stderr).text(),
    proc.exited,
    readLoop,
  ]);
  timing.mark("t_exit", { exitCode });
  // Deliver any held text tail when the stream ended without a terminal result (or with
  // one that carried no text remainder). flush() is idempotent once emptied.
  flushText();

  if (result && typeof result.text === "string" && result.text) finalText = result.text;
  // Redact the FULL stderr stream before cutting the tail (a literal can straddle the cut).
  const stderr = o.redaction ? redactText(stderrRaw, o.redaction) : stderrRaw;
  const tokens =
    result && typeof result.tokens === "object" && result.tokens !== null
      ? (result.tokens as Record<string, unknown>)
      : undefined;

  // Derived stage split (research §4): start = t_system - t_spawn; prefill + thinking =
  // t_first_text - t_system; generation = t_result - t_first_text. Surface any provider
  // cache fields so cached_tokens is readable straight from the log.
  const cacheFields: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(tokens ?? {})) {
    if (/cache/i.test(k) && (typeof v === "number" || typeof v === "string")) cacheFields[k] = v;
  }
  timing.mark("turn_summary", {
    exitCode,
    input: typeof tokens?.input === "number" ? tokens.input : undefined,
    output: typeof tokens?.output === "number" ? tokens.output : undefined,
    total: typeof tokens?.total === "number" ? tokens.total : undefined,
    ...cacheFields,
  });

  return {
    exitCode,
    sessionId,
    finalText,
    result,
    tokens,
    stderrTail: stderr.slice(-2000),
  };
}
