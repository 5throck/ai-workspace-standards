/** Tool definitions and dispatch. */
import { join } from "node:path";
import type { WorkspaceConfig } from "./config";
import { ContainerFileBackend, type FileBackend } from "./files";
import { JobStore } from "./jobs";
import { linkUrl } from "./links";
import { loadTeam, verifyBundle } from "./manifest";
import type { ToolContext, ToolDef, ToolResult } from "./mcp";
import { ensureWorkspace, parseToolPath, ToolError, type WorkspaceDirs } from "./paths";
import { runTool, type RunRequest, type RunResult } from "./runner";
import { checkScriptPolicy } from "./script-policy";

export const MAX_CODE_BYTES = 64 * 1024;
const MAX_ARGS = 64;
const MAX_ARG_CHARS = 4096;
const MAX_ARGS_TOTAL = 30_000;

const FOLDERS =
  "Folders: inputs/ (uploads), output/ (results of this conversation), shared/ (files kept across conversations), team/ (read only). " +
  "Edited and regenerated messages share this folder; a forked or duplicated conversation starts empty. " +
  "A file attached to the chat does not reach the workspace.";

/** An object with only the named keys. An unknown key (such as `file`) is refused, not ignored. */
function fields(args: unknown, allowed: string[]): Record<string, unknown> {
  if (typeof args !== "object" || args === null || Array.isArray(args)) throw new ToolError("arguments must be an object");
  const extra = Object.keys(args).find((k) => !allowed.includes(k));
  if (extra !== undefined) throw new ToolError(`unknown argument: ${extra.slice(0, 40)}. Allowed: ${allowed.join(", ")}`);
  return args as Record<string, unknown>;
}

function text(o: Record<string, unknown>, key: string): string {
  if (typeof o[key] !== "string") throw new ToolError(`${key} must be a string`);
  return o[key] as string;
}

function argList(v: unknown): string[] {
  if (v === undefined) return [];
  const bad = () => new ToolError(`args must be at most ${MAX_ARGS} strings of at most ${MAX_ARG_CHARS} characters`);
  if (!Array.isArray(v) || v.length > MAX_ARGS) throw bad();
  if (!v.every((a) => typeof a === "string" && a.length <= MAX_ARG_CHARS && !a.includes("\0"))) throw bad();
  if (v.join("").length > MAX_ARGS_TOTAL) throw new ToolError("args are too long together");
  return v as string[];
}

const object = (properties: Record<string, object>, required: string[] = []) => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});
const str = (description: string) => ({ type: "string", description });
const argsSchema = { type: "array", items: { type: "string" }, description: "Command line arguments" };

export function createTools(
  cfg: WorkspaceConfig,
  deps: { run?: (cfg: WorkspaceConfig, r: RunRequest) => Promise<RunResult>; backend?: FileBackend; jobs?: JobStore } = {},
): ToolDef[] {
  const run = deps.run ?? runTool;
  const backend = deps.backend ?? new ContainerFileBackend(cfg, run);
  let store = deps.jobs;
  const jobs = () => (store ??= new JobStore(join(cfg.dataDir, "workspace-server.db"), run, cfg));

  const open = async (ctx: ToolContext): Promise<{ dirs: WorkspaceDirs; team: ReturnType<typeof loadTeam> }> => {
    const dirs = await ensureWorkspace(cfg, ctx.caller);
    const team = loadTeam(cfg, ctx.caller.variant);
    return { dirs: { ...dirs, team: team?.dir }, team };
  };

  const execute = async (
    ctx: ToolContext,
    dirs: WorkspaceDirs,
    req: Pick<RunRequest, "kind" | "argv" | "stdin">,
    hash: string,
    jobTool: string,
  ): Promise<ToolResult> => {
    const r = await run(cfg, { ...req, dirs, teamDir: dirs.team ?? "", timeoutMs: cfg.toolTimeoutMs, signal: ctx.signal });
    const status = r.cancelled
      ? "cancelled"
      : r.timedOut
        ? `stopped after ${cfg.toolTimeoutMs / 1000} seconds; use ${jobTool} for longer work`
        : `exit code: ${r.exitCode}`;
    const parts = [status, ...(r.truncated ? ["(output truncated: only the end of each stream is shown)"] : [])];
    if (r.quota) parts.push(r.quota);
    if (r.stdout) parts.push("--- stdout ---", r.stdout);
    if (r.stderr) parts.push("--- stderr ---", r.stderr);
    return {
      text: parts.join("\n"),
      isError: r.cancelled || r.timedOut || r.exitCode !== 0 || r.quota !== undefined,
      audit: { hash, exitCode: r.exitCode },
    };
  };

  const scriptSchema = object({ script: str("Script path under team/, such as scripts/co-consult/md-to-report.ts"), args: argsSchema }, ["script"]);
  const codeSchema = object(
    { language: { type: "string", enum: ["bun", "python"] }, code: str("Source code, at most 64 KiB"), args: argsSchema },
    ["language", "code"],
  );
  const jobSchema = object({ jobId: str("Job id from a start tool") }, ["jobId"]);

  const prepareScript = async (args: unknown, ctx: ToolContext) => {
    const a = fields(args, ["script", "args"]);
    const script = text(a, "script");
    const argv = argList(a.args);
    const { dirs, team } = await open(ctx);
    if (!team) throw new ToolError("no team scripts are installed for this team");
    const verify = () => verifyBundle(team.dir, team.manifest, script);
    const { sha256 } = await verify();
    checkScriptPolicy(team.manifest.variant, script, argv);
    return { dirs, verify, hash: sha256, req: { kind: "script" as const, argv: [script, ...argv] } };
  };

  const prepareCode = async (args: unknown, ctx: ToolContext) => {
    const a = fields(args, ["language", "code", "args"]);
    const language = text(a, "language");
    if (language !== "bun" && language !== "python") throw new ToolError('language must be "bun" or "python"');
    const code = text(a, "code");
    if (!code || Buffer.byteLength(code) > MAX_CODE_BYTES) throw new ToolError("code must be 1 byte to 64 KiB");
    const argv = argList(a.args);
    const { dirs } = await open(ctx);
    const hash = new Bun.CryptoHasher("sha256").update(code).digest("hex");
    return { dirs, verify: undefined, hash, req: { kind: "code" as const, argv: [language, ...argv], stdin: code } };
  };

  const startJob = (ctx: ToolContext, p: Awaited<ReturnType<typeof prepareScript | typeof prepareCode>>): ToolResult => {
    const { jobId } = jobs().start(ctx.caller, { ...p.req, dirs: p.dirs, teamDir: p.dirs.team ?? "", hash: p.hash, verify: p.verify });
    return { text: `job ${jobId} started. Ask get_job for its state.`, audit: { hash: p.hash } };
  };

  const tools: ToolDef[] = [
    {
      name: "list_files",
      description: `List files in the workspace. ${FOLDERS}`,
      inputSchema: object({ path: str('Folder such as "output", "shared" or "team". Omit for inputs, output and shared.') }),
      async run(args, ctx) {
        const a = fields(args, ["path"]);
        const path = a.path === undefined ? "" : text(a, "path");
        const entries = await backend.list((await open(ctx)).dirs, path, ctx.signal);
        return { text: entries.join("\n") || "(no files)" };
      },
    },
    {
      name: "read_file",
      description: `Read a text file from the workspace. Above 256 KiB, pass from and to (line numbers). ${FOLDERS}`,
      inputSchema: object(
        { path: str("File path, such as output/report.md"), from: { type: "integer", minimum: 1 }, to: { type: "integer", minimum: 1 } },
        ["path"],
      ),
      async run(args, ctx) {
        const a = fields(args, ["path", "from", "to"]);
        const path = text(a, "path");
        let range: { from: number; to: number } | undefined;
        if (a.from !== undefined || a.to !== undefined) {
          const from = a.from ?? 1;
          const to = a.to ?? Number.MAX_SAFE_INTEGER;
          if (!Number.isInteger(from) || !Number.isInteger(to) || (from as number) < 1 || (to as number) < (from as number)) {
            throw new ToolError("from and to must be line numbers with from <= to");
          }
          range = { from: from as number, to: to as number };
        }
        const r = await backend.read((await open(ctx)).dirs, path, range, ctx.signal);
        const head = range
          ? `${path}: lines ${range.from}-${Math.min(range.to, r.totalLines)} of ${r.totalLines}`
          : `${path}: ${r.totalLines} lines`;
        return { text: `${head}\n${r.text}` };
      },
    },
    {
      name: "write_file",
      description: `Write a text file under output/ or shared/. The whole file is replaced. ${FOLDERS}`,
      inputSchema: object({ path: str("File path under output/ or shared/"), content: str("File content") }, ["path", "content"]),
      async run(args, ctx) {
        const a = fields(args, ["path", "content"]);
        const path = text(a, "path");
        const r = await backend.write((await open(ctx)).dirs, path, text(a, "content"), ctx.signal);
        return { text: `wrote ${r.bytes} bytes to ${path}` };
      },
    },
    {
      name: "run_script",
      description:
        `Run one of the team's own scripts by name, without network access. The working directory is this conversation's folder. ` +
        `Only reviewed scripts and arguments run; a refusal says so. For new code use run_code. ${FOLDERS}`,
      inputSchema: scriptSchema,
      async run(args, ctx) {
        const p = await prepareScript(args, ctx);
        return execute(ctx, p.dirs, p.req, p.hash, "start_script_job");
      },
    },
    {
      name: "run_code",
      description:
        `Run Bun (TypeScript) or Python code that you write, without network access. Put the code itself in "code"; ` +
        `a file name is not accepted. The working directory is this conversation's folder. ${FOLDERS}`,
      inputSchema: codeSchema,
      async run(args, ctx) {
        const p = await prepareCode(args, ctx);
        return execute(ctx, p.dirs, p.req, p.hash, "start_code_job");
      },
    },
    {
      name: "start_script_job",
      description: `Run a team script in the background, for work above the time limit of run_script. Returns a job id. ${FOLDERS}`,
      inputSchema: scriptSchema,
      async run(args, ctx) {
        return startJob(ctx, await prepareScript(args, ctx));
      },
    },
    {
      name: "start_code_job",
      description: `Run your own code in the background, for work above the time limit of run_code. Returns a job id. ${FOLDERS}`,
      inputSchema: codeSchema,
      async run(args, ctx) {
        return startJob(ctx, await prepareCode(args, ctx));
      },
    },
    {
      name: "get_job",
      description: "State of a job of this conversation; when it has ended, the end of its output and the files in output/.",
      inputSchema: jobSchema,
      async run(args, ctx) {
        const view = jobs().get(ctx.caller, text(fields(args, ["jobId"]), "jobId"));
        if (!view) return { text: "job not found", isError: true };
        const parts = [`state: ${view.state}${view.reason ? ` (${view.reason})` : ""}`];
        if (view.files.length) parts.push(`files: ${view.files.join(", ")}`);
        if (view.outputTail) parts.push("--- output ---", view.outputTail);
        return { text: parts.join("\n") };
      },
    },
    {
      name: "cancel_job",
      description: "Stop a waiting or running job of this conversation.",
      inputSchema: jobSchema,
      async run(args, ctx) {
        const id = text(fields(args, ["jobId"]), "jobId");
        if (jobs().cancel(ctx.caller, id)) return { text: "the job was cancelled" };
        const view = jobs().get(ctx.caller, id);
        return { text: view ? `the job is already ${view.state}` : "job not found", isError: true };
      },
    },
    {
      name: "share_file",
      description:
        "Return a download link for one file under inputs/, output/ or shared/. The link lasts 10 minutes. " +
        "Give the user the returned link exactly as written; never write a link yourself.",
      inputSchema: object({ path: str("File path, such as output/report.docx") }, ["path"]),
      async run(args, ctx) {
        const path = text(fields(args, ["path"]), "path");
        if (parseToolPath(path, "read").root === "team") throw new ToolError("team files cannot be shared");
        const { dirs } = await open(ctx);
        if (!(await backend.list(dirs, path, ctx.signal)).includes(path)) throw new ToolError(`${path}: no such file`);
        const url = linkUrl(cfg, { op: "get", key: dirs.key, conversationId: ctx.caller.conversationId, path });
        return { text: `Download link for ${path} (valid for 10 minutes): ${url}` };
      },
    },
    {
      name: "import_upload",
      description:
        "Return a link to an upload page. Use it when the user wants a file in the workspace: a file attached to the chat does not reach it. " +
        "Give the user the returned link exactly as written. Uploaded files appear under inputs/.",
      inputSchema: object({}),
      async run(args, ctx) {
        fields(args, []);
        const { dirs } = await open(ctx);
        const url = linkUrl(cfg, { op: "put", key: dirs.key, conversationId: ctx.caller.conversationId, path: "inputs" });
        return { text: `Upload page (valid for 10 minutes): ${url}\nAfter the upload the files are under inputs/.` };
      },
    },
  ];
  // A refusal is a result the model can read, not a server failure.
  return tools.map((tool) => ({
    ...tool,
    run: async (args: unknown, ctx: ToolContext): Promise<ToolResult> => {
      try {
        return await tool.run(args, ctx);
      } catch (e) {
        if (e instanceof ToolError) return { text: e.message, isError: true };
        throw e;
      }
    },
  }));
}
