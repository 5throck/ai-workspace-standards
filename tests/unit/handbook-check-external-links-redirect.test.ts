/**
 * Unit tests for templates/common/scripts/handbook/check-external-links.ts
 * (T-20261213-001).
 *
 * The defect: the transport module was selected ONCE from the initial URL
 * (`const transport = parsed.protocol === "https:" ? https : http;`), so a
 * redirect that crossed http<->https kept fetching with the first hop's module
 * and reported a live link as broken. The fix selects the transport per
 * request from the URL being fetched and keeps a short sanitized failure
 * reason plus the failing hop instead of a bare "ERROR".
 *
 * XR-T1  transportFor maps each protocol to its Node module (and rejects others)
 * XR-T2  source guard — no single upfront transport selection remains
 * XR-T3  sanitizeNetworkError prefers the code, strips URLs, caps length
 * XR-T4  a same-protocol http redirect still resolves to the final 200
 * XR-T5  a refused connection reports ERROR with a sanitized reason and the hop
 *
 * @version 1.0.0
 */
import { afterAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { resolve } from "node:path";
import {
  checkUrl,
  sanitizeNetworkError,
  transportFor,
} from "../../templates/common/scripts/handbook/check-external-links.ts";

const SCRIPT = resolve(import.meta.dir, "../../templates/common/scripts/handbook/check-external-links.ts");

const SERVERS: Array<{ close(): void }> = [];

afterAll(() => {
  for (const server of SERVERS) server.close();
});

function listen(handler: http.RequestListener): Promise<string> {
  return new Promise((resolveUrl, reject) => {
    const server = http.createServer(handler);
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (address === null || typeof address === "string") {
        reject(new Error("server did not bind a port"));
        return;
      }
      SERVERS.push({ close: () => server.close() });
      resolveUrl(`http://127.0.0.1:${address.port}`);
    });
  });
}

function openClosedPort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const server = http.createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (address === null || typeof address === "string") {
        reject(new Error("server did not bind a port"));
        return;
      }
      const { port } = address;
      server.close(() => resolvePort(port));
    });
  });
}

describe("XR-T1 — transportFor", () => {
  test("selects the module that matches the protocol", () => {
    expect(transportFor("https:")?.request).toBe(https.request as unknown);
    expect(transportFor("http:")?.request).toBe(http.request as unknown);
  });

  test("an unsupported protocol selects no transport", () => {
    expect(transportFor("ftp:")).toBeNull();
    expect(transportFor("")).toBeNull();
  });
});

describe("XR-T2 — the transport is chosen per request", () => {
  test("no upfront selection from the initial URL remains", () => {
    const source = readFileSync(SCRIPT, "utf8");
    // The bug shape: one transport bound before the request loop.
    expect(source).not.toContain('const transport = parsed.protocol === "https:" ? https : http;');
    // The fix: the selection happens from the URL being requested.
    expect(source).toContain("const transport = transportFor(urlObj.protocol);");
  });
});

describe("XR-T3 — sanitizeNetworkError", () => {
  test("prefers the stable error code", () => {
    expect(sanitizeNetworkError(Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:9"), { code: "ECONNREFUSED" }))).toBe(
      "ECONNREFUSED",
    );
  });

  test("strips URLs (credentials) and control characters from a message", () => {
    const reason = sanitizeNetworkError(
      new Error("failed to fetch https://user:secret@example.com/a?token=abc\u0007 with headers"),
    );
    expect(reason).not.toContain("user:secret");
    expect(reason).not.toContain("token=abc");
    expect(reason).toContain("<url>");
    expect(reason).not.toContain("\u0007");
  });

  test("caps the reason length", () => {
    const reason = sanitizeNetworkError("x".repeat(400));
    expect(reason.length).toBeLessThanOrEqual(121); // 120 chars + the ellipsis
  });

  test("a non-Error, non-string value degrades to a constant", () => {
    expect(sanitizeNetworkError(undefined)).toBe("unknown error");
  });
});

describe("XR-T4 — same-protocol redirect behavior is unchanged", () => {
  test("an http 302 to http resolves to the final 200", async () => {
    const base = await listen((req, res) => {
      if (req.url === "/start") {
        res.writeHead(302, { Location: "/final" });
        res.end();
        return;
      }
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end("<p>ok</p>");
    });

    const outcome = await checkUrl(`${base}/start`);
    expect(typeof outcome.status).toBe("number");
    expect(outcome.status).toBe(200);
    // The hop that redirected is still recorded in the chain.
    expect(outcome.redirectChain).toContain(`${base}/start → 302`);
  });
});

describe("XR-T5 — failures keep a sanitized reason and the failing hop", () => {
  test("a refused connection reports ERROR with a reason naming the hop", async () => {
    // Bind then close, so the port provably has no listener.
    const port = await openClosedPort();
    const url = `http://127.0.0.1:${port}/gone`;

    const outcome = await checkUrl(url);
    expect(outcome.status).toBe("ERROR");
    if (outcome.status === "ERROR") {
      expect(outcome.reason.length).toBeGreaterThan(0);
      expect(outcome.reason).not.toContain("https://");
      expect(outcome.redirectChain).toContain(url);
    }
  });
});
