/**
 * Redaction hardening tests (design 2026-12-19 co-workspace environment variables §3 item 10,
 * §6, §10 stage 1): literal set construction, raw + JSON/unicode escaped forms, streaming
 * hold-back/flush and UTF-8 boundaries, runtime adapter wiring, tenant-loop result tails,
 * SSE stream integration and gateway log lines. Base64-encoded values are documented as an
 * expected leak, not a defect.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  MIN_REDACT_BYTES,
  StreamingRedactor,
  StreamingTextRedactor,
  buildRedactionSet,
  redactBytes,
  redactLogLine,
  redactText,
  redactUnknown,
} from "../../services/co-workspace/src/redaction";
import { runHermesTurn } from "../../services/co-workspace/src/hermes";
import { runClaudeTurn } from "../../services/co-workspace/src/claude";
import { runCodexTurn } from "../../services/co-workspace/src/codex";
import { runAntigravityTurn } from "../../services/co-workspace/src/antigravity";
import { sseStream } from "../../services/co-workspace/src/sse";
import { loadConfig } from "../../services/co-workspace/src/config";
import { createState, openaiChatResponse } from "../../services/co-workspace/src/server";
import { runChat } from "../../services/co-workspace/src/chat";
import { evaluateTenantUpgrade } from "../../services/co-workspace/src/tenant-loop";
import type { GatewayState } from "../../services/co-workspace/src/state";

const SENTINEL = "super-secret-token-0123456789";
const enc = new TextEncoder();
const dec = new TextDecoder();

function chunksOf(text: string): Uint8Array[] {
  return Array.from(enc.encode(text), (b) => new Uint8Array([b]));
}

function concat(chunks: Uint8Array[]): Uint8Array {
  let length = 0;
  for (const c of chunks) length += c.length;
  const out = new Uint8Array(length);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

const scratchRoot = mkdtempSync(join(tmpdir(), "gw-redact-"));
afterAll(() => rmSync(scratchRoot, { recursive: true, force: true }));

function fake(dir: string, name: string, body: string): string {
  const p = join(dir, name);
  writeFileSync(p, body);
  chmodSync(p, 0o755);
  return p;
}

describe("buildRedactionSet", () => {
  test("ignores values under MIN_REDACT_BYTES UTF-8 bytes and keeps >=8", () => {
    expect(MIN_REDACT_BYTES).toBe(8);
    const set = buildRedactionSet([
      { name: "SHORT", value: "1234567" },
      { name: "EIGHT", value: "12345678" },
    ]);
    expect(set.forms.map((f) => f.name)).toContain("EIGHT");
    expect(set.forms.some((f) => f.name === "SHORT")).toBe(false);
    expect(set.longestFormBytes).toBeGreaterThanOrEqual(8);
  });

  test("includes raw, JSON-escaped inner and full unicode escaped forms", () => {
    const value = 'ab"cd\\ef\ngh';
    const set = buildRedactionSet([{ name: "V", value }]);
    const literals = set.forms.map((f) => f.literal);
    expect(literals).toContain(value);
    expect(literals).toContain(JSON.stringify(value).slice(1, -1));
    const unicodeLower = Array.from(value)
      .map((ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`)
      .join("");
    expect(literals).toContain(unicodeLower);
    expect(literals).toContain(unicodeLower.replace(/[0-9a-f]{4}/g, (m) => m.toUpperCase()));
  });

  test("includes Python ensure_ascii mixed non-ASCII escaping", () => {
    const value = 'sécret-é"line';
    const set = buildRedactionSet([{ name: "TOKEN", value }]);
    const jsonInner = JSON.stringify(value).slice(1, -1);
    let expected = "";
    for (let i = 0; i < jsonInner.length; i++) {
      const code = jsonInner.charCodeAt(i);
      expected += code >= 0x80 ? `\\u${code.toString(16).padStart(4, "0")}` : jsonInner[i]!;
    }
    expect(set.forms.map((f) => f.literal)).toContain(expected);
    expect(expected).toContain("\\u00e9");
    expect(expected).toContain('\\"');
    expect(redactText(`{"text":"${expected}"}`, set)).toBe('{"text":"[redacted:TOKEN]"}');
  });

  test("includes Go HTML-safe JSON escapes (< > & U+2028 U+2029)", () => {
    const value = 'a<b>c&d"e\u2028f\u2029g';
    const set = buildRedactionSet([{ name: "TOKEN", value }]);
    const htmlSafe = JSON.stringify(value)
      .slice(1, -1)
      .replace(/[<>&]/g, (ch) => `\\u00${ch.charCodeAt(0).toString(16)}`)
      .replace(/\u2028/g, "\\u2028")
      .replace(/\u2029/g, "\\u2029");
    expect(set.forms.map((f) => f.literal)).toContain(htmlSafe);
    expect(htmlSafe).toContain("\\u003c");
    expect(htmlSafe).toContain("\\u003e");
    expect(htmlSafe).toContain("\\u0026");
    expect(htmlSafe).toContain("\\u2028");
    expect(htmlSafe).toContain("\\u2029");
    expect(redactText(`{"text":"${htmlSafe}"}`, set)).toBe('{"text":"[redacted:TOKEN]"}');
  });

  test("includes unicode-escaped-special-only form mixed with raw ASCII", () => {
    const value = 'abc"def\nline\\end';
    const set = buildRedactionSet([{ name: "TOKEN", value }]);
    const literals = set.forms.map((f) => f.literal);
    const specialLower = "abc\\u0022def\\u000aline\\u005cend";
    expect(literals).toContain(specialLower);
    expect(literals).toContain("abc\\u0022def\\u000Aline\\u005Cend");
    expect(redactText(`{"text":"${specialLower}"}`, set)).toBe('{"text":"[redacted:TOKEN]"}');
  });

  test("deduplicates identical literals deterministically and orders longest first", () => {
    const set = buildRedactionSet([
      { name: "zeta", value: "same-value-123" },
      { name: "alpha", value: "same-value-123" },
      { name: "long", value: "same-value-123-extra" },
      { name: "mid", value: "same-value-123-xx" },
    ]);
    expect(set.forms.filter((f) => f.literal === "same-value-123")).toHaveLength(1);
    expect(set.forms.find((f) => f.literal === "same-value-123")?.replacement).toBe("[redacted:alpha]");
    // Longest literal first; ties are stable by name then literal.
    for (let i = 1; i < set.forms.length; i++) {
      const prev = enc.encode(set.forms[i - 1]!.literal).length;
      const cur = enc.encode(set.forms[i]!.literal).length;
      expect(prev).toBeGreaterThanOrEqual(cur);
    }
  });
});

describe("redactText / redactUnknown / redactLogLine", () => {
  test("replaces raw literal with the labeled replacement", () => {
    const set = buildRedactionSet([{ name: "TOKEN", value: SENTINEL }]);
    expect(redactText(`before ${SENTINEL} after`, set)).toBe("before [redacted:TOKEN] after");
  });

  test("short values are untouched", () => {
    const set = buildRedactionSet([{ name: "TINY", value: "1234567" }]);
    expect(redactText("value 1234567", set)).toBe("value 1234567");
  });

  test("prefers earliest match, then longest literal on overlap", () => {
    const set = buildRedactionSet([
      { name: "SHORT", value: "shortsecretvalue" },
      { name: "LONG", value: "shortsecretvalue-plus-more" },
    ]);
    expect(redactText("x shortsecretvalue-plus-more y", set)).toBe("x [redacted:LONG] y");
    expect(redactText("shortsecretvalue alone", set)).toBe("[redacted:SHORT] alone");
  });

  test("JSON-escaped multi-line PEM block matches inside JSON-encoded event text", () => {
    const pem = "-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASC\n-----END PRIVATE KEY-----";
    const set = buildRedactionSet([{ name: "PEM_KEY", value: pem }]);
    const line = JSON.stringify({ type: "text", text: `here ${pem} done` });
    expect(line).toContain(pem.replace(/\n/g, "\\n"));
    const out = redactText(line, set);
    expect(out).not.toContain("BEGIN PRIVATE KEY");
    expect(out).toContain("[redacted:PEM_KEY]");
  });

  test("full \\uXXXX escaped form matches too", () => {
    const set = buildRedactionSet([{ name: "TOKEN", value: SENTINEL }]);
    const escaped = Array.from(SENTINEL)
      .map((ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`)
      .join("");
    expect(redactText(`{"text":"${escaped}"}`, set)).toBe('{"text":"[redacted:TOKEN]"}');
  });

  test("redactUnknown deep-walks plain objects/arrays, redacts strings only and preserves structure", () => {
    const set = buildRedactionSet([{ name: "TOKEN", value: SENTINEL }]);
    const input = {
      type: "text",
      text: `hello ${SENTINEL}`,
      nested: [{ a: SENTINEL, n: 7, keep: true }],
      [SENTINEL]: "key-not-redacted",
      raw: { line: `${SENTINEL} raw` },
    };
    const out = redactUnknown(input, set);
    expect(out.text).toBe("hello [redacted:TOKEN]");
    expect(out.nested[0].a).toBe("[redacted:TOKEN]");
    expect(out.nested[0].n).toBe(7);
    expect(out.nested[0].keep).toBe(true);
    expect(out[SENTINEL]).toBe("key-not-redacted");
    expect(out.raw.line).toBe("[redacted:TOKEN] raw");
    // Input is not mutated.
    expect(input.text).toContain(SENTINEL);
  });

  test("simulated gateway log line is redacted", () => {
    const set = buildRedactionSet([{ name: "TOKEN", value: SENTINEL }]);
    expect(redactLogLine(`[co-workspace] turn output: ${SENTINEL} done`, set)).toBe(
      "[co-workspace] turn output: [redacted:TOKEN] done",
    );
  });

  test("EXPECTED LEAK: base64-transformed sentinel is NOT redacted (design Limits)", () => {
    const set = buildRedactionSet([{ name: "TOKEN", value: SENTINEL }]);
    const b64 = Buffer.from(SENTINEL, "utf8").toString("base64");
    const out = redactText(`encoded=${b64}`, set);
    // Documented expected leak: redaction is a backstop for literal forms only.
    expect(out).toContain(b64);
    expect(out).not.toContain("[redacted:TOKEN]");
  });

  test("redactBytes redacts a complete buffer", () => {
    const set = buildRedactionSet([{ name: "TOKEN", value: SENTINEL }]);
    expect(dec.decode(redactBytes(enc.encode(`a ${SENTINEL} b`), set))).toBe("a [redacted:TOKEN] b");
  });
});

describe("StreamingRedactor", () => {
  test("passes chunks through unchanged with no forms", () => {
    const r = new StreamingRedactor(undefined);
    const chunk = enc.encode(`raw ${SENTINEL}`);
    expect(r.push(chunk)).toBe(chunk);
    expect(r.flush()).toEqual(new Uint8Array(0));
  });

  test("catches a sentinel split between two chunks and flushes held bytes", () => {
    const set = buildRedactionSet([{ name: "TOKEN", value: SENTINEL }]);
    const r = new StreamingRedactor(set);
    const text = `prefix ${SENTINEL} suffix`;
    const cut = text.indexOf(SENTINEL) + 10;
    const out: Uint8Array[] = [];
    const a = r.push(enc.encode(text.slice(0, cut)));
    const b = r.push(enc.encode(text.slice(cut)));
    const c = r.flush();
    for (const part of [a, b, c]) if (part.length > 0) out.push(part);
    const result = dec.decode(concat(out));
    expect(result).toBe("prefix [redacted:TOKEN] suffix");
    expect(result).not.toContain(SENTINEL);
  });

  test("byte-by-byte push consuming a sentinel split across chunks", () => {
    const set = buildRedactionSet([{ name: "TOKEN", value: SENTINEL }]);
    const r = new StreamingRedactor(set);
    const text = `abc${SENTINEL}xyz`;
    const out: Uint8Array[] = [];
    for (const c of chunksOf(text)) {
      const p = r.push(c);
      if (p.length > 0) out.push(p);
    }
    const tail = r.flush();
    if (tail.length > 0) out.push(tail);
    expect(dec.decode(concat(out))).toBe("abc[redacted:TOKEN]xyz");
  });

  test("split inside a multi-byte UTF-8 character: every emitted chunk is valid UTF-8", () => {
    const set = buildRedactionSet([{ name: "TOKEN", value: SENTINEL }]);
    const r = new StreamingRedactor(set);
    const text = `héllo 😀 ${SENTINEL} wörld`;
    const expected = `héllo 😀 [redacted:TOKEN] wörld`;
    const out: Uint8Array[] = [];
    for (const c of chunksOf(text)) {
      const p = r.push(c);
      if (p.length > 0) out.push(p);
    }
    const tail = r.flush();
    if (tail.length > 0) out.push(tail);
    for (const chunk of out) {
      // Throws on any incomplete/invalid UTF-8 sequence in an individual output chunk.
      expect(() => new TextDecoder("utf-8", { fatal: true }).decode(chunk)).not.toThrow();
    }
    expect(dec.decode(concat(out))).toBe(expected);
  });

  test("flush processes a match that only appears in the held tail", () => {
    const set = buildRedactionSet([{ name: "TOKEN", value: SENTINEL }]);
    const r = new StreamingRedactor(set);
    const head = r.push(enc.encode("tail "));
    expect(dec.decode(head)).toBe("");
    const rest = r.push(enc.encode(SENTINEL));
    const flushed = r.flush();
    expect(dec.decode(concat([head, rest, flushed]))).toBe("tail [redacted:TOKEN]");
  });

  test("StreamingTextRedactor catches a sentinel split across pushes and handles multi-byte UTF-8", () => {
    const set = buildRedactionSet([{ name: "TOKEN", value: SENTINEL }]);
    const r = new StreamingTextRedactor(set);
    const cut = 10;
    const parts = [
      r.push(`héllo 😀 ${SENTINEL.slice(0, cut)}`),
      r.push(`${SENTINEL.slice(cut)} wörld`),
      r.flush(),
    ];
    expect(parts.join("")).toBe("héllo 😀 [redacted:TOKEN] wörld");
    expect(parts.join("")).not.toContain(SENTINEL);

    // Splitting a surrogate pair across text pushes still emits one valid emoji.
    const emoji = "😀";
    const r2 = new StreamingTextRedactor(set);
    const hi = emoji.slice(0, 1);
    const lo = emoji.slice(1);
    expect(hi.length).toBe(1);
    expect(lo.length).toBe(1);
    const emojiOut = [r2.push(`x${hi}`), r2.push(`${lo} y ${SENTINEL}`), r2.flush()];
    expect(emojiOut.join("")).toBe("x😀 y [redacted:TOKEN]");

    const pass = new StreamingTextRedactor(undefined);
    expect(pass.push("abc")).toBe("abc");
    expect(pass.flush()).toBe("");
  });

  test("sseStream runs one streaming redactor and flushes before close", async () => {
    const set = buildRedactionSet([{ name: "TOKEN", value: SENTINEL }]);
    const full = `data: {"text":"prefix ${SENTINEL} suffix"}\n\n`;
    const cut = full.indexOf(SENTINEL) + 8;
    const stream = sseStream(async (sink) => {
      sink.enqueue(enc.encode(full.slice(0, cut)));
      sink.enqueue(enc.encode(full.slice(cut)));
    }, set);
    const text = await new Response(stream).text();
    expect(text).toBe(`data: {"text":"prefix [redacted:TOKEN] suffix"}\n\n`);
    expect(text).not.toContain(SENTINEL);
  });

  test("sseStream still flushes when the run callback throws", async () => {
    const set = buildRedactionSet([{ name: "TOKEN", value: SENTINEL }]);
    const stream = sseStream(async (sink) => {
      sink.enqueue(enc.encode(`before ${SENTINEL}`));
      throw new Error("boom");
    }, set);
    const text = await new Response(stream).text();
    expect(text).toBe("before [redacted:TOKEN]");
  });
});

describe("runtime adapters redact events, finalText and stderr", () => {
  const fakeDir = mkdtempSync(join(scratchRoot, "runtimes-"));
  const redaction = buildRedactionSet([{ name: "TOKEN", value: SENTINEL }]);
  const env = { PATH: process.env.PATH };

  const hermesBin = fake(
    fakeDir,
    "fake-hermes.ts",
    `await Bun.stdin.text().catch(() => {});
const s = ${JSON.stringify(SENTINEL)};
console.log(JSON.stringify({ type: "system", subtype: "init", session_id: "sess-1" }));
console.log(JSON.stringify({ type: "text", text: "hello " + s.slice(0, 10) }));
console.log(JSON.stringify({ type: "text", text: s.slice(10) + " world" }));
console.log("raw " + s);
console.error("stderr " + s);
console.log(JSON.stringify({ type: "result", session_id: "sess-1", exit_code: 0, text: "final " + s, tokens: { input: 1, output: 2, total: 3 } }));
`,
  );
  const claudeBin = fake(
    fakeDir,
    "fake-claude.ts",
    `const s = ${JSON.stringify(SENTINEL)};
console.log(JSON.stringify({ type: "system", subtype: "init", session_id: "cc-1" }));
console.log(JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "hello " + s.slice(0, 12) }], usage: {} } }));
console.log(JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: s.slice(12) + " end" }], usage: {} } }));
console.error("stderr " + s);
console.log(JSON.stringify({ type: "result", subtype: "success", session_id: "cc-1", result: "final " + s, usage: { input_tokens: 1, output_tokens: 2, total_tokens: 3 } }));
`,
  );
  const codexBin = fake(
    fakeDir,
    "fake-codex.ts",
    `const s = ${JSON.stringify(SENTINEL)};
console.log(JSON.stringify({ type: "thread.started", thread_id: "thr-1" }));
console.log(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "hello " + s } }));
console.error("stderr " + s);
console.log(JSON.stringify({ type: "turn.completed", usage: { input_tokens: 1, output_tokens: 2, total_tokens: 3 } }));
`,
  );
  const agyBin = fake(
    fakeDir,
    "fake-agy.ts",
    `const s = ${JSON.stringify(SENTINEL)};
console.log(JSON.stringify({ event: "init", conversation_id: "conv-1" }));
console.log(JSON.stringify({ event: "step_update", step_update: { state: "ACTIVE", step_type: "agent_response", text_delta: "hello " + s } }));
console.error("stderr " + s);
console.log(JSON.stringify({ event: "result", result: { conversation_id: "conv-1", status: "SUCCESS", response: "final " + s, usage: { input_tokens: 1, output_tokens: 2, total_tokens: 3 } } }));
`,
  );

  async function assertRedacted(
    result: Awaited<ReturnType<typeof runHermesTurn>>,
    events: unknown[],
  ) {
    expect(result.finalText).toContain("[redacted:TOKEN]");
    expect(result.finalText).not.toContain(SENTINEL);
    expect(result.stderrTail).toContain("[redacted:TOKEN]");
    expect(result.stderrTail).not.toContain(SENTINEL);
    const json = JSON.stringify(events);
    expect(json).not.toContain(SENTINEL);
    for (const fragment of [SENTINEL.slice(0, 8), SENTINEL.slice(8, 16), SENTINEL.slice(16)]) {
      expect(json).not.toContain(fragment);
    }
    for (const evt of events as Array<Record<string, unknown>>) {
      expect("raw" in evt).toBe(false);
    }
    const joined = (events as Array<{ type?: string; text?: unknown }>)
      .filter((e) => e.type === "text")
      .map((e) => (typeof e.text === "string" ? e.text : ""))
      .join("");
    expect(joined).toContain("[redacted:TOKEN]");
    expect(JSON.stringify(result.result)).not.toContain(SENTINEL);
  }

  test("hermes (including raw events)", async () => {
    const events: unknown[] = [];
    const result = await runHermesTurn(
      {
        hermesBin,
        binPrefix: ["bun"],
        projectDir: fakeDir,
        hermesHome: fakeDir,
        message: "hi",
        sessionName: "s",
        runBudgetSeconds: 10,
        maxTurns: 2,
        env,
        redaction,
      },
      (evt) => events.push(evt),
    );
    await assertRedacted(result, events);
  });

  test("claude", async () => {
    const events: unknown[] = [];
    const result = await runClaudeTurn(
      { claudeBin, binPrefix: ["bun"], projectDir: fakeDir, message: "hi", timeoutMs: 10000, env, redaction },
      (evt) => events.push(evt),
    );
    await assertRedacted(result, events);
  });

  test("codex", async () => {
    const events: unknown[] = [];
    const result = await runCodexTurn(
      { codexBin, binPrefix: ["bun"], projectDir: fakeDir, message: "hi", timeoutMs: 10000, env, redaction },
      (evt) => events.push(evt),
    );
    await assertRedacted(result, events);
  });

  test("antigravity", async () => {
    const events: unknown[] = [];
    const result = await runAntigravityTurn(
      {
        agyBin,
        binPrefix: ["bun"],
        projectDir: fakeDir,
        message: "hi",
        printTimeoutSeconds: 10,
        timeoutMs: 10000,
        env,
        redaction,
      },
      (evt) => events.push(evt),
    );
    await assertRedacted(result, events);
  });
});

describe("persistence and stderr boundary (stage 1 acceptance)", () => {
  test("runChat with redaction persists redacted finalText into turns.db", async () => {
    const root = mkdtempSync(join(scratchRoot, "persist-"));
    const dataDir = join(root, "data");
    const workspaceDir = join(root, "workspace");
    mkdirSync(join(workspaceDir, "scripts"), { recursive: true });
    const hermesBin = fake(
      root,
      "fake-hermes-persist.ts",
      `const s = ${JSON.stringify(SENTINEL)};
await Bun.stdin.text().catch(() => {});
console.log(JSON.stringify({ type: "system", subtype: "init", session_id: "sess-persist" }));
console.log(JSON.stringify({ type: "text", text: "hello " + s }));
console.log(JSON.stringify({ type: "result", session_id: "sess-persist", exit_code: 0, text: "final " + s, tokens: { input: 1, output: 2, total: 3 } }));
`,
    );
    const cfg = loadConfig({
      CO_WORKSPACE_HOST: "127.0.0.1",
      CO_WORKSPACE_PORT: "0",
      CO_WORKSPACE_DATA_DIR: dataDir,
      CO_WORKSPACE_WORKSPACE_DIR: workspaceDir,
      CO_WORKSPACE_VARIANTS: "co-consult",
      CO_WORKSPACE_LLM_PROVIDER: "none",
      HERMES_BIN: hermesBin,
      HERMES_BIN_PREFIX: "bun",
    });
    const state: GatewayState = createState(cfg);
    try {
      const rec = state.registry.create({ variant: "co-consult", ownerPrincipal: "alice", name: "persist" });
      rec.status = "ready";
      state.registry.upsert(rec);
      mkdirSync(rec.hermesHome, { recursive: true });
      mkdirSync(rec.projectDir, { recursive: true });
      const redaction = buildRedactionSet([{ name: "TOKEN", value: SENTINEL }]);
      const result = await runChat(state, rec, "hi", undefined, undefined, undefined, redaction, "none");
      expect(result.finalText).toContain("[redacted:TOKEN]");
      expect(result.finalText).not.toContain(SENTINEL);
      const rows = state.turns.list(rec.tenantId);
      expect(rows.length).toBeGreaterThan(0);
      expect(rows[0]!.finalText).toContain("[redacted:TOKEN]");
      expect(rows[0]!.finalText).not.toContain(SENTINEL);
    } finally {
      for (const store of [state.variables, state.registry, state.turns, state.users, state.audit]) {
        try {
          store.close();
        } catch {
          /* best effort */
        }
      }
    }
  }, 15_000);

  test("stderr redaction happens on the full stream before the 2000-char tail cut", async () => {
    const dir = mkdtempSync(join(scratchRoot, "stderr-"));
    const K = 10;
    const PREFIX = 100;
    const suffixLen = 2000 - SENTINEL.length + K;
    const raw = `${"p".repeat(PREFIX)}${SENTINEL}${"s".repeat(suffixLen)}`;
    // Setup proof: the raw slice(-2000) starts inside the sentinel (would leak a fragment).
    expect(raw.slice(-2000)).toContain(SENTINEL.slice(-6));
    const bin = fake(
      dir,
      "fake-hermes-stderr.ts",
      `const s = ${JSON.stringify(SENTINEL)};
const k = ${K};
const prefix = "p".repeat(${PREFIX});
const suffix = "s".repeat(${suffixLen});
process.stderr.write(prefix + s + suffix);
await Bun.stdin.text().catch(() => {});
console.log(JSON.stringify({ type: "system", subtype: "init", session_id: "stderr-1" }));
console.log(JSON.stringify({ type: "result", session_id: "stderr-1", exit_code: 0, text: "ok", tokens: { input: 1, output: 1, total: 2 } }));
`,
    );
    const redaction = buildRedactionSet([{ name: "TOKEN", value: SENTINEL }]);
    const result = await runHermesTurn({
      hermesBin: bin,
      binPrefix: ["bun"],
      projectDir: dir,
      hermesHome: dir,
      message: "hi",
      sessionName: "s",
      runBudgetSeconds: 10,
      maxTurns: 2,
      env: { PATH: process.env.PATH },
      redaction,
    });
    const fragment = SENTINEL.slice(-6);
    expect(result.stderrTail).not.toContain(fragment);
    expect(result.stderrTail).not.toContain(SENTINEL);
    expect(result.stderrTail).toContain("[redacted:TOKEN]");
  }, 15_000);

  test("openaiChatResponse SSE chunks redact a sentinel split across text deltas", async () => {
    const root = mkdtempSync(join(scratchRoot, "sse-"));
    const dataDir = join(root, "data");
    const workspaceDir = join(root, "workspace");
    mkdirSync(join(workspaceDir, "scripts"), { recursive: true });
    const hermesBin = fake(
      root,
      "fake-hermes-sse-split.ts",
      `const s = ${JSON.stringify(SENTINEL)};
const prefix = "x".repeat(220);
await Bun.stdin.text().catch(() => {});
console.log(JSON.stringify({ type: "system", subtype: "init", session_id: "sess-sse" }));
console.log(JSON.stringify({ type: "text", text: prefix + s.slice(0, 10) }));
console.log(JSON.stringify({ type: "text", text: s.slice(10) + " suffix" }));
console.log(JSON.stringify({ type: "result", session_id: "sess-sse", exit_code: 0, text: "", tokens: { input: 1, output: 2, total: 3 } }));
`,
    );
    const cfg = loadConfig({
      CO_WORKSPACE_HOST: "127.0.0.1",
      CO_WORKSPACE_PORT: "0",
      CO_WORKSPACE_DATA_DIR: dataDir,
      CO_WORKSPACE_WORKSPACE_DIR: workspaceDir,
      CO_WORKSPACE_VARIANTS: "co-consult",
      CO_WORKSPACE_LLM_PROVIDER: "none",
      HERMES_BIN: hermesBin,
      HERMES_BIN_PREFIX: "bun",
    });
    const state: GatewayState = createState(cfg);
    try {
      const rec = state.registry.create({ variant: "co-consult", ownerPrincipal: "alice", name: "sse-split" });
      rec.status = "ready";
      state.registry.upsert(rec);
      mkdirSync(rec.hermesHome, { recursive: true });
      mkdirSync(rec.projectDir, { recursive: true });
      const redaction = buildRedactionSet([{ name: "TOKEN", value: SENTINEL }]);
      const res = await openaiChatResponse(state, rec, "hi", true, undefined, undefined, redaction);
      expect(res.status).toBe(200);
      const body = await res.text();
      const contents: string[] = [];
      for (const frame of body.split("\n\n")) {
        if (!frame.startsWith("data: ")) continue;
        const data = frame.slice(6).trim();
        if (!data || data === "[DONE]") continue;
        const parsed = JSON.parse(data) as { choices?: Array<{ delta?: { content?: unknown } }> };
        const content = parsed.choices?.[0]?.delta?.content;
        if (typeof content === "string") contents.push(content);
      }
      const joined = contents.join("");
      expect(joined).toContain("[redacted:TOKEN]");
      expect(joined).not.toContain(SENTINEL);
      expect(joined).not.toContain(SENTINEL.slice(0, 10));
      expect(joined).not.toContain(SENTINEL.slice(10));
      expect(body).not.toContain(SENTINEL);
    } finally {
      for (const store of [state.variables, state.registry, state.turns, state.users, state.audit]) {
        try {
          store.close();
        } catch {
          /* best effort */
        }
      }
    }
  }, 15_000);
});

describe("tenant-loop evaluateTenantUpgrade redacts result tails and snapshot detail", () => {
  test("spawn stdout/stderr and git snapshot detail carry no raw literal", async () => {
    const root = mkdtempSync(join(scratchRoot, "tenant-loop-"));
    const dataDir = join(root, "data");
    const workspaceDir = join(root, "workspace");
    mkdirSync(join(workspaceDir, "scripts"), { recursive: true });
    writeFileSync(join(workspaceDir, "scripts", "upgrade-project.ts"), "// fake engine\n");
    const cfg = loadConfig({
      CO_WORKSPACE_HOST: "127.0.0.1",
      CO_WORKSPACE_PORT: "0",
      CO_WORKSPACE_DATA_DIR: dataDir,
      CO_WORKSPACE_WORKSPACE_DIR: workspaceDir,
      CO_WORKSPACE_VARIANTS: "co-consult",
    });
    const state: GatewayState = createState(cfg);
    const closeState = () => {
      for (const store of [state.variables, state.registry, state.turns, state.users, state.audit]) {
        try {
          store.close();
        } catch {
          /* best effort */
        }
      }
    };
    try {
      const rec = state.registry.create({ variant: "co-consult", ownerPrincipal: "alice", name: "redactproj" });
      state.users.createUser({ email: "alice@fixture.test", name: "alice", password: null });
      state.users.createGroup({ groupId: "loop-team", name: "loop-team" });
      state.users.addMembers("loop-team", ["alice"]);
      state.users.setEnrollment("loop-team", "*", {
        status: "active",
        scopes: { upgrade: true, upstreamFile: false, backportReview: false, nightlyFleet: false },
        windows: { tz: "UTC", days: [0, 1, 2, 3, 4, 5, 6], start: "00:00", end: "23:59" },
        gitRemote: null,
      });
      mkdirSync(rec.projectDir, { recursive: true });
      const redaction = buildRedactionSet([{ name: "LOOP_TOKEN", value: SENTINEL }]);
      const res = await evaluateTenantUpgrade(state, rec, {
        confirm: true,
        now: new Date("2026-11-08T12:00:00Z"),
        redaction,
        deps: {
          spawn: async () => ({ exitCode: 0, stdout: `upgrade ok ${SENTINEL}\n`, stderr: `warn ${SENTINEL}\n` }),
          git: () => ({ exitCode: 1, stdout: "", stderr: `fatal: ${SENTINEL}` }),
        },
      });
      if (!("execution" in res)) throw new Error("expected execution");
      expect(res.execution.stdoutTail).toContain("[redacted:LOOP_TOKEN]");
      expect(res.execution.stdoutTail).not.toContain(SENTINEL);
      expect(res.execution.stderrTail).toContain("[redacted:LOOP_TOKEN]");
      expect(res.execution.stderrTail).not.toContain(SENTINEL);
      expect(res.execution.snapshot.detail).toContain("[redacted:LOOP_TOKEN]");
      expect(res.execution.snapshot.detail).not.toContain(SENTINEL);
      const snapshotAudit = state.audit.list(50).find((e) => e.action === "tenant.loop.snapshot");
      expect(snapshotAudit?.detail ?? "").not.toContain(SENTINEL);
    } finally {
      closeState();
      rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  }, 15_000);
});
