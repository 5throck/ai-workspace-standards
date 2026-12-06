// change-request-state-machine.test.ts — the §4.2 approval state machine
// (spec 2026-12-06-spoke-delegation-improvement-gate-design).
//
// Coverage: every legal edge (file -> requested, dispatch -> security_review,
// verdict pass -> awaiting_approval, verdict fail -> rejected, hub approve ->
// approved, escalate -> approved, reject -> rejected, supersede from all five
// predecessors), every illegal edge as STATE_REFUSED, and the zero-write
// contract on refusals.
import { describe, test, expect } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ChangeRequestRefusedError,
  approveChangeRequest,
  approveChangeRequestEscalated,
  fileChangeRequest,
  readTicket,
  rejectChangeRequest,
  reviewChangeRequest,
  supersedeChangeRequest,
} from "../../scripts/helpers/ticket-store.ts";
import { payloadSha256, isActionEntry } from "../../scripts/helpers/ticket-schema.ts";
import type { Ticket } from "../../scripts/helpers/ticket-schema.ts";
import {
  createDelegationTicket,
  createDelegationWorkspace,
  REPO_ROOT,
  type Workspace,
} from "../helpers/delegation-workspace.ts";

const SCOPE = "Add one approved deliverable artifact to the delegated scope";
const REVIEW_DEC = "DEC-20261206-09";
const SCOPE2 = "Replace the agreed acceptance criterion for the delegated report";

interface Ctx {
  ws: Workspace;
  id: string;
  dir: string;
  hubDir: string;
  rootDecisionsDir: string;
  securityDecDir: string;
}

function setup(): Ctx {
  const ws = createDelegationWorkspace({ hubs: [{ name: "co-beta", state: "AVAILABLE" }], spokes: ["co-alpha"] });
  const id = createDelegationTicket(ws, { hub: "co-beta", requester: "co-alpha" });
  // QA H-1: every verdict cites a co-security DEC that really exists.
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

function filed(c: Ctx, scope = SCOPE): Ticket {
  return fileChangeRequest(c.dir, c.id, {
    scopeSummary: scope,
    affectedPaths: ["docs/report.md"],
    touchesAuthSurface: false,
  });
}

function dispatched(c: Ctx): Ticket {
  filed(c);
  return reviewChangeRequest(c.dir, c.id, { actor: "hub-pm" });
}

function awaiting(c: Ctx): Ticket {
  dispatched(c);
  return reviewChangeRequest(c.dir, c.id, { actor: "hub-pm", verdict: "pass", decRef: REVIEW_DEC, securityDecisionsDir: c.securityDecDir });
}

function approved(c: Ctx): Ticket {
  awaiting(c);
  c.ws.writeDec(c.hubDir, "DEC-20261206-10");
  approveChangeRequest(c.dir, c.id, {
    actor: "hub-pm",
    decId: "DEC-20261206-10",
    hubProjectDir: c.hubDir,
    rootDecisionsDir: c.rootDecisionsDir,
  });
  return readTicket(c.dir, c.id);
}

function stateActions(ticket: Ticket): string[] {
  return ticket.history.filter(isActionEntry).map((e) => e.action);
}

describe("fileChangeRequest", () => {
  test("files a CR at requested with the payload hash and the filed action", () => {
    const c = setup();
    try {
      const ticket = filed(c);
      const cr = ticket.delegation!.change_request!;
      expect(cr.state).toBe("requested");
      expect(cr.requested_by).toBe("co-alpha");
      expect(cr.affected_paths).toEqual(["docs/report.md"]);
      expect(cr.payload_sha256).toBe(payloadSha256({ ...cr, requesting_project: "co-alpha" }));
      const last = ticket.history[ticket.history.length - 1];
      expect(isActionEntry(last) && last.action).toBe("change-request-filed");
      expect(isActionEntry(last) && last.actor).toBe("spoke-pm:co-alpha");
    } finally {
      c.ws.gameover();
    }
  });

  test("a newer CR supersedes the old one and starts at requested (§4.11)", () => {
    const c = setup();
    try {
      filed(c);
      const ticket = filed(c, SCOPE2);
      const cr = ticket.delegation!.change_request!;
      expect(cr.id).toBe(`CR-${c.id}-02`);
      expect(cr.state).toBe("requested");
      const actions = stateActions(ticket);
      expect(actions).toEqual([
        "change-request-filed",
        "change-request-superseded",
        "change-request-filed",
      ]);
      const superseded = ticket.history.find((e) => isActionEntry(e) && e.action === "change-request-superseded");
      expect(isActionEntry(superseded!) && superseded.from).toBe("requested");
      expect(isActionEntry(superseded!) && superseded.reason).toContain("superseded by");
    } finally {
      c.ws.gameover();
    }
  });

  test("a ticket without a delegation block refuses with NO_DELEGATION", () => {
    const ws = createDelegationWorkspace({ hubs: [{ name: "co-beta", state: "AVAILABLE" }] });
    try {
      ws.ticket(["create", "--manual", "direct filing", "--hub", "co-beta"]);
      const id = String(ws.readTickets()[0]["id"]);
      const code = codeOf(() =>
        fileChangeRequest(ws.govDir, id, { scopeSummary: SCOPE, affectedPaths: ["a.md"], touchesAuthSurface: false }),
      );
      expect(code).toBe("NO_DELEGATION");
    } finally {
      ws.gameover();
    }
  });
});

describe("reviewChangeRequest", () => {
  test("the dispatch edge moves requested -> security_review", () => {
    const c = setup();
    try {
      filed(c);
      const ticket = reviewChangeRequest(c.dir, c.id, { actor: "hub-pm:co-beta" });
      expect(ticket.delegation!.change_request!.state).toBe("security_review");
      expect(ticket.delegation!.change_request!.security_review).toBeUndefined();
    } finally {
      c.ws.gameover();
    }
  });

  test("a second dispatch refuses with STATE_REFUSED and writes nothing", () => {
    const c = setup();
    try {
      dispatched(c);
      const before = readFileSync(c.ws.ticketPath(c.id), "utf-8");
      expect(codeOf(() => reviewChangeRequest(c.dir, c.id, { actor: "hub-pm" }))).toBe("STATE_REFUSED");
      expect(readFileSync(c.ws.ticketPath(c.id), "utf-8")).toBe(before);
    } finally {
      c.ws.gameover();
    }
  });

  test("a pass verdict moves security_review -> awaiting_approval and records the review", () => {
    const c = setup();
    try {
      dispatched(c);
      const ticket = reviewChangeRequest(c.dir, c.id, {
        actor: "hub-pm",
        verdict: "pass",
        decRef: REVIEW_DEC,
        securityDecisionsDir: c.securityDecDir,
        conditions: "under the security hub's documented caveats",
      });
      const cr = ticket.delegation!.change_request!;
      expect(cr.state).toBe("awaiting_approval");
      expect(cr.security_review).toMatchObject({
        verdict: "pass",
        reviewer: "co-security",
        ref: "DEC-20261206-09",
        reviewed_sha256: cr.payload_sha256,
      });
      expect(stateActions(ticket)).toEqual(["change-request-filed", "change-request-reviewed", "change-request-reviewed"]);
    } finally {
      c.ws.gameover();
    }
  });

  test("verdict=fail without a rejection ruling is a caller error; with one it lands as rejected", () => {
    const c = setup();
    try {
      dispatched(c);
      expect(() => reviewChangeRequest(c.dir, c.id, { actor: "hub-pm", verdict: "fail", decRef: REVIEW_DEC, securityDecisionsDir: c.securityDecDir })).toThrow(
        /rejection ruling/,
      );
      const ticket = reviewChangeRequest(c.dir, c.id, {
        actor: "hub-pm",
        verdict: "fail",
        decRef: REVIEW_DEC,
        securityDecisionsDir: c.securityDecDir,
        rejectionReason: "the change exceeds the triaged envelope for this delegation",
        rejectionDecId: "DEC-20261206-11",
      });
      const cr = ticket.delegation!.change_request!;
      expect(cr.state).toBe("rejected");
      expect(cr.rejection).toMatchObject({ by: "hub-pm", dec_id: "DEC-20261206-11" });
      expect(stateActions(ticket).pop()).toBe("change-request-rejected");
    } finally {
      c.ws.gameover();
    }
  });

  test("a verdict before the dispatch refuses with STATE_REFUSED", () => {
    const c = setup();
    try {
      filed(c);
      expect(codeOf(() => reviewChangeRequest(c.dir, c.id, { actor: "hub-pm", verdict: "pass", decRef: REVIEW_DEC, securityDecisionsDir: c.securityDecDir }))).toBe(
        "STATE_REFUSED",
      );
    } finally {
      c.ws.gameover();
    }
  });

  test("a spoke or wrong-hub actor may not review", () => {
    const c = setup();
    try {
      filed(c);
      expect(codeOf(() => reviewChangeRequest(c.dir, c.id, { actor: "spoke-pm:co-alpha" }))).toBe("HUB_MISMATCH");
      expect(codeOf(() => reviewChangeRequest(c.dir, c.id, { actor: "hub-pm:co-other" }))).toBe("HUB_MISMATCH");
    } finally {
      c.ws.gameover();
    }
  });

  test("N9 — a co-security DEGRADED + auth-surface change refuses the review and never reaches awaiting_approval", () => {
    const c = setup();
    try {
      fileChangeRequest(c.dir, c.id, {
        scopeSummary: SCOPE,
        affectedPaths: ["docs/report.md"],
        touchesAuthSurface: true,
      });
      reviewChangeRequest(c.dir, c.id, { actor: "hub-pm" });
      expect(
        codeOf(() =>
          reviewChangeRequest(c.dir, c.id, {
            actor: "hub-pm",
            verdict: "pass",
            decRef: REVIEW_DEC,
        securityDecisionsDir: c.securityDecDir,
            securityHubEffective: "DEGRADED",
          }),
        ),
      ).toBe("SECURITY_REVIEW_REFUSED");
      expect(readTicket(c.dir, c.id).delegation!.change_request!.state).toBe("security_review");
    } finally {
      c.ws.gameover();
    }
  });

  test("a CR without a change_request refuses review with NO_CHANGE_REQUEST", () => {
    const c = setup();
    try {
      expect(codeOf(() => reviewChangeRequest(c.dir, c.id, { actor: "hub-pm" }))).toBe("NO_CHANGE_REQUEST");
    } finally {
      c.ws.gameover();
    }
  });
});

describe("approve / reject edges", () => {
  test("hub approve moves awaiting_approval -> approved with the approval record", () => {
    const c = setup();
    try {
      const ticket = approved(c);
      const cr = ticket.delegation!.change_request!;
      expect(cr.state).toBe("approved");
      expect(cr.approval).toMatchObject({ by: "hub-pm", dec_id: "DEC-20261206-10", approved_sha256: cr.payload_sha256 });
      expect(stateActions(ticket).pop()).toBe("change-request-approved");
    } finally {
      c.ws.gameover();
    }
  });

  test("approve before any review refuses with SECURITY_REVIEW_MISSING and zero writes", () => {
    const c = setup();
    try {
      filed(c);
      const before = readFileSync(c.ws.ticketPath(c.id), "utf-8");
      c.ws.writeDec(c.hubDir, "DEC-20261206-10");
      const input = { actor: "hub-pm", decId: "DEC-20261206-10", hubProjectDir: c.hubDir, rootDecisionsDir: c.rootDecisionsDir };
      expect(codeOf(() => approveChangeRequest(c.dir, c.id, input))).toBe("SECURITY_REVIEW_MISSING");
      expect(
        codeOf(() =>
          approveChangeRequestEscalated(c.dir, c.id, {
            ...input,
            actor: "root-pm",
            escalationReason: "the target hub has no attested session after the waiting period",
          }),
        ),
      ).toBe("SECURITY_REVIEW_MISSING");
      expect(readFileSync(c.ws.ticketPath(c.id), "utf-8")).toBe(before);
    } finally {
      c.ws.gameover();
    }
  });

  test("N3 — approve of a rejected CR refuses with STATE_REFUSED, zero writes", () => {
    const c = setup();
    try {
      dispatched(c);
      reviewChangeRequest(c.dir, c.id, {
        actor: "hub-pm",
        verdict: "fail",
        decRef: REVIEW_DEC,
        securityDecisionsDir: c.securityDecDir,
        rejectionReason: "the change exceeds the triaged envelope for this delegation",
        rejectionDecId: "DEC-20261206-11",
      });
      const before = readFileSync(c.ws.ticketPath(c.id), "utf-8");
      c.ws.writeDec(c.hubDir, "DEC-20261206-10");
      expect(
        codeOf(() =>
          approveChangeRequest(c.dir, c.id, {
            actor: "hub-pm",
            decId: "DEC-20261206-10",
            hubProjectDir: c.hubDir,
            rootDecisionsDir: c.rootDecisionsDir,
          }),
        ),
      ).toBe("STATE_REFUSED");
      expect(readFileSync(c.ws.ticketPath(c.id), "utf-8")).toBe(before);
    } finally {
      c.ws.gameover();
    }
  });

  test("reject moves awaiting_approval -> rejected with the rejection record", () => {
    const c = setup();
    try {
      awaiting(c);
      c.ws.writeDec(c.hubDir, "DEC-20261206-11");
      const ticket = rejectChangeRequest(c.dir, c.id, {
        actor: "hub-pm",
        reason: "the change is outside the agreed acceptance envelope",
        decId: "DEC-20261206-11",
        hubProjectDir: c.hubDir,
      });
      expect(ticket.delegation!.change_request!.state).toBe("rejected");
      expect(ticket.delegation!.change_request!.rejection).toMatchObject({ dec_id: "DEC-20261206-11" });
      expect(stateActions(ticket).pop()).toBe("change-request-rejected");
    } finally {
      c.ws.gameover();
    }
  });

  test("a rejected CR never returns to awaiting_approval (STATE_REFUSED)", () => {
    const c = setup();
    try {
      dispatched(c);
      reviewChangeRequest(c.dir, c.id, {
        actor: "hub-pm",
        verdict: "fail",
        decRef: REVIEW_DEC,
        securityDecisionsDir: c.securityDecDir,
        rejectionReason: "the change exceeds the triaged envelope for this delegation",
        rejectionDecId: "DEC-20261206-11",
      });
      expect(codeOf(() => reviewChangeRequest(c.dir, c.id, { actor: "hub-pm" }))).toBe("STATE_REFUSED");
    } finally {
      c.ws.gameover();
    }
  });
});

describe("supersede — all five predecessors", () => {
  const drive: Record<string, (c: Ctx) => Ticket> = {
    requested: (c) => filed(c),
    security_review: (c) => dispatched(c),
    awaiting_approval: (c) => awaiting(c),
    approved: (c) => approved(c),
    rejected: (c) => {
      dispatched(c);
      return reviewChangeRequest(c.dir, c.id, {
        actor: "hub-pm",
        verdict: "fail",
        decRef: REVIEW_DEC,
        securityDecisionsDir: c.securityDecDir,
        rejectionReason: "the change exceeds the triaged envelope for this delegation",
        rejectionDecId: "DEC-20261206-11",
      });
    },
  };

  test.each(Object.keys(drive))("supersede from %s lands the edge + superseded_by", (state) => {
    const c = setup();
    try {
      drive[state](c);
      const ticket = supersedeChangeRequest(c.dir, c.id, { by: `CR-${c.id}-99` });
      const cr = ticket.delegation!.change_request!;
      expect(cr.state).toBe("superseded");
      expect(cr.superseded_by).toBe(`CR-${c.id}-99`);
      const last = ticket.history[ticket.history.length - 1];
      expect(isActionEntry(last) && last.action).toBe("change-request-superseded");
      expect(isActionEntry(last) && last.from).toBe(state);
    } finally {
      c.ws.gameover();
    }
  });

  test("superseding an already-superseded CR refuses with STATE_REFUSED", () => {
    const c = setup();
    try {
      filed(c);
      supersedeChangeRequest(c.dir, c.id, { by: `CR-${c.id}-99` });
      expect(codeOf(() => supersedeChangeRequest(c.dir, c.id, { by: `CR-${c.id}-98` }))).toBe("STATE_REFUSED");
    } finally {
      c.ws.gameover();
    }
  });

  test("--by must name a different CR id", () => {
    const c = setup();
    try {
      filed(c);
      const ownId = readTicket(c.dir, c.id).delegation!.change_request!.id;
      expect(codeOf(() => supersedeChangeRequest(c.dir, c.id, { by: ownId }))).toBe("STATE_REFUSED");
    } finally {
      c.ws.gameover();
    }
  });
});

describe("QA H-1 — the co-security DEC is verified, never trusted", () => {
  test("a fabricated dec-ref is refused with DEC_MISSING and zero writes", () => {
    const c = setup();
    try {
      dispatched(c);
      const before = readFileSync(c.ws.ticketPath(c.id), "utf-8");
      expect(
        codeOf(() =>
          reviewChangeRequest(c.dir, c.id, {
            actor: "hub-pm",
            verdict: "pass",
            decRef: "DEC-20261206-99",
            securityDecisionsDir: c.securityDecDir,
          }),
        ),
      ).toBe("DEC_MISSING");
      expect(readFileSync(c.ws.ticketPath(c.id), "utf-8")).toBe(before);
    } finally {
      c.ws.gameover();
    }
  });

  test("a malformed dec-ref and a missing decisions directory both refuse with DEC_MISSING", () => {
    const c = setup();
    try {
      dispatched(c);
      expect(
        codeOf(() =>
          reviewChangeRequest(c.dir, c.id, {
            actor: "hub-pm",
            verdict: "pass",
            decRef: "../../etc/passwd",
            securityDecisionsDir: c.securityDecDir,
          }),
        ),
      ).toBe("DEC_MISSING");
      expect(
        codeOf(() =>
          reviewChangeRequest(c.dir, c.id, { actor: "hub-pm", verdict: "pass", decRef: REVIEW_DEC }),
        ),
      ).toBe("DEC_MISSING");
      expect(readTicket(c.dir, c.id).delegation!.change_request!.state).toBe("security_review");
    } finally {
      c.ws.gameover();
    }
  });
});

describe("QA M-1 — the auth-surface floor fails closed (real state-file read)", () => {
  type SecState = "AVAILABLE" | "DEGRADED" | "UNAVAILABLE" | "NOT-ATTESTED";

  function cliSetup(securityState: SecState, touchesAuthSurface: boolean) {
    const ws = createDelegationWorkspace({
      hubs: [
        { name: "co-beta", state: "AVAILABLE" },
        { name: "co-security", state: securityState },
      ],
      spokes: ["co-alpha"],
    });
    ws.writeDec(ws.hubDir("co-security"), REVIEW_DEC);
    const id = createDelegationTicket(ws, { hub: "co-beta", requester: "co-alpha" });
    const file = ["change-request", "file", id, "--scope-summary", SCOPE, "--paths", "docs/report.md"];
    if (touchesAuthSurface) file.push("--touches-auth-surface");
    expect(ws.ticket(file).code).toBe(0);
    expect(ws.ticket(["change-request", "review", id, "--actor", "hub-pm"]).code).toBe(0);
    return { ws, id };
  }

  test.each(["UNAVAILABLE", "NOT-ATTESTED"] as const)(
    "co-security %s refuses an auth-surface verdict (fail closed)",
    (state) => {
      const { ws, id } = cliSetup(state, true);
      try {
        const result = ws.ticket([
          "change-request",
          "review",
          id,
          "--actor",
          "hub-pm",
          "--verdict",
          "pass",
          "--dec-ref",
          REVIEW_DEC,
        ]);
        expect(result.code).toBe(1);
        expect(result.err).toMatch(/SECURITY_REVIEW_REFUSED/);
        expect(readTicket(ws.govDir, id).delegation!.change_request!.state).toBe("security_review");
      } finally {
        ws.gameover();
      }
    },
  );

  test("co-security DEGRADED refuses an auth-surface verdict", () => {
    const { ws, id } = cliSetup("DEGRADED", true);
    try {
      const result = ws.ticket([
        "change-request",
        "review",
        id,
        "--actor",
        "hub-pm",
        "--verdict",
        "pass",
        "--dec-ref",
        REVIEW_DEC,
      ]);
      expect(result.code).toBe(1);
      expect(result.err).toMatch(/SECURITY_REVIEW_REFUSED/);
    } finally {
      ws.gameover();
    }
  });

  test("co-security DEGRADED requires --degraded-capabilities for a non-auth verdict and stores it", () => {
    const { ws, id } = cliSetup("DEGRADED", false);
    try {
      const missing = ws.ticket([
        "change-request",
        "review",
        id,
        "--actor",
        "hub-pm",
        "--verdict",
        "pass",
        "--dec-ref",
        REVIEW_DEC,
      ]);
      expect(missing.code).toBe(1);
      expect(missing.err).toMatch(/SECURITY_REVIEW_REFUSED/);
      expect(missing.err).toMatch(/degraded-capabilities/);

      const ok = ws.ticket([
        "change-request",
        "review",
        id,
        "--actor",
        "hub-pm",
        "--verdict",
        "pass",
        "--dec-ref",
        REVIEW_DEC,
        "--degraded-capabilities",
        "documentation",
      ]);
      expect(ok.code).toBe(0);
      expect(readTicket(ws.govDir, id).delegation!.change_request!.security_review).toMatchObject({
        verdict: "pass",
        degraded_capabilities: ["documentation"],
      });
    } finally {
      ws.gameover();
    }
  });
});

describe("QA M-4 — --security-decisions-dir is honoured only under the test seam", () => {
  test("the flag without TICKET_WORKSPACE_ROOT is a usage error before any ticket access", () => {
    const id = "T-20991231-999";
    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
    delete env.TICKET_WORKSPACE_ROOT;
    const proc = Bun.spawnSync(
      [
        process.execPath,
        join(REPO_ROOT, "scripts", "ticket.ts"),
        "change-request",
        "review",
        id,
        "--actor",
        "hub-pm",
        "--verdict",
        "pass",
        "--dec-ref",
        REVIEW_DEC,
        "--security-decisions-dir",
        "/tmp/x",
      ],
      { env, stdout: "pipe", stderr: "pipe" },
    );
    expect(proc.exitCode).toBe(1);
    expect(proc.stderr.toString()).toMatch(/--security-decisions-dir is a test seam/);
    expect(proc.stderr.toString()).toMatch(/<workspaceRoot>\/Projects\/co-security\/docs\/decisions/);
    // Refused before the store was ever consulted: no ticket file materialized.
    expect(existsSync(join(REPO_ROOT, "tickets", "governance", `${id}.yaml`))).toBe(false);
    expect(existsSync(join(REPO_ROOT, "tickets", `${id}.yaml`))).toBe(false);
  });
});
