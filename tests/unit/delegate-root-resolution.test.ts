// delegate-root-resolution.test.ts — the §2.4 root resolution contract of
// scripts/delegate.ts (spec 2026-12-06-spoke-delegation-improvement-gate-design).
//
// Coverage: the three fail-closed checks (root markers, realpath parent check),
// the TICKET_WORKSPACE_ROOT refusal, the --root escape, requester stamping from
// the shim's own location, hub validation, and the create/change-request/status
// passthroughs. A stub root CLI records argv, so the shim is under test alone.
import { describe, test, expect } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DELEGATE_CLI, createDelegationWorkspace } from "../helpers/delegation-workspace.ts";

function argvOf(out: string): string[] {
  return JSON.parse(out.trim().split("\n").pop() ?? "[]") as string[];
}

describe("root resolution — the happy path", () => {
  test("create stamps --requester from the shim's own project dir", () => {
    const ws = createDelegationWorkspace({
      hubs: [{ name: "co-beta", state: "AVAILABLE" }],
      spokes: ["co-alpha"],
      stubTicketCli: true,
    });
    try {
      const result = ws.delegate("co-alpha", [
        "create",
        "--manual",
        "delegation probe",
        "--hub",
        "co-beta",
        "--parent-ticket",
        "T-20261206-009",
      ]);
      expect(result.code).toBe(0);
      // Flags (including --parent-ticket) pass through untouched; only
      // --requester is appended by the shim.
      expect(argvOf(result.out)).toEqual([
        "create",
        "--manual",
        "delegation probe",
        "--hub",
        "co-beta",
        "--parent-ticket",
        "T-20261206-009",
        "--requester",
        "co-alpha",
      ]);
    } finally {
      ws.gameover();
    }
  });

  test("status passes through as show; change-request passes through verbatim", () => {
    const ws = createDelegationWorkspace({ hubs: [{ name: "co-beta" }], stubTicketCli: true });
    try {
      const status = ws.delegate("co-alpha", ["status", "T-20261206-001"]);
      expect(status.code).toBe(0);
      expect(argvOf(status.out)).toEqual(["show", "T-20261206-001"]);

      const cr = ws.delegate("co-alpha", ["change-request", "file", "T-20261206-001", "--paths", "a.md"]);
      expect(cr.code).toBe(0);
      expect(argvOf(cr.out)).toEqual(["change-request", "file", "T-20261206-001", "--paths", "a.md"]);
    } finally {
      ws.gameover();
    }
  });

  test("approval-verify stamps --project from the shim and passes --sha through", () => {
    const ws = createDelegationWorkspace({ hubs: [{ name: "co-beta" }], stubTicketCli: true });
    try {
      const stamped = ws.delegate("co-alpha", ["approval-verify", "T-20261206-001"]);
      expect(stamped.code).toBe(0);
      expect(argvOf(stamped.out)).toEqual(["approval-verify", "T-20261206-001", "--project", "co-alpha"]);

      const withSha = ws.delegate("co-alpha", ["approval-verify", "T-20261206-001", "--sha", "a".repeat(64)]);
      expect(withSha.code).toBe(0);
      expect(argvOf(withSha.out)).toEqual([
        "approval-verify",
        "T-20261206-001",
        "--project",
        "co-alpha",
        "--sha",
        "a".repeat(64),
      ]);

      const agreed = ws.delegate("co-alpha", ["approval-verify", "T-20261206-001", "--project", "co-alpha"]);
      expect(agreed.code).toBe(0);
      expect(argvOf(agreed.out)).toEqual(["approval-verify", "T-20261206-001", "--project", "co-alpha"]);
    } finally {
      ws.gameover();
    }
  });

  test("hub membership is checked before the root CLI runs", () => {
    const ws = createDelegationWorkspace({ hubs: [{ name: "co-beta" }], stubTicketCli: true });
    try {
      const result = ws.delegate("co-alpha", ["create", "--manual", "x", "--hub", "co-game"]);
      expect(result.code).toBe(2);
      expect(result.out).toBe("");
      expect(result.err).toMatch(/not a hub_topology\.hubs\[\] hub/);
    } finally {
      ws.gameover();
    }
  });
});

describe("root resolution — fail closed", () => {
  test("TICKET_WORKSPACE_ROOT set is refused, naming the per-hub-store hazard", () => {
    const ws = createDelegationWorkspace({ hubs: [{ name: "co-beta" }], stubTicketCli: true });
    try {
      const result = ws.delegate("co-alpha", ["status", "T-20261206-001"], {
        TICKET_WORKSPACE_ROOT: "/tmp/somewhere-else",
      });
      expect(result.code).toBe(2);
      expect(result.err).toMatch(/TICKET_WORKSPACE_ROOT is set/);
      expect(result.err).toMatch(/per-hub store ADR-0103 forbids/);
      expect(result.out).toBe("");
    } finally {
      ws.gameover();
    }
  });

  test("a candidate without scripts/ticket.ts or docs/workspace-schema.json is refused", () => {
    const noCli = createDelegationWorkspace({ hubs: [{ name: "co-beta" }], stubTicketCli: true });
    try {
      unlinkSync(join(noCli.root, "scripts", "ticket.ts"));
      const result = noCli.delegate("co-alpha", ["status", "T-20261206-001"]);
      expect(result.code).toBe(2);
      expect(result.err).toMatch(/not inside a workspace root \(checked /);
      expect(result.err).toMatch(/run bun <workspace-root>\/scripts\/ticket\.ts directly/);
    } finally {
      noCli.gameover();
    }

    const noSchema = createDelegationWorkspace({ hubs: [{ name: "co-beta" }], stubTicketCli: true });
    try {
      unlinkSync(join(noSchema.root, "docs", "workspace-schema.json"));
      const result = noSchema.delegate("co-alpha", ["status", "T-20261206-001"]);
      expect(result.code).toBe(2);
      expect(result.err).toMatch(/not inside a workspace root/);
    } finally {
      noSchema.gameover();
    }
  });

  test("a standalone clone (the project is not a child of the candidate root) is refused", () => {
    const loose = mkdtempSync(join(tmpdir(), "delegate-loose-"));
    try {
      mkdirSync(join(loose, "scripts"), { recursive: true });
      mkdirSync(join(loose, "docs"), { recursive: true });
      mkdirSync(join(loose, "elsewhere", "scripts"), { recursive: true });
      writeFileSync(join(loose, "scripts", "ticket.ts"), "console.log('should not run');\n", "utf-8");
      writeFileSync(join(loose, "docs", "workspace-schema.json"), "{}", "utf-8");
      cpSync(DELEGATE_CLI, join(loose, "elsewhere", "scripts", "delegate.ts"));
      const result = Bun.spawnSync([process.execPath, join(loose, "elsewhere", "scripts", "delegate.ts"), "status", "T-1"], {
        env: { ...process.env },
        stdout: "pipe",
        stderr: "pipe",
      });
      const err = result.stderr.toString();
      expect(result.exitCode).toBe(2);
      expect(err).toMatch(/not inside a workspace root/);
      expect(result.stdout.toString()).not.toContain("should not run");
    } finally {
      rmSync(loose, { recursive: true, force: true });
    }
  });

  test("approval-verify refuses a --project that disagrees with the stamped requester (exit 2)", () => {
    const ws = createDelegationWorkspace({ hubs: [{ name: "co-beta" }], stubTicketCli: true });
    try {
      const result = ws.delegate("co-alpha", ["approval-verify", "T-20261206-001", "--project", "co-beta"]);
      expect(result.code).toBe(2);
      expect(result.err).toMatch(/does not match this checkout's project 'co-alpha'/);
      expect(result.err).toMatch(/verifies only its own approval/);
      expect(result.out).toBe("");

      const missingValue = ws.delegate("co-alpha", ["approval-verify", "T-20261206-001", "--project"]);
      expect(missingValue.code).toBe(2);
      expect(missingValue.err).toMatch(/--project requires a project id/);

      const noId = ws.delegate("co-alpha", ["approval-verify"]);
      expect(noId.code).toBe(2);
      expect(noId.err).toMatch(/usage: delegate\.ts approval-verify/);
    } finally {
      ws.gameover();
    }
  });

  test("a missing subcommand or an unknown one is a usage refusal", () => {    const ws = createDelegationWorkspace({ hubs: [{ name: "co-beta" }], stubTicketCli: true });
    try {
      const missing = ws.delegate("co-alpha", []);
      expect(missing.code).toBe(2);
      expect(missing.err).toMatch(/usage: bun scripts\/delegate\.ts/);

      const unknown = ws.delegate("co-alpha", ["frobnicate"]);
      expect(unknown.code).toBe(2);
      expect(unknown.err).toMatch(/usage: bun scripts\/delegate\.ts/);
    } finally {
      ws.gameover();
    }
  });
});

describe("--root escape", () => {
  test("an explicit root resolves through realpath and stamps the caller's project", () => {
    const ws = createDelegationWorkspace({ hubs: [{ name: "co-beta" }], stubTicketCli: true });
    const loose = mkdtempSync(join(tmpdir(), "delegate-root-escape-"));
    try {
      // The shim lives outside ws.root; --root names ws.root, and ws.root's
      // Projects/co-alpha is a symlink to the shim's own project dir. The
      // realpath comparison is what makes the check pass.
      mkdirSync(join(loose, "co-alpha", "scripts"), { recursive: true });
      cpSync(DELEGATE_CLI, join(loose, "co-alpha", "scripts", "delegate.ts"));
      rmSync(join(ws.root, "Projects", "co-alpha"), { recursive: true, force: true });
      symlinkSync(join(loose, "co-alpha"), join(ws.root, "Projects", "co-alpha"));

      const result = Bun.spawnSync(
        [
          process.execPath,
          join(loose, "co-alpha", "scripts", "delegate.ts"),
          "status",
          "T-20261206-001",
          "--root",
          ws.root,
        ],
        { env: { ...process.env }, stdout: "pipe", stderr: "pipe" },
      );
      expect(result.exitCode).toBe(0);
      expect(JSON.parse(result.stdout.toString().trim())).toEqual(["show", "T-20261206-001"]);
    } finally {
      ws.gameover();
      rmSync(loose, { recursive: true, force: true });
    }
  });

  test("--root is consumed, never forwarded to the root CLI", () => {
    const ws = createDelegationWorkspace({ hubs: [{ name: "co-beta" }], stubTicketCli: true });
    try {
      const result = ws.delegate("co-alpha", ["status", "T-20261206-001", "--root", ws.root]);
      expect(result.code).toBe(0);
      expect(argvOf(result.out)).toEqual(["show", "T-20261206-001"]);
    } finally {
      ws.gameover();
    }
  });
});

describe("shim source is self-contained", () => {
  test("delegate.ts carries no relative imports (it must run from a delivered project)", () => {
    const source = readFileSync(DELEGATE_CLI, "utf-8");
    expect(source).not.toMatch(/from\s+["']\.\.?\//);
    expect(source).not.toMatch(/require\(["']\.\.?\//);
  });
});
