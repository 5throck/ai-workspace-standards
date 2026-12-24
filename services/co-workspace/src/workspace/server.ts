/** HTTP entry of the workspace server. Two listeners: MCP for LibreChat, which is never
 * published, and the signed links, which the user's browser opens. */
import { join } from "node:path";
import { reapOrphanedTools } from "../reaper";
import { openAudit } from "./audit";
import { loadWorkspaceConfig, type WorkspaceConfig } from "./config";
import { ContainerFileBackend } from "./files";
import { JobStore } from "./jobs";
import { createLinkHandler, MAX_UPLOAD_TOTAL_BYTES } from "./links";
import { createHandler } from "./mcp";
import { runTool } from "./runner";
import { createTools } from "./tools";

export function startWorkspaceServer(cfg: WorkspaceConfig) {
  const database = join(cfg.dataDir, "workspace-server.db");
  const audit = openAudit(database);
  const backend = new ContainerFileBackend(cfg);
  const jobs = new JobStore(database, runTool, cfg, { audit });
  const interrupted = jobs.recover();
  if (interrupted) console.warn(`[workspace] ${interrupted} job(s) interrupted by the restart`);
  const mcp = createHandler(cfg, createTools(cfg, { backend, jobs }), audit);
  const link = createLinkHandler(cfg, backend, audit);
  const health = () => Response.json({ ok: true });
  const links = Bun.serve({
    hostname: cfg.linkHost,
    port: cfg.linkPort,
    maxRequestBodySize: MAX_UPLOAD_TOTAL_BYTES + 1024 * 1024,
    fetch: (req) => (new URL(req.url).pathname === "/health" ? health() : link(req)),
  });
  const server = Bun.serve({
    hostname: cfg.host,
    port: cfg.port,
    fetch(req, server) {
      const path = new URL(req.url).pathname;
      if (path === "/health") return health();
      if (path.startsWith("/mcp/")) {
        // The default idle timeout (10 s) would cut a long tool call.
        server.timeout(req, 0);
        return mcp(req);
      }
      return new Response("not found", { status: 404 });
    },
  });
  return { mcp: server, links };
}

if (import.meta.main) {
  const cfg = loadWorkspaceConfig();
  const reaped = reapOrphanedTools({ dockerBin: cfg.dockerBin, instanceId: cfg.instanceId, env: cfg.dockerEnv });
  if (reaped.error) console.warn(`[workspace] reaper: ${reaped.error}`);
  const { mcp, links } = startWorkspaceServer(cfg);
  console.log(`[workspace] MCP on ${cfg.host}:${mcp.port}, links on ${cfg.linkHost}:${links.port} (teams ${cfg.variants.join(", ")}, image ${cfg.toolImage})`);
}
