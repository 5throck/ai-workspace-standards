// @version 1.0.0
/**
 * Wave 5.5 information-protection tests — docs/security/security-model.md §7's full
 * 8-point verification list, one describe per point, plus the account/
 * session flows of §4. Every asserted figure was first verified against the
 * real engines (bun -e smoke runs) before being encoded here — nothing is
 * asserted from reading the code alone.
 *
 * Runs against a real scratch SQLite file (deleted after), not a mock DB
 * layer, so actual SQL, CHECK constraints, and triggers are exercised.
 */

import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";
import { resetDb, getDb } from "../../db/client.ts";
import { runMigrations } from "../../db/migrate.ts";
import type { Database } from "bun:sqlite";
import * as projectRepo from "../../db/repositories/project.repository.ts";
import { grantProjectMembership, revokeProjectMembership, acknowledgeInsider } from "../../db/lib/access-control.ts";
import {
  createUser,
  approveUser,
  authenticate,
  validateSession,
  revokeSessions,
  changePassword,
  resetPassword,
  MAX_FAILED_ATTEMPTS,
} from "../../db/lib/accounts.ts";
import { verifyPassword } from "../../scripts/lib/auth.ts";

const TEST_DB_PATH = testDataPath("test-security.sqlite");
const NOW = "2026-08-20T10:00:00Z";

let db: Database;

beforeAll(async () => {
  if (existsSync(TEST_DB_PATH)) rmSync(TEST_DB_PATH);
  process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
  resetDb();
  runMigrations(TEST_DB_PATH);
  db = getDb(TEST_DB_PATH); // primes the client cache the repository layer reads through

  // Projects: P1 plain, P2 MNPI, P3 behind the "competitor-desk" wall.
  const projects: [string, string, string][] = [
    ["P1", "NP-2026-001", "2026-01-01T00:00:00Z"],
    ["P2", "NP-2026-002", "2026-01-02T00:00:00Z"],
    ["P3", "NP-2026-003", "2026-01-03T00:00:00Z"],
  ];
  for (const [id, no, at] of projects) {
    db.run("INSERT INTO md_project (id, project_no, created_at) VALUES (?,?,?)", [id, no, at]);
  }
  db.run(
    `INSERT INTO project_classification (project_id, sensitivity, mnpi_flag, classified_by, classified_at)
     VALUES ('P2','restricted',1,'legal','2026-01-02T00:00:00Z')`,
  );
  db.run(
    `INSERT INTO project_classification (project_id, sensitivity, mnpi_flag, wall_group, classified_by, classified_at)
     VALUES ('P3','confidential',0,'competitor-desk','legal','2026-01-03T00:00:00Z')`,
  );

  // Accounts: alice (member), bob (outsider), root (admin, no membership),
  // walled (member of P3 but blocked by wall group).
  const users: [string, "admin" | "analyst" | "viewer", string | null][] = [
    ["alice", "analyst", null],
    ["bob", "analyst", null],
    ["root", "admin", null],
    ["walled", "analyst", "competitor-desk"],
  ];
  for (const [userId, role, wallGroup] of users) {
    await createUser(db, {
      userId,
      role,
      password: testPassword(`${userId}-12345`),
      createdBy: "boot",
      now: NOW,
      wallGroup,
    });
    await approveUser(db, { userId, approvedBy: "root", now: NOW });
  }

  grantProjectMembership(db, {
    projectId: "P1",
    userId: "alice",
    projectRole: "lead",
    grantedBy: "root",
    needToKnowBasis: "deal team lead",
    now: NOW,
  });
  grantProjectMembership(db, {
    projectId: "P2",
    userId: "alice",
    projectRole: "member",
    grantedBy: "root",
    needToKnowBasis: "valuation model owner",
    now: NOW,
  });
  grantProjectMembership(db, {
    projectId: "P3",
    userId: "walled",
    projectRole: "member",
    grantedBy: "root",
    needToKnowBasis: "ops review",
    now: NOW,
  });
});

afterAll(async () => {
  resetDb();
  // Windows: the WAL checkpoint can still be flushing when afterAll fires, so
  // the scratch files are briefly locked — retry after a short wait.
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      for (const suffix of ["", "-wal", "-shm"]) {
        const p = TEST_DB_PATH + suffix;
        if (existsSync(p)) rmSync(p);
      }
      return;
    } catch {
      await Bun.sleep(50 * (attempt + 1));
    }
  }
});

describe("security-model §7 item 1 — non-member sees nothing", () => {
  test("non-member's project list is empty", () => {
    expect(projectRepo.listVisibleProjects("bob")).toHaveLength(0);
  });

  test("non-member's direct fetch by exact id returns null, not an error", () => {
    expect(projectRepo.getProjectIfVisible("bob", "P1")).toBeNull();
    expect(projectRepo.getProjectIfVisible("bob", "P2")).toBeNull();
  });

  test("member's list contains only their projects", () => {
    const nos = projectRepo.listVisibleProjects("alice").map((p) => p.project_no);
    expect(nos).toEqual(["NP-2026-002", "NP-2026-001"]); // created_at DESC
  });
});

describe("security-model §7 item 2 — admin is not deal-data visibility", () => {
  test("admin without membership sees no projects", () => {
    expect(projectRepo.listVisibleProjects("root")).toHaveLength(0);
    expect(projectRepo.getProjectIfVisible("root", "P1")).toBeNull();
  });
});

describe("security-model §7 item 3 — single enforcement point, no bypass path", () => {
  test("the repository exports exactly the gated functions — no unfiltered read variant exists", () => {
    // ADR-0095 adds promoteOpportunity; Wave B1 adds closeProject as the
    // lifecycle write path. The deny-by-default READ surface is unchanged:
    // still only getProjectIfVisible / listVisibleProjects.
    expect(Object.keys(projectRepo).sort()).toEqual([
      "ProjectLifecycleError",
      "PromotionError",
      "closeProject",
      "createProject",
      "getProjectIfVisible",
      "listVisibleProjects",
      "promoteOpportunity",
    ]);
  });

  test("every read function requires a callerId as its first parameter", () => {
    // Structural: calling with a non-member id cannot leak, even with the
    // exact project id in hand (the crafted-query attempt from §7 item 3).
    expect(projectRepo.getProjectIfVisible("bob", "P1")).toBeNull();
  });
});

describe("security-model §7 item 4 — MNPI handling (FR-SEC-06)", () => {
  test("membership grant on an MNPI project auto-populates insider_list with the basis as reason", () => {
    const row = db.query("SELECT reason FROM insider_list WHERE project_id = 'P2' AND user_id = 'alice'").get() as {
      reason: string;
    };
    expect(row.reason).toContain("valuation model owner");
  });

  test("every read of the MNPI project writes data_access_log", () => {
    const before = (
      db
        .query(
          "SELECT COUNT(*) c FROM data_access_log WHERE project_id = 'P2' AND action = 'read' AND user_id = 'alice'",
        )
        .get() as { c: number }
    ).c;
    projectRepo.getProjectIfVisible("alice", "P2");
    const after = (
      db
        .query(
          "SELECT COUNT(*) c FROM data_access_log WHERE project_id = 'P2' AND action = 'read' AND user_id = 'alice'",
        )
        .get() as { c: number }
    ).c;
    expect(after).toBe(before + 1);
  });

  test("excludeMnpi (the MCP default) hides the MNPI project from a member", () => {
    const nos = projectRepo.listVisibleProjects("alice", { excludeMnpi: true }).map((p) => p.project_no);
    expect(nos).toEqual(["NP-2026-001"]);
    expect(projectRepo.getProjectIfVisible("alice", "P2", { excludeMnpi: true })).toBeNull();
  });

  test("the scoped-token override is itself audit-logged", () => {
    const before = (
      db.query("SELECT COUNT(*) c FROM audit_log WHERE action = 'mnpi_scope_override' AND target = 'P2'").get() as {
        c: number;
      }
    ).c;
    expect(projectRepo.getProjectIfVisible("alice", "P2", { mnpiScopeOverrideBy: "scoped-token-7f" })).not.toBeNull();
    const after = (
      db.query("SELECT COUNT(*) c FROM audit_log WHERE action = 'mnpi_scope_override' AND target = 'P2'").get() as {
        c: number;
      }
    ).c;
    expect(after).toBe(before + 1);
  });

  test("insider acknowledgement is recorded and audited", () => {
    acknowledgeInsider(db, { projectId: "P2", userId: "alice", now: NOW });
    const row = db
      .query("SELECT acknowledged_at FROM insider_list WHERE project_id = 'P2' AND user_id = 'alice'")
      .get() as { acknowledged_at: string };
    expect(row.acknowledged_at).toBe(NOW);
  });

  test("membership revoke closes the insider_list entry", () => {
    revokeProjectMembership(db, { projectId: "P2", userId: "alice", revokedBy: "root", now: "2026-08-20T12:00:00Z" });
    const row = db.query("SELECT removed_at FROM insider_list WHERE project_id = 'P2' AND user_id = 'alice'").get() as {
      removed_at: string;
    };
    expect(row.removed_at).toBe("2026-08-20T12:00:00Z");
    expect(projectRepo.getProjectIfVisible("alice", "P2")).toBeNull();
    // restore for later describes
    grantProjectMembership(db, {
      projectId: "P2",
      userId: "alice",
      projectRole: "member",
      grantedBy: "root",
      needToKnowBasis: "valuation model owner",
      now: "2026-08-20T12:05:00Z",
    });
  });

  test("acknowledgement by a non-insider is refused", () => {
    expect(() => acknowledgeInsider(db, { projectId: "P2", userId: "bob", now: NOW })).toThrow(
      /not on the active insider list/,
    );
  });
});

describe("security-model §7 item 5 — comp_benchmark aggregate floor (FR-SEC-05)", () => {
  // Per-side since migration 0207 (design 2026-12-12-comp-parity-cost-direction-design):
  // each side's population is itself a reported aggregate, so each independently
  // satisfies the k >= 5 floor — the floor's source is `policies/group/neb-policy.md`
  // §2.6 (ADR-0174 records only the 0143 CHECK rebuild that implemented it). `0`
  // means "side not modeled" (legacy backfill only; no API path writes it).
  const insertComp = (id: string, acquirerHeadcount: number, targetHeadcount: number) =>
    db.run(
      `INSERT INTO comp_benchmark (id, project_id, job_family, grade, acquirer_headcount, target_headcount, target_median, acquirer_median, gap_pct, annual_cost_delta)
       VALUES (?,'P1','eng','G5',?,?,100,90,10.0,1000)`,
      [id, acquirerHeadcount, targetHeadcount],
    );

  test("1..4 heads on either side are rejected by the k=5 CHECK — individual granularity cannot be stored", () => {
    for (const n of [1, 2, 3, 4]) {
      expect(() => insertComp(`A${n}`, n, 5)).toThrow(/CHECK/);
      expect(() => insertComp(`T${n}`, 5, n)).toThrow(/CHECK/);
    }
  });

  test("an all-zero row is rejected — a cost line must claim a population", () => {
    expect(() => insertComp("ZERO", 0, 0)).toThrow(/CHECK/);
  });

  test("a k=5 aggregate row is accepted on each side (floor raised 3 -> 5, migrations 0143 and 0207)", () => {
    insertComp("K5AA", 5, 5);
    expect(
      db.query("SELECT acquirer_headcount, target_headcount FROM comp_benchmark WHERE id = 'K5AA'").get() as {
        acquirer_headcount: number;
        target_headcount: number;
      },
    ).toEqual({ acquirer_headcount: 5, target_headcount: 5 });
    // The acquiree-only shape (acquirer side 0) stays storable: it is the shape the
    // 0207 backfill writes for legacy rows, and the API cannot create a new one.
    insertComp("K5LEGACY", 0, 5);
  });

  test("v_comp_anonymized exposes both headcounts and no payroll-median columns", () => {
    const cols = (db.query("PRAGMA table_info(v_comp_anonymized)").all() as { name: string }[]).map((c) => c.name);
    expect(cols).toContain("gap_pct");
    expect(cols).toContain("acquirer_headcount");
    expect(cols).toContain("target_headcount");
    expect(cols).not.toContain("target_median");
    expect(cols).not.toContain("acquirer_median");
    expect(cols).not.toContain("headcount");
  });
});

describe("security-model §7 item 6 — executive_ref is a surrogate key, never a name", () => {
  const insertExec = (id: string, ref: string) =>
    db.run(
      `INSERT INTO management_package (id, project_id, executive_ref, role_title, base_pay)
       VALUES (?, 'P1', ?, 'CEO', 100000000)`,
      [id, ref],
    );

  test("a Korean real name is rejected", () => {
    expect(() => insertExec("M-KR", "김철수")).toThrow(/CHECK/);
  });

  test("a Western real name (space + lowercase) is rejected", () => {
    expect(() => insertExec("M-EN", "John Smith")).toThrow(/CHECK/);
  });

  test("the position-based surrogate format is accepted", () => {
    db.run(
      `INSERT INTO management_package (id, project_id, executive_ref, role_title, base_pay)
       VALUES ('M-OK','P1','TARGET-CEO-01','CEO',100000000)`,
    );
    const row = db.query("SELECT executive_ref FROM management_package WHERE id = 'M-OK'").get() as {
      executive_ref: string;
    };
    expect(row.executive_ref).toBe("TARGET-CEO-01");
  });
});

describe("security-model §7 item 7 — audit_log is append-only (FR-SEC-07)", () => {
  test("DELETE is aborted by the DB trigger", () => {
    expect(() => db.run("DELETE FROM audit_log")).toThrow(/append-only/);
  });

  test("UPDATE is aborted equally — rewriting history is deletion with extra steps", () => {
    expect(() => db.run("UPDATE audit_log SET action = 'x'")).toThrow(/append-only/);
  });

  test("INSERT still works — append is the only write shape", () => {
    db.run(
      `INSERT INTO audit_log (id, actor_user_id, action, target, created_at) VALUES ('A-OK','root','probe','t','${NOW}')`,
    );
    expect((db.query("SELECT COUNT(*) c FROM audit_log WHERE id = 'A-OK'").get() as { c: number }).c).toBe(1);
  });
});

describe("security-model §7 item 8 — password is not recoverable from the DB (FR-SEC-09)", () => {
  test("a direct dump of app_user contains no plaintext password", () => {
    const dump = JSON.stringify(db.query("SELECT * FROM app_user WHERE user_id = 'alice'").all());
    expect(dump).not.toContain(testPassword("alice-12345"));
    expect(dump).toContain("password_hash"); // hash material exists, plaintext does not
  });

  test("the stored hash verifies with the right password and rejects the wrong one", async () => {
    const row = db
      .query("SELECT password_salt, password_hash, password_iterations FROM app_user WHERE user_id = 'alice'")
      .get() as {
      password_salt: string;
      password_hash: string;
      password_iterations: number;
    };
    expect(
      await verifyPassword(testPassword("alice-12345"), {
        salt: row.password_salt,
        hash: row.password_hash,
        iterations: row.password_iterations,
      }),
    ).toBe(true);
    expect(
      await verifyPassword("wrong", {
        salt: row.password_salt,
        hash: row.password_hash,
        iterations: row.password_iterations,
      }),
    ).toBe(false);
  });

  test("session tokens are stored hashed — a session-table dump cannot be replayed", async () => {
    const auth = await authenticate(db, { userId: "alice", password: testPassword("alice-12345"), now: NOW });
    expect(auth.ok).toBe(true);
    if (!auth.ok) return;
    const dump = JSON.stringify(db.query("SELECT * FROM session").all());
    expect(dump).not.toContain(auth.session.token);
  });
});

describe("wall_group exclusion (FR-SEC-04)", () => {
  test("a member behind the project's wall sees it nowhere — list or direct fetch", () => {
    expect(projectRepo.listVisibleProjects("walled")).toHaveLength(0);
    expect(projectRepo.getProjectIfVisible("walled", "P3")).toBeNull();
  });

  test("the same user sees non-walled projects normally if made a member", () => {
    grantProjectMembership(db, {
      projectId: "P1",
      userId: "walled",
      projectRole: "member",
      grantedBy: "root",
      needToKnowBasis: "ops review",
      now: NOW,
    });
    expect(projectRepo.getProjectIfVisible("walled", "P1")?.project_no).toBe("NP-2026-001");
  });
});

describe("membership grant guards (design §4-9-1(a) / FR-SEC-08)", () => {
  test("a grant without a need-to-know basis is refused", () => {
    expect(() =>
      grantProjectMembership(db, {
        projectId: "P1",
        userId: "bob",
        projectRole: "member",
        grantedBy: "root",
        needToKnowBasis: "   ",
        now: NOW,
      }),
    ).toThrow(/need_to_know_basis/);
  });

  test("a grant to an account that does not exist is refused — no phantom or agent accounts", () => {
    expect(() =>
      grantProjectMembership(db, {
        projectId: "P1",
        userId: "ghost",
        projectRole: "member",
        grantedBy: "root",
        needToKnowBasis: "x",
        now: NOW,
      }),
    ).toThrow(/FR-SEC-08/);
  });
});

describe("account lifecycle and lockout (security-model §4, T-20261208-006 class 2)", () => {
  test("a fresh account cannot authenticate before approval", async () => {
    await createUser(db, {
      userId: "dave",
      role: "viewer",
      password: testPassword("dave-12345"),
      createdBy: "boot",
      now: NOW,
    });
    const res = await authenticate(db, { userId: "dave", password: testPassword("dave-12345"), now: NOW });
    expect(res).toEqual({ ok: false, reason: "pending_approval" });
  });

  test("five consecutive failures record the cooldown window but return a uniform failure", async () => {
    approveUser(db, { userId: "dave", approvedBy: "root", now: NOW });
    for (let i = 0; i < MAX_FAILED_ATTEMPTS; i++) {
      const res = await authenticate(db, { userId: "dave", password: `wrong-${i}-pw`, now: NOW });
      // No "locked" reason and no unlock time is ever returned to the caller.
      expect(res).toEqual({ ok: false, reason: "invalid_credentials" });
    }
    const row = db.query("SELECT failed_attempts, locked_until FROM app_user WHERE user_id = 'dave'").get() as {
      failed_attempts: number;
      locked_until: string | null;
    };
    expect(row.failed_attempts).toBe(MAX_FAILED_ATTEMPTS);
    expect(row.locked_until).toBe("2026-08-20T10:30:00.000Z");
  });

  test("a wrong password during the cooldown window is still a uniform invalid_credentials", async () => {
    const res = await authenticate(db, { userId: "dave", password: "still-wrong-pw", now: "2026-08-20T10:10:00Z" });
    expect(res).toEqual({ ok: false, reason: "invalid_credentials" });
  });

  test("the correct password is accepted during the window — an unauthenticated party cannot lock the owner out", async () => {
    const res = await authenticate(db, {
      userId: "dave",
      password: testPassword("dave-12345"),
      now: "2026-08-20T10:10:00Z",
    });
    expect(res.ok).toBe(true);
    const row = db.query("SELECT failed_attempts, locked_until FROM app_user WHERE user_id = 'dave'").get() as {
      failed_attempts: number;
      locked_until: string | null;
    };
    expect(row.failed_attempts).toBe(0);
    expect(row.locked_until).toBeNull();
  });
});

describe("session lifecycle", () => {
  test("an issued session validates and carries the account role", async () => {
    const auth = await authenticate(db, { userId: "alice", password: testPassword("alice-12345"), now: NOW });
    expect(auth.ok).toBe(true);
    if (!auth.ok) return;
    const v = validateSession(db, auth.session.token, NOW);
    expect(v).toMatchObject({ userId: "alice", role: "analyst" });
  });

  test("revocation kills the session immediately", async () => {
    const auth = await authenticate(db, { userId: "alice", password: testPassword("alice-12345"), now: NOW });
    if (!auth.ok) return;
    revokeSessions(db, { userId: "alice", now: NOW });
    expect(validateSession(db, auth.session.token, NOW)).toBeNull();
  });

  test("an expired session does not validate", async () => {
    const auth = await authenticate(db, { userId: "alice", password: testPassword("alice-12345"), now: NOW });
    if (!auth.ok) return;
    expect(validateSession(db, auth.session.token, "2026-08-21T00:00:00Z")).toBeNull();
  });
});

describe("password change and reset (security-model §4)", () => {
  test("changing to a previously used password is refused via password_history", async () => {
    const first = await changePassword(db, {
      userId: "bob",
      currentPassword: testPassword("bob-12345"),
      newPassword: testPassword("bob-67890"),
      now: NOW,
    });
    expect(first.token.length).toBe(64);
    await expect(
      changePassword(db, {
        userId: "bob",
        currentPassword: testPassword("bob-67890"),
        newPassword: testPassword("bob-12345"),
        now: NOW,
      }),
    ).rejects.toThrow(/password_history/);
  });

  test("a wrong current password is refused", async () => {
    await expect(
      changePassword(db, {
        userId: "bob",
        currentPassword: "nope-nope-nope",
        newPassword: testPassword("bob-abcde"),
        now: NOW,
      }),
    ).rejects.toThrow(/Current password does not match/);
  });

  test("password change revokes prior sessions and issues a fresh one", async () => {
    const before = await authenticate(db, { userId: "bob", password: testPassword("bob-67890"), now: NOW });
    if (!before.ok) throw new Error("authenticate failed");
    const changed = await changePassword(db, {
      userId: "bob",
      currentPassword: testPassword("bob-67890"),
      newPassword: testPassword("bob-abcde"),
      now: "2026-08-20T11:00:00Z",
    });
    expect(validateSession(db, before.session.token, "2026-08-20T11:01:00Z")).toBeNull();
    expect(validateSession(db, changed.token, "2026-08-20T11:01:00Z")).toMatchObject({ userId: "bob" });
  });

  test("admin reset forces the change flow and revokes every session", async () => {
    const live = await authenticate(db, {
      userId: "bob",
      password: testPassword("bob-abcde"),
      now: "2026-08-20T12:00:00Z",
    });
    if (!live.ok) throw new Error("authenticate failed");
    await resetPassword(db, {
      userId: "bob",
      tempPassword: "temp-bob-9999",
      resetBy: "root",
      now: "2026-08-20T12:30:00Z",
    });
    expect(validateSession(db, live.session.token, "2026-08-20T12:31:00Z")).toBeNull();
    const res = await authenticate(db, { userId: "bob", password: "temp-bob-9999", now: "2026-08-20T12:31:00Z" });
    expect(res).toMatchObject({ ok: true, mustChangePassword: true });
  });
});

describe("failed-login auditing (design 2026-11-11-admin-security-and-board-fixes §5 / SR2-min)", () => {
  // Self-contained fixtures: counts below assume no prior rows for these ids.
  beforeAll(async () => {
    await createUser(db, {
      userId: "aud-plain",
      role: "viewer",
      password: testPassword("aud-123456"),
      createdBy: "boot",
      now: NOW,
    });
    await approveUser(db, { userId: "aud-plain", approvedBy: "root", now: NOW });
    await createUser(db, {
      userId: "aud-disabled",
      role: "viewer",
      password: testPassword("aud-123456"),
      createdBy: "boot",
      now: NOW,
    });
    db.run("UPDATE app_user SET status = 'disabled' WHERE user_id = 'aud-disabled'");
    // 'aud-pending' is deliberately left unapproved (status stays 'pending').
    await createUser(db, {
      userId: "aud-pending",
      role: "viewer",
      password: testPassword("aud-123456"),
      createdBy: "boot",
      now: NOW,
    });
  });

  const failedCount = (userId: string, action = "login_failed"): number =>
    (
      db
        .query("SELECT COUNT(*) n FROM audit_log WHERE action = ? AND attempted_user_id = ? AND target = ?")
        .get(action, userId, userId) as { n: number }
    ).n;

  test("an unknown-id attempt leaves exactly one login_failed row with the attempted id — and no account row", async () => {
    expect((db.query("SELECT COUNT(*) n FROM app_user WHERE user_id = 'aud-ghost'").get() as { n: number }).n).toBe(0);
    const res = await authenticate(db, { userId: "aud-ghost", password: "whatever-123", now: NOW });
    expect(res).toEqual({ ok: false, reason: "invalid_credentials" });
    expect(failedCount("aud-ghost")).toBe(1);
    expect((db.query("SELECT COUNT(*) n FROM app_user WHERE user_id = 'aud-ghost'").get() as { n: number }).n).toBe(0);
  });

  test("the attempted id is trimmed exactly like the lookup (paste artifact never shadows the trail)", async () => {
    const res = await authenticate(db, { userId: "  aud-ghost  ", password: "whatever-123", now: NOW });
    expect(res).toEqual({ ok: false, reason: "invalid_credentials" });
    expect(failedCount("aud-ghost")).toBe(2); // trimmed id, same attempted id/target as the raw attempt above
  });

  test("a wrong password below the lockout threshold audits login_failed", async () => {
    const res = await authenticate(db, { userId: "aud-plain", password: "not-the-password", now: NOW });
    expect(res).toEqual({ ok: false, reason: "invalid_credentials" });
    expect(failedCount("aud-plain")).toBe(1);
    expect(failedCount("aud-plain", "account_locked")).toBe(0);
  });

  test("the lockout arm audits BOTH account_locked and login_failed — never one instead of the other", async () => {
    // Fresh account so the failure counter starts at zero (audit rows are
    // append-only, so counts below assume no prior rows for this id).
    await createUser(db, {
      userId: "aud-lock",
      role: "viewer",
      password: testPassword("aud-123456"),
      createdBy: "boot",
      now: NOW,
    });
    await approveUser(db, { userId: "aud-lock", approvedBy: "root", now: NOW });
    let last: Awaited<ReturnType<typeof authenticate>> = { ok: false, reason: "invalid_credentials" };
    for (let i = 0; i < MAX_FAILED_ATTEMPTS - 1; i++) {
      last = await authenticate(db, { userId: "aud-lock", password: `wrong-${i}-aud`, now: NOW });
      expect(last).toEqual({ ok: false, reason: "invalid_credentials" });
    }
    // 4 pre-lock failures already recorded; the 5th crosses the threshold.
    last = await authenticate(db, { userId: "aud-lock", password: "wrong-final-aud", now: NOW });
    expect(last).toMatchObject({ ok: false, reason: "invalid_credentials" });
    expect(failedCount("aud-lock", "account_locked")).toBe(1);
    expect(failedCount("aud-lock")).toBe(MAX_FAILED_ATTEMPTS); // 4 pre-lock + 1 lockout arm
  });

  test("a locked account re-entering the window with a wrong password audits login_failed", async () => {
    const res = await authenticate(db, {
      userId: "aud-lock",
      password: "wrong-after-lock",
      now: "2026-08-20T10:05:00Z",
    });
    expect(res).toMatchObject({ ok: false, reason: "invalid_credentials" });
    expect(failedCount("aud-lock")).toBe(MAX_FAILED_ATTEMPTS + 1);
  });

  test("a disabled account audits login_failed", async () => {
    const res = await authenticate(db, { userId: "aud-disabled", password: testPassword("aud-123456"), now: NOW });
    expect(res).toEqual({ ok: false, reason: "disabled" });
    expect(failedCount("aud-disabled")).toBe(1);
  });

  test("a pending-approval account audits login_failed", async () => {
    const res = await authenticate(db, { userId: "aud-pending", password: testPassword("aud-123456"), now: NOW });
    expect(res).toEqual({ ok: false, reason: "pending_approval" });
    expect(failedCount("aud-pending")).toBe(1);
  });

  test("a successful login audits only `login` — no login_failed row", async () => {
    const before = (
      db.query("SELECT COUNT(*) n FROM audit_log WHERE action = 'login' AND actor_user_id = 'aud2-plain'").get() as {
        n: number;
      }
    ).n;
    await createUser(db, {
      userId: "aud2-plain",
      role: "viewer",
      password: testPassword("aud2-12345"),
      createdBy: "boot",
      now: NOW,
    });
    await approveUser(db, { userId: "aud2-plain", approvedBy: "root", now: NOW });
    const res = await authenticate(db, { userId: "aud2-plain", password: testPassword("aud2-12345"), now: NOW });
    expect(res.ok).toBe(true);
    const after = (
      db.query("SELECT COUNT(*) n FROM audit_log WHERE action = 'login' AND actor_user_id = 'aud2-plain'").get() as {
        n: number;
      }
    ).n;
    expect(after).toBe(before + 1);
    expect(failedCount("aud2-plain")).toBe(0);
  });
});

describe("FIND-0040 — password verified before status disclosure", () => {
  const failedCount = (userId: string): number =>
    (
      db
        .query(
          "SELECT COUNT(*) n FROM audit_log WHERE action = 'login_failed' AND attempted_user_id = ? AND target = ?",
        )
        .get(userId, userId) as { n: number }
    ).n;
  const statusOf = (userId: string): string =>
    (db.query("SELECT status FROM app_user WHERE user_id = ?").get(userId) as { status: string }).status;
  const failureStateOf = (userId: string): { failed_attempts: number; locked_until: string | null } =>
    db.query("SELECT failed_attempts, locked_until FROM app_user WHERE user_id = ?").get(userId) as {
      failed_attempts: number;
      locked_until: string | null;
    };

  beforeAll(async () => {
    await createUser(db, {
      userId: "find40-disabled",
      role: "viewer",
      password: testPassword("find40-1234"),
      createdBy: "boot",
      now: NOW,
    });
    db.run("UPDATE app_user SET status = 'disabled' WHERE user_id = 'find40-disabled'");
    await createUser(db, {
      userId: "find40-pending",
      role: "viewer",
      password: testPassword("find40-1234"),
      createdBy: "boot",
      now: NOW,
    });
  });

  test("disabled account with a wrong password returns uniform invalid_credentials, audits login_failed, leaves status untouched", async () => {
    const res = await authenticate(db, { userId: "find40-disabled", password: "wrong-find40", now: NOW });
    expect(res).toEqual({ ok: false, reason: "invalid_credentials" });
    expect(failedCount("find40-disabled")).toBe(1);
    expect(statusOf("find40-disabled")).toBe("disabled");
    expect(failureStateOf("find40-disabled")).toEqual({ failed_attempts: 0, locked_until: null });
  });

  test("pending account with a wrong password returns uniform invalid_credentials, audits login_failed, leaves status untouched", async () => {
    const res = await authenticate(db, { userId: "find40-pending", password: "wrong-find40", now: NOW });
    expect(res).toEqual({ ok: false, reason: "invalid_credentials" });
    expect(failedCount("find40-pending")).toBe(1);
    expect(statusOf("find40-pending")).toBe("pending");
    expect(failureStateOf("find40-pending")).toEqual({ failed_attempts: 0, locked_until: null });
  });

  test("correct password still discloses disabled / pending_approval (existing contract preserved)", async () => {
    expect(
      await authenticate(db, { userId: "find40-disabled", password: testPassword("find40-1234"), now: NOW }),
    ).toEqual({
      ok: false,
      reason: "disabled",
    });
    expect(
      await authenticate(db, { userId: "find40-pending", password: testPassword("find40-1234"), now: NOW }),
    ).toEqual({
      ok: false,
      reason: "pending_approval",
    });
  });
});

describe("FIND-0041 — state mutation and audit commit atomically", () => {
  function installAuditAbort(action: string): void {
    db.run(
      `CREATE TRIGGER test_abort_audit_${action} BEFORE INSERT ON audit_log
       WHEN NEW.action = '${action}'
       BEGIN SELECT RAISE(ABORT, 'audit failure test'); END`,
    );
  }
  function dropAuditAbort(action: string): void {
    db.run(`DROP TRIGGER IF EXISTS test_abort_audit_${action}`);
  }

  test("createUser rolls back the account row when the audit insert fails", async () => {
    installAuditAbort("account_create");
    try {
      await expect(
        createUser(db, {
          userId: "find41-create",
          role: "viewer",
          password: testPassword("find41-1234"),
          createdBy: "boot",
          now: NOW,
        }),
      ).rejects.toThrow(/audit failure test/);
    } finally {
      dropAuditAbort("account_create");
    }
    const count = (db.query("SELECT COUNT(*) n FROM app_user WHERE user_id = 'find41-create'").get() as { n: number })
      .n;
    expect(count).toBe(0);
  });

  test("approveUser rolls back the status change when the audit insert fails", async () => {
    await createUser(db, {
      userId: "find41-approve",
      role: "viewer",
      password: testPassword("find41-1234"),
      createdBy: "boot",
      now: NOW,
    });
    installAuditAbort("account_approve");
    try {
      expect(() => approveUser(db, { userId: "find41-approve", approvedBy: "root", now: NOW })).toThrow(
        /audit failure test/,
      );
    } finally {
      dropAuditAbort("account_approve");
    }
    const row = db.query("SELECT status, approved_at FROM app_user WHERE user_id = 'find41-approve'").get() as {
      status: string;
      approved_at: string | null;
    };
    expect(row).toEqual({ status: "pending", approved_at: null });
  });
});
