// @version 1.0.0
/** LLM transport timeout resilience (2026-12-17): configurable default budget,
 * clear timeout reason for S1 provider failures, and single retry behavior. */
import { testDataPath } from "../helpers/test-data-path.ts";
import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, rmSync } from "node:fs";

const TEST_DB_PATH = testDataPath("test-llm-timeout-resilience.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
for (const x of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + x)) rmSync(TEST_DB_PATH + x);
const { resetDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
const { completeDetailed, resolveLlmTimeoutMs, DEFAULT_LLM_TIMEOUT_MS } = await import("../../app/web-next/lib/llm.ts");
resetDb();
runMigrations(TEST_DB_PATH);
afterAll(() => {
  resetDb();
  for (const x of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + x)) rmSync(TEST_DB_PATH + x);
});

const agent = { key: "pm", purpose: "test" };
const realFetch = globalThis.fetch;
const saved: Record<string, string | undefined> = {};
const ENV_KEYS = [
  "CO_NEWBIZ_LLM_PROVIDER",
  "CO_NEWBIZ_LLM_BASE_URL",
  "CO_NEWBIZ_LLM_API_KEY",
  "CO_NEWBIZ_LLM_MODEL",
  "CO_NEWBIZ_LLM_CAPS",
  "CO_NEWBIZ_LLM_TIMEOUT_MS",
];
beforeEach(() => {
  for (const k of ENV_KEYS) saved[k] = process.env[k];
  process.env.CO_NEWBIZ_LLM_PROVIDER = "openai-compatible";
  process.env.CO_NEWBIZ_LLM_BASE_URL = "https://llm.test/v1";
  process.env.CO_NEWBIZ_LLM_API_KEY = "tk-fake";
  process.env.CO_NEWBIZ_LLM_MODEL = "test-model";
  process.env.CO_NEWBIZ_LLM_CAPS = "";
  delete process.env.CO_NEWBIZ_LLM_TIMEOUT_MS;
});
afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  globalThis.fetch = realFetch;
});

describe("LLM transport timeout", () => {
  test("default sealed at 120s, env override bounds enforced", () => {
    expect(DEFAULT_LLM_TIMEOUT_MS).toBe(120_000);
    expect(resolveLlmTimeoutMs({})).toBe(120_000);
    expect(resolveLlmTimeoutMs({ CO_NEWBIZ_LLM_TIMEOUT_MS: "180000" })).toBe(180_000);
    expect(resolveLlmTimeoutMs({ CO_NEWBIZ_LLM_TIMEOUT_MS: "10" })).toBe(1_000);
    expect(resolveLlmTimeoutMs({ CO_NEWBIZ_LLM_TIMEOUT_MS: "9999999" })).toBe(600_000);
    expect(resolveLlmTimeoutMs({ CO_NEWBIZ_LLM_TIMEOUT_MS: "abc" })).toBe(120_000);
  });

  test("timeout is retried once and surfaced with the timeout budget", async () => {
    let calls = 0;
    globalThis.fetch = (async () => {
      calls++;
      const err = new Error("The operation timed out.");
      err.name = "TimeoutError";
      throw err;
    }) as unknown as typeof fetch;
    let caught: unknown = null;
    try {
      await completeDetailed([{ role: "user", content: "hi" }], { agent, timeoutMs: 1_234 });
    } catch (err) {
      caught = err;
    }
    expect(calls).toBe(2);
    expect(caught instanceof Error).toBe(true);
    expect((caught as Error).message).toContain("LLM request timed out after 1234 ms");
  });

  test("normal response still passes an abort signal and returns text", async () => {
    let observedSignal: AbortSignal | undefined;
    globalThis.fetch = (async (_url: unknown, init?: { signal?: AbortSignal }) => {
      observedSignal = init?.signal;
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: "OK" }, finish_reason: "stop" }],
          usage: { prompt_tokens: 3, completion_tokens: 1 },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as unknown as typeof fetch;
    const result = await completeDetailed([{ role: "user", content: "hi" }], { agent });
    expect(result.text).toBe("OK");
    expect(observedSignal).toBeDefined();
  });
});
