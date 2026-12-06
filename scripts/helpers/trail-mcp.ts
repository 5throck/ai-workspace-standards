// @version 1.0.0
// Safe, additive Trail MCP registration for project-scoped JSON/TOML clients.
// Invalid or customized Trail entries are reported, never replaced.

const canonical = { command: "trail", args: ["mcp"] };

export function addTrailJson(text: string): string {
  const doc: unknown = JSON.parse(text);
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) throw new Error("config root must be an object");
  const root = doc as Record<string, unknown>;
  const current = root.mcpServers;
  if (current !== undefined && (!current || typeof current !== "object" || Array.isArray(current))) {
    throw new Error("mcpServers must be an object");
  }
  const servers = (current ?? {}) as Record<string, unknown>;
  if (Object.hasOwn(servers, "trail")) {
    const entry = servers.trail as Record<string, unknown> | null;
    if (
      !entry ||
      typeof entry !== "object" ||
      entry.command !== "trail" ||
      !Array.isArray(entry.args) ||
      entry.args.length !== 1 ||
      entry.args[0] !== "mcp"
    ) {
      throw new Error("custom Trail MCP registration requires review");
    }
    return text;
  }
  root.mcpServers = { ...servers, trail: canonical };
  return JSON.stringify(root, null, 2) + "\n";
}

// ZCode's project .zcode/config.json takes precedence over .agents/mcp.json.
// Its server map is nested under mcp.servers, not top-level mcpServers.
export function addTrailZcodeJson(text: string): string {
  const doc: unknown = JSON.parse(text);
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) throw new Error("config root must be an object");
  const root = doc as Record<string, unknown>;
  const mcp = root.mcp;
  if (mcp !== undefined && (!mcp || typeof mcp !== "object" || Array.isArray(mcp)))
    throw new Error("mcp must be an object");
  const section = (mcp ?? {}) as Record<string, unknown>;
  const servers = section.servers;
  if (servers !== undefined && (!servers || typeof servers !== "object" || Array.isArray(servers)))
    throw new Error("mcp.servers must be an object");
  const entries = (servers ?? {}) as Record<string, unknown>;
  if (Object.hasOwn(entries, "trail")) {
    const entry = entries.trail as Record<string, unknown> | null;
    if (
      !entry ||
      typeof entry !== "object" ||
      entry.command !== "trail" ||
      !Array.isArray(entry.args) ||
      entry.args.length !== 1 ||
      entry.args[0] !== "mcp" ||
      entry.enabled === false
    ) {
      throw new Error("custom or disabled Trail MCP registration requires review");
    }
    return text;
  }
  root.mcp = { ...section, servers: { ...entries, trail: { ...canonical, enabled: true } } };
  return JSON.stringify(root, null, 2) + "\n";
}

export function addTrailToml(text: string): string {
  const root = Bun.TOML.parse(text) as Record<string, unknown>;
  const servers = root.mcp_servers;
  if (servers !== undefined && (!servers || typeof servers !== "object" || Array.isArray(servers))) {
    throw new Error("mcp_servers must be a table");
  }
  const trail = (servers as Record<string, unknown> | undefined)?.trail;
  if (trail !== undefined) {
    const entry = trail as Record<string, unknown> | null;
    if (
      !entry ||
      typeof entry !== "object" ||
      entry.command !== "trail" ||
      !Array.isArray(entry.args) ||
      entry.args.length !== 1 ||
      entry.args[0] !== "mcp"
    ) {
      throw new Error("custom Trail MCP registration requires review");
    }
    return text;
  }
  const result = text.replace(/\s*$/, "") + '\n\n[mcp_servers.trail]\ncommand = "trail"\nargs = ["mcp"]\n';
  Bun.TOML.parse(result); // Reject unsupported inline tables or duplicate syntax.
  return result;
}
