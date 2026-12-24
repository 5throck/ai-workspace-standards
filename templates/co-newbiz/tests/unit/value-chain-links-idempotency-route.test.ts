// @version 1.0.0
/**
 * POST /api/projects/:id/value-chain-links with the optional Idempotency-Key
 * header (ADR-0209, design 2026-12-09-server-side-idempotency-design D4/D8)
 * against the REAL route handler and a scratch SQLite file (worker temporary directory,
 * never the dev database).
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";

const TEST_DB_PATH = testDataPath("test-value-chain-links-idempotency-route.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);

const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
const { issueApiToken } = await import("../../db/lib/api-tokens.ts");
const { promoteOpportunity } = await import("../../db/repositories/project.repository.ts");
const { ulid } = await import("../../db/lib/ulid.ts");

const NOW = new Date().toISOString();
const A = "idem-analyst-a";
const B = "idem-analyst-b";
const VIEWER = "idem-viewer";
const OUTSIDER = "idem-outsider";
let cookieA = "";
let cookieB = "";
let cookieViewer = "";
let cookieOutsider = "";
let readBearer = "";
let projectId = "";
const IND: string[] = [];

const key = () => `k-${ulid()}`;
async function loginCookie(userId: string, password: string): Promise<string> {
  const res = await nextRequest("/api/auth/login", { method: "POST", body: JSON.stringify({ userId, password }) });
  return (res.headers.getSetCookie()[0] ?? "").split(";")[0];
}
const path = () => `/api/projects/${projectId}/value-chain-links`;
function post(body: unknown, cookie: string, idemKey?: string, extra: Record<string, string> = {}) {
  return nextRequest(path(), {
    method: "POST",
    headers: { cookie, ...(idemKey ? { "Idempotency-Key": idemKey } : {}), ...extra },
    body: JSON.stringify(body),
  });
}
const linkBody = (from: number, to: number, extra: Record<string, unknown> = {}) => ({
  from_industry_id: IND[from],
  to_industry_id: IND[to],
  direction: "downstream",
  elasticity: 0.5,
  ...extra,
});
const count = (sql: string, ...args: string[]) => (db.query(sql).get(...args) as { c: number }).c;
const linkRows = () => count("SELECT COUNT(*) c FROM value_chain_link WHERE project_id = ?", projectId);
const auditRows = () => count("SELECT COUNT(*) c FROM audit_log WHERE action = 'value_chain_link_create'");
const keyRows = () => count("SELECT COUNT(*) c FROM request_idempotency");

beforeAll(async () => {
  for (const [id, role, pw] of [
    [A, "analyst", testPassword("idem-a-123456")],
    [B, "analyst", testPassword("idem-b-123456")],
    [VIEWER, "viewer", testPassword("idem-v-123456")],
    [OUTSIDER, "analyst", testPassword("idem-o-123456")],
  ] as const) {
    await createUser(db, { userId: id, role, password: pw, createdBy: "test", now: NOW });
    approveUser(db, { userId: id, approvedBy: "test", now: NOW });
  }
  db.run("UPDATE app_user SET must_change_password = 0");
  cookieA = await loginCookie(A, testPassword("idem-a-123456"));
  cookieB = await loginCookie(B, testPassword("idem-b-123456"));
  cookieViewer = await loginCookie(VIEWER, testPassword("idem-v-123456"));
  cookieOutsider = await loginCookie(OUTSIDER, testPassword("idem-o-123456"));
  readBearer = issueApiToken(db, { userId: A, label: "read-only", scopes: ["read"], now: NOW }).token;

  for (let i = 0; i < 8; i++) {
    const id = ulid();
    IND.push(id);
    db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?)", [
      id,
      `12${String(i).padStart(3, "0")}`,
      `산업 ${i}`,
      `Industry ${i}`,
      NOW,
    ]);
  }
  const opp = ulid();
  db.run("INSERT INTO opportunity (id, name, market_scope, status, created_by, created_at) VALUES (?,?,?,?,?,?)", [
    opp,
    "idem 기회",
    "테스트 산업",
    "selected",
    A,
    NOW,
  ]);
  db.run(
    "INSERT INTO route_decision (id, opportunity_id, track, rationale, decided_by, decided_at, is_current) VALUES (?,?,?,?,?,?,1)",
    [ulid(), opp, "greenfield", "test", A, NOW],
  );
  db.run(
    `INSERT INTO greenfield_assessment (id, opportunity_id, entry_strategy, alternatives_considered, rationale, created_by, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?)`,
    [ulid(), opp, "직접 진출", "M&A 대안 검토", "test", A, NOW, NOW],
  );
  db.run("UPDATE opportunity SET capability_gap_json = ? WHERE id = ?", [
    JSON.stringify({ rows: [{ id: "gap-1", capability: "g1", resolution: "hire" }], updatedAt: NOW }),
    opp,
  ]);
  for (const gate of ["screening", "pre_fs"]) {
    db.run(
      "INSERT INTO gate_decision (id, entity_type, entity_id, gate, decision, rationale, decided_by, decided_at) VALUES (?,?,?,?,?,?,?,?)",
      [ulid(), "opportunity", opp, gate, "go", "test", A, NOW],
    );
  }
  projectId = promoteOpportunity(opp, { promotedBy: A, needToKnowBasis: "idempotency route test" }).project.id;
  for (const user of [B, VIEWER]) {
    db.run(
      "INSERT INTO project_member (project_id, user_id, project_role, granted_by, granted_at, need_to_know_basis) VALUES (?,?,?,?,?,?)",
      [projectId, user, "member", "root", NOW, "idempotency route test"],
    );
  }
});

afterAll(() => {
  resetDb();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

describe("replay", () => {
  test("same key and body twice: 201 then 200 replay, one row, one audit entry, same link id", async () => {
    const k = key();
    const auditBefore = auditRows();
    const first = await post(linkBody(0, 1), cookieA, k);
    expect(first.status).toBe(201);
    const firstBody = await first.json();
    const second = await post(linkBody(0, 1), cookieA, k);
    expect(second.status).toBe(200);
    const secondBody = await second.json();
    expect(secondBody.error).toBeNull();
    expect(secondBody.meta.idempotent_replay).toBe(true);
    expect(secondBody.meta.link_id).toBe(firstBody.data.link.id);
    expect(secondBody.data.link).toEqual(firstBody.data.link);
    expect(firstBody.meta.idempotent_replay).toBeUndefined();
    expect(
      count(
        "SELECT COUNT(*) c FROM value_chain_link WHERE project_id = ? AND from_industry_id = ? AND to_industry_id = ?",
        projectId,
        IND[0],
        IND[1],
      ),
    ).toBe(1);
    expect(auditRows()).toBe(auditBefore + 1);
  });

  test("key order and whitespace in the raw body do not matter", async () => {
    const k = key();
    const body = linkBody(0, 2);
    expect((await post(body, cookieA, k)).status).toBe(201);
    const reordered = nextRequest(path(), {
      method: "POST",
      headers: { cookie: cookieA, "Idempotency-Key": k },
      body: `{ "elasticity": 0.5, "direction": "downstream",\n "to_industry_id": "${IND[2]}", "from_industry_id": "${IND[0]}" }`,
    });
    const res = await reordered;
    expect(res.status).toBe(200);
    expect((await res.json()).meta.idempotent_replay).toBe(true);
  });

  test("a replay still works after the industry master data changed (lookup runs before validation)", async () => {
    const k = key();
    expect((await post(linkBody(1, 2), cookieA, k)).status).toBe(201);
    db.run("UPDATE md_industry SET name_en = 'Renamed' WHERE id = ?", [IND[1]]);
    expect((await post(linkBody(1, 2), cookieA, k)).status).toBe(200);
  });
});

describe("key misuse and malformed keys", () => {
  test("same key, different body: 422 idempotency_key_reused, nothing written", async () => {
    const k = key();
    expect((await post(linkBody(2, 3), cookieA, k)).status).toBe(201);
    const rows = linkRows();
    const audit = auditRows();
    const res = await post(linkBody(2, 4), cookieA, k);
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.error.code).toBe("idempotency_key_reused");
    expect(body.error.details.operation).toBe("value_chain_link.create");
    expect(linkRows()).toBe(rows);
    expect(auditRows()).toBe(audit);
  });

  test("malformed key: 400 invalid_idempotency_key, nothing written", async () => {
    const rows = linkRows();
    const keys = count("SELECT COUNT(*) c FROM request_idempotency");
    for (const bad of ["short", "x".repeat(129), "has space in it 123456", "bad/char/in/key-123456"]) {
      const res = await post(linkBody(3, 4), cookieA, bad);
      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe("invalid_idempotency_key");
    }
    expect(linkRows()).toBe(rows);
    expect(keyRows()).toBe(keys);
  });
});

describe("duplicate edge (with or without a key)", () => {
  test("no key, edge exists: 409 duplicate_link with existing_link_id, nothing written", async () => {
    expect((await post(linkBody(4, 5), cookieA)).status).toBe(201);
    const existing = db
      .query("SELECT id FROM value_chain_link WHERE project_id = ? AND from_industry_id = ? AND to_industry_id = ?")
      .get(projectId, IND[4], IND[5]) as { id: string };
    const rows = linkRows();
    const audit = auditRows();
    const res = await post(linkBody(4, 5, { elasticity: 0.9 }), cookieA);
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error.code).toBe("duplicate_link");
    expect(body.error.details.existing_link_id).toBe(existing.id);
    expect(linkRows()).toBe(rows);
    expect(auditRows()).toBe(audit);
  });

  test("a new key on an existing edge, and the other direction value, are also 409", async () => {
    const res = await post(linkBody(4, 5, { direction: "upstream" }), cookieA, key());
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("duplicate_link");
  });

  test("a failed 409 stores no key row, so the key stays usable for a different edge", async () => {
    const k = key();
    const keys = keyRows();
    expect((await post(linkBody(4, 5), cookieA, k)).status).toBe(409);
    expect(keyRows()).toBe(keys);
    expect((await post(linkBody(5, 6), cookieA, k)).status).toBe(201);
  });
});

describe("scope per user", () => {
  test("user B reusing user A's key is independent: own row, no replay, no 422", async () => {
    const k = key();
    expect((await post(linkBody(6, 7), cookieA, k)).status).toBe(201);
    const res = await post(linkBody(1, 4), cookieB, k);
    expect(res.status).toBe(201);
    const stored = db
      .query("SELECT actor_user_id FROM request_idempotency WHERE idem_key = ? ORDER BY actor_user_id")
      .all(k) as { actor_user_id: string }[];
    expect(stored.map((r) => r.actor_user_id)).toEqual([A, B]);
    // and B's replay returns B's row, never A's
    const replay = await post(linkBody(1, 4), cookieB, k);
    expect(replay.status).toBe(200);
    expect((await replay.json()).data.link.assessed_at).toBeTruthy();
  });
});

describe("authentication, CSRF, scope, role and membership run before any replay", () => {
  test("cookie POST with a mismatching CSRF header: 403 and no key row", async () => {
    const keys = keyRows();
    const rows = linkRows();
    const res = await post(linkBody(0, 3), `${cookieA}; co_newbiz_csrf=aaa`, key(), { "x-csrf-token": "bbb" });
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("csrf_token_mismatch");
    expect(keyRows()).toBe(keys);
    expect(linkRows()).toBe(rows);
  });

  test("a replay request that fails CSRF is rejected before the lookup (the stored result is not revealed)", async () => {
    const k = key();
    expect((await post(linkBody(0, 4), cookieA, k)).status).toBe(201);
    const res = await post(linkBody(0, 4), `${cookieA}; co_newbiz_csrf=aaa`, k, { "x-csrf-token": "bbb" });
    expect(res.status).toBe(403);
    expect((await res.json()).data).toBeNull();
  });

  test("anonymous: 401", async () => {
    const res = await nextRequest(path(), {
      method: "POST",
      headers: { "Idempotency-Key": key() },
      body: JSON.stringify(linkBody(0, 5)),
    });
    expect(res.status).toBe(401);
  });

  test("read-only bearer token: 403 insufficient_scope", async () => {
    const res = await nextRequest(path(), {
      method: "POST",
      headers: { authorization: `Bearer ${readBearer}`, "Idempotency-Key": key() },
      body: JSON.stringify(linkBody(0, 5)),
    });
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("insufficient_scope");
  });

  test("viewer: 403 role_required, even with a key that exists for another user", async () => {
    const res = await post(linkBody(0, 5), cookieViewer, key());
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("role_required");
  });

  test("non-member: 404 before any replay, even holding a key another member used", async () => {
    const k = key();
    expect((await post(linkBody(2, 5), cookieA, k)).status).toBe(201);
    const res = await post(linkBody(2, 5), cookieOutsider, k);
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("not_found");
  });

  test("a member who lost membership gets 404, not a replay of the earlier result", async () => {
    const k = key();
    expect((await post(linkBody(3, 5), cookieB, k)).status).toBe(201);
    db.run("UPDATE project_member SET revoked_at = ? WHERE project_id = ? AND user_id = ?", [
      new Date().toISOString(),
      projectId,
      B,
    ]);
    try {
      const res = await post(linkBody(3, 5), cookieB, k);
      expect(res.status).toBe(404);
    } finally {
      db.run("UPDATE project_member SET revoked_at = NULL WHERE project_id = ? AND user_id = ?", [projectId, B]);
    }
  });
});

describe("resource gone and expiry", () => {
  test("link removed after the first request: 409 idempotency_resource_gone, nothing written", async () => {
    const k = key();
    const first = await post(linkBody(5, 7), cookieA, k);
    expect(first.status).toBe(201);
    const id = (await first.json()).data.link.id as string;
    db.run("DELETE FROM value_chain_link WHERE id = ?", [id]); // what an industry cascade does (E9)
    const rows = linkRows();
    const res = await post(linkBody(5, 7), cookieA, k);
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("idempotency_resource_gone");
    expect(linkRows()).toBe(rows);
  });

  test("an expired key is purged and treated as a new request", async () => {
    const k = key();
    expect((await post(linkBody(1, 6), cookieA, k)).status).toBe(201);
    db.run("UPDATE request_idempotency SET expires_at = ? WHERE idem_key = ?", ["2020-01-01T00:00:00.000Z", k]);
    // The edge exists, so the fresh (post-purge) request is a duplicate edge, not a replay.
    const res = await post(linkBody(1, 6), cookieA, k);
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("duplicate_link");
    // The 409 rolled its whole transaction back (purge included); the stale row is inert and
    // goes with the next successful write, which purges before it looks anything up.
    expect((await post(linkBody(4, 7), cookieA, key())).status).toBe(201);
    expect(count("SELECT COUNT(*) c FROM request_idempotency WHERE idem_key = ?", k)).toBe(0);
  });

  test("expiry is 24 hours after the first request", async () => {
    const k = key();
    expect((await post(linkBody(1, 7), cookieA, k)).status).toBe(201);
    const row = db.query("SELECT created_at, expires_at FROM request_idempotency WHERE idem_key = ?").get(k) as {
      created_at: string;
      expires_at: string;
    };
    expect(Date.parse(row.expires_at) - Date.parse(row.created_at)).toBe(24 * 60 * 60 * 1000);
  });
});

describe("unchanged behaviour without a key", () => {
  test("validation errors keep their codes; no key row is written for a rejected request", async () => {
    const keys = keyRows();
    const noIndustries = await post({ direction: "downstream" }, cookieA, key());
    expect(noIndustries.status).toBe(400);
    expect((await noIndustries.json()).error.code).toBe("industries_required");
    const badDirection = await post({ ...linkBody(0, 1), direction: "sideways" }, cookieA, key());
    expect(badDirection.status).toBe(400);
    expect((await badDirection.json()).error.code).toBe("invalid_direction");
    const rejected = await post({ ...linkBody(0, 1), r2: 5 }, cookieA, key());
    expect(rejected.status).toBe(400);
    expect((await rejected.json()).error.code).toBe("link_rejected");
    expect(keyRows()).toBe(keys);
  });

  test("a keyless first request is 201 and stores no key row", async () => {
    const keys = keyRows();
    const res = await post(linkBody(1, 3), cookieA);
    expect(res.status).toBe(201);
    expect(keyRows()).toBe(keys);
  });
});
