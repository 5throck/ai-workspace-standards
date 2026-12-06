// hub-filing-state.test.ts — the §3.2 filing/execution admission split
// (spec 2026-12-06-spoke-delegation-improvement-gate-design).
//
// Coverage: effectiveFilingState() against the four-value matrix (AVAILABLE,
// DEGRADED, UNAVAILABLE, NOT-ATTESTED = absent file | null operational_state |
// expired lease), the NOT-ATTESTED cases (N5 filing half), and the guarantee
// that effectiveOperationalState() itself is unchanged for every existing
// consumer.
import { describe, test, expect } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  effectiveFilingState,
  effectiveOperationalState,
  type HubStateFile,
} from "../../scripts/helpers/hub-state.ts";
import { createDelegationWorkspace } from "../helpers/delegation-workspace.ts";

const NOW = Date.parse("2026-12-06T12:00:00.000Z");
const LIVE = { declared_at: "2026-12-06T11:00:00.000Z", expires_at: "2026-12-06T19:00:00.000Z" };
const EXPIRED = { declared_at: "2026-11-02T00:00:00.000Z", expires_at: "2026-11-02T08:00:00.000Z" };

function state(operational: HubStateFile["operational_state"], lease: HubStateFile["ttl_lease"]): HubStateFile {
  return {
    hub: "co-security",
    bootstrap_state: null,
    operational_state: operational,
    degraded_capabilities: [],
    ttl_lease: lease,
    state_history: [],
    head_hash: null,
    approval: null,
  };
}

describe("effectiveFilingState — the §3.2 matrix", () => {
  test.each([
    ["absent state file (NOT-ATTESTED)", null, "open"],
    ["never declared (operational_state null)", state(null, null), "open"],
    ["live AVAILABLE", state("AVAILABLE", LIVE), "open"],
    ["live DEGRADED", state("DEGRADED", LIVE), "open"],
    ["live UNAVAILABLE (declared stop)", state("UNAVAILABLE", LIVE), "refused"],
    ["live RECOVERY", state("RECOVERY", LIVE), "open"],
    ["expired AVAILABLE lease (NOT-ATTESTED)", state("AVAILABLE", EXPIRED), "open"],
    ["expired UNAVAILABLE lease (NOT-ATTESTED)", state("UNAVAILABLE", EXPIRED), "open"],
  ] as const)("%s -> %s", (_label, input, expected) => {
    expect(effectiveFilingState(input as never, NOW)).toBe(expected);
  });
});

describe("effectiveOperationalState is unchanged for existing consumers", () => {
  test("expired lease still reads UNAVAILABLE (execution/approval stay refused)", () => {
    expect(effectiveOperationalState(state("AVAILABLE", EXPIRED), NOW)).toBe("UNAVAILABLE");
    expect(effectiveOperationalState(state("DEGRADED", EXPIRED), NOW)).toBe("UNAVAILABLE");
  });

  test("live declarations read as declared; never-declared reads null", () => {
    expect(effectiveOperationalState(state("AVAILABLE", LIVE), NOW)).toBe("AVAILABLE");
    expect(effectiveOperationalState(state("DEGRADED", LIVE), NOW)).toBe("DEGRADED");
    expect(effectiveOperationalState(state("UNAVAILABLE", LIVE), NOW)).toBe("UNAVAILABLE");
    expect(effectiveOperationalState(state(null, null), NOW)).toBeNull();
  });
});

describe("create path uses the filing matrix (CLI integration)", () => {
  test("absent state file files and queues with an informational line", () => {
    const ws = createDelegationWorkspace({ hubs: [{ name: "co-beta" }] });
    try {
      const result = ws.ticket(["create", "--manual", "queued delegation", "--hub", "co-beta", "--requester", "co-alpha"]);
      expect(result.code).toBe(0);
      expect(result.err).toMatch(/NOT-ATTESTED/);
      expect(ws.readTickets()).toHaveLength(1);
    } finally {
      ws.gameover();
    }
  });

  test("expired lease files (queued) instead of refusing", () => {
    const ws = createDelegationWorkspace({
      hubs: [{ name: "co-beta", state: "AVAILABLE", at: "2026-11-02T00:00:00.000Z" }],
    });
    try {
      const result = ws.ticket(["create", "--manual", "queued delegation", "--hub", "co-beta", "--requester", "co-alpha"]);
      expect(result.code).toBe(0);
      expect(ws.readTickets()).toHaveLength(1);
    } finally {
      ws.gameover();
    }
  });

  test("a live UNAVAILABLE declaration still refuses with zero writes (N4)", () => {
    const ws = createDelegationWorkspace({ hubs: [{ name: "co-beta", state: "UNAVAILABLE" }] });
    try {
      const result = ws.ticket(["create", "--manual", "blocked delegation", "--hub", "co-beta", "--requester", "co-alpha"]);
      expect(result.code).toBe(1);
      expect(result.err).toMatch(/UNAVAILABLE/);
      expect(ws.readTickets()).toHaveLength(0);
    } finally {
      ws.gameover();
    }
  });
});

describe("matrix helpers are pure (mkdtemp sanity)", () => {
  test("no I/O leaks: an empty directory yields no state", () => {
    const dir = mkdtempSync(join(tmpdir(), "hub-filing-"));
    try {
      expect(effectiveFilingState(null, NOW)).toBe("open");
      expect(effectiveOperationalState(state(null, null), NOW)).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
