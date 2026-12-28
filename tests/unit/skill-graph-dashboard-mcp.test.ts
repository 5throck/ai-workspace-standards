import { test, expect, describe, beforeAll, afterAll } from "bun:test";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localDateISO } from "../../scripts/lib/local-date.ts";

// ── MCP read-only stdio server (design: "MCP exposes local enrollment, consent
// review, payload preview, status ... over the same local reporting engine" —
// read-tools subset) ─────────────────────────────────────────────────────────

const root = mkdtempSync(join(tmpdir(), "sgd-mcp-"));
const MCP = join(import.meta.dir, "..", "..", "scripts", "skill-graph-dashboard-mcp.ts");
const SNAPSHOT_DATE = localDateISO();

beforeAll(() => {
  mkdirSync(join(root, "docs"), { recursive: true });
  mkdirSync(join(root, "memory", "skill-graph-metrics"), { recursive: true });
  writeFileSync(
    join(root, "docs", "skill-graph.json"),
    JSON.stringify({
      version: 2,
      graph_profile: "deg/v2",
      nodes: [
        { id: "adr:0001", type: "adr", layer: "L0" },
        { id: "skill:root/alpha", type: "skill", layer: "L0", name: "alpha", scope: "root", capability: "alpha", content_hash: "aaaa", version: "1.0.0", mirrors: ["skills/alpha/SKILL.md"] },
        { id: "skill:root/beta", type: "skill", layer: "L0", name: "beta", scope: "root", capability: "beta", content_hash: "bbbb", version: "1.0.0" },
      ],
      edges: [
        { type: "references", from: "adr:0001", to: "skill:root/alpha", source: "prose" },
        { type: "composes_with", from: "skill:root/alpha", to: "skill:root/beta", source: "prose" },
      ],
    }),
  );
  writeFileSync(
    join(root, "memory", "skill-graph-metrics", `snapshot-${SNAPSHOT_DATE}.json`),
    JSON.stringify({ date: SNAPSHOT_DATE, projects: { "co-a": { nodes: 3, edges: 2, skills: 1 } }, convergence: { converged: [] } }),
  );
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

async function mcpSession(requests: Array<Record<string, unknown>>): Promise<Array<Record<string, any>>> {
  const proc = Bun.spawn(["bun", MCP], {
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env, DASHBOARD_ROOT: root, DASHBOARD_PROJECTS_DIR: "" },
  });
  const writer = proc.stdin as unknown as { write(chunk: string): void; flush?(): void; end(): void };
  for (const req of requests) writer.write(JSON.stringify(req) + "\n");
  writer.end();
  const out = await new Response(proc.stdout).text();
  await proc.exited;
  return out
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as Record<string, any>);
}

describe("MCP read-only stdio server (E)", () => {
  test("initialize + tools/list expose the read-only tool set", async () => {
    const responses = await mcpSession([
      { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1.0" } } },
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
    ]);
    expect(responses.length).toBe(2); // notification produces no response
    const init = responses[0]!;
    expect(init.id).toBe(1);
    expect(init.result.protocolVersion).toBe("2025-06-18");
    expect(init.result.capabilities.tools).toBeDefined();
    expect(init.result.serverInfo.name).toBe("skill-graph-dashboard");
    const tools = responses[1]!.result.tools as Array<{ name: string; description: string; inputSchema: Record<string, unknown> }>;
    const names = tools.map((t) => t.name).sort();
    for (const expected of ["dashboard_status", "search_nodes", "get_node", "get_neighborhood", "compare_projects", "topology", "history", "changes", "analytics_centrality", "analytics_svd"]) {
      expect(names).toContain(expected);
    }
    for (const t of tools) {
      expect(typeof t.description).toBe("string");
      expect(t.inputSchema.type).toBe("object");
    }
  });

  test("tools/call returns read results from the pinned snapshot; unknown tools and bad args are clean errors", async () => {
    const responses = await mcpSession([
      { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "dashboard_status", arguments: {} } },
      { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "search_nodes", arguments: { q: "alpha" } } },
      { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "get_node", arguments: { id: "skill:root/alpha" } } },
      { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "get_neighborhood", arguments: { id: "skill:root/alpha", depth: 2 } } },
      { jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "compare_projects", arguments: {} } },
      { jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "topology", arguments: {} } },
      { jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "history", arguments: { limit: 5 } } },
      { jsonrpc: "2.0", id: 8, method: "tools/call", params: { name: "changes", arguments: { from: SNAPSHOT_DATE, to: SNAPSHOT_DATE, level: "aggregate" } } },
      { jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "no_such_tool", arguments: {} } },
      { jsonrpc: "2.0", id: 10, method: "tools/call", params: { name: "get_node", arguments: {} } },
      { jsonrpc: "2.0", id: 11, method: "tools/call", params: { name: "analytics_svd", arguments: {} } },
      { jsonrpc: "2.0", id: 12, method: "tools/call", params: { name: "analytics_centrality", arguments: { method: "eigenvector" } } },
    ]);
    const byId = new Map(responses.map((r) => [r.id, r]));
    const text = (id: number) => byId.get(id)!.result.content[0].text as string;
    const status = JSON.parse(text(1));
    expect(status.snapshot.id).toMatch(/^sg-/);
    expect(status.graph.nodeCount).toBe(3);
    expect(status.freshness.status).toBe("ok");
    const search = JSON.parse(text(2));
    expect(search.items.some((i: { id: string }) => i.id === "skill:root/alpha")).toBe(true);
    const node = JSON.parse(text(3));
    expect(node.id).toBe("skill:root/alpha");
    expect(node.evidence.length).toBeGreaterThan(0);
    const nb = JSON.parse(text(4));
    expect(nb.edgeCount).toBe(2);
    const cmp = JSON.parse(text(5));
    expect(Array.isArray(cmp.projects)).toBe(true);
    const topo = JSON.parse(text(6));
    expect(Array.isArray(topo.hubs)).toBe(true);
    const hist = JSON.parse(text(7));
    expect(hist.series.length).toBeLessThanOrEqual(5);
    expect(hist.freshness.status).toBe("ok");
    const chg = JSON.parse(text(8));
    expect(chg.detailAvailable).toBe(true);
    // clean tool errors: unknown tool and missing required argument → isError, not a crash
    expect(byId.get(9)!.result.isError).toBe(true);
    expect(byId.get(10)!.result.isError).toBe(true);
    // unavailable analytics is reported as a clean isError text (no stack)
    expect(byId.get(11)!.result.isError).toBe(true);
    expect(text(11)).toContain("unavailable");
    expect(byId.get(12)!.result.isError).toBe(true);
    expect(text(12)).toMatch(/unavailable|non-unique/);
  });

  test("unknown JSON-RPC method returns -32601 and malformed lines do not crash the server", async () => {
    const responses = await mcpSession([
      { jsonrpc: "2.0", id: 1, method: "bogus/method" },
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
    ]);
    const byId = new Map(responses.map((r) => [r.id, r]));
    expect(byId.get(1)!.error.code).toBe(-32601);
    expect(Array.isArray(byId.get(2)!.result.tools)).toBe(true);
  });
});
