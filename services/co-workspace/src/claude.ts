/**
 * Wave C1: Claude Code runtime adapter (`claude -p --output-format stream-json --verbose`).
 * Wire captured live (2026-09-27, claude 2.1.274):
 *   {"type":"system","subtype":"init","session_id":"..."}
 *   {"type":"assistant","message":{"content":[{"type":"text","text":"..."}], "usage":{...}}}
 *   {"type":"user",...} / {"type":"result","subtype":"success","session_id","result","usage":{...}}
 * Continuity: `--resume <session_id>` (session id from the registry, like hermes threads).
 * Provider disclosure: Anthropic. Credentials: operator's `claude login` — never copied.
 */

import type { HermesEvent, HermesTurnResult, HermesSpawnOptions } from "./hermes";
import { allowlistedEnv, turnSpawnArgv, dockerCliEnv, containerKillHandle } from "./hermes";
import type { RedactionSet } from "./redaction";
import { StreamingTextRedactor, redactText, redactUnknown } from "./redaction";

export interface ClaudeSpawnOptions {
  claudeBin: string;
  /** Interpreter prefix for claudeBin — Windows CI passes ["bun"] so a plain .ts fake
   * binary can stand in for the real executable. Production never sets it. */
  binPrefix?: string[];
  projectDir: string;
  message: string;
  sessionId?: string;
  /** 2026-10-03 review H1: enforced EXTERNALLY (kill timer) — `claude -p` has no budget
   * flag, so an unbounded turn used to wedge the tenant forever (chatLocks never settles,
   * cancel/delete no-ops). Timed-out turns report exit code 124. */
  timeoutMs?: number;
  extraArgs?: string[];
  env?: Record<string, string | undefined>;
  /** QA-07 parity (2026-10-03 review H1): register the live process so cancel/delete work
   * for claude turns exactly as they do for hermes turns. */
  onSpawn?: (proc: { kill: (code?: number) => void }) => void;
  /** 2026-10-03 sibling-turns design (D5): docker-isolated turn — wraps the CLI in an
   * ephemeral sibling container via the shared turnSpawnArgv builder. */
  container?: HermesSpawnOptions["container"];
  /** Secret provider key (bare `-e NAME`; the value rides the docker CLI env). */
  providerKeyEnv?: { name: string; value: string };
  /** Literal NAME=value pairs (non-secret, e.g. ANTHROPIC_BASE_URL). */
  extraEnvPairs?: string[];
  /** Per-turn secret literal set (design 2026-12-19 §3 item 10). */
  redaction?: RedactionSet;
  /** Store-injected variables (design 2026-12-19 §3 items 4-5): env only, bare -e in argv. */
  storeEnv?: Record<string, string>;
}

/** Process-mode child env: always built through the ambient allowlist (gateway secrets
 * such as CO_WORKSPACE_* and GOOGLE_CLIENT_* never reach a turn child). `o.env` wins over
 * the injected base, matching chat.ts's cliEnv merge. */
export function claudeProcessEnv(
  o: ClaudeSpawnOptions,
  base: Record<string, string | undefined> = process.env,
): Record<string, string | undefined> {
  const env = allowlistedEnv(o.env ?? base);
  if (o.storeEnv) Object.assign(env, o.storeEnv);
  return env;
}

/** Container-mode argv for one claude turn (shared turnSpawnArgv contract). The provider
 * key value rides the docker CLI env as a bare `-e NAME` — never in argv. */
export function claudeContainerArgv(o: ClaudeSpawnOptions): string[] {
  const container = o.container;
  if (!container) throw new Error("claudeContainerArgv requires o.container");
  return turnSpawnArgv({
    entrypointBin: "claude",
    innerArgs: claudeArgs(o),
    container,
    projectSource: container.hostProjectDir ?? o.projectDir,
    homeLeaf: "claude-home",
    homeSource: container.hostRuntimeHome ?? "",
    envPairs: ["CLAUDE_CONFIG_DIR=/work/claude-home", ...(o.extraEnvPairs ?? [])],
    providerKeyEnv: o.providerKeyEnv,
    storeEnv: o.storeEnv,
  });
}

export function claudeArgs(o: ClaudeSpawnOptions): string[] {
  const args = [
    ...(o.binPrefix ?? []),
    o.claudeBin,
    "-p",
    o.message,
    "--output-format",
    "stream-json",
    "--verbose",
  ];
  if (o.sessionId) args.push("--resume", o.sessionId);
  args.push(...(o.extraArgs ?? []));
  return args;
}

export function parseClaudeLine(line: string): HermesEvent | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  let obj: unknown;
  try {
    obj = JSON.parse(trimmed);
  } catch {
    return { type: "raw", line: trimmed };
  }
  if (typeof obj !== "object" || obj === null || Array.isArray(obj)) {
    return { type: "raw", line: trimmed };
  }
  const rec = obj as Record<string, unknown>;
  if (rec.type === "system" && rec.subtype === "init" && typeof rec.session_id === "string") {
    return { type: "system", subtype: "init", session_id: rec.session_id, raw: rec };
  }
  if (rec.type === "assistant" && typeof rec.message === "object" && rec.message !== null) {
    const message = rec.message as { content?: Array<{ type: string; text?: string }>; usage?: Record<string, unknown> };
    for (const block of message.content ?? []) {
      if (block.type === "text" && block.text) {
        return { type: "text", text: block.text, raw: rec };
      }
    }
    return { type: "claude_assistant", raw: rec };
  }
  if (rec.type === "result") {
    const usage = (rec.usage ?? {}) as Record<string, unknown>;
    return {
      type: "result",
      session_id: typeof rec.session_id === "string" ? rec.session_id : undefined,
      exit_code: rec.subtype === "success" ? 0 : 1,
      text: typeof rec.result === "string" ? rec.result : "",
      tokens: {
        input: usage.input_tokens,
        output: usage.output_tokens,
        total: usage.total_tokens ?? ((usage.input_tokens as number) + (usage.output_tokens as number)),
      },
      raw: rec,
    };
  }
  return { type: "raw", line: trimmed };
}

export async function runClaudeTurn(
  o: ClaudeSpawnOptions,
  onEvent?: (evt: HermesEvent) => void,
): Promise<HermesTurnResult> {
  // 2026-10-03 sibling-turns design (D5): container mode wraps the same inner argv in the
  // shared docker-run builder (project + claude-home mounts, CLAUDE_CONFIG_DIR, provider
  // key via bare -e). HOME inside the container is unset — CLAUDE_CONFIG_DIR is the state dir.
  const argv = o.container ? claudeContainerArgv(o) : claudeArgs(o);
  const proc = Bun.spawn(argv, {
    cwd: o.container ? undefined : o.projectDir,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    env: o.container
      ? dockerCliEnv(o.providerKeyEnv, o.env ?? process.env, o.storeEnv)
      : claudeProcessEnv(o),
  });
  o.onSpawn?.(o.container ? containerKillHandle(proc, o.container) : proc);

  // External watchdog (2026-10-03 review H1): the CLI has no budget flag.
  let timedOut = false;
  const watchdog = o.timeoutMs
    ? setTimeout(() => {
        timedOut = true;
        try {
          proc.kill(9);
        } catch {
          /* already exited */
        }
      }, o.timeoutMs)
    : undefined;

  let sessionId: string | undefined;
  let result: HermesEvent | undefined;
  let finalText = "";
  let buffer = "";
  const decoder = new TextDecoder();
  const reader = (proc.stdout as ReadableStream<Uint8Array>).getReader();
  const textRedactor = o.redaction ? new StreamingTextRedactor(o.redaction) : undefined;

  const withoutRaw = (evt: HermesEvent): HermesEvent => {
    if (!("raw" in evt)) return evt;
    const { raw: _raw, ...rest } = evt;
    return rest as HermesEvent;
  };

  const emitText = (text: string, rest?: Record<string, unknown>) => {
    if (text.length === 0) return;
    finalText += text;
    onEvent?.({ ...(rest ?? {}), type: "text", text } as HermesEvent);
  };

  const flushText = () => {
    if (!textRedactor) return;
    const tail = textRedactor.flush();
    if (tail.length > 0) emitText(tail);
  };

  const handleLine = (line: string) => {
    const parsed = parseClaudeLine(line);
    if (!parsed) return;
    if (parsed.type === "text" && typeof parsed.text === "string") {
      if (textRedactor) {
        const emitted = textRedactor.push(parsed.text);
        if (emitted.length === 0) return;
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
    } else if (evt.type === "text" && typeof evt.text === "string") {
      // Handled above.
    } else if (evt.type === "result") {
      result = evt;
      if (typeof evt.session_id === "string") sessionId = evt.session_id;
    }
    onEvent?.(evt);
  };

  const readLoop = (async () => {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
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
  if (watchdog) clearTimeout(watchdog);
  flushText();

  if (result && typeof result.text === "string" && result.text) finalText = result.text;
  const stderr = o.redaction ? redactText(stderrRaw, o.redaction) : stderrRaw;
  const rawTokens = (result?.tokens ?? {}) as Record<string, unknown>;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

  return {
    exitCode: timedOut ? 124 : exitCode,
    sessionId,
    finalText,
    result,
    tokens: { input: n(rawTokens.input), output: n(rawTokens.output), total: n(rawTokens.total) },
    stderrTail: stderr.slice(-2000),
  };
}
