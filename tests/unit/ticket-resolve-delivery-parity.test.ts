#!/usr/bin/env bun
// @version 1.0.0
// ticket-resolve-delivery-parity.test.ts — CLI fixture tests for the backport
// delivery parity gate in scripts/ticket.ts v1.32.0 (spec
// docs/designs/2026-12-15-backport-delivery-parity-gate-design.md).
// Uses a temp TICKET_WORKSPACE_ROOT so the real repo tickets/Projects are never touched.

import { describe, expect, test, beforeEach, afterEach } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { dump } from "js-yaml";
import { readTicket } from "../../scripts/helpers/ticket-store.ts";
import type { Ticket } from "../../scripts/helpers/ticket-schema.ts";

const CLI = join(import.meta.dir, "..", "..", "scripts", "ticket.ts");

const SKILL_REL = "skills/demo-skill/SKILL.md";

const PROJECT_SOURCE = [
  "---",
  "name: demo-skill",
  "scope: co-test",
  "version: 2.2.1",
  "last_reviewed: 2026-12-04",
  "---",
  "",
  "<!-- LOCAL-PATCH(upstream-request: U-20261215-001) -->",
  "",
  "## Context",
  "This is the project source line one.",
  "This is the project source line two.",
  "This is the project source line three.",
  "## Output",
  "- Ship the deliverable.",
  "",
].join("\n");

const GOOD_TEMPLATE_COPY = [
  "---",
  "name: demo-skill",
  "scope: co-test",
  "version: 2.2.2",
  "last_reviewed: 2026-12-15",
  "---",
  "",
  "## Context",
  "This is the project source line one.",
  "This is the project source line two.",
  "This is the project source line three.",
  "## Output Format",
  "- Ship the deliverable.",
  "",
  "## Related Skills",
  "Use research-analysis for sourced research.",
  "",
].join("\n");

const BAD_TEMPLATE_COPY = [
  "---",
  "name: demo-skill",
  "scope: co-test",
  "version: 1.0.0",
  "last_reviewed: 2026-12-05",
  "---",
  "",
  "## Overview",
  "A rewritten adaptation that drops the operational method.",
  "## Summary",
  "Summarize briefly.",
  "",
].join("\n");

function runCli(args: string[], root: string) {
  const proc = spawnSync(process.execPath, [CLI, ...args], {
    env: { ...process.env, TICKET_WORKSPACE_ROOT: root },
    encoding: "utf-8",
    windowsHide: true,
  });
  return { code: proc.status ?? 1, out: `${proc.stdout ?? ""}`, err: `${proc.stderr ?? ""}` };
}

function writeFixture(root: string, rel: string, text: string) {
  const path = join(root, rel);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text, "utf-8");
  return path;
}

function seedTicket(root: string, id: string, affectedPaths: string[]) {
  const ticket: Ticket = {
    schemaVersion: 1,
    id,
    kind: "manual",
    title: `Upstream report from ${id}`,
    priority: "normal",
    status: "backlog",
    attempts: 0,
    created_at: new Date().toISOString(),
    history: [{ at: new Date().toISOString(), from: null, to: "backlog" }],
    result: null,
    error: null,
    upstream: {
      project: "co-test",
      variant: "co-test",
      template_version: "0.8.3",
      source: "project/co-test",
      trust: "untrusted",
      suspected_layer: "L2",
      symptom: "The template copy of the skill drops the project's operational method.",
      affected_paths: affectedPaths,
      triage: "inbox",
      flagged: false,
      triage_reasons: [],
      dedupe_key: "a".repeat(64),
      duplicates: [],
    } as Ticket["upstream"],
  } as Ticket;
  const gov = join(root, "tickets", "governance");
  mkdirSync(gov, { recursive: true });
  const ticketPath = join(gov, `${id}.yaml`);
  writeFileSync(ticketPath, dump(ticket), "utf-8");
  return ticketPath;
}

describe("ticket.ts resolve --outcome fixed delivery parity gate", () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "ticket-parity-resolve-"));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  test("bad v1.0.0 template copy refuses fixed closure with no ticket write", () => {
    const ticketPath = seedTicket(root, "U-20261215-101", [SKILL_REL]);
    writeFixture(root, `Projects/co-test/${SKILL_REL}`, PROJECT_SOURCE);
    writeFixture(root, `templates/co-test/${SKILL_REL}`, BAD_TEMPLATE_COPY);
    const before = readFileSync(ticketPath, "utf-8");

    const r = runCli(
      ["resolve", "governance/U-20261215-101", "--outcome", "fixed", "--summary", "delivered"],
      root,
    );
    expect(r.code).toBe(1);
    expect(r.err).toContain("backport delivery parity failed");
    expect(r.err).toContain(SKILL_REL);
    expect(r.err).toContain("[version-behind]");
    expect(r.err).toContain("[content-diverged]");
    expect(r.err).toContain("1.0.0");
    expect(r.err).toContain("2.2.1");
    expect(r.err).toContain("coverage");
    expect(r.err).toContain("Remedy:");

    expect(readFileSync(ticketPath, "utf-8")).toBe(before);
    const after = readTicket(join(root, "tickets", "governance"), "U-20261215-101");
    expect(after.status).toBe("backlog");
    expect(after.upstream?.resolution).toBeUndefined();
  });

  test("good v2.2.2 template copy with sanctioned adaptations resolves fixed", () => {
    seedTicket(root, "U-20261215-102", [SKILL_REL]);
    writeFixture(root, `Projects/co-test/${SKILL_REL}`, PROJECT_SOURCE);
    writeFixture(root, `templates/co-test/${SKILL_REL}`, GOOD_TEMPLATE_COPY);

    const r = runCli(
      ["resolve", "governance/U-20261215-102", "--outcome", "fixed", "--summary", "delivered"],
      root,
    );
    expect(r.code).toBe(0);
    const after = readTicket(join(root, "tickets", "governance"), "U-20261215-102");
    expect(after.status).toBe("done");
    expect(after.upstream?.resolution?.outcome).toBe("fixed");
  });

  test("effective template copy falls back to templates/common when variant copy is absent", () => {
    seedTicket(root, "U-20261215-103", [SKILL_REL]);
    writeFixture(root, `Projects/co-test/${SKILL_REL}`, PROJECT_SOURCE);
    writeFixture(root, `templates/common/${SKILL_REL}`, GOOD_TEMPLATE_COPY);

    const r = runCli(
      ["resolve", "governance/U-20261215-103", "--outcome", "fixed", "--summary", "delivered"],
      root,
    );
    expect(r.code).toBe(0);
    expect(readTicket(join(root, "tickets", "governance"), "U-20261215-103").status).toBe("done");
  });

  test("rejected outcome skips the parity gate", () => {
    seedTicket(root, "U-20261215-104", [SKILL_REL]);
    writeFixture(root, `Projects/co-test/${SKILL_REL}`, PROJECT_SOURCE);
    writeFixture(root, `templates/co-test/${SKILL_REL}`, BAD_TEMPLATE_COPY);

    const r = runCli(
      ["resolve", "governance/U-20261215-104", "--outcome", "rejected", "--summary", "won't fix"],
      root,
    );
    expect(r.code).toBe(0);
    const after = readTicket(join(root, "tickets", "governance"), "U-20261215-104");
    expect(after.status).toBe("done");
    expect(after.upstream?.resolution?.outcome).toBe("rejected");
  });

  test("project present / template absent refuses with not-delivered", () => {
    const ticketPath = seedTicket(root, "U-20261215-105", [SKILL_REL]);
    writeFixture(root, `Projects/co-test/${SKILL_REL}`, PROJECT_SOURCE);
    const before = readFileSync(ticketPath, "utf-8");

    const r = runCli(
      ["resolve", "governance/U-20261215-105", "--outcome", "fixed", "--summary", "delivered"],
      root,
    );
    expect(r.code).toBe(1);
    expect(r.err).toContain(SKILL_REL);
    expect(r.err).toContain("[not-delivered]");
    expect(readFileSync(ticketPath, "utf-8")).toBe(before);
    expect(readTicket(join(root, "tickets", "governance"), "U-20261215-105").status).toBe("backlog");
  });

  test("project-absent affected path is skipped", () => {
    seedTicket(root, "U-20261215-106", ["skills/missing-skill/SKILL.md"]);
    const r = runCli(
      ["resolve", "governance/U-20261215-106", "--outcome", "fixed", "--summary", "delivered"],
      root,
    );
    expect(r.code).toBe(0);
    expect(readTicket(join(root, "tickets", "governance"), "U-20261215-106").status).toBe("done");
  });

  test("non-scope skills/SKILLS.md does not block fixed closure", () => {
    seedTicket(root, "U-20261215-107", ["skills/SKILLS.md"]);
    writeFixture(root, "Projects/co-test/skills/SKILLS.md", "# generated index\n" + "- rows\n".repeat(20));
    writeFixture(root, "templates/co-test/skills/SKILLS.md", "# curated registry\n");

    const r = runCli(
      ["resolve", "governance/U-20261215-107", "--outcome", "fixed", "--summary", "delivered"],
      root,
    );
    expect(r.code).toBe(0);
    expect(readTicket(join(root, "tickets", "governance"), "U-20261215-107").status).toBe("done");
  });
});

describe("ticket.ts doctor backport delivery parity arm", () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "ticket-parity-doctor-"));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  test("reports live diverged copy on a done fixed ticket, never mutates, exits 0; clean after fix", () => {
    seedTicket(root, "U-20261215-201", [SKILL_REL]);
    writeFixture(root, `Projects/co-test/${SKILL_REL}`, PROJECT_SOURCE);
    const templatePath = writeFixture(root, `templates/co-test/${SKILL_REL}`, GOOD_TEMPLATE_COPY);

    const resolved = runCli(
      ["resolve", "governance/U-20261215-201", "--outcome", "fixed", "--summary", "delivered"],
      root,
    );
    expect(resolved.code).toBe(0);
    const ticketPath = join(root, "tickets", "governance", "U-20261215-201.yaml");
    const before = readFileSync(ticketPath, "utf-8");

    // Live copy drifts after closure (the regression shape the doctor arm surfaces).
    writeFileSync(templatePath, BAD_TEMPLATE_COPY, "utf-8");
    const diverged = runCli(["doctor"], root);
    expect(diverged.code).toBe(0);
    expect(diverged.out).toContain("Backport delivery parity findings");
    expect(diverged.out).toContain("U-20261215-201");
    expect(diverged.out).toContain(SKILL_REL);
    expect(diverged.out).toContain("[version-behind]");
    expect(diverged.out).toContain("[content-diverged]");
    expect(diverged.out).toContain("report-only");
    expect(readFileSync(ticketPath, "utf-8")).toBe(before);

    // After the template copy is repaired, the arm reports clean.
    writeFileSync(templatePath, GOOD_TEMPLATE_COPY, "utf-8");
    const clean = runCli(["doctor"], root);
    expect(clean.code).toBe(0);
    expect(clean.out).toContain("No backport delivery parity findings.");
    expect(clean.out).not.toContain("Backport delivery parity findings");
    expect(readFileSync(ticketPath, "utf-8")).toBe(before);
  });

  test("project-present/template-absent done ticket reports not-delivered", () => {
    seedTicket(root, "U-20261215-202", [SKILL_REL]);
    writeFixture(root, `Projects/co-test/${SKILL_REL}`, PROJECT_SOURCE);
    const templatePath = writeFixture(root, `templates/co-test/${SKILL_REL}`, GOOD_TEMPLATE_COPY);

    const resolved = runCli(
      ["resolve", "governance/U-20261215-202", "--outcome", "fixed", "--summary", "delivered"],
      root,
    );
    expect(resolved.code).toBe(0);
    const ticketPath = join(root, "tickets", "governance", "U-20261215-202.yaml");
    const before = readFileSync(ticketPath, "utf-8");
    rmSync(templatePath);

    const r = runCli(["doctor"], root);
    expect(r.code).toBe(0);
    expect(r.out).toContain("U-20261215-202");
    expect(r.out).toContain("[not-delivered]");
    expect(readFileSync(ticketPath, "utf-8")).toBe(before);
  });
});
