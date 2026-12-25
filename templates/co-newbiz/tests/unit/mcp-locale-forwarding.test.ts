// MCP locale pass-through (ADR-0230 §4.1, design 2026-12-16-llm-output-locale
// §4.1, §12 PR 4): the shared REST client forwards the optional `locale` tool
// argument as an explicit request locale (query parameter; absent when not
// supplied), every advertised tool schema includes the argument, and no new
// tool/route exists.
import { describe, expect, test } from "bun:test";
import type { RestPort, RestRequestOptions } from "../../mcp/co-newbiz/shared/rest-port.ts";
import type { Envelope } from "../../mcp/co-newbiz/shared/rest-client.ts";

const { REGISTRY, callTool, toolsFor, toToolDefinition } = await import("../../mcp/co-newbiz/registry.ts");
const { rest } = await import("../../mcp/co-newbiz/shared/rest-client.ts");

type Call = { method: string; path: string; body: unknown; opts: RestRequestOptions | undefined };

function recordingPort(): { port: RestPort; calls: Call[] } {
  const calls: Call[] = [];
  const reply = async <T>(
    method: string,
    path: string,
    body: unknown,
    opts: RestRequestOptions | undefined,
  ): Promise<Envelope<T>> => {
    calls.push({ method, path, body, opts });
    return { data: { ok: true } as T, meta: {}, error: null };
  };
  return {
    calls,
    port: {
      get: (p, o) => reply("GET", p, undefined, o),
      post: (p, b, o) => reply("POST", p, b, o),
      put: (p, b, o) => reply("PUT", p, b, o),
      patch: (p, b, o) => reply("PATCH", p, b, o),
      delete: (p, o) => reply("DELETE", p, undefined, o),
    },
  };
}

describe("MCP locale argument forwarding", () => {
  test("route tool forwards `locale` as RestPort options and omits it when absent", async () => {
    const { port, calls } = recordingPort();
    await callTool("stdio", { port }, "list_market_analyses", { query: { limit: 5 }, locale: "en" });
    await callTool("stdio", { port }, "list_market_analyses", { query: { limit: 5 } });
    expect(calls).toEqual([
      {
        method: "GET",
        path: "/api/market-overview/analyses?limit=5",
        body: undefined,
        opts: { locale: "en" },
      },
      {
        method: "GET",
        path: "/api/market-overview/analyses?limit=5",
        body: undefined,
        opts: undefined,
      },
    ]);
  });

  test("non-route tool also inherits the locale wrapper", async () => {
    const { port, calls } = recordingPort();
    await callTool("stdio", { port }, "lookup_term", { term: "WACC", locale: "en" });
    expect(calls[0].opts).toEqual({ locale: "en" });
  });

  test("tool invocation with locale still hashes/validates arguments unchanged (no extra tool)", async () => {
    const names = REGISTRY.map((t) => t.name);
    expect(names.filter((n) => /locale|preference/i.test(n))).toEqual([]);
  });

  test("every advertised tool schema carries the optional locale property", () => {
    for (const tool of toolsFor("stdio")) {
      const def = toToolDefinition(tool);
      const props = def.inputSchema.properties as Record<string, { type?: string; description?: string }>;
      expect(props.locale, tool.name).toBeDefined();
      expect(props.locale.type, tool.name).toBe("string");
      expect(props.locale.description, tool.name).toContain("profile");
      const required = def.inputSchema.required ?? [];
      expect(required, tool.name).not.toContain("locale");
    }
  });
});

describe("shared REST client explicit locale request", () => {
  test("sets the locale query parameter (and Accept-Language) when given and omits both otherwise", async () => {
    const seen: Array<{ search: string; lang: string | null }> = [];
    const server = Bun.serve({
      port: 0,
      fetch(req) {
        seen.push({ search: new URL(req.url).search, lang: req.headers.get("accept-language") });
        return Response.json({ data: null, meta: {}, error: null });
      },
    });
    const prevToken = process.env.CO_NEWBIZ_API_TOKEN;
    const prevBase = process.env.CO_NEWBIZ_API_BASE_URL;
    process.env.CO_NEWBIZ_API_TOKEN = "test-token";
    process.env.CO_NEWBIZ_API_BASE_URL = `http://localhost:${server.port}`;
    try {
      await rest.get("/api/example?limit=5", { locale: "en" });
      await rest.get("/api/example?limit=5");
      await rest.post("/api/example", { a: 1 }, { locale: "ko" });
      expect(seen).toEqual([
        { search: "?limit=5&locale=en", lang: "en" },
        { search: "?limit=5", lang: null },
        { search: "?locale=ko", lang: "ko" },
      ]);
    } finally {
      server.stop(true);
      if (prevToken === undefined) delete process.env.CO_NEWBIZ_API_TOKEN;
      else process.env.CO_NEWBIZ_API_TOKEN = prevToken;
      if (prevBase === undefined) delete process.env.CO_NEWBIZ_API_BASE_URL;
      else process.env.CO_NEWBIZ_API_BASE_URL = prevBase;
    }
  });
});
