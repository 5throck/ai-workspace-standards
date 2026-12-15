import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import {
  analyzeBinaries,
  analyzeProcesses,
  collectTrailBinaries,
  configFindings,
  hermesTrailBlock,
  isTrailMcpCommand,
  parseLsofCwd,
  parsePsRows,
  selectTrailProcesses,
} from "../../scripts/trail-mcp-doctor.ts";

describe("trail-mcp-doctor process parsing", () => {
  test("parses ps rows and selects only trail mcp commands", () => {
    const ps = [
      "    1     0  10:00   500 /sbin/launchd",
      "  100     1  01:02 12800 node /usr/local/bin/trail mcp",
      "  101   100     00:10  4096 other --flag",
      "  102   100     00:11  8192 node /x/trail.js mcp --brains",
      "  103   100  00:12 2048 tail -f /var/log/trail mcp",
    ].join("\n");
    const rows = parsePsRows(ps);
    expect(rows).toHaveLength(5);
    expect(rows[1]).toMatchObject({ pid: 100, ppid: 1, elapsed: "01:02", rssKb: 12800 });
    expect(isTrailMcpCommand(rows[1].command)).toBe(true);
    expect(isTrailMcpCommand(rows[3].command)).toBe(true);
    expect(isTrailMcpCommand(rows[2].command)).toBe(false);
    expect(isTrailMcpCommand(rows[4].command)).toBe(false);
    const selected = selectTrailProcesses(rows, (pid) => (pid === 100 ? "/repo/a" : undefined));
    expect(selected.map((p) => p.pid)).toEqual([100, 102]);
    expect(selected[0].parentCommand).toBe("/sbin/launchd");
    expect(selected[0].cwd).toBe("/repo/a");
  });

  test("parses lsof cwd output", () => {
    expect(parseLsofCwd("p123\nfcwd\nn/Users/x/repo\n")).toBe("/Users/x/repo");
    expect(parseLsofCwd("p123\n")).toBeUndefined();
  });
});

describe("trail-mcp-doctor findings", () => {
  const proc = (pid: number, ppid: number, cwd?: string) => ({
    pid,
    ppid,
    elapsed: "00:10",
    rssKb: 1024,
    command: "node /bin/trail mcp",
    cwd,
  });

  test("one process per parent+cwd is expected; duplicates under the same parent+cwd warn", () => {
    const distinct = [proc(1, 10, "/repo/a"), proc(2, 10, "/repo/b"), proc(3, 20, "/repo/a")];
    expect(analyzeProcesses(distinct, () => true)).toEqual([]);
    const dupes = [proc(1, 10, "/repo/a"), proc(2, 10, "/repo/a")];
    const findings = analyzeProcesses(dupes, () => true);
    expect(findings).toHaveLength(1);
    expect(findings[0].code).toBe("duplicate-process");
    expect(findings[0].message).toContain("/repo/a");
  });

  test("orphaned servers warn when the parent is gone", () => {
    const findings = analyzeProcesses([proc(1, 999, "/repo/a"), proc(2, 1, "/repo/b")], () => false);
    expect(findings.filter((f) => f.code === "orphan-process").map((f) => f.message)).toHaveLength(2);
  });

  test("two PATH entries resolving to one physical binary are fine; two installs warn", () => {
    expect(analyzeBinaries([{ path: "/a/trail", realPath: "/lib/trail.js" }, { path: "/b/trail", realPath: "/lib/trail.js" }])).toEqual([]);
    const findings = analyzeBinaries([
      { path: "/a/trail", realPath: "/lib1/trail.js" },
      { path: "/b/trail", realPath: "/lib2/trail.js" },
    ]);
    expect(findings).toHaveLength(1);
    expect(findings[0].code).toBe("duplicate-binary");
  });

  test("collectTrailBinaries dedupes PATH entries and resolves symlinks", () => {
    const root = mkdtempSync(join(tmpdir(), "trail-doctor-bin-"));
    try {
      mkdirSync(join(root, "a"), { recursive: true });
      mkdirSync(join(root, "b"), { recursive: true });
      writeFileSync(join(root, "a", "trail"), "#!/usr/bin/env node\n", "utf-8");
      symlinkSync(join(root, "a", "trail"), join(root, "b", "trail"));
      const found = collectTrailBinaries([join(root, "a"), join(root, "b")].join(delimiter));
      expect(found).toHaveLength(2);
      expect(found[0].realPath).toBe(found[1].realPath);
      expect(analyzeBinaries(found)).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("config drift: --brains args, global gemini, global+project codex, Hermes missing repo arg", () => {
    const home = mkdtempSync(join(tmpdir(), "trail-doctor-home-"));
    const ws = mkdtempSync(join(tmpdir(), "trail-doctor-ws-"));
    try {
      mkdirSync(join(home, ".gemini"), { recursive: true });
      mkdirSync(join(home, ".codex"), { recursive: true });
      mkdirSync(join(home, ".hermes"), { recursive: true });
      mkdirSync(join(ws, ".codex"), { recursive: true });
      writeFileSync(
        join(home, ".claude.json"),
        JSON.stringify({ mcpServers: { trail: { command: "trail", args: ["mcp", "--brains"] } } }),
      );
      writeFileSync(
        join(home, ".gemini", "settings.json"),
        JSON.stringify({ mcpServers: { trail: { command: "trail", args: ["mcp"] } } }),
      );
      writeFileSync(join(home, ".codex", "config.toml"), '[mcp_servers.trail]\ncommand = "trail"\nargs = ["mcp"]\n');
      writeFileSync(join(ws, ".codex", "config.toml"), '[mcp_servers.trail]\ncommand = "trail"\nargs = ["mcp"]\n');
      writeFileSync(join(home, ".hermes", "config.yaml"), 'mcp_servers:\n  trail:\n    command: "trail"\n    args:\n      - "mcp"\n    enabled: true\n');
      const findings = configFindings(home, ws);
      expect(findings.map((f) => f.code)).toEqual(["config-drift", "config-drift", "config-drift", "config-drift"]);
      expect(findings[0].message).toContain("--brains");
      expect(findings[1].message).toContain(".gemini/settings.json");
      expect(findings[2].message).toContain(".codex/config.toml");
      expect(findings[3].message).toContain("Hermes");
    } finally {
      rmSync(home, { recursive: true, force: true });
      rmSync(ws, { recursive: true, force: true });
    }
  });

  test("clean config: canonical Claude fallback + Hermes absolute repo arg produce no findings", () => {
    const home = mkdtempSync(join(tmpdir(), "trail-doctor-home-"));
    const ws = mkdtempSync(join(tmpdir(), "trail-doctor-ws-"));
    try {
      mkdirSync(join(home, ".gemini"), { recursive: true });
      mkdirSync(join(home, ".hermes"), { recursive: true });
      writeFileSync(
        join(home, ".claude.json"),
        JSON.stringify({ mcpServers: { trail: { command: "trail", args: ["mcp"] } } }),
      );
      writeFileSync(join(home, ".gemini", "settings.json"), JSON.stringify({ mcpServers: {} }));
      writeFileSync(
        join(home, ".hermes", "config.yaml"),
        'mcp_servers:\n  trail:\n    command: "/abs/trail"\n    args:\n      - "mcp"\n      - "/repo/ws"\n    enabled: true\n',
      );
      expect(configFindings(home, ws)).toEqual([]);
      expect(hermesTrailBlock('mcp_servers:\n  trail:\n    args:\n      - "mcp"\n      - "/repo/ws"\n')).toEqual({
        present: true,
        args: ["mcp", "/repo/ws"],
      });
    } finally {
      rmSync(home, { recursive: true, force: true });
      rmSync(ws, { recursive: true, force: true });
    }
  });
});
