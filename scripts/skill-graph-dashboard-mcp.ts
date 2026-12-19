#!/usr/bin/env bun
// @version 1.0.0
// v1.0.0 (2026-12-19, work/skill-graph-dashboard-implementation): read-only MCP
//          stdio server over the same snapshot/model layer as the dashboard
//          (design §"MCP controls and durable weekly scheduling": "MCP exposes
//          local enrollment, consent review, payload preview, status ... over
//          the same local reporting engine" — this is the read-tools subset:
//          status, search, node/neighborhood evidence, comparison, topology,
//          history, changes, and the exploratory analytics). Read-only: no
//          enrollment/consent mutation, no upload, no filesystem writes.
//
// Transport: newline-delimited JSON-RPC 2.0 on stdin/stdout (MCP stdio).
// Configuration: DASHBOARD_ROOT (workspace root, default cwd) and optional
// DASHBOARD_PROJECTS_DIR (observed project evidence, read-only).
//
// Run: bun scripts/skill-graph-dashboard-mcp.ts

import { createInterface } from "node:readline";
import {
  defaultDashboardConfig,
  buildSnapshotKeepingLastGood,
  searchNodes,
  neighborhood,
  nodeDetail,
  compareMatrix,
  historySummary,
  changesBetweenDates,
  type DashboardSnapshot,
} from "./lib/skill-graph-dashboard-models.ts";
import {
  centralityAnalysis,
  eigenvectorCentrality,
  svdAnalysis,
  type CentralityParams,
} from "./lib/skill-graph-analytics.ts";

const SERVER_INFO = { name: "skill-graph-dashboard", version: "1.0.0" };
const PROTOCOL_VERSION = "2025-06-18";

const config = defaultDashboardConfig({
  root: process.env.DASHBOARD_ROOT || process.cwd(),
  projectsDir: process.env.DASHBOARD_PROJECTS_DIR || null,
});

let cached: DashboardSnapshot | null = null;
function getSnapshot(): DashboardSnapshot {
  const res = buildSnapshotKeepingLastGood(cached, config, {});
  if (res.snapshot) cached = res.snapshot;
  if (!res.snapshot) throw new Error(`snapshot unavailable: ${res.failure?.detail ?? "unknown failure"}`);
  return res.snapshot;
}

interface ToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

const str = (description: string) => ({ type: "string", description });
const num = (description: string) => ({ type: "number", description });
const strArray = (description: string) => ({ type: "array", items: { type: "string" }, description });

const TOOLS: ToolDef[] = [
  {
    name: "dashboard_status",
    description:
      "Snapshot id, graph counts, freshness, source coverage and retention windows for the pinned local snapshot.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "search_nodes",
    description: "Bounded search over scoped graph nodes (default 50, max 200 per page).",
    inputSchema: {
      type: "object",
      properties: {
        q: str("substring match over id/name/capability"),
        type: str("node type filter"),
        scope: str("scope filter"),
        capability: str("capability key filter"),
        page: num("1-based page"),
        perPage: num("page size 1..200"),
      },
    },
  },
  {
    name: "get_node",
    description: "Node detail with typed relationships, evidence and declared/observed status.",
    inputSchema: { type: "object", properties: { id: str("scoped node id") }, required: ["id"] },
  },
  {
    name: "get_neighborhood",
    description: "Typed, directed, bounded neighborhood (depth <= 2, maxEdges <= 500) with truncation indicators.",
    inputSchema: {
      type: "object",
      properties: {
        id: str("scoped node id"),
        depth: num("1..2"),
        direction: str("in|out|both"),
        types: strArray("edge type filter"),
        maxEdges: num("1..500"),
      },
      required: ["id"],
    },
  },
  {
    name: "compare_projects",
    description: "Project-by-capability matrix with declared, observed and version-comparison evidence.",
    inputSchema: {
      type: "object",
      properties: {
        projects: strArray("scope keys"),
        capability: str("exact capability"),
        type: str("skill|agent"),
        q: str("capability substring"),
        page: num("page"),
        perPage: num("page size 1..200"),
      },
    },
  },
  {
    name: "topology",
    description: "Hub-and-spoke topology: hubs, registered assets, typed relations and manifest declarations.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "history",
    description: "Dated fleet history series (most recent N rows), gaps and runner tickets with explicit missingness.",
    inputSchema: { type: "object", properties: { limit: num("most recent rows, default 10, max 50") } },
  },
  {
    name: "changes",
    description: "Diff between two dated rows (aggregate fleet deltas or node-level backfill diffs).",
    inputSchema: {
      type: "object",
      properties: { from: str("YYYY-MM-DD"), to: str("YYYY-MM-DD"), level: str("aggregate|nodes") },
      required: ["from", "to"],
    },
  },
  {
    name: "analytics_centrality",
    description:
      "Exploratory centrality on a relation family: PageRank (damped) or eigenvector (no damping, refused when non-unique).",
    inputSchema: {
      type: "object",
      properties: {
        method: str("pagerank|eigenvector"),
        relations: strArray("relation types"),
        direction: str("forward|reversed"),
        nodeType: str("skill|agent"),
        damping: num("PageRank damping in (0,1)"),
      },
    },
  },
  {
    name: "analytics_svd",
    description:
      "Truncated SVD of the project × capability presence matrix: explained variance, top loadings and project scores.",
    inputSchema: { type: "object", properties: { k: num("components 1..10") } },
  },
];

const TOOL_NAMES = new Set(TOOLS.map((t) => t.name));

function requireString(args: Record<string, unknown>, key: string): string {
  const v = args[key];
  if (typeof v !== "string" || !v) throw new Error(`missing required string argument: ${key}`);
  return v;
}

function callTool(name: string, args: Record<string, unknown>): unknown {
  if (!TOOL_NAMES.has(name)) throw new Error(`unknown tool: ${name}`);
  switch (name) {
    case "dashboard_status": {
      const snap = getSnapshot();
      return {
        snapshot: { id: snap.snapshotId, schemaVersion: snap.schemaVersion, builtAt: snap.builtAt },
        graph: { nodeCount: snap.nodeCount, edgeCount: snap.edgeCount, scopes: snap.scopes },
        freshness: snap.metrics.freshness,
        retention: snap.metrics.retention,
        sources: snap.sources.map((s) => ({ key: s.key, status: s.status, relativePath: s.relativePath })),
        fleet: snap.fleet,
      };
    }
    case "search_nodes": {
      const snap = getSnapshot();
      const perPage = Math.min(200, Math.max(1, Number(args.perPage ?? 50)));
      const page = Math.max(1, Number(args.page ?? 1));
      const result = searchNodes(snap, {
        q: typeof args.q === "string" ? args.q : undefined,
        type: typeof args.type === "string" ? args.type : undefined,
        scope: typeof args.scope === "string" ? args.scope : undefined,
        capability: typeof args.capability === "string" ? args.capability : undefined,
        page,
        perPage,
      });
      return {
        ...result,
        items: result.items.map((n) => ({
          id: n.id,
          type: n.type,
          name: typeof n.name === "string" ? n.name : null,
          scope: n.scope ?? null,
          layer: n.layer,
          version: n.version ?? null,
          capability:
            n.type === "skill" || n.type === "agent" ? (typeof n.capability === "string" ? n.capability : null) : null,
        })),
      };
    }
    case "get_node": {
      const snap = getSnapshot();
      const id = requireString(args, "id");
      const detail = nodeDetail(snap, id);
      if (!detail) throw new Error(`node not found in the pinned snapshot: ${id}`);
      return detail;
    }
    case "get_neighborhood": {
      const snap = getSnapshot();
      const id = requireString(args, "id");
      const depth = Math.min(2, Math.max(1, Number(args.depth ?? 1)));
      const maxEdges = Math.min(500, Math.max(1, Number(args.maxEdges ?? 120)));
      const direction = (typeof args.direction === "string" ? args.direction : "both") as "in" | "out" | "both";
      if (!["in", "out", "both"].includes(direction)) throw new Error("direction must be in|out|both");
      const types = Array.isArray(args.types) ? (args.types as unknown[]).map(String) : undefined;
      const result = neighborhood(snap, { id, depth, direction, types, maxEdges });
      if (!result) throw new Error(`node not found in the pinned snapshot: ${id}`);
      return result;
    }
    case "compare_projects": {
      const snap = getSnapshot();
      const perPage = Math.min(200, Math.max(1, Number(args.perPage ?? 50)));
      const page = Math.max(1, Number(args.page ?? 1));
      const projects = Array.isArray(args.projects) ? (args.projects as unknown[]).map(String).slice(0, 24) : undefined;
      const type = args.type === "skill" || args.type === "agent" ? args.type : undefined;
      return compareMatrix(snap, {
        projects,
        capability: typeof args.capability === "string" ? args.capability : undefined,
        type,
        q: typeof args.q === "string" ? args.q : undefined,
        page,
        perPage,
      });
    }
    case "topology": {
      const snap = getSnapshot();
      return {
        hubs: snap.hubs,
        assets: snap.assets,
        relations: snap.relations,
        manifests: Object.values(snap.manifests),
        unavailable: snap.relations.filter((r) => r.status === "unavailable").length
          ? ["delegation_route rows are explicit-unavailable: no operator routing source configured"]
          : [],
      };
    }
    case "history": {
      const snap = getSnapshot();
      const limit = Math.min(50, Math.max(1, Number(args.limit ?? 10)));
      const hs = historySummary(snap);
      return { ...hs, series: hs.series.slice(-limit) };
    }
    case "changes": {
      const snap = getSnapshot();
      const from = requireString(args, "from");
      const to = requireString(args, "to");
      const level = args.level === "nodes" ? "nodes" : "aggregate";
      const result = changesBetweenDates(snap, from, to, level);
      if (!result) throw new Error("invalid date range (expected YYYY-MM-DD)");
      if (!result.detailAvailable && !result.nodes)
        throw new Error(result.unavailableReason ?? "requested rows unavailable");
      return result;
    }
    case "analytics_centrality": {
      const snap = getSnapshot();
      const method = args.method === "eigenvector" ? "eigenvector" : "pagerank";
      const relations = Array.isArray(args.relations)
        ? (args.relations as unknown[]).map(String).slice(0, 32)
        : undefined;
      const direction = (args.direction === "reversed" ? "reversed" : "forward") as CentralityParams["direction"];
      const nodeType = args.nodeType === "skill" || args.nodeType === "agent" ? args.nodeType : undefined;
      try {
        if (method === "eigenvector")
          return eigenvectorCentrality(snap, { relationTypes: relations, direction, nodeType });
        const damping = args.damping === undefined ? 0.85 : Number(args.damping);
        if (!Number.isFinite(damping) || damping <= 0 || damping >= 1) throw new Error("damping must be in (0,1)");
        return centralityAnalysis(snap, { relationTypes: relations, direction, damping, nodeType });
      } catch (err) {
        throw new Error(`unavailable: ${(err as Error).message}`);
      }
    }
    case "analytics_svd": {
      const snap = getSnapshot();
      try {
        return svdAnalysis(snap, { k: args.k === undefined ? undefined : Number(args.k) });
      } catch (err) {
        throw new Error(`unavailable: ${(err as Error).message}`);
      }
    }
    default:
      throw new Error(`unknown tool: ${name}`);
  }
}

function writeMessage(obj: Record<string, unknown>): void {
  process.stdout.write(JSON.stringify(obj) + "\n");
}

function handleRequest(msg: Record<string, unknown>): void {
  const id = msg.id;
  const method = typeof msg.method === "string" ? msg.method : "";
  const isNotification = id === undefined || id === null;
  if (method === "notifications/initialized" || method.startsWith("notifications/")) return; // no response for notifications
  if (method === "initialize") {
    writeMessage({
      jsonrpc: "2.0",
      id,
      result: { protocolVersion: PROTOCOL_VERSION, capabilities: { tools: {} }, serverInfo: SERVER_INFO },
    });
    return;
  }
  if (method === "ping") {
    writeMessage({ jsonrpc: "2.0", id, result: {} });
    return;
  }
  if (method === "tools/list") {
    writeMessage({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
    return;
  }
  if (method === "tools/call") {
    const params = (msg.params ?? {}) as Record<string, unknown>;
    const name = typeof params.name === "string" ? params.name : "";
    const args = (params.arguments && typeof params.arguments === "object" ? params.arguments : {}) as Record<
      string,
      unknown
    >;
    try {
      const result = callTool(name, args);
      writeMessage({
        jsonrpc: "2.0",
        id,
        result: { content: [{ type: "text", text: JSON.stringify(result) }], isError: false },
      });
    } catch (err) {
      // Tool errors are reported as MCP tool results with isError (clean text, no stack).
      writeMessage({
        jsonrpc: "2.0",
        id,
        result: { content: [{ type: "text", text: (err as Error).message ?? String(err) }], isError: true },
      });
    }
    return;
  }
  if (!isNotification) {
    writeMessage({ jsonrpc: "2.0", id, error: { code: -32601, message: `method not found: ${method}` } });
  }
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("line", (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let msg: Record<string, unknown>;
  try {
    msg = JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    writeMessage({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } });
    return;
  }
  handleRequest(msg);
});
rl.on("close", () => process.exit(0));
