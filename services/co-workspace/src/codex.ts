/**
 * Wave C2: Codex CLI runtime adapter (`codex exec --json`).
 * Wire captured live (2026-09-27, codex CLI):
 *   {"type":"thread.started","thread_id":"..."}
 *   {"type":"item.completed","item":{"type":"agent_message","text":"..."}}
 *   {"type":"turn.completed","usage":{...}}
 * Continuity: `codex exec resume <thread_id> --json` (thread id from the registry).
 * Provider disclosure: OpenAI. Credentials: operator's `codex login` — never copied.
 */

import type { HermesEvent, HermesTurnResult, HermesSpawnOptions } from "./hermes";
import { allowlistedEnv, turnSpawnArgv, dockerCliEnv, containerKillHandle } from "./hermes";
import type { RedactionSet } from "./redaction";
import { StreamingTextRedactor, redactText, redactUnknown } from "./redaction";

export interface CodexSpawnOptions {
  codexBin: string;
  /** Interpreter prefix for codexBin — Windows CI passes ["bun"] (fake .ts binaries). */
  binPrefix?: string[];
  projectDir: string;
  message: string;
  threadId?: string;
  /** 2026-10-03 review H1: codex has no budget flag — enforced externally (kill timer),
   * exit code 124 on timeout, so a hung turn can no longer wedge the tenant forever. */
  timeoutMs?: number;
  extraArgs?: string[];
  env?: Record<string, string | undefined>;
  /** QA-07 parity (2026-10-03 review H1): register the live process for cancel/delete. */
  onSpawn?: (proc: { kill: (code?: number) => void }) => void;
  /** 2026-10-03 sibling-turns design (D5): docker-isolated turn — wraps the CLI in an
   * ephemeral sibling container via the shared turnSpawnArgv builder. */
  container?: HermesSpawnOptions["container"];
  /** Secret provider key (bare `-e NAME`; the value rides the docker CLI env). */
  providerKeyEnv?: { name: string; value: string };
  /** Per-turn secret literal set (design 2026-12-19 §3 item 10). */
  redaction?: RedactionSet;
  /** Store-injected variables (design 2026-12-19 §3 items 4-5): env only, bare -e in argv. */
  storeEnv?: Record<string, string>;
}

/** Process-mode child env: always built through the ambient allowlist (gateway secrets
 * such as CO_WORKSPACE_* and GOOGLE_CLIENT_* never reach a turn child). */
export function codexProcessEnv(
  o: CodexSpawnOptions,
  base: Record<string, string | undefined> = process.env,
): Record<string, string | undefined> {
  const env = allowlistedEnv(o.env ?? base);
  if (o.storeEnv) Object.assign(env, o.storeEnv);
  return env;
}

/** Container-mode argv for one codex turn (shared turnSpawnArgv contract). The provider
 * key value rides the docker CLI env as a bare `-e NAME` — never in argv. */
export function codexContainerArgv(o: CodexSpawnOptions): string[] {
  const container = o.container;
  if (!container) throw new Error("codexContainerArgv requires o.container");
  return turnSpawnArgv({
    entrypointBin: "codex",
    innerArgs: codexArgs(o),
    container,
    projectSource: container.hostProjectDir ?? o.projectDir,
    homeLeaf: "codex-home",
    homeSource: container.hostRuntimeHome ?? "",
    envPairs: ["CODEX_HOME=/work/codex-home"],
    providerKeyEnv: o.providerKeyEnv,
    storeEnv: o.storeEnv,
  });
}

export function codexArgs(o: CodexSpawnOptions): string[] {
  const args = [...(o.binPrefix ?? []), o.codexBin, "exec"];
  if (o.threadId) {
    args.push("resume", o.threadId);
  }
  args.push("--json", o.message);
  args.push(...(o.extraArgs ?? []));
  return args;
}

export function parseCodexLine(line: string): HermesEvent | null {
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
  if (rec.type === "thread.started" && typeof rec.thread_id === "string") {
    return { type: "system", subtype: "init", session_id: rec.thread_id, raw: rec };
  }
  if (rec.type === "item.completed" && typeof rec.item === "object" && rec.item !== null) {
    const item = rec.item as Record<string, unknown>;
    if (item.type === "agent_message" && typeof item.text === "string") {
      return { type: "text", text: item.text, raw: rec };
    }
    if (item.type === "error") {
      return { type: "text", text: `⚠ ${item.message ?? "codex item error"}`, raw: rec };
    }
    return { type: "codex_item", raw: rec };
  }
  if (rec.type === "turn.completed") {
    const usage = (rec.usage ?? {}) as Record<string, unknown>;
    return {
      type: "result",
      exit_code: 0,
      text: "",
      tokens: {
        input: usage.input_tokens,
        output: usage.output_tokens,
        total: usage.total_tokens,
      },
      raw: rec,
    };
  }
  if (rec.type === "error" && typeof rec.message === "string") {
    return { type: "raw", line: trimmed, error: rec.message };
  }
  return { type: "raw", line: trimmed };
}

export async function runCodexTurn(
  o: CodexSpawnOptions,
  onEvent?: (evt: HermesEvent) => void,
): Promise<HermesTurnResult> {
  // 2026-10-03 sibling-turns design (D5): container mode wraps the same inner argv in the
  // shared docker-run builder (project + codex-home mounts, CODEX_HOME, provider key via
  // bare -e).
  const argv = o.container ? codexContainerArgv(o) : codexArgs(o);
  const proc = Bun.spawn(argv, {
    cwd: o.container ? undefined : o.projectDir,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    env: o.container
      ? dockerCliEnv(o.providerKeyEnv, o.env ?? process.env, o.storeEnv)
      : codexProcessEnv(o),
  });
  o.onSpawn?.(o.container ? containerKillHandle(proc, o.container) : proc);

  // External watchdog (2026-10-03 review H1).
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
    const parsed = parseCodexLine(line);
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
    exitCode: timedOut ? 124 : exitCode === 0 ? 0 : (result?.exit_code as number) ?? exitCode,
    sessionId,
    finalText,
    result,
    tokens: { input: n(rawTokens.input), output: n(rawTokens.output), total: n(rawTokens.total) },
    stderrTail: stderr.slice(-2000),
  };
}
