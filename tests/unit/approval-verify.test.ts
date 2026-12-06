// approval-verify.test.ts — the §4.8 read-only proof
// (spec 2026-12-06-spoke-delegation-improvement-gate-design).
//
// Coverage: exit 0 on the hub path and the escalated path, and each exit-3 code
// (NOT_APPROVED, SHA_MISMATCH [N7], NO_DELEGATION, DEC_MISSING, PAYLOAD_EDITED).
// The command is read-only: the ticket bytes never change.
import { describe, test, expect } from "bun:test";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { load, dump, JSON_SCHEMA } from "js-yaml";
import {
  approveChangeRequest,
  approveChangeRequestEscalated,
  fileChangeRequest,
  readTicket,
  reviewChangeRequest,
} from "../../scripts/helpers/ticket-store.ts";
import { payloadSha256 } from "../../scripts/helpers/ticket-schema.ts";
import {
  createDelegationTicket,
  createDelegationWorkspace,
  type HubStateName,
  type Workspace,
} from "../helpers/delegation-workspace.ts";

const SCOPE = "Add one approved deliverable artifact to the delegated scope";
const REVIEW_DEC = "DEC-20261206-09";
const HUB_DEC = "DEC-20261206-10";
const ROOT_DEC = "DEC-20261206-20";
const HOUR = 3_600_000;

interface Ctx {
  ws: Workspace;
  id: string;
  hubDir: string;
}

function setup(hubState: HubStateName = "AVAILABLE"): Ctx {
  const ws = createDelegationWorkspace({ hubs: [{ name: "co-beta", state: hubState }], spokes: ["co-alpha"] });
  const id = createDelegationTicket(ws, { hub: "co-beta", requester: "co-alpha" });
  // QA H-1: the co-security verdict cites a DEC that exists at the standard path.
  ws.writeDec(ws.hubDir("co-security"), REVIEW_DEC);
  return { ws, id, hubDir: ws.hubDir("co-beta") };
}

function toAwaiting(c: Ctx): void {
  fileChangeRequest(c.ws.govDir, c.id, {
    scopeSummary: SCOPE,
    affectedPaths: ["docs/report.md"],
    touchesAuthSurface: false,
  });
  reviewChangeRequest(c.ws.govDir, c.id, { actor: "hub-pm" });
  reviewChangeRequest(c.ws.govDir, c.id, {
    actor: "hub-pm",
    verdict: "pass",
    decRef: REVIEW_DEC,
    securityDecisionsDir: `${c.ws.root}/Projects/co-security/docs/decisions`,
  });
}

function approveViaHub(c: Ctx): void {
  toAwaiting(c);
  c.ws.writeDec(c.hubDir, HUB_DEC);
  approveChangeRequest(c.ws.govDir, c.id, {
    actor: "hub-pm",
    decId: HUB_DEC,
    hubProjectDir: c.hubDir,
    rootDecisionsDir: `${c.ws.root}/docs/decisions`,
  });
}

function verify(c: Ctx, extra: string[] = []): { code: number; out: string; err: string } {
  return c.ws.ticket(["approval-verify", c.id, "--project", "co-alpha", ...extra]);
}

describe("exit 0", () => {
  test("a hub-approved change request verifies, and the command is read-only", () => {
    const c = setup();
    try {
      approveViaHub(c);
      const before = readFileSync(c.ws.ticketPath(c.id), "utf-8");
      const result = verify(c);
      expect(result.code).toBe(0);
      expect(result.out).toMatch(/approved by hub-pm/);
      expect(readFileSync(c.ws.ticketPath(c.id), "utf-8")).toBe(before);
    } finally {
      c.ws.gameover();
    }
  });

  test("--sha equal to the approved payload hash passes", () => {
    const c = setup();
    try {
      approveViaHub(c);
      const hash = readTicket(c.ws.govDir, c.id).delegation!.change_request!.approval!.approved_sha256;
      const result = verify(c, ["--sha", hash]);
      expect(result.code).toBe(0);
    } finally {
      c.ws.gameover();
    }
  });

  test("an escalated approval verifies identically (same exit code, same output shape)", () => {
    const c = setup("NOT-ATTESTED");
    try {
      toAwaiting(c);
      c.ws.writeDec(c.ws.root, ROOT_DEC);
      approveChangeRequestEscalated(c.ws.govDir, c.id, {
        actor: "root-pm",
        decId: ROOT_DEC,
        hubProjectDir: c.hubDir,
        rootDecisionsDir: `${c.ws.root}/docs/decisions`,
        escalationReason: "the target hub has no attested session after the waiting period",
        nowMs: Date.now() + 73 * HOUR,
      });
      const result = verify(c);
      expect(result.code).toBe(0);
      expect(result.out).toMatch(/approved by root-pm/);
    } finally {
      c.ws.gameover();
    }
  });
});

describe("exit 3 codes", () => {
  test("NOT_APPROVED — awaiting_approval is not an approval", () => {
    const c = setup();
    try {
      toAwaiting(c);
      const result = verify(c);
      expect(result.code).toBe(3);
      expect(result.err).toMatch(/\[NOT_APPROVED\]/);
    } finally {
      c.ws.gameover();
    }
  });

  test("NOT_APPROVED — a different --project cannot verify another spoke's approval", () => {
    const c = setup();
    try {
      approveViaHub(c);
      const result = c.ws.ticket(["approval-verify", c.id, "--project", "co-other"]);
      expect(result.code).toBe(3);
      expect(result.err).toMatch(/\[NOT_APPROVED\]/);
    } finally {
      c.ws.gameover();
    }
  });

  test("NO_DELEGATION — a direct ticket has no approval gate", () => {
    const ws = createDelegationWorkspace({ hubs: [{ name: "co-beta", state: "AVAILABLE" }] });
    try {
      ws.ticket(["create", "--manual", "direct filing", "--hub", "co-beta"]);
      const id = String(ws.readTickets()[0]["id"]);
      const result = ws.ticket(["approval-verify", id, "--project", "co-alpha"]);
      expect(result.code).toBe(3);
      expect(result.err).toMatch(/\[NO_DELEGATION\]/);
    } finally {
      ws.gameover();
    }
  });

  test("DEC_MISSING — deleting the cited DEC invalidates the proof", () => {
    const c = setup();
    try {
      approveViaHub(c);
      rmSync(join(c.hubDir, "docs", "decisions", `${HUB_DEC}.md`));
      const result = verify(c);
      expect(result.code).toBe(3);
      expect(result.err).toMatch(/\[DEC_MISSING\]/);
    } finally {
      c.ws.gameover();
    }
  });

  test("PAYLOAD_EDITED — a scope edit after approval invalidates the proof", () => {
    const c = setup();
    try {
      approveViaHub(c);
      const path = c.ws.ticketPath(c.id);
      writeFileSync(
        path,
        readFileSync(path, "utf-8").replace(SCOPE, "The scope was edited after the approval landed"),
        "utf-8",
      );
      const result = verify(c);
      expect(result.code).toBe(3);
      expect(result.err).toMatch(/\[PAYLOAD_EDITED\]/);
    } finally {
      c.ws.gameover();
    }
  });

  test("N7 — SHA_MISMATCH on a stale --sha", () => {
    const c = setup();
    try {
      approveViaHub(c);
      const result = verify(c, ["--sha", "f".repeat(64)]);
      expect(result.code).toBe(3);
      expect(result.err).toMatch(/\[SHA_MISMATCH\]/);
    } finally {
      c.ws.gameover();
    }
  });

  test("NOT_APPROVED — the ticket's hub outside hub_topology.hubs[] cannot verify", () => {
    const c = setup();
    try {
      approveViaHub(c);
      const path = c.ws.ticketPath(c.id);
      const ticket = load(readFileSync(path, "utf-8"), { schema: JSON_SCHEMA }) as Record<string, unknown>;
      ticket["hub"] = "co-game"; // a legacy-style value; read still validates
      writeFileSync(path, dump(ticket), "utf-8");
      const result = verify(c);
      expect(result.code).toBe(3);
      expect(result.err).toMatch(/\[NOT_APPROVED\]/);
      expect(readTicket(c.ws.govDir, c.id).hub).toBe("co-game"); // no read-time rule
    } finally {
      c.ws.gameover();
    }
  });
});

describe("QA H-1 — the co-security DEC must still exist at verify time", () => {
  test("deleting the cited co-security DEC fails with DEC_MISSING", () => {
    const c = setup();
    try {
      approveViaHub(c);
      rmSync(join(c.ws.root, "Projects", "co-security", "docs", "decisions", `${REVIEW_DEC}.md`));
      const result = verify(c);
      expect(result.code).toBe(3);
      expect(result.err).toMatch(/\[DEC_MISSING\]/);
      expect(result.err).toMatch(/security review cites/);
    } finally {
      c.ws.gameover();
    }
  });
});

describe("QA M-2 — requesting_project is inside the payload hash", () => {
  test("re-pointing the requester after approval fails SHA_MISMATCH against the approved hash", () => {
    const c = setup();
    try {
      approveViaHub(c);
      const approvedHash = readTicket(c.ws.govDir, c.id).delegation!.change_request!.approval!.approved_sha256;
      const path = c.ws.ticketPath(c.id);
      const ticket = load(readFileSync(path, "utf-8"), { schema: JSON_SCHEMA }) as Record<string, unknown>;
      const delegation = ticket["delegation"] as Record<string, unknown>;
      delegation["requesting_project"] = "co-gamma";
      // Keep the schema's requested_by pairing valid; the payload hash binds
      // requesting_project, not requested_by.
      (delegation["change_request"] as Record<string, unknown>)["requested_by"] = "co-gamma";
      writeFileSync(path, dump(ticket), "utf-8");

      const mismatch = c.ws.ticket(["approval-verify", c.id, "--project", "co-gamma", "--sha", approvedHash]);
      expect(mismatch.code).toBe(3);
      expect(mismatch.err).toMatch(/\[SHA_MISMATCH\]/);

      const edited = c.ws.ticket(["approval-verify", c.id, "--project", "co-gamma"]);
      expect(edited.code).toBe(3);
      expect(edited.err).toMatch(/\[PAYLOAD_EDITED\]/);
    } finally {
      c.ws.gameover();
    }
  });
});

describe("usage", () => {
  test("a missing --project is a usage error (exit 1)", () => {
    const c = setup();
    try {
      const result = c.ws.ticket(["approval-verify", c.id]);
      expect(result.code).toBe(1);
      expect(result.err).toMatch(/usage: ticket\.ts approval-verify/);
    } finally {
      c.ws.gameover();
    }
  });

  test("store-level verify reports the same payload hash the schema computes", () => {
    const c = setup();
    try {
      approveViaHub(c);
      const cr = readTicket(c.ws.govDir, c.id).delegation!.change_request!;
      expect(cr.approval!.approved_sha256).toBe(payloadSha256({ ...cr, requesting_project: "co-alpha" }));
    } finally {
      c.ws.gameover();
    }
  });
});
