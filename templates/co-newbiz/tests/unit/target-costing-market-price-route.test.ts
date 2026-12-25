// @version 1.0.0
/**
 * POST /api/projects/:id/target-costing market_price validation: gap_ratio is
 * NOT NULL (migration 0115), so a zero price must be a 400, never a 500.
 * Real route handler + scratch SQLite file (worker temporary directory, never the dev DB).
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";

const TEST_DB_PATH = testDataPath("test-target-costing-market-price-route.sqlite");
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
const A = "tcp-analyst";
let cookie = "";
let projectId = "";

const path = () => `/api/projects/${projectId}/target-costing`;
const body = (over: Record<string, unknown> = {}) => ({
  market_price: 1000,
  target_margin: 0.2,
  estimated_unit_cost: 900,
  ...over,
});
const post = (payload: unknown, idemKey?: string) =>
  nextRequest(path(), {
    method: "POST",
    headers: { cookie, ...(idemKey ? { "Idempotency-Key": idemKey } : {}) },
    body: JSON.stringify(payload),
  });
const count = (sql: string, ...args: string[]) => (db.query(sql).get(...args) as { c: number }).c;
const rows = () => count("SELECT COUNT(*) c FROM target_costing_analysis WHERE project_id = ?", projectId);
const keyRows = () => count("SELECT COUNT(*) c FROM request_idempotency");

beforeAll(async () => {
  await createUser(db, {
    userId: A,
    role: "analyst",
    password: testPassword("tcp-a-12345678"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: A, approvedBy: "test", now: NOW });
  db.run("UPDATE app_user SET must_change_password = 0");
  const res = await nextRequest("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ userId: A, password: testPassword("tcp-a-12345678") }),
  });
  cookie = (res.headers.getSetCookie()[0] ?? "").split(";")[0];

  const opp = ulid();
  db.run("INSERT INTO opportunity (id, name, market_scope, status, created_by, created_at) VALUES (?,?,?,?,?,?)", [
    opp,
    "tcp 기회",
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
  projectId = promoteOpportunity(opp, { promotedBy: A, needToKnowBasis: "market price route test" }).project.id;
});

afterAll(() => {
  resetDb();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

describe("market_price validation", () => {
  for (const [label, value] of [
    ["zero", 0],
    ["zero string", "0"],
    ["negative", -5],
    ["NaN string", "NaN"],
    ["Infinity string", "Infinity"],
    ["non-numeric string", "abc"],
    ["null", null],
  ] as const) {
    test(`${label} is a 400 invalid_request and writes nothing`, async () => {
      const before = rows();
      const keys = keyRows();
      const res = await post(body({ market_price: value }), `k-${ulid()}`);
      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe("invalid_request");
      expect(rows()).toBe(before);
      expect(keyRows()).toBe(keys);
    });
  }

  test("missing market_price is a 400", async () => {
    const { market_price: _omit, ...rest } = body();
    const res = await post(rest);
    expect(res.status).toBe(400);
  });

  test("zero price without a key is also a 400, not a 500", async () => {
    expect((await post(body({ market_price: 0 }))).status).toBe(400);
  });

  test("a small positive price is accepted", async () => {
    const before = rows();
    const res = await post(body({ market_price: 0.01 }));
    expect(res.status).toBe(201);
    expect(rows()).toBe(before + 1);
  });

  test("valid price and numeric-string price are accepted", async () => {
    expect((await post(body())).status).toBe(201);
    expect((await post(body({ market_price: "1000" }))).status).toBe(201);
  });
});
