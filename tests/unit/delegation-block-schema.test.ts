// delegation-block-schema.test.ts — unit contract for the v1.15.0 delegation
// block (spec 2026-12-06-spoke-delegation-improvement-gate-design §4.1/§4.4).
//
// Coverage: the delegation / change_request shape, every cross-field rule in
// §4.1, the additive-optional tolerance (absent on every pre-existing ticket),
// CURRENT_SCHEMA_VERSION still 1, and the payload hash's binding properties.
import { describe, test, expect } from "bun:test";
import {
  CURRENT_SCHEMA_VERSION,
  CR_STATES,
  payloadSha256,
  validateTicket,
} from "../../scripts/helpers/ticket-schema.ts";

const T0 = "2026-12-06T09:00:00.000+09:00";

function baseTicket(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: 1,
    id: "T-20261206-001",
    kind: "manual",
    title: "delegation ticket",
    priority: "normal",
    status: "backlog",
    hub: "co-beta",
    attempts: 0,
    created_at: T0,
    history: [{ at: T0, from: null, to: "backlog" }],
    result: null,
    error: null,
    ...extra,
  };
}

/** Builds a change_request with a CORRECT payload hash unless overridden. */
function cr(extra: Record<string, unknown> = {}): Record<string, unknown> {
  const draft: Record<string, unknown> = {
    id: "CR-T-20261206-001-01",
    state: "requested",
    requested_at: T0,
    requested_by: "co-alpha",
    scope_summary: "Add one approved deliverable artifact to the delegated scope",
    affected_paths: ["docs/a.md"],
    touches_auth_surface: false,
    ...extra,
  };
  if (extra["payload_sha256"] === undefined) {
    draft["payload_sha256"] = payloadSha256({ ...draft, requesting_project: "co-alpha" } as never);
  }
  return draft;
}

function withCr(changeRequest: Record<string, unknown>): Record<string, unknown> {
  return baseTicket({ delegation: { requesting_project: "co-alpha", change_request: changeRequest } });
}

function review(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { verdict: "pass", reviewer: "co-security", ref: "DEC-20261206-09", at: T0, ...extra };
}

describe("delegation block — additive-optional tolerance", () => {
  test("CURRENT_SCHEMA_VERSION stays 1", () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(1);
  });

  test("a ticket without a delegation block still validates (no migration)", () => {
    expect(() => validateTicket(baseTicket())).not.toThrow();
  });

  test("a minimal delegation block (requesting_project only) validates", () => {
    expect(() => validateTicket(baseTicket({ delegation: { requesting_project: "co-alpha" } }))).not.toThrow();
  });

  test("delegation requires hub", () => {
    const t = baseTicket({ delegation: { requesting_project: "co-alpha" } });
    delete t["hub"];
    expect(() => validateTicket(t)).toThrow(/requires ticket\.hub/);
  });

  test("QA L-1 — requesting_project must not equal the target hub", () => {
    expect(() =>
      validateTicket(
        baseTicket({ hub: "co-beta", delegation: { requesting_project: "co-beta" } }),
      ),
    ).toThrow(/never delegates to itself/);
    expect(() =>
      validateTicket(
        baseTicket({ hub: "co-beta", delegation: { requesting_project: "co-alpha" } }),
      ),
    ).not.toThrow();
  });

  test("requesting_project shape and parent_ticket shape are enforced", () => {
    expect(() => validateTicket(baseTicket({ delegation: { requesting_project: "alpha" } }))).toThrow(
      /requesting_project/,
    );
    expect(() =>
      validateTicket(baseTicket({ delegation: { requesting_project: "co-alpha", parent_ticket: "not-a-ticket" } })),
    ).toThrow(/parent_ticket/);
    expect(() =>
      validateTicket(
        baseTicket({ delegation: { requesting_project: "co-alpha", parent_ticket: "T-20261206-002" } }),
      ),
    ).not.toThrow();
  });
});

describe("change_request — shape and state ⇔ record rules", () => {
  test("CR id must embed the ticket id", () => {
    expect(() => validateTicket(withCr(cr({ id: "CR-T-20261206-999-01" })))).toThrow(/change_request\.id/);
  });

  test("state must be in CR_STATES", () => {
    expect(() => validateTicket(withCr(cr({ state: "pending" })))).toThrow(/change_request\.state/);
    expect(CR_STATES).toEqual([
      "requested",
      "security_review",
      "awaiting_approval",
      "approved",
      "rejected",
      "superseded",
    ]);
  });

  test("requested_by must equal delegation.requesting_project", () => {
    expect(() => validateTicket(withCr(cr({ requested_by: "co-other" })))).toThrow(/requested_by/);
  });

  test("scope_summary is 20-2000 chars", () => {
    expect(() => validateTicket(withCr(cr({ scope_summary: "x".repeat(19) })))).toThrow(/scope_summary/);
    expect(() => validateTicket(withCr(cr({ scope_summary: "x".repeat(20) })))).not.toThrow();
    expect(() => validateTicket(withCr(cr({ scope_summary: "x".repeat(2001) })))).toThrow(/scope_summary/);
  });

  test("private_ref is an opaque PRIV pointer; affected_paths are 1-10 safe paths", () => {
    expect(() => validateTicket(withCr(cr({ private_ref: "PRIV-20261206-01" })))).not.toThrow();
    expect(() => validateTicket(withCr(cr({ private_ref: "an incident detail" })))).toThrow(/private_ref/);
    expect(() => validateTicket(withCr(cr({ affected_paths: [] })))).toThrow(/affected_paths/);
    expect(() => validateTicket(withCr(cr({ affected_paths: Array.from({ length: 11 }, (_, i) => `f${i}.md`) })))).toThrow(
      /affected_paths/,
    );
    expect(() => validateTicket(withCr(cr({ affected_paths: ["../escape.md"] })))).toThrow(/affected_paths/);
    expect(() => validateTicket(withCr(cr({ affected_paths: ["/abs.md"] })))).toThrow(/affected_paths/);
  });

  test("touches_auth_surface must be boolean; payload hash must be 64 hex", () => {
    expect(() => validateTicket(withCr(cr({ touches_auth_surface: "no" })))).toThrow(/touches_auth_surface/);
    expect(() => validateTicket(withCr(cr({ payload_sha256: "abc" })))).toThrow(/payload_sha256/);
  });

  test("state requested/security_review must NOT carry a security_review block", () => {
    const sr = review({ reviewed_sha256: cr()["payload_sha256"] });
    expect(() => validateTicket(withCr(cr({ state: "requested", security_review: sr })))).toThrow(
      /must not carry security_review/,
    );
    expect(() => validateTicket(withCr(cr({ state: "security_review", security_review: sr })))).toThrow(
      /must not carry security_review/,
    );
  });

  test("security_review shape: verdict, reviewer, DEC ref, reviewed hash", () => {
    const awaiting = (sr: Record<string, unknown>) =>
      withCr(cr({ state: "awaiting_approval", security_review: sr }));
    expect(() => validateTicket(awaiting(review()))).toThrow(/reviewed_sha256/); // hash required
    const hash = cr()["payload_sha256"] as string;
    // A review may legitimately name an OLDER hash (the scope moved after the
    // review); approval is what refuses it (SNAPSHOT_STALE), not the schema.
    expect(() => validateTicket(awaiting(review({ reviewed_sha256: "b".repeat(64) })))).not.toThrow();
    const ok = withCr(cr({ state: "awaiting_approval", security_review: review({ reviewed_sha256: hash }) }));
    expect(() => validateTicket(ok)).not.toThrow();
    expect(() =>
      validateTicket(
        withCr(cr({ state: "awaiting_approval", security_review: review({ verdict: "fail", reviewed_sha256: cr()["payload_sha256"] }) })),
      ),
    ).toThrow(/passing security_review/);
    expect(() =>
      validateTicket(
        withCr(cr({ state: "awaiting_approval", security_review: review({ reviewer: "hub-pm", reviewed_sha256: cr()["payload_sha256"] }) })),
      ),
    ).toThrow(/reviewer/);
    expect(() =>
      validateTicket(
        withCr(cr({ state: "awaiting_approval", security_review: review({ ref: "DEC-1", reviewed_sha256: cr()["payload_sha256"] }) })),
      ),
    ).toThrow(/security_review\.ref/);
  });

  test("awaiting_approval requires a passing security_review; approved requires approval + pass", () => {
    const hash = cr()["payload_sha256"] as string;
    expect(() => validateTicket(withCr(cr({ state: "awaiting_approval" })))).toThrow(/requires a security_review/);
    expect(() => validateTicket(withCr(cr({ state: "approved" })))).toThrow(/requires an approval block/);
    const approval = { by: "hub-pm", at: T0, approved_sha256: hash, dec_id: "DEC-20261206-10" };
    const approved = withCr(
      cr({ state: "approved", security_review: review({ reviewed_sha256: hash }), approval }),
    );
    expect(() => validateTicket(approved)).not.toThrow();
    const failVerdict = withCr(
      cr({
        state: "approved",
        security_review: review({ verdict: "fail", reviewed_sha256: hash }),
        approval,
      }),
    );
    expect(() => validateTicket(failVerdict)).toThrow(/passing security_review/);
  });

  test("rejected requires a rejection block; superseded requires superseded_by", () => {
    expect(() => validateTicket(withCr(cr({ state: "rejected" })))).toThrow(/requires a rejection block/);
    const rejection = { by: "hub-pm", at: T0, reason: "the change is outside the agreed envelope", dec_id: "DEC-20261206-11" };
    expect(() => validateTicket(withCr(cr({ state: "rejected", rejection })))).not.toThrow();
    expect(() => validateTicket(withCr(cr({ state: "superseded" })))).toThrow(/superseded_by/);
    expect(() => validateTicket(withCr(cr({ state: "superseded", superseded_by: "CR-T-20261206-001-02" })))).not.toThrow();
  });

  test("approval.by root-pm carries escalated + reason; hub-pm must not", () => {
    const hash = cr()["payload_sha256"] as string;
    const sr = review({ reviewed_sha256: hash });
    const rootNoFlag = withCr(
      cr({
        state: "approved",
        security_review: sr,
        approval: { by: "root-pm", at: T0, approved_sha256: hash, dec_id: "DEC-20261206-12" },
      }),
    );
    expect(() => validateTicket(rootNoFlag)).toThrow(/escalated/);
    const rootOk = withCr(
      cr({
        state: "approved",
        security_review: sr,
        approval: {
          by: "root-pm",
          at: T0,
          approved_sha256: hash,
          dec_id: "DEC-20261206-12",
          escalated: true,
          escalation_reason: "the target hub has no attested session after the waiting period",
        },
      }),
    );
    expect(() => validateTicket(rootOk)).not.toThrow();
    const hubEscalated = withCr(
      cr({
        state: "approved",
        security_review: sr,
        approval: { by: "hub-pm", at: T0, approved_sha256: hash, dec_id: "DEC-20261206-10", escalated: true },
      }),
    );
    expect(() => validateTicket(hubEscalated)).toThrow(/must not set approval\.escalated/);
  });

  test("a stored block whose three hashes disagree is corruption", () => {
    const t = withCr(
      cr({
        state: "approved",
        security_review: review({ reviewed_sha256: "b".repeat(64) }),
        approval: { by: "hub-pm", at: T0, approved_sha256: "c".repeat(64), dec_id: "DEC-20261206-10" },
      }),
    );
    expect(() => validateTicket(t)).toThrow(/hashes disagree/);
  });
});

describe("payloadSha256 (§4.4)", () => {
  const base = {
    id: "CR-T-20261206-001-01",
    requesting_project: "co-alpha",
    scope_summary: "Add one approved deliverable artifact to the delegated scope",
    affected_paths: ["b.md", "a.md"],
    touches_auth_surface: false,
  };

  test("is 64 lowercase hex and stable across path order", () => {
    const a = payloadSha256(base as never);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(payloadSha256({ ...base, affected_paths: ["a.md", "b.md"] } as never)).toBe(a);
  });

  test("changes when the words, the paths, or the auth-surface flag change", () => {
    const a = payloadSha256(base as never);
    expect(payloadSha256({ ...base, scope_summary: `${base.scope_summary} now` } as never)).not.toBe(a);
    expect(payloadSha256({ ...base, affected_paths: ["a.md"] } as never)).not.toBe(a);
    expect(payloadSha256({ ...base, touches_auth_surface: true } as never)).not.toBe(a);
  });

  test("QA M-2 — binds requesting_project: re-pointing it changes the hash", () => {
    const a = payloadSha256(base as never);
    expect(payloadSha256({ ...base, requesting_project: "co-gamma" } as never)).not.toBe(a);
  });

  test("does not bind timestamps", () => {
    const a = payloadSha256(base as never);
    expect(payloadSha256({ ...base, requested_at: "2030-01-01T00:00:00.000+09:00" } as never)).toBe(a);
  });
});
