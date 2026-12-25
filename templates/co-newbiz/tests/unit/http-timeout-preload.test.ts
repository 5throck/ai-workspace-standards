// @version 1.0.0
/**
 * Stalled-upload HTTP receive-phase bound (design
 * 2026-12-19-web-assessment-final-residuals §1, FIND-0015 read-timeout limb).
 *
 * Exercises the real preload through BUN_OPTIONS="--preload ..." against a
 * throwaway node:http server in a child Bun process:
 *   1. env timeout parsing (defaults, overrides, invalid values -> defaults);
 *   2. a raw TCP socket that declares Content-Length and stalls mid-body is
 *      bounded (408 and/or socket teardown) within the configured timeout;
 *   3. a complete request still succeeds;
 *   4. a response streaming past the request timeout is not cut once the
 *      request body has been received;
 *   5. the preload patch is idempotent.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const REPO_ROOT = resolve(import.meta.dirname, "..", "..");
const PRELOAD_PATH = join(REPO_ROOT, "app", "web-next", "lib", "http-timeout-preload.cjs");

const request = createRequire(import.meta.url);
const preload = request(PRELOAD_PATH) as {
  DEFAULT_REQUEST_TIMEOUT_MS: number;
  DEFAULT_HEADERS_TIMEOUT_MS: number;
  PATCH_MARK: symbol;
  parsePositiveInt: (raw: unknown, fallback: number) => number;
  parseTimeoutEnv: (env?: Record<string, string | undefined>) => {
    requestTimeoutMs: number;
    headersTimeoutMs: number;
  };
  patchHttp: (http: unknown, env?: Record<string, string | undefined>) => boolean;
};

const REQUEST_TIMEOUT_MS = 600;
const HEADERS_TIMEOUT_MS = 450;

const SERVER_SOURCE = `
const http = require("node:http");
const server = http.createServer((req, res) => {
  if (req.url === "/stream") {
    res.writeHead(200, { "content-type": "text/plain", "transfer-encoding": "chunked" });
    res.write("chunk-0\\n");
    let i = 0;
    const iv = setInterval(() => {
      i += 1;
      res.write("chunk-" + i + "\\n");
      if (i >= 4) {
        clearInterval(iv);
        res.end();
      }
    }, 300);
    return;
  }
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", () => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, len: Buffer.concat(chunks).length }));
  });
});
server.listen(0, "127.0.0.1", () => {
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  console.log("READY " + port + " " + server.requestTimeout + " " + server.headersTimeout);
});
`;

const cleanupDirs: string[] = [];
const cleanupProcs: Array<{ kill: () => void; exited: Promise<number> }> = [];

afterAll(async () => {
  for (const proc of cleanupProcs) {
    try {
      proc.kill();
    } catch {}
    await proc.exited.catch(() => 0);
  }
  for (const dir of cleanupDirs) {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {}
  }
});

async function startFixture(): Promise<{
  port: number;
  requestTimeout: number;
  headersTimeout: number;
}> {
  const dir = mkdtempSync(join(tmpdir(), "co-newbiz-http-timeout-"));
  cleanupDirs.push(dir);
  const serverFile = join(dir, "server.cjs");
  writeFileSync(serverFile, SERVER_SOURCE, "utf8");

  const proc = Bun.spawn([process.execPath, serverFile], {
    env: {
      ...process.env,
      BUN_OPTIONS: `--preload ${PRELOAD_PATH}`,
      CO_NEWBIZ_REQUEST_TIMEOUT_MS: String(REQUEST_TIMEOUT_MS),
      CO_NEWBIZ_HEADERS_TIMEOUT_MS: String(HEADERS_TIMEOUT_MS),
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  cleanupProcs.push({ kill: () => proc.kill(), exited: proc.exited });

  const reader = (proc.stdout as ReadableStream<Uint8Array>).getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const deadline = Date.now() + 10_000;
  for (;;) {
    if (Date.now() > deadline) {
      proc.kill();
      const err = await new Response(proc.stderr as ReadableStream<Uint8Array>).text();
      throw new Error(`timeout fixture did not start: ${err.slice(-1000)}`);
    }
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const newline = buffer.indexOf("\n");
    if (newline >= 0) break;
  }
  // Drain remaining stdout/stderr so the child cannot block on a full pipe.
  void (async () => {
    try {
      for (;;) {
        const { done } = await reader.read();
        if (done) break;
      }
    } catch {}
  })();
  void (async () => {
    try {
      const stderrReader = (proc.stderr as ReadableStream<Uint8Array>).getReader();
      for (;;) {
        const { done } = await stderrReader.read();
        if (done) break;
      }
    } catch {}
  })();

  const line = buffer.slice(0, buffer.indexOf("\n") >= 0 ? buffer.indexOf("\n") : buffer.length).trim();
  const match = line.match(/^READY (\d+) (\d+) (\d+)$/);
  if (!match) throw new Error(`unexpected fixture output: ${JSON.stringify(buffer.slice(0, 500))}`);
  return {
    port: Number(match[1]),
    requestTimeout: Number(match[2]),
    headersTimeout: Number(match[3]),
  };
}

interface StallObservation {
  outcome: "status" | "closed" | "error" | "none";
  status: number | null;
  elapsedMs: number;
  error: string | null;
  raw: string;
}

/** Raw socket: declare a 500-byte body, send a few bytes, never finish. */
function probeStalledUpload(port: number, guardMs: number): Promise<StallObservation> {
  return new Promise((resolvePromise) => {
    const startedAt = Date.now();
    const socket = net.connect(port, "127.0.0.1");
    let raw = "";
    let settled = false;
    const guard = setTimeout(() => finish("none", null), guardMs);
    const observedStatus = (): number | null => {
      const match = raw.match(/^HTTP\/\d\.\d (\d{3})/);
      return match ? Number(match[1]) : null;
    };
    function finish(outcome: StallObservation["outcome"], error: string | null): void {
      if (settled) return;
      settled = true;
      clearTimeout(guard);
      socket.destroy();
      resolvePromise({
        outcome,
        status: observedStatus(),
        elapsedMs: Date.now() - startedAt,
        error,
        raw,
      });
    }
    socket.setNoDelay(true);
    socket.on("connect", () => {
      socket.write(
        "POST /upload HTTP/1.1\r\n" +
          "Host: localhost\r\n" +
          "Content-Type: application/json\r\n" +
          "Content-Length: 500\r\n" +
          "\r\n" +
          '{"userId":"',
      );
    });
    socket.on("data", (chunk) => {
      raw += chunk.toString("latin1");
      if (observedStatus() !== null) finish("status", null);
    });
    socket.on("error", (err) => {
      const status = observedStatus();
      finish(status !== null ? "status" : "error", err instanceof Error ? err.message : String(err));
    });
    socket.on("close", () => {
      const status = observedStatus();
      finish(status !== null ? "status" : "closed", null);
    });
  });
}

describe("parseTimeoutEnv (pure)", () => {
  test("defaults are 15000 ms request / 10000 ms headers", () => {
    expect(preload.DEFAULT_REQUEST_TIMEOUT_MS).toBe(15_000);
    expect(preload.DEFAULT_HEADERS_TIMEOUT_MS).toBe(10_000);
    expect(preload.parseTimeoutEnv({})).toEqual({
      requestTimeoutMs: 15_000,
      headersTimeoutMs: 10_000,
    });
  });

  test("positive integer env overrides are honored", () => {
    expect(
      preload.parseTimeoutEnv({
        CO_NEWBIZ_REQUEST_TIMEOUT_MS: "2500",
        CO_NEWBIZ_HEADERS_TIMEOUT_MS: "1200",
      }),
    ).toEqual({ requestTimeoutMs: 2500, headersTimeoutMs: 1200 });
    expect(preload.parseTimeoutEnv({ CO_NEWBIZ_REQUEST_TIMEOUT_MS: " 750 " })).toEqual({
      requestTimeoutMs: 750,
      headersTimeoutMs: 10_000,
    });
  });

  test("invalid / zero / negative / fractional / non-finite values fall back to defaults", () => {
    for (const bad of ["0", "-5", "1.5", "abc", "", "  ", "1e3", "9007199254740993", "NaN"]) {
      expect(preload.parseTimeoutEnv({ CO_NEWBIZ_REQUEST_TIMEOUT_MS: bad })).toEqual({
        requestTimeoutMs: 15_000,
        headersTimeoutMs: 10_000,
      });
      expect(preload.parseTimeoutEnv({ CO_NEWBIZ_HEADERS_TIMEOUT_MS: bad })).toEqual({
        requestTimeoutMs: 15_000,
        headersTimeoutMs: 10_000,
      });
    }
  });
});

describe("preload activation and server bounds", () => {
  test("BUN_OPTIONS preload sets server request/header timeouts on a node:http server", async () => {
    const server = await startFixture();
    expect(server.requestTimeout).toBe(REQUEST_TIMEOUT_MS);
    expect(server.headersTimeout).toBe(HEADERS_TIMEOUT_MS);
  });

  test("a stalled upload is bounded within the configured request timeout", async () => {
    const server = await startFixture();
    const observation = await probeStalledUpload(server.port, REQUEST_TIMEOUT_MS + 3_000);
    // Bounded outcome contract: a 408 response and/or socket teardown, never
    // the unbounded `no_response` observation measured before this change.
    expect(observation.outcome).not.toBe("none");
    expect(observation.elapsedMs).toBeLessThan(REQUEST_TIMEOUT_MS + 2_500);
    if (observation.outcome === "status") {
      expect(observation.status).toBe(408);
      expect(observation.raw).toContain("request_timeout");
      expect(observation.raw.toLowerCase()).toContain("connection: close");
    }
  });

  test("a complete request body still succeeds", async () => {
    const server = await startFixture();
    const res = await fetch(`http://127.0.0.1:${server.port}/echo`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ hello: "world" }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, len: 17 });
  });

  test("a streaming response longer than the request timeout is not cut", async () => {
    const server = await startFixture();
    const startedAt = Date.now();
    const res = await fetch(`http://127.0.0.1:${server.port}/stream`);
    expect(res.status).toBe(200);
    const body = await res.text();
    const elapsedMs = Date.now() - startedAt;
    expect(elapsedMs).toBeGreaterThan(REQUEST_TIMEOUT_MS);
    expect(elapsedMs).toBeLessThan(REQUEST_TIMEOUT_MS + 3_500);
    expect(body).toBe("chunk-0\nchunk-1\nchunk-2\nchunk-3\nchunk-4\n");
  });
});

describe("preload module contract", () => {
  test("require-time patch is marked and idempotent", () => {
    const http = request("node:http") as { createServer: (() => unknown) & Record<symbol, unknown> };
    expect(typeof http.createServer).toBe("function");
    expect(http.createServer[preload.PATCH_MARK]).toBe(true);
    const patched = http.createServer;
    // Re-evaluating the module must not wrap the already-patched createServer.
    delete request.cache?.[request.resolve(PRELOAD_PATH)];
    request(PRELOAD_PATH);
    expect(http.createServer).toBe(patched);
    // Calling patchHttp directly on the patched module is a no-op too.
    expect(preload.patchHttp(http, {})).toBe(false);
  });

  test("preload keeps an absolute path that resolves to the shipped file", () => {
    expect(readFileSync(PRELOAD_PATH, "utf8")).toContain("CO_NEWBIZ_REQUEST_TIMEOUT_MS");
  });
});
