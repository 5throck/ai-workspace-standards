import { describe, expect, test } from "bun:test";
import { addTrailJson, addTrailToml, addTrailZcodeJson } from "../../scripts/helpers/trail-mcp";

describe("Trail MCP additive registration", () => {
  test("adds Trail to an existing ZCode project override without changing other settings", () => {
    const source = '{"features":{"mcp":true},"mcp":{"timeout":42,"servers":{"other":{"command":"other"}}}}';
    const result = addTrailZcodeJson(source);
    expect(JSON.parse(result)).toEqual({ features: { mcp: true }, mcp: { timeout: 42, servers: { other: { command: "other" }, trail: { command: "trail", args: ["mcp"], enabled: true } } } });
    expect(addTrailZcodeJson(result)).toBe(result);
    expect(JSON.parse(addTrailZcodeJson('{}')).mcp.servers.trail.command).toBe("trail");
  });
  test("refuses malformed, custom or disabled ZCode Trail entries", () => {
    for (const text of ['{', '[]', '{"mcp":[]}', '{"mcp":{"servers":[]}}', '{"mcp":{"servers":{"trail":{"command":"custom"}}}}', '{"mcp":{"servers":{"trail":{"command":"trail","args":["mcp"],"enabled":false}}}}']) {
      expect(() => addTrailZcodeJson(text)).toThrow();
    }
  });
  test("adds missing JSON container and retains other settings and servers", () => {
    const source = '{"feature":true,"mcpServers":{"other":{"command":"other"}}}';
    const result = addTrailJson(source);
    expect(JSON.parse(result)).toEqual({ feature: true, mcpServers: { other: { command: "other" }, trail: { command: "trail", args: ["mcp"] } } });
    expect(addTrailJson(result)).toBe(result);
    expect(JSON.parse(addTrailJson('{}')).mcpServers.trail.command).toBe("trail");
  });
  test("rejects malformed JSON, bad shapes and custom registration", () => {
    for (const text of ["{", "[]", '{"mcpServers":[]}', '{"mcpServers":{"trail":{"command":"custom"}}}']) {
      expect(() => addTrailJson(text)).toThrow();
    }
  });
  test("adds TOML without changing existing comments and registrations", () => {
    const source = '# keep\n[mcp_servers.other]\ncommand = "other"\n';
    const result = addTrailToml(source);
    expect(result.startsWith(source.trimEnd())).toBe(true);
    expect(Bun.TOML.parse(result).mcp_servers).toEqual({ other: { command: "other" }, trail: { command: "trail", args: ["mcp"] } });
    expect(addTrailToml(result)).toBe(result);
  });
  test("rejects malformed and custom TOML", () => {
    expect(() => addTrailToml('invalid = [')).toThrow();
    expect(() => addTrailToml('[mcp_servers.trail]\ncommand = "custom"\n')).toThrow();
  });
});
