// delegation-filing-gate.test.ts — the §2.4 write-time hub identity + requester
// gate (spec 2026-12-06-spoke-delegation-improvement-gate-design).
//
// Coverage: hub_topology.hubs[] membership (N12), the variant.json identity and
// template-version.txt semver checks (shadow -> enforce), self-delegation
// refusal, requester stamping, and N11 (the seven legacy governance tickets with
// non-hub `hub:` values still read cleanly — the rule is write-time only).
import { describe, test, expect } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { listTickets, readTicket } from "../../scripts/helpers/ticket-store.ts";
import { validateTicket } from "../../scripts/helpers/ticket-schema.ts";
import { createDelegationWorkspace, REPO_ROOT } from "../helpers/delegation-workspace.ts";

const HUB_UNAVAILABLE = { name: "co-beta", state: "UNAVAILABLE" as const };

describe("hub identity check 1 — registry membership", () => {
  test("a co-* project outside hub_topology.hubs[] is refused at create time, zero writes (N12)", () => {
    const ws = createDelegationWorkspace({
      hubs: [{ name: "co-beta", state: "AVAILABLE" }],
      spokes: ["co-alpha", "co-game"],
    });
    try {
      const result = ws.ticket(["create", "--manual", "route to a spoke", "--hub", "co-game", "--requester", "co-alpha"]);
      expect(result.code).toBe(1);
      expect(result.err).toMatch(/not a hub_topology\.hubs\[\] hub/);
      expect(ws.readTickets()).toHaveLength(0);
    } finally {
      ws.gameover();
    }
  });

  test("membership is enforced even while checks 2-3 are still in shadow mode", () => {
    const ws = createDelegationWorkspace({ hubs: [{ name: "co-game" }], spokes: ["co-alpha"] });
    try {
      const result = ws.ticket(["create", "--manual", "x", "--hub", "co-game", "--requester", "co-alpha"]);
      // co-game IS in the fixture registry here, so this row proves the pointer:
      // the same name is refused by the registry check when the registry omits it.
      expect(result.code).toBe(0);
    } finally {
      ws.gameover();
    }
    const ws2 = createDelegationWorkspace({ hubs: [{ name: "co-beta" }], spokes: ["co-alpha"] });
    try {
      const refused = ws2.ticket(["create", "--manual", "x", "--hub", "co-game", "--requester", "co-alpha"]);
      expect(refused.code).toBe(1);
      expect(refused.err).toMatch(/not a hub_topology\.hubs\[\] hub/);
    } finally {
      ws2.gameover();
    }
  });

  test("an absent registry (legacy checkout) skips check 1 rather than refusing every filing", () => {
    const ws = createDelegationWorkspace({ hubs: [{ name: "co-beta", state: "AVAILABLE" }], registry: false });
    try {
      const result = ws.ticket(["create", "--manual", "x", "--hub", "co-beta", "--requester", "co-alpha"]);
      expect(result.code).toBe(0);
    } finally {
      ws.gameover();
    }
  });
});

describe("hub identity checks 2-3 — shadow then enforce", () => {
  test("variant.json without a hub block WARNs by default and refuses in enforce mode", () => {
    const ws = createDelegationWorkspace({ hubs: [{ name: "co-beta", state: "AVAILABLE", hubBlock: false }] });
    try {
      const shadow = ws.ticket(["create", "--manual", "shadow identity", "--hub", "co-beta", "--requester", "co-alpha"]);
      expect(shadow.code).toBe(0);
      expect(shadow.err).toMatch(/hub identity \(shadow/);
      expect(shadow.err).toMatch(/no hub block/);

      const enforced = ws.ticket(
        ["create", "--manual", "enforced identity", "--hub", "co-beta", "--requester", "co-alpha"],
        { DELEGATION_HUB_IDENTITY_MODE: "enforce" },
      );
      expect(enforced.code).toBe(1);
      expect(enforced.err).toMatch(/hub identity check failed/);
    } finally {
      ws.gameover();
    }
  });

  test("template-version.txt must exist with a MAJOR.MINOR.PATCH version= line", () => {
    const missing = createDelegationWorkspace({
      hubs: [{ name: "co-beta", state: "AVAILABLE", version: null }],
    });
    try {
      const shadow = missing.ticket(["create", "--manual", "x", "--hub", "co-beta", "--requester", "co-alpha"]);
      expect(shadow.code).toBe(0);
      expect(shadow.err).toMatch(/template-version\.txt is missing/);
      const enforced = missing.ticket(["create", "--manual", "x", "--hub", "co-beta", "--requester", "co-alpha"], {
        DELEGATION_HUB_IDENTITY_MODE: "enforce",
      });
      expect(enforced.code).toBe(1);
    } finally {
      missing.gameover();
    }

    const badVersion = createDelegationWorkspace({
      hubs: [{ name: "co-beta", state: "AVAILABLE", version: "v1.0" }],
    });
    try {
      const enforced = badVersion.ticket(["create", "--manual", "x", "--hub", "co-beta", "--requester", "co-alpha"], {
        DELEGATION_HUB_IDENTITY_MODE: "enforce",
      });
      expect(enforced.code).toBe(1);
      expect(enforced.err).toMatch(/MAJOR\.MINOR\.PATCH/);
    } finally {
      badVersion.gameover();
    }
  });
});

describe("Path-two parent ticket (§6.1 / ADR-0103 A1.2)", () => {
  // QA L-2: the parent must be an open Path-one delegation of the SAME hub as
  // the review ticket, so the fixture parents target co-security.
  function pathOneTicket(ws: ReturnType<typeof createDelegationWorkspace>, title = "path one delegation"): string {
    const result = ws.ticket(["create", "--manual", title, "--hub", "co-security", "--requester", "co-alpha"]);
    expect(result.code).toBe(0);
    const ticket = ws.readTickets().find((t) => t["title"] === title)!;
    return String(ticket["id"]);
  }

  function twoHubWorkspace(): ReturnType<typeof createDelegationWorkspace> {
    return createDelegationWorkspace({
      hubs: [
        { name: "co-develop", state: "AVAILABLE" },
        { name: "co-security", state: "AVAILABLE" },
      ],
      spokes: ["co-alpha"],
    });
  }

  test("--parent-ticket is written as delegation.parent_ticket", () => {
    const ws = twoHubWorkspace();
    try {
      const parent = pathOneTicket(ws);
      const result = ws.ticket([
        "create",
        "--manual",
        "path two review request",
        "--hub",
        "co-security",
        "--requester",
        "co-develop",
        "--parent-ticket",
        parent,
      ]);
      expect(result.code).toBe(0);
      const child = ws.readTickets().find((t) => t["title"] === "path two review request")!;
      expect(child["delegation"]).toEqual({ requesting_project: "co-develop", parent_ticket: parent });
    } finally {
      ws.gameover();
    }
  });

  test("PARENT_TICKET_REQUIRED — a registry hub filing to co-security must name the open delegation", () => {
    const ws = twoHubWorkspace();
    try {
      const result = ws.ticket([
        "create",
        "--manual",
        "path two without parent",
        "--hub",
        "co-security",
        "--requester",
        "co-develop",
      ]);
      expect(result.code).toBe(1);
      expect(result.err).toMatch(/PARENT_TICKET_REQUIRED/);
      expect(ws.readTickets()).toHaveLength(0);
    } finally {
      ws.gameover();
    }
  });

  test("a spoke filing to co-security is unchanged (no parent required)", () => {
    const ws = createDelegationWorkspace({
      hubs: [{ name: "co-security", state: "AVAILABLE" }],
      spokes: ["co-alpha"],
    });
    try {
      const result = ws.ticket(["create", "--manual", "spoke security ask", "--hub", "co-security", "--requester", "co-alpha"]);
      expect(result.code).toBe(0);
    } finally {
      ws.gameover();
    }
  });

  test("PARENT_TICKET_INVALID — unresolvable, non-delegation, wrong-hub, Path-two and done parents refuse with zero writes", () => {
    const ws = twoHubWorkspace();
    try {
      // A plain direct-create ticket: no delegation block.
      expect(ws.ticket(["create", "--manual", "plain ticket", "--hub", "co-security"]).code).toBe(0);
      const plain = String(ws.readTickets().find((t) => t["title"] === "plain ticket")!["id"]);
      // A parent of a DIFFERENT hub (QA L-2).
      expect(ws.ticket(["create", "--manual", "wrong hub parent", "--hub", "co-develop", "--requester", "co-alpha"]).code).toBe(0);
      const wrongHub = String(ws.readTickets().find((t) => t["title"] === "wrong hub parent")!["id"]);
      // A done parent (QA L-2).
      const doneParent = pathOneTicket(ws, "done parent");
      for (const [status, args] of [
        ["waiting", []],
        ["review", []],
        ["done", ["--result", "closed delegation", "--evidence", "fixture move → done recorded"]],
      ] as const) {
        const moved = ws.ticket(["move", doneParent, status, ...args]);
        expect(moved.code).toBe(0);
      }
      const before = ws.readTickets().length;

      const cases: Array<[string, string]> = [
        ["T-20261206-999", "does not resolve"],
        [plain, "no delegation block"],
        [wrongHub, "not 'co-security'"],
        [doneParent, "is done"],
      ];
      for (const [parent, expected] of cases) {
        const result = ws.ticket([
          "create",
          "--manual",
          `path two bad parent ${parent}`,
          "--hub",
          "co-security",
          "--requester",
          "co-develop",
          "--parent-ticket",
          parent,
        ]);
        expect(result.code).toBe(1);
        expect(result.err).toMatch(/PARENT_TICKET_INVALID/);
        expect(result.err).toMatch(new RegExp(expected));
      }
      expect(ws.readTickets()).toHaveLength(before);

      // A Path-two parent cannot parent another Path-two ticket.
      const pathOne = pathOneTicket(ws);
      expect(
        ws.ticket([
          "create",
          "--manual",
          "first hop",
          "--hub",
          "co-security",
          "--requester",
          "co-develop",
          "--parent-ticket",
          pathOne,
        ]).code,
      ).toBe(0);
      const firstHop = String(ws.readTickets().find((t) => t["title"] === "first hop")!["id"]);
      const chained = ws.ticket([
        "create",
        "--manual",
        "second hop",
        "--hub",
        "co-security",
        "--requester",
        "co-develop",
        "--parent-ticket",
        firstHop,
      ]);
      expect(chained.code).toBe(1);
      expect(chained.err).toMatch(/PARENT_TICKET_INVALID/);
      expect(chained.err).toMatch(/itself a Path-two ticket/);
    } finally {
      ws.gameover();
    }
  });

  test("--parent-ticket without --requester and a malformed id are usage errors", () => {
    const ws = createDelegationWorkspace({ hubs: [{ name: "co-beta", state: "AVAILABLE" }] });
    try {
      const noRequester = ws.ticket([
        "create",
        "--manual",
        "x",
        "--hub",
        "co-beta",
        "--parent-ticket",
        "T-20261206-001",
      ]);
      expect(noRequester.code).toBe(1);
      expect(noRequester.err).toMatch(/--parent-ticket requires --requester/);

      const malformed = ws.ticket([
        "create",
        "--manual",
        "x",
        "--hub",
        "co-beta",
        "--requester",
        "co-alpha",
        "--parent-ticket",
        "nope",
      ]);
      expect(malformed.code).toBe(1);
      expect(malformed.err).toMatch(/--parent-ticket must be a ticket id/);
      expect(ws.readTickets()).toHaveLength(0);
    } finally {
      ws.gameover();
    }
  });
});

describe("requester stamping and refusals", () => {
  test("--requester is written as delegation.requesting_project", () => {
    const ws = createDelegationWorkspace({ hubs: [{ name: "co-beta", state: "AVAILABLE" }] });
    try {
      const result = ws.ticket(["create", "--manual", "stamped delegation", "--hub", "co-beta", "--requester", "co-alpha"]);
      expect(result.code).toBe(0);
      expect(result.out).toMatch(/requester co-alpha/);
      const ticket = readTicket(ws.govDir, String(ws.readTickets()[0]["id"]));
      expect(ticket.delegation).toEqual({ requesting_project: "co-alpha" });
    } finally {
      ws.gameover();
    }
  });

  test("a direct ticket.ts create --hub writes hub alone (no delegation block — the fallback path)", () => {
    const ws = createDelegationWorkspace({ hubs: [{ name: "co-beta", state: "AVAILABLE" }] });
    try {
      const result = ws.ticket(["create", "--manual", "direct filing", "--hub", "co-beta"]);
      expect(result.code).toBe(0);
      const ticket = readTicket(ws.govDir, String(ws.readTickets()[0]["id"]));
      expect(ticket.hub).toBe("co-beta");
      expect(ticket.delegation).toBeUndefined();
    } finally {
      ws.gameover();
    }
  });

  test("self-delegation, a missing project dir, a malformed id and requester-without-hub are refusals", () => {
    const ws = createDelegationWorkspace({
      hubs: [{ name: "co-beta", state: "AVAILABLE" }],
      spokes: ["co-alpha"],
    });
    try {
      const self = ws.ticket(["create", "--manual", "x", "--hub", "co-beta", "--requester", "co-beta"]);
      expect(self.code).toBe(1);
      expect(self.err).toMatch(/never delegates to itself/);

      const missing = ws.ticket(["create", "--manual", "x", "--hub", "co-beta", "--requester", "co-ghost"]);
      expect(missing.code).toBe(1);
      expect(missing.err).toMatch(/no Projects\/co-ghost directory/);

      const malformed = ws.ticket(["create", "--manual", "x", "--hub", "co-beta", "--requester", "alpha"]);
      expect(malformed.code).toBe(1);
      expect(malformed.err).toMatch(/--requester must match co-<slug>/);

      const noHub = ws.ticket(["create", "--manual", "x", "--requester", "co-alpha"]);
      expect(noHub.code).toBe(1);
      expect(noHub.err).toMatch(/--requester requires --hub/);

      expect(ws.readTickets()).toHaveLength(0);
    } finally {
      ws.gameover();
    }
  });

  test("a create-time --private-ref is refused rather than silently dropped", () => {
    const ws = createDelegationWorkspace({ hubs: [{ name: "co-beta", state: "AVAILABLE" }] });
    const result = ws.ticket([
      "create",
      "--manual",
      "x",
      "--hub",
      "co-beta",
      "--requester",
      "co-alpha",
      "--private-ref",
      "PRIV-20261206-01",
    ]);
    ws.gameover();
    expect(result.code).toBe(1);
    expect(result.err).toMatch(/change-request file/);
  });
});

describe("N11 — legacy governance tickets keep reading (no read-time hub rule)", () => {
  const govDir = `${REPO_ROOT}/tickets/governance`;
  const archiveDir = `${govDir}/archive`;
  // Live store plus archive: done tickets >= 7d dwell are archived by `ticket.ts archive`,
  // so the legacy hub-ticket fixture survives in either store.
  const legacyHubTickets = () =>
    [...listTickets(govDir), ...listTickets(archiveDir)].filter(
      (t) => t.hub !== undefined && t.delegation === undefined && t.created_at.slice(0, 10) >= "2026-12-01",
    );

  test("the seven legacy non-hub `hub:` tickets still validate and read", () => {
    const tickets = legacyHubTickets();
    expect(tickets.length).toBeGreaterThanOrEqual(7);
    for (const t of tickets) {
      expect(() => validateTicket(t)).not.toThrow();
      const dir = existsSync(join(govDir, `${t.id}.yaml`)) ? govDir : archiveDir;
      const reread = readTicket(dir, t.id);
      expect(reread.hub).toBe(t.hub);
      expect(reread.delegation).toBeUndefined();
    }
  });

  test("those hubs are all outside the real hub registry — proving the rule is write-time only", () => {
    const schema = JSON.parse(readFileSync(`${REPO_ROOT}/docs/workspace-schema.json`, "utf-8")) as {
      hub_topology: { hubs: Array<{ name: string }> };
    };
    const registry = schema.hub_topology.hubs.map((h) => h.name);
    for (const t of legacyHubTickets()) expect(registry).not.toContain(t.hub as string);
  });
});

describe("UNAVAILABLE gate is unchanged (N4 regression pointer)", () => {
  test("a declared UNAVAILABLE hub still refuses the filing with zero writes", () => {
    const ws = createDelegationWorkspace({ hubs: [HUB_UNAVAILABLE] });
    try {
      const result = ws.ticket(["create", "--manual", "x", "--hub", "co-beta", "--requester", "co-alpha"]);
      expect(result.code).toBe(1);
      expect(result.err).toMatch(/blocked \(design §3\.4\)/);
      expect(ws.readTickets()).toHaveLength(0);
    } finally {
      ws.gameover();
    }
  });
});
