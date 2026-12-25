// @version 1.0.0
/**
 * POST /api/projects/:id/value-chain-links link_cycle and the richer duplicate_link
 * details (design 2026-12-09-link-write-path-protection D1/D3/D4) against the REAL
 * route handler and a temp-dir SQLite file (never the dev database).
 */
import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const TMP_DIR = mkdtempSync(join(tmpdir(), "co-newbiz-cycle-route-"));
const TEST_DB_PATH = join(TMP_DIR, "route.sqlite");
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
  rmSync(TMP_DIR, { recursive: true, force: true });
});

describe("link_cycle over HTTP", () => {
  test("reverse pair: 409 link_cycle with the closed path; no row, audit entry or key row", async () => {
    const ab = await post(linkBody(0, 1), cookieA, key());
    expect(ab.status).toBe(201);
    const abId = (await ab.json()).data.link.id;
    const rows = linkRows(),
      audits = auditRows(),
      keys = keyRows();
    const k = key();
    const res = await post(linkBody(1, 0), cookieA, k);
    expect(res.status).toBe(409);
    const err = (await res.json()).error;
    expect(err.code).toBe("link_cycle");
    expect(err.details).toEqual({ cycle_industry_ids: [IND[1], IND[0], IND[1]], cycle_link_ids: [abId] });
    expect([linkRows(), auditRows(), keyRows()]).toEqual([rows, audits, keys]);
    const again = await post(linkBody(1, 0), cookieA, k);
    expect(again.status).toBe(409);
    expect(keyRows()).toBe(keys);
  });

  test("three-cycle is refused", async () => {
    expect((await post(linkBody(2, 3), cookieA)).status).toBe(201);
    expect((await post(linkBody(3, 4), cookieA)).status).toBe(201);
    const res = await post(linkBody(4, 2), cookieA);
    expect(res.status).toBe(409);
    expect((await res.json()).error.details.cycle_industry_ids).toEqual([IND[4], IND[2], IND[3], IND[4]]);
  });

  test("same-pair duplicate stays duplicate_link and carries direction and assessed_at", async () => {
    const res = await post(linkBody(0, 1), cookieA);
    expect(res.status).toBe(409);
    const err = (await res.json()).error;
    expect(err.code).toBe("duplicate_link");
    expect(err.details.existing_direction).toBe("downstream");
    expect(typeof err.details.existing_assessed_at).toBe("string");
    expect(typeof err.details.existing_link_id).toBe("string");
  });

  test("a replay of an earlier success returns 200 before any cycle check", async () => {
    const k = key();
    expect((await post(linkBody(5, 6), cookieA, k)).status).toBe(201);
    expect((await post(linkBody(6, 7), cookieA, key())).status).toBe(201);
    const replay = await post(linkBody(5, 6), cookieA, k);
    expect(replay.status).toBe(200);
    expect((await replay.json()).meta.idempotent_replay).toBe(true);
  });

  test("a non-member gets 404, not a cycle answer", async () => {
    const res = await post(linkBody(7, 5), cookieOutsider);
    expect(res.status).toBe(404);
  });
});
