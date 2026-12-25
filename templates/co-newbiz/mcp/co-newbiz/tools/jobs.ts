// @version 1.0.0
/**
 * Generic async job meta-tools (start_job / get_job / cancel_job).
 *
 * A job runs an existing registry tool in the background so a client can
 * poll without holding one long MCP request open. It does not change what a
 * tool does: the target tool's own scope check, human-only refusals, audit
 * and REST-side validation all still run through callTool. Jobs live in the
 * per-server JobManager and are scoped to the owning principal/session.
 */
import { z } from "zod";
import { MCPScopeError, defineTool, optString, requiredString } from "../define.ts";
import type { RegistryTool } from "../define.ts";

const JOB_TOOL_NAMES = new Set(["start_job", "get_job", "cancel_job"]);

function okEnvelope(data: unknown) {
  return { data, meta: {}, error: null };
}

function errorEnvelope(code: string, message: string) {
  return { data: null, meta: {}, error: { code, message } };
}

export const JOB_TOOLS: readonly RegistryTool[] = [
  defineTool({
    name: "start_job",
    description:
      "Start any read/write/generate tool as a background job and return its job_id. Poll with get_job; cancel with cancel_job. The target tool's own scope, validation and human-only refusals still apply.",
    scope: "read",
    kind: "read",
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    stageActivities: [],
    inputSchema: {
      type: "object",
      properties: {
        tool: { type: "string", description: "Name of a registered tool (not a job meta-tool)." },
        arguments: { type: "object", description: "Arguments object forwarded to the target tool." },
      },
      required: ["tool"],
    },
    args: z.object({
      tool: requiredString,
      arguments: z.record(z.string(), z.unknown()).optional(),
    }),
    handler: async (ctx, a) => {
      if (!ctx.jobs || !ctx.runTool) {
        return errorEnvelope("jobs_unavailable", "Async jobs are not available on this transport.");
      }
      if (JOB_TOOL_NAMES.has(a.tool)) {
        return errorEnvelope("invalid_arguments", "A job meta-tool cannot start another job meta-tool.");
      }
      if (ctx.hasTool && !ctx.hasTool(a.tool)) {
        return errorEnvelope("invalid_arguments", `Unknown tool: ${a.tool}`);
      }
      const needed = ctx.toolScopeFor?.(a.tool);
      if (needed && ctx.scopes && !ctx.scopes.includes(needed)) {
        throw new MCPScopeError(`Tool '${a.tool}' needs the '${needed}' scope; this token does not carry it.`);
      }
      const toolArgs = a.arguments ?? {};
      const snapshot = ctx.jobs.start({
        owner: ctx.ownerKey ?? "local",
        tool: a.tool,
        onProgress: ctx.progress,
        runner: (signal, report) => ctx.runTool!(a.tool, toolArgs, { signal, progress: report }),
      });
      return okEnvelope(snapshot);
    },
  }),
  defineTool({
    name: "get_job",
    description: "Read the status, progress, result or error of a job created by start_job in this session.",
    scope: "read",
    kind: "read",
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    stageActivities: [],
    inputSchema: {
      type: "object",
      properties: { job_id: { type: "string" } },
      required: ["job_id"],
    },
    args: z.object({ job_id: requiredString }),
    handler: async (ctx, a) => {
      if (!ctx.jobs) return errorEnvelope("jobs_unavailable", "Async jobs are not available on this transport.");
      const snapshot = ctx.jobs.get(ctx.ownerKey ?? "local", a.job_id);
      if (!snapshot) return errorEnvelope("not_found", `Unknown job: ${a.job_id}`);
      return okEnvelope(snapshot);
    },
  }),
  defineTool({
    name: "cancel_job",
    description:
      "Cancel a running job in this session. Cooperative: it aborts the target call signal; any REST-side work already started is not rolled back.",
    scope: "read",
    kind: "read",
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    stageActivities: [],
    inputSchema: {
      type: "object",
      properties: { job_id: { type: "string" } },
      required: ["job_id"],
    },
    args: z.object({ job_id: requiredString, reason: optString }),
    handler: async (ctx, a) => {
      if (!ctx.jobs) return errorEnvelope("jobs_unavailable", "Async jobs are not available on this transport.");
      const snapshot = ctx.jobs.cancel(ctx.ownerKey ?? "local", a.job_id);
      if (!snapshot) return errorEnvelope("not_found", `Unknown job: ${a.job_id}`);
      return okEnvelope(snapshot);
    },
  }),
];
