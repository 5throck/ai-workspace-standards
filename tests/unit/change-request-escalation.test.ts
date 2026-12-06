// change-request-escalation.test.ts — the §4.9 root-PM escalation
// (spec 2026-12-06-spoke-delegation-improvement-gate-design).
//
// Coverage: the 3-day boundary (N13 just under / allowed just over), N14
// (attested hub refuses), N15 (auth-surface floor under DEGRADED), N16 (the
// escalation waives neither the verdict nor the hash), N17 (root DEC), N18 (no
// derivable awaiting_since), the escalated ticket shape, the distinct history
// action, and approval-verify accepting the escalated result identically.
import { describe, test, expect } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { load, dump, JSON_SCHEMA } from "js-yaml";
import {
  ChangeRequestRefusedError,
  approveChangeRequestEscalated,
  changeRequestAwaitingSince,
  fileChangeRequest,
  readTicket,
  reviewChangeRequest,
  verifyApproval,
} from "../../scripts/helpers/ticket-store.ts";
import { isActionEntry } from "../../scripts/helpers/ticket-schema.ts";
import {
  createDelegationTicket,
  createDelegationWorkspace,
  type HubStateName,
  type Workspace,
} from "../helpers/delegation-workspace.ts";

const SCOPE = "Add one approved deliverable artifact to the delegated scope";
const REVIEW_DEC = "DEC-20261206-09";
const ROOT_DEC = "DEC-20261206-20";
const HOUR = 3_600_000;
const REASON = "the target hub has no attested session after the waiting period";

interface Ctx {
  ws: Workspace;
  id: string;
  dir: string;
  hubDir: string;
  rootDecisionsDir: string;
  securityDecDir: string;
}

function setup(hubState: HubStateName = "NOT-ATTESTED", touchesAuthSurface = false): Ctx {
  const ws = createDelegationWorkspace({
    hubs: [
      { name: "co-beta", state: hubState },
      { name: "co-security", state: "AVAILABLE" },
    ],
    spokes: ["co-alpha"],
  });
  const id = createDelegationTicket(ws, { hub: "co-beta", requester: "co-alpha" });
  ws.writeDec(ws.hubDir("co-security"), REVIEW_DEC);
  fileChangeRequest(ws.govDir, id, {
    scopeSummary: SCOPE,
    affectedPaths: ["docs/report.md"],
    touchesAuthSurface,
  });
  reviewChangeRequest(ws.govDir, id, { actor: "hub-pm" });
  reviewChangeRequest(ws.govDir, id, {
    actor: "hub-pm",
    verdict: "pass",
    decRef: REVIEW_DEC,
    securityDecisionsDir: `${ws.root}/Projects/co-security/docs/decisions`,
  });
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

function escalate(c: Ctx, opts: { atHours: number; decId?: string; reason?: string }): unknown {
  return approveChangeRequestEscalated(c.dir, c.id, {
    actor: "root-pm",
    decId: opts.decId ?? ROOT_DEC,
    hubProjectDir: c.hubDir,
    rootDecisionsDir: c.rootDecisionsDir,
    escalationReason: opts.reason ?? REASON,
    nowMs: Date.now() + opts.atHours * HOUR,
  });
}

describe("N13 / the 3-day boundary", () => {
  test("71 hours after awaiting_approval refuses with ESCALATION_TOO_EARLY, zero writes", () => {
    const c = setup();
    try {
      c.ws.writeDec(c.ws.root, ROOT_DEC);
      const before = readFileSync(c.ws.ticketPath(c.id), "utf-8");
      expect(codeOf(() => escalate(c, { atHours: 71 }))).toBe("ESCALATION_TOO_EARLY");
      expect(readFileSync(c.ws.ticketPath(c.id), "utf-8")).toBe(before);
    } finally {
      c.ws.gameover();
    }
  });

  test("the clock starts at the last change-request-reviewed entry", () => {
    const c = setup();
    try {
      const since = changeRequestAwaitingSince(readTicket(c.dir, c.id));
      expect(since).not.toBeNull();
      const at = Date.parse(since!);
      expect(Number.isNaN(at)).toBe(false);
      expect(Date.now() - at).toBeLessThan(HOUR);
    } finally {
      c.ws.gameover();
    }
  });
});

describe("the allowed escalation", () => {
  test("73 hours with a NOT-ATTESTED hub and a root DEC approves and prints ESCALATION_ALLOWED", () => {
    const c = setup();
    try {
      c.ws.writeDec(c.ws.root, ROOT_DEC);
      const result = escalate(c, { atHours: 73 }) as {
        ticket: ReturnType<typeof readTicket>;
        noop: boolean;
        code: string | null;
      };
      expect(result.code).toBe("ESCALATION_ALLOWED");
      expect(result.noop).toBe(false);
      const cr = result.ticket.delegation!.change_request!;
      expect(cr.state).toBe("approved");
      expect(cr.approval).toMatchObject({
        by: "root-pm",
        escalated: true,
        escalation_reason: REASON,
        dec_id: ROOT_DEC,
      });
      // §4.9 item 6: the three fields land together — a reader never infers the override.
      expect(cr.approval!.escalated).toBe(true);
      const last = result.ticket.history[result.ticket.history.length - 1];
      expect(isActionEntry(last)).toBe(true);
      expect(last).toMatchObject({ action: "change-request-approved-escalated", actor: "root-pm" });
      expect(last).not.toMatchObject({ action: "change-request-approved" });
    } finally {
      c.ws.gameover();
    }
  });

  test("re-escalating the same approval is a no-op success carrying the allow code", () => {
    const c = setup();
    try {
      c.ws.writeDec(c.ws.root, ROOT_DEC);
      const first = escalate(c, { atHours: 73 }) as { ticket: ReturnType<typeof readTicket> };
      const second = escalate(c, { atHours: 73 }) as {
        ticket: ReturnType<typeof readTicket>;
        noop: boolean;
        code: string | null;
      };
      expect(second.noop).toBe(true);
      expect(second.code).toBe("ESCALATION_ALLOWED");
      expect(second.ticket.history.length).toBe(first.ticket.history.length);
    } finally {
      c.ws.gameover();
    }
  });

  test("an escalation reason shorter than 20 chars is a caller error", () => {
    const c = setup();
    try {
      c.ws.writeDec(c.ws.root, ROOT_DEC);
      expect(() => escalate(c, { atHours: 73, reason: "too short" })).toThrow(/20-500/);
    } finally {
      c.ws.gameover();
    }
  });
});

describe("N14 — an attested hub decides first", () => {
  test("root-pm approval while the hub is AVAILABLE refuses with ESCALATION_HUB_ATTESTED", () => {
    const c = setup("AVAILABLE");
    try {
      c.ws.writeDec(c.ws.root, ROOT_DEC);
      // The hub PM has re-attested within the lease: an attested hub decides
      // first, so the escalation refuses regardless of the 3-day clock. (A real
      // escalation 3 days later necessarily finds the 8h lease expired — the
      // hub must re-attest to be attested at decision time.)
      const before = readFileSync(c.ws.ticketPath(c.id), "utf-8");
      expect(codeOf(() => escalate(c, { atHours: 2 }))).toBe("ESCALATION_HUB_ATTESTED");
      expect(readFileSync(c.ws.ticketPath(c.id), "utf-8")).toBe(before);
    } finally {
      c.ws.gameover();
    }
  });

  test("a DEGRADED hub also decides first for a non-auth-surface change", () => {
    const c = setup("DEGRADED");
    try {
      c.ws.writeDec(c.ws.root, ROOT_DEC);
      expect(codeOf(() => escalate(c, { atHours: 2 }))).toBe("ESCALATION_HUB_ATTESTED");
    } finally {
      c.ws.gameover();
    }
  });
});

describe("N15 — the auth-surface floor is not bypassed by moving the decider", () => {
  test("DEGRADED + touches_auth_surface refuses with ESCALATION_AUTH_SURFACE_DEGRADED", () => {
    const c = setup("DEGRADED", true);
    try {
      c.ws.writeDec(c.ws.root, ROOT_DEC);
      const before = readFileSync(c.ws.ticketPath(c.id), "utf-8");
      expect(codeOf(() => escalate(c, { atHours: 2 }))).toBe("ESCALATION_AUTH_SURFACE_DEGRADED");
      expect(readFileSync(c.ws.ticketPath(c.id), "utf-8")).toBe(before);
    } finally {
      c.ws.gameover();
    }
  });
});

describe("N16 — the escalation waives neither the verdict nor the hash", () => {
  test("no passing verdict refuses with SECURITY_REVIEW_MISSING", () => {
    const ws = createDelegationWorkspace({ hubs: [{ name: "co-beta" }], spokes: ["co-alpha"] });
    try {
      const id = createDelegationTicket(ws, { hub: "co-beta", requester: "co-alpha" });
      fileChangeRequest(ws.govDir, id, { scopeSummary: SCOPE, affectedPaths: ["docs/report.md"], touchesAuthSurface: false });
      ws.writeDec(ws.root, ROOT_DEC);
      const code = codeOf(() =>
        approveChangeRequestEscalated(ws.govDir, id, {
          actor: "root-pm",
          decId: ROOT_DEC,
          hubProjectDir: ws.hubDir("co-beta"),
          rootDecisionsDir: `${ws.root}/docs/decisions`,
          escalationReason: REASON,
          nowMs: Date.now() + 73 * HOUR,
        }),
      );
      expect(code).toBe("SECURITY_REVIEW_MISSING");
    } finally {
      ws.gameover();
    }
  });

  test("a payload edited after review refuses with SNAPSHOT_STALE", () => {
    const c = setup();
    try {
      c.ws.writeDec(c.ws.root, ROOT_DEC);
      const path = c.ws.ticketPath(c.id);
      writeFileSync(
        path,
        readFileSync(path, "utf-8").replace(SCOPE, "The scope was edited after the co-security review landed"),
        "utf-8",
      );
      expect(codeOf(() => escalate(c, { atHours: 73 }))).toBe("SNAPSHOT_STALE");
    } finally {
      c.ws.gameover();
    }
  });
});

describe("N17 — the root DEC is mandatory", () => {
  test("no DEC in docs/decisions refuses with DEC_MISSING, zero writes", () => {
    const c = setup();
    try {
      const before = readFileSync(c.ws.ticketPath(c.id), "utf-8");
      expect(codeOf(() => escalate(c, { atHours: 73 }))).toBe("DEC_MISSING");
      expect(readFileSync(c.ws.ticketPath(c.id), "utf-8")).toBe(before);
    } finally {
      c.ws.gameover();
    }
  });
});

describe("N18 — no derivable awaiting_since", () => {
  test("history lacking change-request-reviewed refuses with ESCALATION_TOO_EARLY", () => {
    const c = setup();
    try {
      c.ws.writeDec(c.ws.root, ROOT_DEC);
      const path = c.ws.ticketPath(c.id);
      const ticket = load(readFileSync(path, "utf-8"), { schema: JSON_SCHEMA }) as Record<string, unknown>;
      ticket["history"] = (ticket["history"] as Array<Record<string, unknown>>).filter(
        (h) => h["action"] !== "change-request-reviewed",
      );
      writeFileSync(path, dump(ticket), "utf-8");
      expect(changeRequestAwaitingSince(readTicket(c.dir, c.id))).toBeNull();
      expect(codeOf(() => escalate(c, { atHours: 73 }))).toBe("ESCALATION_TOO_EARLY");
    } finally {
      c.ws.gameover();
    }
  });
});

describe("approval-verify accepts the escalated result identically", () => {
  test("the spoke cannot tell which path approved it", () => {
    const c = setup();
    try {
      c.ws.writeDec(c.ws.root, ROOT_DEC);
      escalate(c, { atHours: 73 });
      const hubResult = verifyApproval(c.dir, c.id, {
        project: "co-alpha",
        hubProjectDir: c.hubDir,
        rootDecisionsDir: c.rootDecisionsDir,
        securityDecisionsDir: c.securityDecDir,
        registryHubs: ["co-beta"],
      });
      expect(hubResult.ok).toBe(true);
      // The DEC resolves in the ROOT decisions dir, not the hub's.
      const cli = c.ws.ticket(["approval-verify", c.id, "--project", "co-alpha"]);
      expect(cli.code).toBe(0);
      expect(cli.out).toMatch(/approved by root-pm/);
    } finally {
      c.ws.gameover();
    }
  });
});
