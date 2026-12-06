// delegation-content-guard.test.ts — §5.5: the change-request prose is guarded
// (spec 2026-12-06-spoke-delegation-improvement-gate-design).
//
// Coverage: guardTicketWrite flags text inside scope_summary, security_review
// conditions and rejection.reason (N10); a PRIV- pointer passes; machine fields
// (hashes, ids) are not scanned; the pinned field-walk property; and the CLI
// write path — shadow records `would_block:`, enforce blocks with zero writes.
import { describe, test, expect } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { classifyTicketContent } from "../../scripts/lib/ticket-content-guard.ts";
import { evaluateTicketContent } from "../../scripts/lib/ticket-content-evaluate.ts";
import { guardTicketWrite } from "../../scripts/lib/ticket-content-runtime.ts";
import { createDelegationTicket, createDelegationWorkspace, REPO_ROOT } from "../helpers/delegation-workspace.ts";

const SECRET = `password = ${"fictionalvalue123"}`;
const HASH = "a".repeat(64);
const SCOPE = "Add one approved deliverable artifact to the delegated scope";

function crTicket(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: 1,
    id: "T-20261206-001",
    kind: "manual",
    title: "delegation fixture",
    priority: "normal",
    status: "backlog",
    hub: "co-beta",
    delegation: {
      requesting_project: "co-alpha",
      change_request: {
        id: "CR-T-20261206-001-01",
        state: "requested",
        requested_at: "2026-12-06T09:00:00.000+09:00",
        requested_by: "co-alpha",
        scope_summary: SCOPE,
        affected_paths: ["docs/report.md"],
        touches_auth_surface: false,
        payload_sha256: HASH,
        ...overrides,
      },
    },
    attempts: 0,
    created_at: "2026-12-06T09:00:00.000+09:00",
    history: [{ at: "2026-12-06T09:00:00.000+09:00", from: null, to: "backlog" }],
    result: null,
    error: null,
  };
}

describe("pinned field walk (§5.5)", () => {
  test("scope_summary, security_review.conditions, degraded_capabilities and rejection.reason are all scanned", () => {
    const findings = [
      ...classifyTicketContent(crTicket({ scope_summary: `${SCOPE} ${SECRET}` })),
      ...classifyTicketContent(crTicket({ security_review: { conditions: SECRET } })),
      ...classifyTicketContent(crTicket({ security_review: { degraded_capabilities: [SECRET] } })),
      ...classifyTicketContent(crTicket({ rejection: { reason: SECRET } })),
    ].filter((f) => f.ruleKey === "P:secret-assignment");
    expect(findings.map((f) => f.fieldPath).sort()).toEqual([
      "delegation.change_request.rejection.reason",
      "delegation.change_request.scope_summary",
      "delegation.change_request.security_review.conditions",
      "delegation.change_request.security_review.degraded_capabilities[0]",
    ]);
  });

  test("a PRIV- pointer and machine fields never trip a rule", () => {
    const ticket = crTicket({
      scope_summary: `${SCOPE}; details in PRIV-20261206-01`,
      private_ref: "PRIV-20261206-01",
    });
    expect(classifyTicketContent(ticket).filter((f) => f.verdict !== "DISPLAY")).toEqual([]);
  });

  test("a bare payload hash is not scanned (machine field)", () => {
    expect(classifyTicketContent(crTicket()).filter((f) => f.ruleKey === "P:long-hex")).toEqual([]);
  });

  test("no matched text is ever returned", () => {
    const findings = classifyTicketContent(crTicket({ scope_summary: `${SCOPE} ${SECRET}` }));
    expect(JSON.stringify(findings)).not.toContain("fictionalvalue123");
  });
});

describe("N10 — guardTicketWrite blocks; shadow records would_block", () => {
  test("shadow mode records the finding without blocking", () => {
    const ticket = crTicket({ scope_summary: `${SCOPE} ${SECRET}` });
    const result = evaluateTicketContent(REPO_ROOT, ticket, { patterns: "shadow", denylist: "off", keywords: "off" });
    expect(result.blocked).toHaveLength(0);
    expect(result.shadow.map((f) => f.fieldPath)).toContain("delegation.change_request.scope_summary");
  });

  test("enforce mode blocks the write", () => {
    const ticket = crTicket({ scope_summary: `${SCOPE} ${SECRET}` });
    const result = evaluateTicketContent(REPO_ROOT, ticket, { patterns: "enforce", denylist: "off", keywords: "off" });
    expect(result.blocked.map((f) => f.ruleKey)).toContain("P:secret-assignment");
  });

  test("guardTicketWrite throws under the enforce raise and the record keeps the fieldPath", () => {
    const previous = process.env.AIWS_TICKET_CONTENT_PATTERNS_MODE;
    process.env.AIWS_TICKET_CONTENT_PATTERNS_MODE = "enforce";
    try {
      expect(() => guardTicketWrite(crTicket({ scope_summary: `${SCOPE} ${SECRET}` }))).toThrow(
        /P:secret-assignment@delegation\.change_request\.scope_summary#1/,
      );
    } finally {
      if (previous === undefined) delete process.env.AIWS_TICKET_CONTENT_PATTERNS_MODE;
      else process.env.AIWS_TICKET_CONTENT_PATTERNS_MODE = previous;
    }
  });

  test("the CLI write path: shadow files and prints would_block; enforce refuses with zero writes", () => {
    const ws = createDelegationWorkspace({ hubs: [{ name: "co-beta", state: "AVAILABLE" }], spokes: ["co-alpha"] });
    try {
      const id = createDelegationTicket(ws, { hub: "co-beta", requester: "co-alpha" });
      const args = ["change-request", "file", id, "--scope-summary", `${SCOPE}. ${SECRET}`, "--paths", "a.md"];

      const shadow = ws.ticket(args);
      expect(shadow.code).toBe(0);
      expect(shadow.err).toMatch(/would_block:P:secret-assignment/);
      expect(shadow.err).toMatch(/delegation\.change_request\.scope_summary/);

      const second = createDelegationTicket(ws, {
        hub: "co-beta",
        requester: "co-alpha",
        title: "second delegation fixture",
      });
      const before = readdirSync(ws.govDir).filter((f) => f.endsWith(".yaml")).length;
      const enforced = ws.ticket(
        ["change-request", "file", second, "--scope-summary", `${SCOPE}. ${SECRET}`, "--paths", "a.md"],
        { AIWS_TICKET_CONTENT_PATTERNS_MODE: "enforce" },
      );
      expect(enforced.code).toBe(1);
      expect(enforced.err).toMatch(/write blocked/);
      const after = readdirSync(ws.govDir).filter((f) => f.endsWith(".yaml")).length;
      expect(after).toBe(before);
    } finally {
      ws.gameover();
    }
  });
});

describe("guard plumbing no-ops", () => {
  test("an empty store mutation is not needed to exercise the guard (mkdtemp sanity)", () => {
    const dir = mkdtempSync(join(tmpdir(), "content-guard-"));
    try {
      mkdirSync(join(dir, "tickets"), { recursive: true });
      expect(classifyTicketContent({})).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
