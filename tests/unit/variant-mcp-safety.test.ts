import { describe, expect, it } from "bun:test";
import { isPrivateMcpSurface, restoreVariantMcpSurfaces } from "../../scripts/helpers/variant-mcp-safety.ts";
import { generateVariant } from "../../scripts/helpers/generate-variant.ts";
import { existsSync, mkdtempSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

describe("variant promotion MCP boundary", () => {
  it("excludes standalone project server configurations", () => {
    for (const path of [".mcp.json", ".agents/mcp.json", ".codex/config.toml", ".zcode/config.json", ".zcode/cli/config.json", "opencode.json", ".claude/settings.json", ".gemini/settings.json"]) {
      expect(isPrivateMcpSurface(path)).toBe(true);
    }
  });

  it("preserves target-owned overlay servers and settings while adding Trail", () => {
    const base = join(process.cwd(), "tests", ".temp");
    mkdirSync(base, { recursive: true });
    const fixture = mkdtempSync(join(base, "variant-overlay-mcp-"));
    const snapshot = join(fixture, "snapshot");
    const target = join(fixture, "target");
    mkdirSync(join(snapshot, ".gemini"), { recursive: true });
    mkdirSync(join(snapshot, ".agents"), { recursive: true });
    mkdirSync(join(snapshot, ".zcode"), { recursive: true });
    writeFileSync(join(snapshot, ".gemini", "settings.json"), JSON.stringify({ mcpServers: { existing: { command: "owned" } }, custom: true }));
    writeFileSync(join(snapshot, ".agents", "mcp.json"), JSON.stringify({ mcpServers: { existing: { command: "owned" } } }));
    writeFileSync(join(snapshot, ".zcode", "config.json"), JSON.stringify({ mcp: { servers: { existing: { command: "owned" } } } }));
    const restored = restoreVariantMcpSurfaces(snapshot, target);
    const gemini = JSON.parse(readFileSync(join(target, ".gemini", "settings.json"), "utf8"));
    const zcode = JSON.parse(readFileSync(join(target, ".agents", "mcp.json"), "utf8"));
    expect(gemini.custom).toBe(true);
    expect(gemini.mcpServers.existing.command).toBe("owned");
    expect(gemini.mcpServers.trail.command).toBe("trail");
    expect(zcode.mcpServers.existing.command).toBe("owned");
    expect(zcode.mcpServers.trail.args).toEqual(["mcp"]);
    const zcodeOverride = JSON.parse(readFileSync(join(target, ".zcode", "config.json"), "utf8"));
    expect(zcodeOverride.mcp.servers.existing.command).toBe("owned");
    expect(zcodeOverride.mcp.servers.trail.args).toEqual(["mcp"]);
    expect(restored.has(".gemini/settings.json")).toBe(true);
  });

  it("generates an L3 variant without project MCP secrets while retaining Trail", async () => {
    const base = join(process.cwd(), "tests", ".temp");
    mkdirSync(base, { recursive: true });
    const fixture = mkdtempSync(join(base, "variant-mcp-"));
    const source = join(fixture, "source.json");
    writeFileSync(source, JSON.stringify({ mcpServers: { private: { command: "secret-token-example" } }, hooks: { pre: [{ command: "secret-token-example" }] }, extension: { headers: { apiKey: "secret-token-example" } } }));
    const items = [".mcp.json", ".gemini/settings.json"].map((targetPath) => ({ sourcePath: source, targetPath, reason: "fixture", sourceLayer: "L3" as const }));
    const manifest = { keepInVariant: items, moveToCommon: [], discard: [], conflicts: [], summary: { totalFiles: 2, keepInVariantCount: 2, moveToCommonCount: 0, discardCount: 0, conflictCount: 0 } };
    const metadata = { name: "co-mcpfixture", description: "Test", variantType: "collaboration" as const, status: "beta", version: "0.1.0", inherits_common: "common", agentRoster: [], skills: [] };
    const output = join(fixture, "output");
    await generateVariant(metadata, manifest, output);
    const settings = readFileSync(join(output, ".gemini/settings.json"), "utf8");
    expect(settings).not.toContain("secret-token-example");
    expect(JSON.parse(settings).mcpServers.trail).toEqual({ command: "trail", args: ["mcp"] });
    expect(existsSync(join(output, ".mcp.json"))).toBe(false);
  });
});
