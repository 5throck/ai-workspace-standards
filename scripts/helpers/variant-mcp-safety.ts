// @version 1.0.0
/** Safeguards source-project MCP configuration during variant promotion. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { addTrailJson, addTrailToml, addTrailZcodeJson } from "./trail-mcp.ts";

const targetSurfaces = [
  ".mcp.json",
  ".agents/mcp.json",
  ".codex/config.toml",
  ".zcode/config.json",
  ".zcode/cli/config.json",
  "opencode.json",
  ".claude/settings.json",
  ".gemini/settings.json",
] as const;

/** Preserve existing variant-owned configuration when an authorized overlay replaces its tree. */
export function restoreVariantMcpSurfaces(snapshot: string, target: string): Set<string> {
  const restored = new Set<string>();
  for (const rel of targetSurfaces) {
    const source = join(snapshot, rel);
    if (!existsSync(source)) continue;
    let content = readFileSync(source, "utf8");
    if (rel === ".mcp.json" || rel === ".agents/mcp.json" || rel === ".gemini/settings.json")
      content = addTrailJson(content);
    if (rel === ".codex/config.toml") content = addTrailToml(content);
    if (rel === ".zcode/config.json" || rel === ".zcode/cli/config.json") content = addTrailZcodeJson(content);
    const dest = join(target, rel);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, content, "utf8");
    restored.add(rel);
  }
  return restored;
}
export function isPrivateMcpSurface(path: string): boolean {
  return new Set([
    ".mcp.json",
    ".agents/mcp.json",
    ".codex/config.toml",
    ".zcode/config.json",
    ".zcode/cli/config.json",
    "opencode.json",
    ".claude/settings.json",
    ".gemini/settings.json",
  ]).has(path.replace(/\\/g, "/"));
}
