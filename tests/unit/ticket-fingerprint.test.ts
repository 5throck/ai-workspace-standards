// @version 1.0.0
// tests/unit/ticket-fingerprint.test.ts — spec
// docs/designs/2026-12-06-ticket-identity-reconcile-design.md §3.2/§3.3/§3.5,
// test plan §7.1 items 1-4 and 7-12: the identity projection itself (normalization,
// slot values, stored form), the write points, immutability across every mutation,
// and the reallocation mechanics (family/date preservation, next free seq, history
// marker, never-overwrite, idempotence, crash-window completion).
import { describe, expect, test, beforeEach, afterEach } from "bun:test";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dump } from "js-yaml";
import {
  FINGERPRINT_PATTERN,
  computeFingerprint,
  normalizeIdentityText,
  shortFingerprint,
  validateTicket,
  type Ticket,
} from "../../scripts/helpers/ticket-schema.ts";
import {
  applyTicketReconcile,
  archiveTickets,
  createTicket,
  moveTicket,
  planTicketReconcile,
  readTicket,
  repairTicketHistory,
  reprioritizeTicket,
  restoreTicket,
  scanTicketIdentity,
} from "../../scripts/helpers/ticket-store.ts";

const T0 = "2026-12-06T09:00:00+09:00";
const T1 = "2026-12-06T10:00:00+09:00";

/** A schema-valid manual ticket fixture — every field explicit so the tests pin the
 * projection's exclusions (id, created_at, status, priority, history) rather than
 * inheriting them from the store's create path. */
function manualTicket(overrides: Partial<Ticket> = {}): Ticket {
  const base: Ticket = {
    schemaVersion: 1,
    id: "T-20261206-001",
    kind: "manual",
    title: "Fix the thing",
    priority: "normal",
    status: "backlog",
    attempts: 0,
    created_at: T0,
    history: [{ at: T0, from: null, to: "backlog" }],
    result: null,
    error: null,
  };
  return { ...base, ...overrides };
}

function upstreamTicket(id: string, dedupeKey: string, title = "Upstream request from co-deck"): Ticket {
  return manualTicket({
    id,
    title,
    status: "backlog",
    upstream: {
      project: "co-deck",
      variant: "co-deck",
      template_version: "4.2.0",
      source: "project/co-deck",
      trust: "untrusted",
      suspected_layer: "L2",
      symptom: "the build fails in an interesting and fully reproducible way",
      affected_paths: ["scripts/build.ts"],
      triage: "inbox",
      flagged: false,
      triage_reasons: [],
      dedupe_key: dedupeKey,
      duplicates: [],
    },
  });
}

let dir: string;
let governanceDir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ticket-fingerprint-"));
  governanceDir = join(dir, "tickets", "governance");
  mkdirSync(governanceDir, { recursive: true });
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function seed(ticket: Ticket, targetDir = governanceDir): string {
  validateTicket(ticket);
  const path = join(targetDir, `${ticket.id}.yaml`);
  writeFileSync(path, dump(ticket), "utf-8");
  return path;
}

// ── §7.1 items 1-4: the projection ────────────────────────────────────────────
describe("identity fingerprint — determinism across presentation", () => {
  test("same logical content under different ids and created_at hashes equally", () => {
    const a = computeFingerprint(manualTicket({ id: "T-20261206-001", created_at: T0 }));
    const b = computeFingerprint(
      manualTicket({ id: "T-20990101-999", created_at: "2027-03-02T23:59:59Z", priority: "urgent", status: "done" }),
    );
    expect(a).not.toBeNull();
    expect(a).toBe(b);
  });

  test("case, whitespace runs, tabs, newlines, NBSP and U+3000 fold to one subject", () => {
    const canonical = computeFingerprint(manualTicket({ title: "fix the thing" }));
    for (const variant of [
      "Fix The Thing",
      "  fix   the   thing  ",
      "fix\tthe\tthing",
      "fix\nthe\nthing",
      "fix\u00A0the\u00A0thing",
      "fix\u3000the\u3000thing",
    ]) {
      expect(computeFingerprint(manualTicket({ title: variant }))).toBe(canonical);
    }
  });

  test("NFKC folds fullwidth forms to their ASCII identity", () => {
    // Fullwidth forms written as escapes: the workspace audit rejects raw
    // homoglyphs in source files, and the escape keeps the fixture unambiguous.
    const fullwidth = "\uFF26\uFF29\uFF38 \uFF54\uFF48\uFF45 \uFF54\uFF48\uFF49\uFF4E\uFF47";
    expect(computeFingerprint(manualTicket({ title: fullwidth }))).toBe(
      computeFingerprint(manualTicket({ title: "fix the thing" })),
    );
  });

  test("a YAML `>-` re-render of one title hashes equally", () => {
    const folded = "fix the thing that the intake wrote across\n  two physical lines";
    expect(computeFingerprint(manualTicket({ title: folded }))).toBe(
      computeFingerprint(manualTicket({ title: "fix the thing that the intake wrote across two physical lines" })),
    );
  });

  test("a different title produces a different fingerprint", () => {
    expect(computeFingerprint(manualTicket({ title: "fix the thing" }))).not.toBe(
      computeFingerprint(manualTicket({ title: "fix another thing" })),
    );
  });

  test("punctuation and accent differences stay distinct (deliberately not normalized)", () => {
    const base = computeFingerprint(manualTicket({ title: "fix the thing" }));
    expect(computeFingerprint(manualTicket({ title: "fix the thing!" }))).not.toBe(base);
    expect(computeFingerprint(manualTicket({ title: "fix thè thing" }))).not.toBe(base);
  });

  test("project and kind are identity-bearing slots", () => {
    const plain = computeFingerprint(manualTicket());
    const projected = computeFingerprint(
      manualTicket({ upstream: { ...upstreamTicket("U-20261206-001", "k").upstream! } }),
    );
    expect(projected).not.toBe(plain);
    expect(computeFingerprint({ kind: "service", title: "fix the thing" })).not.toBe(plain);
  });
});

describe("identity fingerprint — upstream tickets key on dedupe_key", () => {
  test("same boilerplate title, different dedupe_key → different fingerprints", () => {
    const a = computeFingerprint(upstreamTicket("U-20261206-001", "a".repeat(64)));
    const b = computeFingerprint(upstreamTicket("U-20261206-002", "b".repeat(64)));
    expect(a).not.toBeNull();
    expect(a).not.toBe(b);
  });

  test("same dedupe_key → same fingerprint regardless of id or created_at", () => {
    const key = "c".repeat(64);
    expect(computeFingerprint(upstreamTicket("U-20261206-001", key))).toBe(
      computeFingerprint({ ...upstreamTicket("U-20261206-777", key), created_at: "2027-01-01T00:00:00Z" }),
    );
  });

  test("two spokes filing the same dedupe_key remain distinct (project slot)", () => {
    const key = "d".repeat(64);
    const deck = computeFingerprint(upstreamTicket("U-20261206-001", key));
    const other = upstreamTicket("U-20261206-002", key);
    other.upstream!.project = "co-work";
    other.upstream!.source = "project/co-work";
    expect(computeFingerprint(other)).not.toBe(deck);
  });
});

describe("identity fingerprint — stored form and unfingerprintable input", () => {
  test("stored form matches ^sha256:[0-9a-f]{64}$", () => {
    const fingerprint = computeFingerprint(manualTicket())!;
    expect(fingerprint).toMatch(FINGERPRINT_PATTERN);
    expect(fingerprint).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(fingerprint).toHaveLength(71);
  });

  test("no usable subject yields null, never a hash of the empty string", () => {
    expect(computeFingerprint(manualTicket({ title: undefined }))).toBeNull();
    expect(computeFingerprint(manualTicket({ title: "   " }))).toBeNull();
    expect(computeFingerprint({ kind: "manual", title: 42 as unknown as string })).toBeNull();
    expect(computeFingerprint(upstreamTicket("U-20261206-001", ""))).toBeNull();
    expect(normalizeIdentityText("  ")).toBeNull();
    expect(normalizeIdentityText(undefined)).toBeNull();
  });
});

// ── §7.1 item 7: write points ─────────────────────────────────────────────────
describe("fingerprint write points (design §3.3)", () => {
  test("a manual create persists the fingerprint and re-reads identically", () => {
    const created = createTicket(dir, { kind: "manual", title: "Fix the thing", priority: "normal" });
    expect(created.fingerprint).toMatch(FINGERPRINT_PATTERN);
    expect(readTicket(dir, created.id).fingerprint).toBe(created.fingerprint!);
    expect(computeFingerprint(created)).toBe(created.fingerprint!);
  });

  test("a service create writes no fingerprint", () => {
    const created = createTicket(dir, { kind: "service", service: "audit", priority: "normal" });
    expect(created.fingerprint).toBeUndefined();
    expect(readFileSync(join(dir, `${created.id}.yaml`), "utf-8")).not.toContain("fingerprint:");
  });

  test("an upstream ticket created through the intake shape carries one keyed on dedupe_key", () => {
    const ticket = upstreamTicket("U-20261206-001", "e".repeat(64));
    ticket.fingerprint = computeFingerprint(ticket)!;
    seed(ticket);
    expect(readTicket(governanceDir, ticket.id).fingerprint).toBe(computeFingerprint(ticket)!);
  });
});

// ── §7.1 item 8: immutability across mutations ───────────────────────────────
describe("fingerprint immutability (R2)", () => {
  function fingerprintOnDisk(id: string, targetDir = governanceDir): string {
    const parsed = readTicket(targetDir, id);
    return parsed.fingerprint!;
  }

  test("move, done + evidence, reprioritize, archive and restore never touch it", () => {
    const ticket = manualTicket();
    ticket.fingerprint = computeFingerprint(ticket)!;
    seed(ticket);
    const original = fingerprintOnDisk(ticket.id);

    moveTicket(governanceDir, ticket.id, "waiting");
    expect(fingerprintOnDisk(ticket.id)).toBe(original);
    moveTicket(governanceDir, ticket.id, "running");
    moveTicket(governanceDir, ticket.id, "review");
    moveTicket(governanceDir, ticket.id, "done", { result: "closed", evidence: ["bun test → 12 pass"] });
    expect(fingerprintOnDisk(ticket.id)).toBe(original);

    reprioritizeTicket(governanceDir, ticket.id, "high", "user");
    expect(fingerprintOnDisk(ticket.id)).toBe(original);

    archiveTickets(governanceDir, 0);
    const archivedPath = join(governanceDir, "archive", `${ticket.id}.yaml`);
    expect(existsSync(archivedPath)).toBe(true);
    expect(fingerprintOnDisk(ticket.id, join(governanceDir, "archive"))).toBe(original);

    restoreTicket(governanceDir, ticket.id);
    expect(fingerprintOnDisk(ticket.id)).toBe(original);
  });
});

// ── verdict coverage: title-similar (design §3.4 row 4) ─────────────────────
describe("title-similar verdict", () => {
  test("boilerplate upstream titles with different identities are advisory, never blocking", () => {
    // Upstream tickets share a generated title; their identities differ via dedupe_key.
    // This is exactly the noisy-advisory class the design keeps out of the gate.
    for (const [id, key] of [
      ["U-20261206-001", "1".repeat(64)],
      ["U-20261206-002", "2".repeat(64)],
    ] as const) {
      const ticket = upstreamTicket(id, key);
      ticket.fingerprint = computeFingerprint(ticket)!;
      seed(ticket);
    }
    const plan = planTicketReconcile(governanceDir);
    const finding = plan.findings.find((f) => f.verdict === "title-similar");
    expect(finding).toBeDefined();
    expect(finding!.blocking).toBe(false);
    expect(finding!.ids.sort()).toEqual(["U-20261206-001", "U-20261206-002"]);
    expect(plan.reallocations).toHaveLength(0);
    expect(plan.blocking).toBe(0);
  });
});

// ── §7.1 items 9-12: reallocation mechanics ──────────────────────────────────
describe("reallocation (design §3.5)", () => {
  function duplicatePair(): void {
    const first = manualTicket({ id: "T-20261206-001", created_at: T0 });
    first.fingerprint = computeFingerprint(first)!;
    seed(first);
    const second = manualTicket({
      id: "T-20261206-002",
      created_at: T1,
      title: "fix  THE thing",
      history: [{ at: T1, from: null, to: "backlog" }],
    });
    second.fingerprint = computeFingerprint(second)!;
    seed(second);
  }

  test("keeps family and date, takes the next free seq, records the marker, preserves identity", () => {
    duplicatePair();
    const before = readTicket(governanceDir, "T-20261206-002");
    const fingerprint = before.fingerprint!;
    // A decoy occupies the first free seq, so the allocator must bump past it.
    const decoy = manualTicket({ id: "T-20261206-003", title: "unrelated decoy", created_at: T1 });
    decoy.fingerprint = computeFingerprint(decoy)!;
    seed(decoy);

    const result = applyTicketReconcile(governanceDir);
    expect(result.reallocated).toHaveLength(1);
    const moved = result.reallocated[0];
    expect(moved.fromId).toBe("T-20261206-002");
    expect(moved.toId).toBe("T-20261206-004");

    expect(existsSync(join(governanceDir, "T-20261206-002.yaml"))).toBe(false);
    expect(existsSync(join(governanceDir, "T-20261206-003.yaml"))).toBe(true);
    const after = readTicket(governanceDir, "T-20261206-004");
    expect(after.id).toBe("T-20261206-004");
    expect(after.created_at).toBe(before.created_at);
    expect(after.fingerprint).toBe(fingerprint);
    expect(after.title).toBe("fix  THE thing");
    const marker = after.history.find(
      (h) => "action" in h && h.action === "id-reallocated",
    ) as unknown as Record<string, unknown>;
    expect(marker).toMatchObject({
      action: "id-reallocated",
      actor: "reconcile",
      from: "T-20261206-002",
      to: "T-20261206-004",
    });
    // Amendment §12.6: provenance prose carries the ABBREVIATED fingerprint only — the
    // full 64-hex value stays a data field (`fingerprint:`), never a `reason`.
    expect(JSON.stringify(marker)).toContain(shortFingerprint(fingerprint));
    expect(JSON.stringify(marker)).not.toContain(fingerprint);
    // Amendment §12.1: the settled pair is acknowledged on the moved record, naming
    // the kept counterpart and the shared fingerprint.
    const ack = after.history.find(
      (h) => "action" in h && h.action === "duplicate-acknowledged",
    ) as unknown as Record<string, unknown>;
    expect(ack).toMatchObject({ from: "T-20261206-004", to: "T-20261206-001" });
    expect(JSON.stringify(ack)).toContain(shortFingerprint(fingerprint));
    expect(() => validateTicket(after)).not.toThrow();
  });

  test("the marker survives repair-history and the record stays valid", () => {
    duplicatePair();
    const result = applyTicketReconcile(governanceDir);
    const newId = result.reallocated[0].toId;
    const { plan } = repairTicketHistory(governanceDir, newId, { apply: true });
    expect(plan.dropped).toHaveLength(0);
    const after = readTicket(governanceDir, newId);
    expect(after.history.some((h) => "action" in h && h.action === "id-reallocated")).toBe(true);
  });

  test("a U- family record keeps its U- prefix and its own date", () => {
    const first = upstreamTicket("U-20261206-001", "f".repeat(64));
    first.fingerprint = computeFingerprint(first)!;
    seed(first);
    // Same project + same dedupe_key, different id and different boilerplate title:
    // one identity under two ids is exactly the clean-merge duplicate shape.
    const second = upstreamTicket("U-20261206-002", "f".repeat(64), "Upstream request from co-deck (follow-up)");
    second.fingerprint = computeFingerprint(second)!;
    seed(second);

    const result = applyTicketReconcile(governanceDir);
    expect(result.reallocated).toHaveLength(1);
    expect(result.reallocated[0].toId).toMatch(/^U-20261206-003$/);
  });

  test("a taken candidate is bumped, never overwritten", () => {
    duplicatePair();
    // The planned target (004) is materialized out of band before the apply.
    const squatter = manualTicket({ id: "T-20261206-004", title: "squatter", created_at: T1 });
    squatter.fingerprint = computeFingerprint(squatter)!;
    seed(squatter);
    const squatterBytes = readFileSync(join(governanceDir, "T-20261206-004.yaml"), "utf-8");

    const result = applyTicketReconcile(governanceDir);
    expect(result.reallocated[0].toId).not.toBe("T-20261206-004");
    expect(readFileSync(join(governanceDir, "T-20261206-004.yaml"), "utf-8")).toBe(squatterBytes);
    expect(readTicket(governanceDir, result.reallocated[0].toId).title).toBe("fix  THE thing");
  });

  test("a second apply is a no-op (idempotence)", () => {
    duplicatePair();
    const first = applyTicketReconcile(governanceDir);
    expect(first.reallocated).toHaveLength(1);
    const second = applyTicketReconcile(governanceDir);
    expect(second.reallocated).toHaveLength(0);
    expect(second.completed).toHaveLength(0);
    expect(planTicketReconcile(governanceDir).blocking).toBe(0);
  });

  test("crash-window completion: both files plus an exact marker → the source is removed", () => {
    const source = manualTicket({ id: "T-20261206-001", created_at: T0 });
    source.fingerprint = computeFingerprint(source)!;
    seed(source);
    const target = manualTicket({ id: "T-20261206-005", created_at: T0 });
    target.fingerprint = source.fingerprint!;
    target.history = [
      { at: T0, from: null, to: "backlog" },
      { at: T1, action: "id-reallocated", actor: "reconcile", from: source.id, to: target.id, reason: "interrupted" },
    ];
    seed(target);

    const plan = planTicketReconcile(governanceDir);
    expect(plan.completions).toHaveLength(1);
    expect(plan.reallocations).toHaveLength(0);
    // F1: the residue is tolerated as residue — it is neither a duplicate nor an
    // acknowledged pair (the pair is one identity interrupted mid-move).
    expect(plan.findings.some((f) => f.verdict === "duplicate")).toBe(false);
    expect(plan.findings.some((f) => f.verdict === "duplicate-acknowledged")).toBe(false);
    const result = applyTicketReconcile(governanceDir);
    expect(result.completed).toHaveLength(1);
    expect(existsSync(join(governanceDir, "T-20261206-001.yaml"))).toBe(false);
    expect(existsSync(join(governanceDir, "T-20261206-005.yaml"))).toBe(true);
  });

  test("a mismatched marker is reported reallocation-incomplete and nothing is touched", () => {
    const source = manualTicket({ id: "T-20261206-001", created_at: T0 });
    source.fingerprint = computeFingerprint(source)!;
    seed(source);
    const target = manualTicket({ id: "T-20261206-005", created_at: T1 });
    target.fingerprint = source.fingerprint!;
    target.history = [
      { at: T0, from: null, to: "backlog" },
      // Wrong target id — the marker does not name this record.
      { at: T1, action: "id-reallocated", actor: "reconcile", from: source.id, to: "T-20261206-002", reason: "x" },
    ];
    seed(target);

    const plan = planTicketReconcile(governanceDir);
    const finding = plan.findings.find((f) => f.verdict === "reallocation-incomplete");
    expect(finding).toBeDefined();
    expect(finding!.blocking).toBe(true);
    expect(plan.completions).toHaveLength(0);
    expect(plan.reallocations).toHaveLength(0);

    const result = applyTicketReconcile(governanceDir);
    expect(result.refused.map((f) => f.verdict)).toContain("reallocation-incomplete");
    expect(existsSync(join(governanceDir, "T-20261206-001.yaml"))).toBe(true);
    expect(existsSync(join(governanceDir, "T-20261206-005.yaml"))).toBe(true);
  });

  test("F1 regression: a settled marked record and a new same-fingerprint record are still reported", () => {
    // The exact failure the amendment closes: the middle record was renumbered by an
    // older run (marker present, no acknowledgement), and a cross-checkout report then
    // lands with the same identity. Nothing may suppress it.
    const first = manualTicket({ id: "T-20261206-001", created_at: T0 });
    first.fingerprint = computeFingerprint(first)!;
    seed(first);

    const renumbered = manualTicket({ id: "T-20261206-005", created_at: T1 });
    renumbered.fingerprint = first.fingerprint!;
    renumbered.history = [
      { at: T0, from: null, to: "backlog" },
      { at: T1, action: "id-reallocated", actor: "reconcile", from: "T-20261206-002", to: "T-20261206-005", reason: "x" },
    ];
    seed(renumbered);

    const third = manualTicket({ id: "T-20261206-006", created_at: "2026-12-06T11:00:00+09:00" });
    third.fingerprint = first.fingerprint!;
    seed(third);

    const plan = planTicketReconcile(governanceDir);
    const duplicate = plan.findings.find((f) => f.verdict === "duplicate");
    expect(duplicate).toBeDefined();
    expect(duplicate!.blocking).toBe(true);
    expect(duplicate!.ids.sort()).toEqual(["T-20261206-001", "T-20261206-005", "T-20261206-006"]);
    expect(plan.reallocations).toHaveLength(2);

    // Apply settles all three, and the settled family then reports as acknowledged.
    applyTicketReconcile(governanceDir);
    const settled = planTicketReconcile(governanceDir);
    expect(settled.findings.map((f) => f.verdict)).toContain("duplicate-acknowledged");
    expect(settled.blocking).toBe(0);
  });

  test("F1: completing a crash-window residue never hides a third same-identity record", () => {
    const source = manualTicket({ id: "T-20261206-001", created_at: T0 });
    source.fingerprint = computeFingerprint(source)!;
    seed(source);
    const target = manualTicket({ id: "T-20261206-005", created_at: T0 });
    target.fingerprint = source.fingerprint!;
    target.history = [
      { at: T0, from: null, to: "backlog" },
      { at: T0, action: "id-reallocated", actor: "reconcile", from: source.id, to: target.id, reason: "interrupted" },
    ];
    seed(target);
    const third = manualTicket({ id: "T-20261206-006", created_at: T1 });
    third.fingerprint = source.fingerprint!;
    seed(third);

    const plan = planTicketReconcile(governanceDir);
    expect(plan.completions).toHaveLength(1);
    const duplicate = plan.findings.find((f) => f.verdict === "duplicate");
    expect(duplicate).toBeDefined();
    expect(duplicate!.blocking).toBe(true);
    expect(duplicate!.ids.sort()).toEqual(["T-20261206-005", "T-20261206-006"]);
    expect(plan.reallocations).toHaveLength(1);
  });

  test("G2: a back-dated newcomer is reallocated without churning the settled pair", () => {
    duplicatePair();
    const first = applyTicketReconcile(governanceDir);
    expect(first.reallocated).toHaveLength(1);
    const settledIds = ["T-20261206-001", first.reallocated[0].toId].sort();

    // A third record arrives with an OLDER created_at. Keeper selection is anchored on the
    // settled family, so the newcomer is the only record that moves (amendment §12.7).
    const backdated = manualTicket({
      id: "T-20261206-009",
      created_at: "2026-12-06T08:00:00+09:00",
      title: "Fix the thing",
    });
    backdated.fingerprint = computeFingerprint(backdated)!;
    seed(backdated);

    const plan = planTicketReconcile(governanceDir);
    const duplicate = plan.findings.find((f) => f.verdict === "duplicate");
    expect(duplicate).toBeDefined();
    expect(duplicate!.blocking).toBe(true);
    expect(plan.reallocations).toHaveLength(1);
    expect(plan.reallocations[0].fromId).toBe("T-20261206-009");
    expect(plan.reallocations[0].toId).toBe("T-20261206-010");

    const applied = applyTicketReconcile(governanceDir);
    expect(applied.reallocated).toHaveLength(1);
    for (const id of settledIds) expect(existsSync(join(governanceDir, `${id}.yaml`))).toBe(true);
    expect(existsSync(join(governanceDir, "T-20261206-009.yaml"))).toBe(false);

    const second = applyTicketReconcile(governanceDir);
    expect(second.reallocated).toHaveLength(0);
    expect(second.completed).toHaveLength(0);
  });

  test("an acknowledged pair reports as acknowledged, never as silent-clean", () => {
    duplicatePair();
    expect(planTicketReconcile(governanceDir).findings.some((f) => f.verdict === "duplicate")).toBe(true);
    applyTicketReconcile(governanceDir);

    const plan = planTicketReconcile(governanceDir);
    const acknowledged = plan.findings.find((f) => f.verdict === "duplicate-acknowledged");
    expect(acknowledged).toBeDefined();
    expect(acknowledged!.blocking).toBe(false);
    expect(acknowledged!.ids.sort()).toEqual(["T-20261206-001", "T-20261206-003"]);
    // Not "clean": the finding exists and names both ids + the shared fingerprint.
    expect(acknowledged!.detail).toContain("acknowledged");
    expect(acknowledged!.fingerprint).toMatch(FINGERPRINT_PATTERN);
    expect(plan.reallocations).toHaveLength(0);
  });

  test("F2: a legacy twin with no fingerprints and distinct titles is an id-collision, not a duplicate-file", () => {
    const gov = join(governanceDir, "archive");
    mkdirSync(gov, { recursive: true });
    const shared = { created_at: T0, history: [{ at: T0, from: null as null, to: "backlog" as const }] };
    const live = manualTicket({ id: "T-20261206-001", title: "Live work", ...shared });
    const archived = manualTicket({ id: "T-20261206-001", title: "Archived other work", ...shared });
    seed(live);
    writeFileSync(join(gov, `${archived.id}.yaml`), dump(archived), "utf-8");

    const plan = planTicketReconcile(governanceDir);
    const collision = plan.findings.find((f) => f.verdict === "id-collision");
    expect(collision).toBeDefined();
    expect(collision!.blocking).toBe(true);
    expect(plan.findings.some((f) => f.verdict === "duplicate-file")).toBe(false);
    expect(plan.reallocations).toHaveLength(1);
  });

  test("F3: unparseable is blocking in the live store and advisory in the archive", () => {
    const archiveDir = join(governanceDir, "archive");
    mkdirSync(archiveDir, { recursive: true });
    writeFileSync(join(governanceDir, "T-20261206-010.yaml"), "id: T-20261206-010\nstatus: nope\n", "utf-8");
    writeFileSync(join(archiveDir, "T-20261206-011.yaml"), "id: T-20261206-011\nstatus: nope\n", "utf-8");

    const plan = planTicketReconcile(governanceDir);
    const byPath = (needle: string) => plan.findings.find((f) => f.verdict === "unparseable" && f.paths[0].includes(needle))!;
    expect(byPath("T-20261206-010.yaml").blocking).toBe(true);
    expect(byPath("T-20261206-011.yaml").blocking).toBe(false);
    expect(plan.blocking).toBe(1);
  });

  test("scanTicketIdentity reports a corrupt file instead of throwing", () => {
    duplicatePair();
    writeFileSync(join(governanceDir, "T-20261206-099.yaml"), "<<<<<<< HEAD\nid: T-20261206-099\n", "utf-8");
    const scan = scanTicketIdentity(governanceDir);
    expect(scan.unparseable).toHaveLength(1);
    expect(scan.unparseable[0].path).toContain("T-20261206-099.yaml");
    expect(scan.entries).toHaveLength(2);
  });
});
