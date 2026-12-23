// @version 1.0.0
/**
 * MCP settings a project still carries after the templates stopped shipping them. The settings
 * merge keeps project-only keys, so upgrade-project cannot retire these: it reports them and
 * changes nothing.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const CONFIG_FILES = [
  ".claude/settings.json",
  ".gemini/settings.json",
  ".gemini/settings.json.sample",
  ".mcp.json",
  ".agents/mcp.json",
  ".agents/mcp_config.json",
  ".codex/config.toml",
  "opencode.json",
];

/** `shipsAt`: the server is fine once the project has the file it starts. */
const RETIRED: ReadonlyArray<{ pattern: RegExp; reason: string; shipsAt?: string }> = [
  {
    pattern: /"enableAllProjectMcpServers"\s*:\s*true/,
    reason:
      "enableAllProjectMcpServers: true approves every declared MCP server without a prompt; list the servers you want in enabledMcpjsonServers instead",
  },
  {
    pattern: /mcp-(abap|sap-docs)\.marianzeis\.de/,
    reason:
      "a third-party remote documentation server is declared; agent queries leave this machine. It is now opt-in: remove it unless you chose to use it",
  },
  {
    pattern: /mcp-kb\.company\.internal/,
    reason: "the placeholder knowledge-base host is still declared; remove it or point it at your own",
  },
  {
    pattern: /["[.]pricing-sim["\]]/,
    shipsAt: "scripts/mcp-server.mjs",
    reason: "the pricing-sim server is declared but scripts/mcp-server.mjs does not exist; remove the entry",
  },
  {
    pattern: /["[.]kr_safety["\]]/,
    shipsAt: "mcp/kr-safety-regs/index.ts",
    reason: "the kr_safety server is declared but mcp/kr-safety-regs/index.ts does not exist; remove the entry",
  },
];

/** One line per retired setting found, naming the file. Read-only. */
export function findRetiredMcpSettings(projectDir: string): string[] {
  const found: string[] = [];
  for (const rel of CONFIG_FILES) {
    const path = join(projectDir, rel);
    if (!existsSync(path)) continue;
    const text = readFileSync(path, "utf8");
    for (const { pattern, reason, shipsAt } of RETIRED) {
      if (shipsAt && existsSync(join(projectDir, shipsAt))) continue;
      if (pattern.test(text)) found.push(`${rel}: ${reason}`);
    }
  }
  return found;
}
