#!/usr/bin/env bun
// @version 1.0.0
// ticket-cli-create-usage.test.ts — T-20261214-006: create's usage messages document
// `--manual` as the default for non-executable work and point unknown service ids at it.

import { describe, expect, test, beforeEach, afterEach } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const CLI = join(import.meta.dir, "..", "..", "scripts", "ticket.ts");

function runTicket(args: string[], root: string) {
  const proc = spawnSync(process.execPath, [CLI, ...args], {
    env: { ...process.env, TICKET_WORKSPACE_ROOT: root },
    encoding: "utf-8",
    windowsHide: true,
  });
  return { code: proc.status ?? 1, out: `${proc.stdout ?? ""}`, err: `${proc.stderr ?? ""}` };
}

describe("ticket.ts create usage documents --manual (T-20261214-006)", () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "ticket-create-usage-"));
    mkdirSync(join(root, "tickets", "governance"), { recursive: true });
    writeFileSync(
      join(root, "services.yaml"),
      [
        "schemaVersion: 1",
        "services:",
        "  - id: audit",
        "    name: Workspace Audit",
        "    description: Run the workspace QA gate",
        "    run: { type: script, ref: scripts/audit.ts }",
        "schedule: []",
        "",
      ].join("\n"),
      "utf-8",
    );
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  test("bare `create` shows both forms and names --manual for non-executable work", () => {
    const r = runTicket(["create"], root);
    expect(r.code).toBe(1);
    expect(r.err).toContain('create --manual "<title>"');
    expect(r.err).toContain("non-executable work");
    expect(r.err).toContain("create <service-id>");
    expect(r.err).toContain("services.yaml");
  });

  test("`create --manual` with no title shows the combined usage", () => {
    const r = runTicket(["create", "--manual"], root);
    expect(r.code).toBe(1);
    expect(r.err).toContain('create --manual "<title>"');
    expect(r.err).toContain("non-executable work");
  });

  test("unknown service id suggests --manual for work with no runnable service", () => {
    const r = runTicket(["create", "no-such-service"], root);
    expect(r.code).toBe(1);
    expect(r.err).toContain("unknown service id: no-such-service");
    expect(r.err).toContain('use --manual: ticket.ts create --manual "<title>"');
  });
});
