// @version 1.0.0
/**
 * POST /api/projects/:id/target-costing with the optional Idempotency-Key
 * header (ADR-0209, design 2026-12-09-server-side-idempotency-design D2/D4/D8)
 * against the REAL route handler and a scratch SQLite file (worker temporary directory,
 * never the dev database). target_costing_analysis stays an append-only history:
 * no key, no dedupe.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";

const TEST_DB_PATH = testDataPath("test-target-costing-idempotency-route.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);

const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
const { promoteOpportunity } = await import("../../db/repositories/project.repository.ts");
const { ulid } = await import("../../db/lib/ulid.ts");

const NOW = new Date().toISOString();
const A = "tc-analyst-a";
const B = "tc-analyst-b";
const VIEWER = "tc-viewer";
const OUTSIDER = "tc-outsider";
let cookieA = "";
let cookieB = "";
let cookieViewer = "";
let cookieOutsider = "";
let projectId = "";

const key = () => `k-${ulid()}`;
async function loginCookie(userId: string, password: string): Promise<string> {
  const res = await nextRequest("/api/auth/login", { method: "POST", body: JSON.stringify({ userId, password }) });
  return (res.headers.getSetCookie()[0] ?? "").split(";")[0];
}
const path = () => `/api/projects/${projectId}/target-costing`;
const body = (over: Record<string, unknown> = {}) => ({
  market_price: 1000,
  target_margin: 0.2,
  estimated_unit_cost: 900,
  ...over,
});
function post(payload: unknown, cookie: string, idemKey?: string, extra: Record<string, string> = {}) {
  return nextRequest(path(), {
    method: "POST",
    headers: { cookie, ...(idemKey ? { "Idempotency-Key": idemKey } : {}), ...extra },
    body: JSON.stringify(payload),
  });
}
const count = (sql: string, ...args: string[]) => (db.query(sql).get(...args) as { c: number }).c;
const rows = () => count("SELECT COUNT(*) c FROM target_costing_analysis WHERE project_id = ?", projectId);
const keyRows = () => count("SELECT COUNT(*) c FROM request_idempotency");

beforeAll(async () => {
  for (const [id, role, pw] of [
    [A, "analyst", testPassword("tc-a-12345678")],
    [B, "analyst", testPassword("tc-b-12345678")],
    [VIEWER, "viewer", testPassword("tc-v-12345678")],
    [OUTSIDER, "analyst", testPassword("tc-o-12345678")],
  ] as const) {
    await createUser(db, { userId: id, role, password: pw, createdBy: "test", now: NOW });
    approveUser(db, { userId: id, approvedBy: "test", now: NOW });
  }
  db.run("UPDATE app_user SET must_change_password = 0");
  cookieA = await loginCookie(A, testPassword("tc-a-12345678"));
  cookieB = await loginCookie(B, testPassword("tc-b-12345678"));
  cookieViewer = await loginCookie(VIEWER, testPassword("tc-v-12345678"));
  cookieOutsider = await loginCookie(OUTSIDER, testPassword("tc-o-12345678"));

  const opp = ulid();
  db.run("INSERT INTO opportunity (id, name, market_scope, status, created_by, created_at) VALUES (?,?,?,?,?,?)", [
    opp,
    "tc 기회",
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
  test("same key and inputs twice: 201 then 200 replay, one row, same analysis id", async () => {
    const k = key();
    const before = rows();
    const first = await post(body(), cookieA, k);
    expect(first.status).toBe(201);
    const firstJson = await first.json();
    const second = await post(body(), cookieA, k);
    expect(second.status).toBe(200);
    const secondJson = await second.json();
    expect(secondJson.meta.idempotent_replay).toBe(true);
    expect(firstJson.meta.idempotent_replay).toBeUndefined();
    expect(secondJson.data.analysis.id).toBe(firstJson.data.analysis.id);
    expect(secondJson.data.analysis.gap).toBe(firstJson.data.analysis.gap);
    expect(secondJson.data.threshold).toBe(firstJson.data.threshold);
    expect(rows()).toBe(before + 1);
  });

  test("replay returns the ORIGINAL analysis even after a newer one exists", async () => {
    const k = key();
    const first = await (await post(body({ estimated_unit_cost: 700 }), cookieA, k)).json();
    expect((await post(body({ estimated_unit_cost: 1500 }), cookieA)).status).toBe(201); // newer analysis, no key
    const before = rows();
    const replay = await post(body({ estimated_unit_cost: 700 }), cookieA, k);
    expect(replay.status).toBe(200);
    const json = await replay.json();
    expect(json.data.analysis.id).toBe(first.data.analysis.id);
    expect(json.data.analysis.estimatedUnitCost).toBe(700);
    expect(rows()).toBe(before);
  });

  test("numeric strings normalize before hashing: '1000' and 1000 are the same input", async () => {
    const k = key();
    expect((await post(body({ market_price: "1000" }), cookieA, k)).status).toBe(201);
    expect((await post(body({ market_price: 1000 }), cookieA, k)).status).toBe(200);
  });
});

describe("key misuse and malformed keys", () => {
  test("same key, different inputs: 422 idempotency_key_reused, nothing written", async () => {
    const k = key();
    expect((await post(body(), cookieA, k)).status).toBe(201);
    const before = rows();
    const res = await post(body({ estimated_unit_cost: 901 }), cookieA, k);
    expect(res.status).toBe(422);
    const json = await res.json();
    expect(json.error.code).toBe("idempotency_key_reused");
    expect(json.error.details.operation).toBe("target_costing.record");
    expect(rows()).toBe(before);
  });

  test("the key is per operation: the same text is a different key for links (no clash)", async () => {
    const k = key();
    db.run(
      "INSERT INTO request_idempotency (actor_user_id, operation, idem_key, project_id, request_hash, resource_id, created_at, expires_at) VALUES (?,?,?,?,?,?,?,?)",
      [A, "value_chain_link.create", k, projectId, "x", "y", NOW, "2999-01-01T00:00:00.000Z"],
    );
    expect((await post(body(), cookieA, k)).status).toBe(201);
  });

  test("malformed key: 400 invalid_idempotency_key, nothing written", async () => {
    const before = rows();
    const res = await post(body(), cookieA, "short");
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("invalid_idempotency_key");
    expect(rows()).toBe(before);
  });

  test("a validation failure with a key writes no row and no key row", async () => {
    const before = rows();
    const keys = keyRows();
    const res = await post(body({ target_margin: 1.5 }), cookieA, key());
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("invalid_request");
    expect(rows()).toBe(before);
    expect(keyRows()).toBe(keys);
  });
});

describe("history semantics without a key", () => {
  test("no key: two identical requests are two rows (append-only history kept)", async () => {
    const before = rows();
    const keys = keyRows();
    expect((await post(body(), cookieA)).status).toBe(201);
    expect((await post(body(), cookieA)).status).toBe(201);
    expect(rows()).toBe(before + 2);
    expect(keyRows()).toBe(keys);
  });

  test("two different keys with the same inputs are two rows (two tabs, accepted by design)", async () => {
    const before = rows();
    expect((await post(body(), cookieA, key())).status).toBe(201);
    expect((await post(body(), cookieA, key())).status).toBe(201);
    expect(rows()).toBe(before + 2);
  });
});

describe("scope per user", () => {
  test("user B reusing user A's key is independent", async () => {
    const k = key();
    const a = await (await post(body(), cookieA, k)).json();
    const bRes = await post(body(), cookieB, k);
    expect(bRes.status).toBe(201);
    expect((await bRes.json()).data.analysis.id).not.toBe(a.data.analysis.id);
    expect(count("SELECT COUNT(*) c FROM request_idempotency WHERE idem_key = ?", k)).toBe(2);
  });
});

describe("authentication, CSRF, role and membership run before any replay", () => {
  test("cookie POST with a mismatching CSRF header: 403 and no key row", async () => {
    const keys = keyRows();
    const before = rows();
    const res = await post(body(), `${cookieA}; co_newbiz_csrf=aaa`, key(), { "x-csrf-token": "bbb" });
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("csrf_token_mismatch");
    expect(keyRows()).toBe(keys);
    expect(rows()).toBe(before);
  });

  test("viewer: 403 role_required", async () => {
    const res = await post(body(), cookieViewer, key());
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("role_required");
  });

  test("non-member holding a key a member used: 404, never a replay", async () => {
    const k = key();
    expect((await post(body(), cookieA, k)).status).toBe(201);
    const res = await post(body(), cookieOutsider, k);
    expect(res.status).toBe(404);
  });
});

describe("expiry", () => {
  test("an expired key is purged and the request is recorded as new", async () => {
    const k = key();
    const first = await (await post(body(), cookieA, k)).json();
    db.run("UPDATE request_idempotency SET expires_at = ? WHERE idem_key = ?", ["2020-01-01T00:00:00.000Z", k]);
    const before = rows();
    const res = await post(body(), cookieA, k);
    expect(res.status).toBe(201);
    expect(rows()).toBe(before + 1);
    expect((await res.json()).data.analysis.id).not.toBe(first.data.analysis.id);
    const stored = db.query("SELECT resource_id FROM request_idempotency WHERE idem_key = ?").all(k) as {
      resource_id: string;
    }[];
    expect(stored).toHaveLength(1); // old row purged, new one stored: no primary-key clash
  });

  test("the purge also removes other users' expired rows inside the same write", async () => {
    const stale = key();
    db.run(
      "INSERT INTO request_idempotency (actor_user_id, operation, idem_key, project_id, request_hash, resource_id, created_at, expires_at) VALUES (?,?,?,?,?,?,?,?)",
      [B, "target_costing.record", stale, projectId, "h", "r", "2020-01-01T00:00:00.000Z", "2020-01-02T00:00:00.000Z"],
    );
    expect((await post(body(), cookieA, key())).status).toBe(201);
    expect(count("SELECT COUNT(*) c FROM request_idempotency WHERE idem_key = ?", stale)).toBe(0);
  });
});
