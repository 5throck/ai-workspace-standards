// change-request-approval.test.ts — the §4.3 hub-PM approval path
// (spec 2026-12-06-spoke-delegation-improvement-gate-design).
//
// Coverage: approve/reject happy paths, the history action shape, DEC linkage,
// N1 (self-approval), N2 (review missing), N3 (rejected state), N5 (approval
// refused on an expired lease), N6 (scope edited after review), N8 (hub DEC
// missing), idempotent re-approval, and SUPERSEDED_REFUSED for a changed hash.
import { describe, test, expect } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import {
  ChangeRequestRefusedError,
  approveChangeRequest,
  fileChangeRequest,
  readTicket,
  rejectChangeRequest,
  reviewChangeRequest,
} from "../../scripts/helpers/ticket-store.ts";
import type { Ticket } from "../../scripts/helpers/ticket-schema.ts";
import { isActionEntry } from "../../scripts/helpers/ticket-schema.ts";
import {
  createDelegationTicket,
  createDelegationWorkspace,
  type HubStateName,
  type Workspace,
} from "../helpers/delegation-workspace.ts";

const SCOPE = "Add one approved deliverable artifact to the delegated scope";
const HUB_DEC = "DEC-20261206-10";
const REVIEW_DEC = "DEC-20261206-09";

interface Ctx {
  ws: Workspace;
  id: string;
  dir: string;
  hubDir: string;
  rootDecisionsDir: string;
  securityDecDir: string;
}

function setup(hubState: HubStateName = "AVAILABLE", hubAt?: string): Ctx {
  const ws = createDelegationWorkspace({
    hubs: [{ name: "co-beta", state: hubState, ...(hubAt ? { at: hubAt } : {}) }],
    spokes: ["co-alpha"],
  });
  const id = createDelegationTicket(ws, { hub: "co-beta", requester: "co-alpha" });
  ws.writeDec(ws.hubDir("co-security"), REVIEW_DEC);
  return {
    ws,
    id,
    dir: ws.govDir,
    hubDir: ws.hubDir("co-beta"),
    rootDecisionsDir: `${ws.root}/docs/decisions`,
    securityDecDir: `${ws.root}/Projects/co-security/docs/decisions`,
  };
}

function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (err) {
    if (err instanceof ChangeRequestRefusedError) return err.code;
    throw err;
  }
  return "NO_THROW";
}

function toAwaiting(c: Ctx, scope = SCOPE): Ticket {
  fileChangeRequest(c.dir, c.id, { scopeSummary: scope, affectedPaths: ["docs/report.md"], touchesAuthSurface: false });
  reviewChangeRequest(c.dir, c.id, { actor: "hub-pm" });
  return reviewChangeRequest(c.dir, c.id, { actor: "hub-pm", verdict: "pass", decRef: REVIEW_DEC, securityDecisionsDir: c.securityDecDir });
}

function approveInput(c: Ctx, actor = "hub-pm", decId = HUB_DEC) {
  return { actor, decId, hubProjectDir: c.hubDir, rootDecisionsDir: c.rootDecisionsDir };
}

function snapshot(c: Ctx): string {
  return readFileSync(c.ws.ticketPath(c.id), "utf-8");
}

describe("hub-PM approval", () => {
  test("records the evidence-backed approval and the full §4.6 history entry", () => {
    const c = setup();
    try {
      toAwaiting(c);
      c.ws.writeDec(c.hubDir, HUB_DEC);
      const before = readTicket(c.dir, c.id);
      const result = approveChangeRequest(c.dir, c.id, approveInput(c));
      expect(result.noop).toBe(false);
      expect(result.code).toBeNull();
      const cr = result.ticket.delegation!.change_request!;
      expect(cr.state).toBe("approved");
      expect(cr.approval).toMatchObject({
        by: "hub-pm",
        dec_id: HUB_DEC,
        approved_sha256: cr.payload_sha256,
        at: cr.approval!.at,
      });
      expect(cr.approval!.escalated).toBeUndefined();
      const last = result.ticket.history[result.ticket.history.length - 1];
      expect(isActionEntry(last)).toBe(true);
      expect(last).toMatchObject({
        action: "change-request-approved",
        actor: "hub-pm",
        from: "awaiting_approval",
        to: "approved",
        field: "change_request",
        decision: HUB_DEC,
      });
      expect(result.ticket.history.length).toBe(before.history.length + 1);
    } finally {
      c.ws.gameover();
    }
  });

  test("rejection is a hub-PM decision with a hub DEC", () => {
    const c = setup();
    try {
      toAwaiting(c);
      c.ws.writeDec(c.hubDir, "DEC-20261206-11");
      const ticket = rejectChangeRequest(c.dir, c.id, {
        actor: "hub-pm",
        reason: "the change is outside the agreed acceptance envelope",
        decId: "DEC-20261206-11",
        hubProjectDir: c.hubDir,
      });
      expect(ticket.delegation!.change_request!.state).toBe("rejected");
      const last = ticket.history[ticket.history.length - 1];
      expect(last).toMatchObject({ action: "change-request-rejected", from: "awaiting_approval", to: "rejected" });
    } finally {
      c.ws.gameover();
    }
  });
});

describe("N1 — self-approval is refused", () => {
  test("a spoke actor (spoke-pm / spoke-tenant) is refused with zero writes", () => {
    const c = setup();
    try {
      toAwaiting(c);
      c.ws.writeDec(c.hubDir, HUB_DEC);
      const before = snapshot(c);
      expect(codeOf(() => approveChangeRequest(c.dir, c.id, approveInput(c, "spoke-pm:co-alpha")))).toBe(
        "SELF_APPROVAL_REFUSED",
      );
      expect(codeOf(() => approveChangeRequest(c.dir, c.id, approveInput(c, "spoke-tenant:gw-0123456789ab")))).toBe(
        "SELF_APPROVAL_REFUSED",
      );
      expect(snapshot(c)).toBe(before);
    } finally {
      c.ws.gameover();
    }
  });

  test("a hub-pm actor whose project is the requesting project is refused", () => {
    const c = setup();
    try {
      toAwaiting(c);
      c.ws.writeDec(c.hubDir, HUB_DEC);
      expect(codeOf(() => approveChangeRequest(c.dir, c.id, approveInput(c, "hub-pm:co-alpha")))).toBe(
        "SELF_APPROVAL_REFUSED",
      );
    } finally {
      c.ws.gameover();
    }
  });
});

describe("N2 — no approval on an unreviewed scope", () => {
  test("security_review absent refuses with SECURITY_REVIEW_MISSING, zero writes", () => {
    const c = setup();
    try {
      fileChangeRequest(c.dir, c.id, { scopeSummary: SCOPE, affectedPaths: ["docs/report.md"], touchesAuthSurface: false });
      c.ws.writeDec(c.hubDir, HUB_DEC);
      const before = snapshot(c);
      expect(codeOf(() => approveChangeRequest(c.dir, c.id, approveInput(c)))).toBe("SECURITY_REVIEW_MISSING");
      expect(snapshot(c)).toBe(before);
    } finally {
      c.ws.gameover();
    }
  });
});

describe("N3 — a rejected CR is terminal", () => {
  test("approve of a rejected CR refuses with STATE_REFUSED, zero writes", () => {
    const c = setup();
    try {
      fileChangeRequest(c.dir, c.id, {
        scopeSummary: SCOPE,
        affectedPaths: ["docs/report.md"],
        touchesAuthSurface: false,
      });
      reviewChangeRequest(c.dir, c.id, { actor: "hub-pm" });
      reviewChangeRequest(c.dir, c.id, {
        actor: "hub-pm",
        verdict: "fail",
        decRef: REVIEW_DEC,
        securityDecisionsDir: c.securityDecDir,
        rejectionReason: "the change exceeds the triaged envelope for this delegation",
        rejectionDecId: "DEC-20261206-11",
      });
      c.ws.writeDec(c.hubDir, HUB_DEC);
      const before = snapshot(c);
      expect(codeOf(() => approveChangeRequest(c.dir, c.id, approveInput(c)))).toBe("STATE_REFUSED");
      expect(snapshot(c)).toBe(before);
    } finally {
      c.ws.gameover();
    }
  });
});

describe("N5 — an expired lease files but cannot approve", () => {
  test("filing queues; approval refuses with HUB_NOT_ATTESTED, zero writes", () => {
    const c = setup("AVAILABLE", "2026-11-02T00:00:00.000Z");
    try {
      // createDelegationTicket already proved the filing was admitted.
      toAwaiting(c);
      c.ws.writeDec(c.hubDir, HUB_DEC);
      const before = snapshot(c);
      expect(codeOf(() => approveChangeRequest(c.dir, c.id, approveInput(c)))).toBe("HUB_NOT_ATTESTED");
      expect(snapshot(c)).toBe(before);
    } finally {
      c.ws.gameover();
    }
  });
});

describe("N6 — snapshot staleness", () => {
  test("a scope edited after the review refuses with SNAPSHOT_STALE, zero writes", () => {
    const c = setup();
    try {
      toAwaiting(c);
      c.ws.writeDec(c.hubDir, HUB_DEC);
      // A scope edit that leaves the stored hashes untouched — exactly what a
      // hand-edit or a careless re-render produces.
      const path = c.ws.ticketPath(c.id);
      const original = readFileSync(path, "utf-8");
      const edited = original.replace(SCOPE, "The scope was edited after the co-security review landed");
      expect(edited).not.toBe(original);
      writeFileSync(path, edited, "utf-8");
      const before = readFileSync(path, "utf-8");
      expect(codeOf(() => approveChangeRequest(c.dir, c.id, approveInput(c)))).toBe("SNAPSHOT_STALE");
      expect(readFileSync(path, "utf-8")).toBe(before);
    } finally {
      c.ws.gameover();
    }
  });
});

describe("N8 — DEC linkage is mandatory", () => {
  test("a hub-pm approval citing an absent DEC refuses with DEC_MISSING, zero writes", () => {
    const c = setup();
    try {
      toAwaiting(c);
      const before = snapshot(c);
      expect(codeOf(() => approveChangeRequest(c.dir, c.id, approveInput(c, "hub-pm", "DEC-20261206-77")))).toBe(
        "DEC_MISSING",
      );
      expect(snapshot(c)).toBe(before);
    } finally {
      c.ws.gameover();
    }
  });

  test("the DEC must live in the HUB project's docs/decisions (root DECs do not satisfy the hub path)", () => {
    const c = setup();
    try {
      toAwaiting(c);
      c.ws.writeDec(c.ws.root, HUB_DEC); // wrong location for the hub path
      expect(codeOf(() => approveChangeRequest(c.dir, c.id, approveInput(c)))).toBe("DEC_MISSING");
    } finally {
      c.ws.gameover();
    }
  });
});

describe("§4.5 idempotency and concurrency", () => {
  test("re-approving with the same hash is a no-op success with no second history entry", () => {
    const c = setup();
    try {
      toAwaiting(c);
      c.ws.writeDec(c.hubDir, HUB_DEC);
      const first = approveChangeRequest(c.dir, c.id, approveInput(c));
      const second = approveChangeRequest(c.dir, c.id, approveInput(c));
      expect(second.noop).toBe(true);
      expect(second.ticket.history.length).toBe(first.ticket.history.length);
    } finally {
      c.ws.gameover();
    }
  });

  test("a changed payload against an approved CR refuses with SUPERSEDED_REFUSED", () => {
    const c = setup();
    try {
      toAwaiting(c);
      c.ws.writeDec(c.hubDir, HUB_DEC);
      approveChangeRequest(c.dir, c.id, approveInput(c));
      const path = c.ws.ticketPath(c.id);
      writeFileSync(path, readFileSync(path, "utf-8").replace(SCOPE, "A different scope edited after approval"), "utf-8");
      expect(codeOf(() => approveChangeRequest(c.dir, c.id, approveInput(c)))).toBe("SUPERSEDED_REFUSED");
    } finally {
      c.ws.gameover();
    }
  });
});

describe("HUB_MISMATCH", () => {
  test("a hub-pm actor for another hub is refused", () => {
    const c = setup();
    try {
      toAwaiting(c);
      c.ws.writeDec(c.hubDir, HUB_DEC);
      expect(codeOf(() => approveChangeRequest(c.dir, c.id, approveInput(c, "hub-pm:co-other")))).toBe("HUB_MISMATCH");
    } finally {
      c.ws.gameover();
    }
  });
});
