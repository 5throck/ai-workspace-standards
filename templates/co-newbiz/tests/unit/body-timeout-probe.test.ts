// @version 1.0.0
/**
 * Stalled-request-body probe tests (T-20261208-011). Two layers:
 *   1. pure logic — target parsing, the classification matrix (what counts as the guard
 *      firing vs the HTTP layer answering), and the one-line JSON report shape;
 *   2. a real socket against a throwaway loopback server, so "answers only after the
 *      half-close" and "answers with 408" are exercised end to end without the deployed
 *      ingress and without touching production.
 */
import { test, expect, describe, afterAll } from "bun:test";
import net from "node:net";
import { join } from "node:path";

const probe = await import("../../scripts/co-newbiz/body-timeout-probe.ts");
const REPO_ROOT = join(import.meta.dirname, "..", "..");

describe("parseTarget", () => {
  test("origin default keeps host, path and default port", () => {
    const t = probe.parseTarget("http://127.0.0.1:7749/api/auth/login");
    expect(t.secure).toBe(false);
    expect(t.host).toBe("127.0.0.1");
    expect(t.port).toBe(7749);
    expect(t.path).toBe("/api/auth/login");
    expect(t.hostHeader).toBe("127.0.0.1:7749");
  });

  test("https defaults to 443 and keeps the query string", () => {
    const t = probe.parseTarget("https://newbiz.example.org/api/admin/audit-log?limit=5");
    expect(t.secure).toBe(true);
    expect(t.port).toBe(443);
    expect(t.path).toBe("/api/admin/audit-log?limit=5");
    expect(t.hostHeader).toBe("newbiz.example.org");
  });

  test("rejects a non-http protocol", () => {
    expect(() => probe.parseTarget("ftp://example.com/x")).toThrow(/unsupported protocol/);
  });
});

describe("classifyObservation matrix", () => {
  const base = { status: null, afterHalfClose: false, peerClosed: false, connected: true, error: null };

  test("a 408 before the half-close is the documented guard", () => {
    expect(probe.classifyObservation({ ...base, status: 408 })).toBe("guard_408");
  });

  test("any other status before the half-close is an early response, not the guard", () => {
    expect(probe.classifyObservation({ ...base, status: 413 })).toBe("early_response");
  });

  test("a 400 arriving only after the half-close is the HTTP layer's bound", () => {
    expect(probe.classifyObservation({ ...base, status: 400, afterHalfClose: true })).toBe("bare_400_after_half_close");
  });

  test("a non-400 status after the half-close is still the HTTP layer", () => {
    expect(probe.classifyObservation({ ...base, status: 524, afterHalfClose: true })).toBe("response_after_half_close");
  });

  test("peer close with no status is a distinct outcome", () => {
    expect(probe.classifyObservation({ ...base, peerClosed: true })).toBe("peer_closed_no_response");
  });

  test("a reset on a connected socket is peer_reset, not a failed measurement", () => {
    expect(probe.classifyObservation({ ...base, error: "read ECONNRESET" })).toBe("peer_reset");
  });

  test("a failure before connecting is connect_failed", () => {
    expect(probe.classifyObservation({ ...base, connected: false, error: "connect ECONNREFUSED" })).toBe(
      "connect_failed",
    );
  });

  test("still-open socket with nothing arriving is no_response", () => {
    expect(probe.classifyObservation(base)).toBe("no_response");
  });
});

describe("buildReportLine", () => {
  const target = probe.parseTarget("http://127.0.0.1:7749/api/auth/login");

  test("carries exactly the documented fields, one line", () => {
    const line = probe.buildReportLine(
      target,
      { status: 400, afterHalfClose: true, peerClosed: false, connected: true, error: null },
      7000,
      3000,
      probe.PARTIAL_BODY.length,
      7010,
      new Date("2026-12-09T00:00:00.000Z"),
    );
    expect(Object.keys(line).sort()).toEqual(
      [
        "declared_body_bytes",
        "detail",
        "drip_ms",
        "elapsed_ms",
        "grace_ms",
        "http_status",
        "outcome",
        "sent_body_bytes",
        "stall_ms",
        "target",
        "ts",
      ].sort(),
    );
    expect(line.outcome).toBe("bare_400_after_half_close");
    expect(line.declared_body_bytes).toBe(probe.DECLARED_BODY_BYTES);
    expect(line.http_status).toBe(400);
    expect(line.detail).toContain("not the guard");
    expect(JSON.parse(JSON.stringify(line))).toEqual(line);
  });

  test("a 408 report names the guard", () => {
    const line = probe.buildReportLine(
      target,
      { status: 408, afterHalfClose: false, peerClosed: false, connected: true, error: null },
      5000,
      1000,
      11,
      5001,
    );
    expect(line.outcome).toBe("guard_408");
    expect(line.detail).toContain("read-timeout guard");
  });
});

// ── Real socket against a throwaway loopback server ────────────────────────

const servers: net.Server[] = [];

/** A server whose behaviour is the test: it sees a partial body and answers when told. */
function startServer(onConnection: (socket: net.Socket) => void): Promise<number> {
  return new Promise((resolve) => {
    const server = net.createServer({ allowHalfOpen: true }, (socket) => {
      socket.on("error", () => {});
      onConnection(socket);
    });
    servers.push(server);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve(typeof address === "object" && address ? address.port : 0);
    });
  });
}

afterAll(() => {
  for (const s of servers) s.close();
});

describe("measure() against a local server", () => {
  test("a server that answers 400 only after the client half-closes is bare_400_after_half_close", async () => {
    const port = await startServer((socket) => {
      // Consume the partial body so the readable side reaches EOF and 'end' fires; only
      // then answer, which is exactly the deployed origin's behaviour.
      socket.on("data", () => {});
      socket.on("end", () => socket.end("HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\n\r\n"));
    });
    const target = probe.parseTarget(`http://127.0.0.1:${port}/api/auth/login`);
    const { obs, elapsedMs } = await probe.measure(target, 150, 1000);
    expect(probe.classifyObservation(obs)).toBe("bare_400_after_half_close");
    expect(obs.status).toBe(400);
    expect(obs.afterHalfClose).toBe(true);
    expect(elapsedMs).toBeLessThan(5000);
  });

  test("a server that answers 408 without waiting is guard_408", async () => {
    const port = await startServer((socket) => {
      socket.write("HTTP/1.1 408 Request Timeout\r\nContent-Length: 0\r\n\r\n");
    });
    const target = probe.parseTarget(`http://127.0.0.1:${port}/api/auth/login`);
    const { obs } = await probe.measure(target, 150, 500);
    expect(probe.classifyObservation(obs)).toBe("guard_408");
    expect(obs.afterHalfClose).toBe(false);
  });

  test("a server that closes without answering is peer_closed_no_response", async () => {
    const port = await startServer((socket) => {
      socket.on("data", () => socket.end());
    });
    const target = probe.parseTarget(`http://127.0.0.1:${port}/api/auth/login`);
    const { obs } = await probe.measure(target, 150, 500);
    expect(probe.classifyObservation(obs)).toBe("peer_closed_no_response");
  });

  test("a server that never answers and never closes is no_response (the probe still returns)", async () => {
    const port = await startServer(() => {
      /* hold the socket open; the probe must not hang */
    });
    const target = probe.parseTarget(`http://127.0.0.1:${port}/api/auth/login`);
    const { obs } = await probe.measure(target, 100, 100);
    expect(probe.classifyObservation(obs)).toBe("no_response");
  });
});

describe("CLI contract", () => {
  const run = (args: string[]) =>
    Bun.spawnSync([process.execPath, join(REPO_ROOT, "scripts", "co-newbiz", "body-timeout-probe.ts"), ...args]);

  test("a bad protocol exits 2 and prints no JSON line", () => {
    const out = run(["--url", "ftp://example.com/api/auth/login"]);
    expect(out.exitCode).toBe(2);
    expect(out.stdout.toString().trim()).toBe("");
  });

  test("a non-positive stall exits 2", () => {
    const out = run(["--stall-ms", "0"]);
    expect(out.exitCode).toBe(2);
  });
});
