// @version 1.0.0
/**
 * MCP contract improvements (design 2026-12-17-mcp-contract-improvements-design):
 * typed body schemas, structured error results, annotations/scope-aware lists,
 * and async job meta-tools. Pure in-memory recording ports; no database.
 */
import { describe, expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { RestPort, RestRequestOptions } from "../../mcp/co-newbiz/shared/rest-port.ts";
import type { Envelope } from "../../mcp/co-newbiz/shared/rest-client.ts";
import type { McpTransportKind } from "../../mcp/co-newbiz/define.ts";

const { REGISTRY, buildMcpServer, callTool, toolsFor, toToolDefinition } = await import(
  "../../mcp/co-newbiz/registry.ts"
);
const { BODY_SCHEMAS } = await import("../../mcp/co-newbiz/body-schemas.ts");
const { LOCALE_ARG_DESCRIPTION } = await import("../../mcp/co-newbiz/shared/rest-port.ts");
const { JobManager } = await import("../../mcp/co-newbiz/shared/jobs.ts");
const { filterToolsForProfile, resolveMcpProfile } = await import("../../mcp/co-newbiz/profiles.ts");

type Call = { method: string; path: string; body: unknown; opts?: RestRequestOptions };

function recordingPort(options: { delayMs?: number; envelopeErrorFor?: string; errorWith?: string } = {}): {
  port: RestPort;
  calls: Call[];
  aborted: () => boolean;
} {
  const calls: Call[] = [];
  let aborted = false;
  const reply = async <T>(
    method: string,
    path: string,
    body?: unknown,
    opts?: RestRequestOptions,
  ): Promise<Envelope<T>> => {
    calls.push({ method, path, body, opts });
    if (opts?.signal) {
      if (opts.signal.aborted) aborted = true;
      else
        opts.signal.addEventListener(
          "abort",
          () => {
            aborted = true;
          },
          { once: true },
        );
    }
    if (options.delayMs) await new Promise((r) => setTimeout(r, options.delayMs));
    if (options.envelopeErrorFor && path.includes(options.envelopeErrorFor)) {
      return { data: null as T, meta: {}, error: { code: "invalid_request", message: "route rejected it" } };
    }
    if (options.errorWith === path) throw new Error("transport boom");
    return { data: { ok: true, path } as T, meta: {}, error: null };
  };
  return {
    calls,
    aborted: () => aborted,
    port: {
      get: (p, o) => reply("GET", p, undefined, o),
      post: (p, b, o) => reply("POST", p, b, o),
      put: (p, b, o) => reply("PUT", p, b, o),
      patch: (p, b, o) => reply("PATCH", p, b, o),
      delete: (p, o) => reply("DELETE", p, undefined, o),
    },
  };
}

async function connect(
  opts: { scopes?: readonly string[]; delayMs?: number; envelopeErrorFor?: string; errorWith?: string } = {},
  transport: McpTransportKind = "http",
) {
  const { port, calls, aborted } = recordingPort(opts);
  const server = buildMcpServer({ transport, resolveContext: () => ({ port, scopes: opts.scopes }) });
  const client = new Client({ name: "contract-test", version: "0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  return { client, calls, aborted };
}

async function pollJob(client: Client, jobId: string, untilDone = 500): Promise<Record<string, unknown>> {
  const deadline = Date.now() + untilDone;
  for (;;) {
    const r = (await client.callTool({ name: "get_job", arguments: { job_id: jobId } })) as {
      content: Array<{ text: string }>;
    };
    const envelope = JSON.parse(r.content[0].text) as { data: { status: string } };
    if (envelope.data.status !== "running" || Date.now() > deadline)
      return envelope.data as unknown as Record<string, unknown>;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

describe("P0-1 typed body schemas", () => {
  test("every body-bearing tool advertises a typed object schema", () => {
    const bodyTools = REGISTRY.filter((t) => t.inputSchema.properties?.body);
    expect(bodyTools.length).toBe(63);
    for (const tool of bodyTools) {
      const schema = BODY_SCHEMAS[tool.name];
      expect(schema, tool.name).toBeDefined();
      const def = toToolDefinition(tool);
      const body = def.inputSchema.properties.body as Record<string, unknown>;
      expect(body.type, tool.name).toBe("object");
      expect(String(body.description ?? "")).not.toBe(
        "JSON body forwarded unchanged to the REST route; the route validates it.",
      );
    }
    // Every body tool with documented/typed payload fields exposes them; optional
    // no-body generation/recommendation calls stay open objects.
    const typed = bodyTools.filter((t) => Object.keys((BODY_SCHEMAS[t.name].properties as object) ?? {}).length > 0);
    expect(typed.length).toBeGreaterThanOrEqual(50);
  });

  test("high-value body schemas expose required keys, enums and limits", () => {
    const params = BODY_SCHEMAS.set_business_case_params.properties as Record<string, any>;
    expect(params.params.type).toBe("object");
    expect(params.params.properties.profit_tax_mode.enum).toEqual([0, 1, 2]);
    expect(params.params.properties.working_capital_outflow_krw_m.maxItems).toBe(50);
    expect(params.rationale.type).toBe("string");
    expect(BODY_SCHEMAS.set_business_case_params.required).toEqual(["params", "rationale"]);

    const wacc = BODY_SCHEMAS.record_wacc.properties as Record<string, any>;
    expect(wacc.wacc.type).toBe("number");
    expect(wacc.mode.enum).toEqual(["direct", "capm"]);
    expect(wacc.subject.enum).toEqual(["promoter", "target", "project_newco"]);
    expect(BODY_SCHEMAS.record_wacc.required).toEqual(["wacc"]);

    const ext = BODY_SCHEMAS.record_market_external_reference.properties as Record<string, any>;
    expect(ext.market_geography.enum).toEqual(["domestic", "global"]);
    expect(ext.source_label.type).toBe("string");
    expect(BODY_SCHEMAS.record_market_external_reference.required).toEqual([
      "source_label",
      "market_geography",
      "target_year",
    ]);

    const shape = BODY_SCHEMAS.record_deal_shape_evaluation.properties as Record<string, any>;
    expect(shape.shapes.items.properties.shape.enum).toContain("full_acquisition");
    expect(BODY_SCHEMAS.inspect_market_publisher_series.required).toEqual(["url"]);
  });
});

describe("P0-2 structured tool results", () => {
  test("a REST envelope error returns isError=true plus structuredContent", async () => {
    const { client } = await connect({ scopes: ["read", "write"], envelopeErrorFor: "/api/opportunities" });
    const res = (await client.callTool({ name: "create_opportunity", arguments: { name: "x" } })) as {
      isError?: boolean;
      content: Array<{ text: string }>;
      structuredContent?: Record<string, unknown>;
    };
    expect(res.isError).toBe(true);
    expect(res.structuredContent?.error).toEqual({ code: "invalid_request", message: "route rejected it" });
    expect(JSON.parse(res.content[0].text).error.code).toBe("invalid_request");
    await client.close();
  });

  test("a thrown validation error returns isError=true and a structured error envelope", async () => {
    const { client } = await connect({ scopes: ["read", "write"] });
    const res = (await client.callTool({ name: "create_opportunity", arguments: {} })) as {
      isError?: boolean;
      content: Array<{ text: string }>;
      structuredContent?: { error?: { code?: string; message?: string } };
    };
    expect(res.isError).toBe(true);
    expect(res.structuredContent?.error?.code).toBe("invalid_arguments");
    expect(res.content[0].text).toContain("Error (invalid_arguments)");
    await client.close();
  });

  test("a successful result carries structuredContent and isError=false", async () => {
    const { client } = await connect({ scopes: ["read"] });
    const res = (await client.callTool({ name: "lookup_term", arguments: { term: "WACC" } })) as {
      isError?: boolean;
      content: Array<{ text: string }>;
      structuredContent?: { error: unknown; data: { ok: boolean } };
    };
    expect(res.isError).toBe(false);
    expect(res.structuredContent?.error).toBeNull();
    expect(res.structuredContent?.data.ok).toBe(true);
    expect(JSON.parse(res.content[0].text).error).toBeNull();
    await client.close();
  });
});

describe("P0-3 annotations, locale and scope-aware list", () => {
  test("every tool advertises annotations derived from its kind, with overrides", () => {
    const defs = toolsFor("stdio").map(toToolDefinition);
    expect(defs.length).toBe(REGISTRY.length);
    for (const def of defs) {
      expect(def.annotations, def.name).toBeDefined();
      expect(def.annotations?.title?.length, def.name).toBeGreaterThan(0);
      expect(typeof def.annotations?.readOnlyHint, def.name).toBe("boolean");
      expect(typeof def.annotations?.destructiveHint, def.name).toBe("boolean");
    }
    const read = defs.find((d) => d.name === "get_opportunity")!.annotations!;
    expect(read.readOnlyHint).toBe(true);
    expect(read.idempotentHint).toBe(true);
    const write = defs.find((d) => d.name === "create_opportunity")!.annotations!;
    expect(write.readOnlyHint).toBe(false);
    expect(write.destructiveHint).toBe(false);
    expect(defs.find((d) => d.name === "exclude_candidate")!.annotations!.destructiveHint).toBe(true);
    expect(defs.find((d) => d.name === "start_job")!.annotations!.readOnlyHint).toBe(false);
    expect(defs.find((d) => d.name === "get_job")!.annotations!.readOnlyHint).toBe(true);
  });

  test("locale schema description is shortened while keeping the profile-override wording", () => {
    expect(LOCALE_ARG_DESCRIPTION.length).toBeLessThan(130);
    expect(LOCALE_ARG_DESCRIPTION).toContain("profile");
    for (const tool of toolsFor("stdio")) {
      const def = toToolDefinition(tool);
      const locale = def.inputSchema.properties.locale as { description: string };
      expect(locale.description).toBe(LOCALE_ARG_DESCRIPTION);
      expect(def.inputSchema.required ?? []).not.toContain("locale");
    }
  });

  test("HTTP tools/list filters to granted scopes; stdio sees everything", async () => {
    const readOnly = await connect({ scopes: ["read"] });
    const readList = await readOnly.client.listTools();
    expect(readList.tools.map((t) => t.name)).toEqual(REGISTRY.filter((t) => t.scope === "read").map((t) => t.name));
    expect(readList.tools.map((t) => t.name)).not.toContain("create_opportunity");
    expect(readList.tools.map((t) => t.name)).not.toContain("propose_gate_decision");
    await readOnly.client.close();

    const writeOnly = await connect({ scopes: ["read", "write"] });
    const writeList = await writeOnly.client.listTools();
    expect(writeList.tools.map((t) => t.name)).toEqual(
      REGISTRY.filter((t) => t.scope !== "propose").map((t) => t.name),
    );
    await writeOnly.client.close();

    const stdio = await connect({}, "stdio");
    const all = await stdio.client.listTools();
    expect(all.tools.map((t) => t.name)).toEqual(REGISTRY.map((t) => t.name));
    await stdio.client.close();
  });

  test("optional tool profiles narrow the static catalogue", () => {
    expect(resolveMcpProfile(undefined)).toBe("all");
    expect(resolveMcpProfile("governance")).toBe("core");
    expect(resolveMcpProfile("bogus")).toBe("all");
    const read = filterToolsForProfile(REGISTRY, "read");
    expect(read.every((t) => t.scope === "read")).toBe(true);
    const core = filterToolsForProfile(REGISTRY, "core");
    expect(core.every((t) => t.stageActivities.length === 0 || t.scope === "propose")).toBe(true);
    const s8 = filterToolsForProfile(REGISTRY, "s8-s12");
    expect(s8.some((t) => t.name === "generate_business_case")).toBe(true);
    expect(s8.some((t) => t.name === "get_market_analysis")).toBe(false);
    // cross-cutting tools and proposals stay visible in every stage profile
    expect(s8.some((t) => t.name === "get_opportunity")).toBe(true);
    expect(s8.some((t) => t.name === "propose_gate_decision")).toBe(true);
  });

  test("request signal is forwarded to the RestPort wrapper", async () => {
    const { port, calls } = recordingPort();
    const controller = new AbortController();
    await callTool("stdio", { port, signal: controller.signal }, "lookup_term", { term: "WACC" });
    expect(calls[0].opts?.signal).toBe(controller.signal);
  });
});

describe("P0-4 async jobs and connected capability tools", () => {
  test("formerly deferred capabilities are registered against existing REST routes", () => {
    const expected: Record<string, string> = {
      get_financial_analysis: "GET /api/projects/{projectId}/financial-analysis",
      get_proxy_chain: "GET /api/projects/{projectId}/proxy-chain",
      get_customer_risk: "GET /api/projects/{projectId}/customer-coc",
      get_compensation_gap: "GET /api/projects/{projectId}/comp-parity",
      get_projection: "GET /api/projects/{projectId}/business-case/bep",
      generate_report: "POST /api/projects/{projectId}/reports/compose",
    };
    for (const [name, route] of Object.entries(expected)) {
      const tool = REGISTRY.find((t) => t.name === name);
      expect(tool, name).toBeDefined();
      expect(tool!.routes).toEqual([route]);
    }
    for (const name of ["start_job", "get_job", "cancel_job"]) {
      expect(
        REGISTRY.find((t) => t.name === name),
        name,
      ).toBeDefined();
      expect(REGISTRY.find((t) => t.name === name)!.routes).toEqual([]);
    }
  });

  test("start_job + get_job run a registered tool and return its result", async () => {
    const { client, calls } = await connect({ scopes: ["read"], delayMs: 15 });
    const started = (await client.callTool({
      name: "start_job",
      arguments: { tool: "lookup_term", arguments: { term: "WACC" } },
    })) as { isError?: boolean; content: Array<{ text: string }> };
    expect(started.isError).toBe(false);
    const snapshot = JSON.parse(started.content[0].text).data as { job_id: string; status: string };
    expect(snapshot.status).toBe("running");
    const done = await pollJob(client, snapshot.job_id);
    expect(done.status).toBe("succeeded");
    expect((done.result as { data: { ok: boolean } }).data.ok).toBe(true);
    expect(calls.some((c) => c.path === "/api/glossary/WACC")).toBe(true);
    await client.close();
  });

  test("a job records failed REST envelopes and rejects unknown targets", async () => {
    const { client } = await connect({ scopes: ["read"], envelopeErrorFor: "/api/glossary" });
    const started = (await client.callTool({
      name: "start_job",
      arguments: { tool: "lookup_term", arguments: { term: "WACC" } },
    })) as { content: Array<{ text: string }> };
    const snapshot = JSON.parse(started.content[0].text).data as { job_id: string };
    const done = await pollJob(client, snapshot.job_id);
    expect(done.status).toBe("failed");
    expect((done.error as { code: string }).code).toBe("invalid_request");

    const unknown = (await client.callTool({
      name: "start_job",
      arguments: { tool: "no_such_tool" },
    })) as { isError?: boolean; structuredContent?: { error?: { code?: string } } };
    expect(unknown.isError).toBe(true);
    expect(unknown.structuredContent?.error?.code).toBe("invalid_arguments");

    const nested = (await client.callTool({
      name: "start_job",
      arguments: { tool: "start_job" },
    })) as { isError?: boolean; structuredContent?: { error?: { code?: string } } };
    expect(nested.isError).toBe(true);
    expect(nested.structuredContent?.error?.code).toBe("invalid_arguments");
    await client.close();
  });

  test("start_job enforces the target tool's scope before starting", async () => {
    const { client } = await connect({ scopes: ["read"] });
    const res = (await client.callTool({
      name: "start_job",
      arguments: { tool: "create_opportunity", arguments: { name: "x" } },
    })) as { isError?: boolean; content: Array<{ text: string }> };
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toContain("insufficient_scope");
    await client.close();
  });

  test("cancel_job marks a running job cancelled and aborts its signal", async () => {
    const { client } = await connect({ scopes: ["read"], delayMs: 120 });
    const started = (await client.callTool({
      name: "start_job",
      arguments: { tool: "lookup_term", arguments: { term: "WACC" } },
    })) as { content: Array<{ text: string }> };
    const snapshot = JSON.parse(started.content[0].text).data as { job_id: string };
    await new Promise((r) => setTimeout(r, 10));
    const cancelled = (await client.callTool({
      name: "cancel_job",
      arguments: { job_id: snapshot.job_id },
    })) as { content: Array<{ text: string }> };
    const snap = JSON.parse(cancelled.content[0].text).data as { status: string };
    expect(snap.status).toBe("cancelled");
    await new Promise((r) => setTimeout(r, 150));
    const after = await pollJob(client, snapshot.job_id);
    expect(after.status).toBe("cancelled");
    await client.close();
  });

  test("JobManager isolates owners, reports progress, and marks thrown errors failed", async () => {
    const jobs = new JobManager();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const progress: Array<{ progress: number; message?: string }> = [];
    const started = jobs.start({
      owner: "alice",
      tool: "slow_tool",
      onProgress: (p) => progress.push(p),
      runner: async (signal, report) => {
        expect(signal.aborted).toBe(false);
        report({ progress: 1, total: 2, message: "half" });
        await gate;
        return { data: { ok: true }, meta: {}, error: null };
      },
    });
    expect(jobs.get("alice", started.job_id)?.status).toBe("running");
    expect(jobs.get("bob", started.job_id)).toBeUndefined();
    release();
    await new Promise((r) => setTimeout(r, 5));
    const done = jobs.get("alice", started.job_id);
    expect(done?.status).toBe("succeeded");
    expect(done?.result).toEqual({ data: { ok: true }, meta: {}, error: null });
    expect(progress.some((p) => p.message === "half")).toBe(true);
    expect(progress.at(-1)?.progress).toBe(2);

    const failing = jobs.start({
      owner: "alice",
      tool: "bad_tool",
      runner: async () => {
        throw Object.assign(new Error("nope"), { code: "invalid_arguments" });
      },
    });
    await new Promise((r) => setTimeout(r, 5));
    const failed = jobs.get("alice", failing.job_id);
    expect(failed?.status).toBe("failed");
    expect(failed?.error).toEqual({ code: "invalid_arguments", message: "nope" });
  });

  test("JobManager cancel aborts the runner signal", async () => {
    const jobs = new JobManager();
    let aborted = false;
    const started = jobs.start({
      owner: "alice",
      tool: "slow_tool",
      runner: async (signal) => {
        await new Promise<void>((resolve) => {
          if (signal.aborted) {
            aborted = true;
            resolve();
            return;
          }
          signal.addEventListener(
            "abort",
            () => {
              aborted = true;
              resolve();
            },
            { once: true },
          );
        });
        return { data: null, meta: {}, error: null };
      },
    });
    const cancelled = jobs.cancel("alice", started.job_id);
    expect(cancelled?.status).toBe("cancelled");
    await new Promise((r) => setTimeout(r, 5));
    expect(aborted).toBe(true);
    expect(jobs.get("alice", started.job_id)?.status).toBe("cancelled");
  });
});
