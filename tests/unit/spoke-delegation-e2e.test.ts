// spoke-delegation-e2e.test.ts — the §9.2 end-to-end fixture
// (spec 2026-12-06-spoke-delegation-improvement-gate-design).
//
// One mkdtemp workspace: Projects/co-alpha (spoke), Projects/co-beta (hub),
// Projects/co-security, a two-hub hub_topology, real variant.json +
// template-version.txt files, and hub state created through initStateFile +
// applyTransition. The filing and gate steps run through the REAL
// scripts/delegate.ts copied into the spoke; the final proof runs the root CLI's
// approval-verify (the spoke-side command set is create / change-request /
// status, so verification uses the root path the guide documents as fallback).
import { describe, test, expect } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { readTicket } from "../../scripts/helpers/ticket-store.ts";
import { createDelegationWorkspace } from "../helpers/delegation-workspace.ts";

describe("spoke → hub delegation + approval gate (E2E)", () => {
  test("delegate create → file → review → approve → approval-verify exit 0", () => {
    const ws = createDelegationWorkspace({
      hubs: [
        { name: "co-beta", state: "AVAILABLE" },
        { name: "co-security", state: "AVAILABLE" },
      ],
      spokes: ["co-alpha"],
    });
    try {
      // 1. file the delegation through the wrapper — the requester is stamped.
      const created = ws.delegate("co-alpha", ["create", "--manual", "delegation: build the report", "--hub", "co-beta"]);
      expect(created.code).toBe(0);
      expect(created.out).toMatch(/requester co-alpha/);
      const id = String(ws.readTickets()[0]["id"]);
      expect(readTicket(ws.govDir, id).delegation).toEqual({ requesting_project: "co-alpha" });

      // 2. change request: requested.
      const filed = ws.delegate("co-alpha", [
        "change-request",
        "file",
        id,
        "--scope-summary",
        "Add one approved deliverable artifact to the delegated scope",
        "--paths",
        "docs/report.md,README.md",
      ]);
      expect(filed.code).toBe(0);
      expect(filed.out).toMatch(/state requested/);

      // 3. co-security records its DEC; the hub dispatches the review, then
      // transcribes the verdict (QA H-1: the cited DEC must exist).
      ws.writeDec(ws.hubDir("co-security"), "DEC-20261206-09");
      const dispatch = ws.delegate("co-alpha", ["change-request", "review", id, "--actor", "hub-pm:co-beta"]);
      expect(dispatch.code).toBe(0);
      expect(dispatch.out).toMatch(/-> security_review/);

      const verdict = ws.delegate("co-alpha", [
        "change-request",
        "review",
        id,
        "--actor",
        "hub-pm",
        "--verdict",
        "pass",
        "--dec-ref",
        "DEC-20261206-09",
      ]);
      expect(verdict.code).toBe(0);
      expect(verdict.out).toMatch(/awaiting_approval/);

      // 4. the hub PM approves against its own DEC.
      ws.writeDec(ws.hubDir("co-beta"), "DEC-20261206-10");
      const approved = ws.delegate("co-alpha", [
        "change-request",
        "approve",
        id,
        "--actor",
        "hub-pm",
        "--dec-id",
        "DEC-20261206-10",
      ]);
      expect(approved.code).toBe(0);
      expect(approved.out).toMatch(/approved by hub-pm/);

      // 5. status renders the gate.
      const status = ws.delegate("co-alpha", ["status", id]);
      expect(status.code).toBe(0);
      expect(status.out).toMatch(/Delegation: co-alpha/);
      expect(status.out).toMatch(/\[approved\]/);

      // 6. the spoke proves approval before the next work step — through the
      // documented spoke command (the project is stamped from the shim).
      const verified = ws.delegate("co-alpha", ["approval-verify", id]);
      expect(verified.code).toBe(0);
      expect(verified.out).toMatch(/approved by hub-pm/);

      // The audit trail carries the full §4.6 chain.
      const actions = readTicket(ws.govDir, id)
        .history.filter((h) => typeof (h as { action?: string }).action === "string")
        .map((h) => (h as { action: string }).action);
      expect(actions).toEqual([
        "change-request-filed",
        "change-request-reviewed",
        "change-request-reviewed",
        "change-request-approved",
      ]);
    } finally {
      ws.gameover();
    }
  });

  test("the same flow refuses a scope edit that evades review (gate is fail-closed)", () => {
    const ws = createDelegationWorkspace({
      hubs: [{ name: "co-beta", state: "AVAILABLE" }],
      spokes: ["co-alpha"],
    });
    try {
      ws.delegate("co-alpha", ["create", "--manual", "delegation: build the report", "--hub", "co-beta"]);
      const id = String(ws.readTickets()[0]["id"]);
      ws.delegate("co-alpha", [
        "change-request",
        "file",
        id,
        "--scope-summary",
        "Add one approved deliverable artifact to the delegated scope",
        "--paths",
        "docs/report.md",
      ]);
      ws.writeDec(ws.hubDir("co-security"), "DEC-20261206-09");
      ws.delegate("co-alpha", ["change-request", "review", id, "--actor", "hub-pm"]);
      ws.delegate("co-alpha", [
        "change-request",
        "review",
        id,
        "--actor",
        "hub-pm",
        "--verdict",
        "pass",
        "--dec-ref",
        "DEC-20261206-09",
      ]);
      ws.writeDec(ws.hubDir("co-beta"), "DEC-20261206-10");
      ws.delegate("co-alpha", ["change-request", "approve", id, "--actor", "hub-pm", "--dec-id", "DEC-20261206-10"]);

      // A later scope edit invalidates the proof even though `approved` is stored.
      const path = ws.ticketPath(id);
      writeFileSync(
        path,
        readFileSync(path, "utf-8").replace(
          "Add one approved deliverable artifact to the delegated scope",
          "A different scope edited after approval",
        ),
        "utf-8",
      );
      const verified = ws.ticket(["approval-verify", id, "--project", "co-alpha"]);
      expect(verified.code).toBe(3);
      expect(verified.err).toMatch(/PAYLOAD_EDITED/);
    } finally {
      ws.gameover();
    }
  });
});
