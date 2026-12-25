// @version 1.0.0
/**
 * revise / retire routes for value-chain links (ADR-0210, design 2026-12-09-value-chain-link-supersede-design 4)
 * against the REAL route handler and a scratch SQLite file (worker temporary directory,
 * never the dev database).
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";

const TEST_DB_PATH = testDataPath("test-value-chain-links-supersede-route.sqlite");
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
const A = "sup-analyst-a";
const B = "sup-analyst-b";
const VIEWER = "sup-viewer";
const OUTSIDER = "sup-outsider";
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
    [A, "analyst", testPassword("sup-a-123456")],
    [B, "analyst", testPassword("sup-b-123456")],
    [VIEWER, "viewer", testPassword("sup-v-123456")],
    [OUTSIDER, "analyst", testPassword("sup-o-123456")],
  ] as const) {
    await createUser(db, { userId: id, role, password: pw, createdBy: "test", now: NOW });
    approveUser(db, { userId: id, approvedBy: "test", now: NOW });
  }
  db.run("UPDATE app_user SET must_change_password = 0");
  cookieA = await loginCookie(A, testPassword("sup-a-123456"));
  cookieB = await loginCookie(B, testPassword("sup-b-123456"));
  cookieViewer = await loginCookie(VIEWER, testPassword("sup-v-123456"));
  cookieOutsider = await loginCookie(OUTSIDER, testPassword("sup-o-123456"));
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

const base = () => `/api/projects/${projectId}/value-chain-links`;
async function create(from: number, to: number): Promise<string> {
  const res = await nextRequest(base(), {
    method: "POST",
    headers: { cookie: cookieA },
    body: JSON.stringify(linkBody(from, to)),
  });
  expect(res.status).toBe(201);
  return (await res.json()).data.link.id;
}
const revise = (
  linkId: string,
  body: unknown,
  cookie = cookieA,
  idemKey?: string,
  pid = projectId,
  extra: Record<string, string> = {},
) =>
  nextRequest(`/api/projects/${pid}/value-chain-links/${linkId}/revisions`, {
    method: "POST",
    headers: { cookie, ...extra, ...(idemKey ? { "Idempotency-Key": idemKey } : {}) },
    body: JSON.stringify(body),
  });
const retire = (linkId: string, body: unknown, cookie = cookieA, idemKey?: string, pid = projectId) =>
  nextRequest(`/api/projects/${pid}/value-chain-links/${linkId}/retire`, {
    method: "POST",
    headers: { cookie, ...(idemKey ? { "Idempotency-Key": idemKey } : {}) },
    body: JSON.stringify(body),
  });
const rev = (extra: Record<string, unknown> = {}) => ({
  direction: "downstream",
  elasticity: 0.9,
  reason: "new regression",
  ...extra,
});
const audits = (action: string) => count("SELECT COUNT(*) c FROM audit_log WHERE action = ?", action);

describe("revise", () => {
  test("201 successor, predecessor superseded, one audit row, live list shows only the successor", async () => {
    const old = await create(0, 1);
    const before = audits("value_chain_link_revise");
    const res = await revise(old, rev());
    expect(res.status).toBe(201);
    const j = await res.json();
    expect(j.data.link.elasticity).toBe(0.9);
    expect(j.meta.superseded_link_id).toBe(old);
    expect(audits("value_chain_link_revise")).toBe(before + 1);
    const live = (await (await nextRequest(base(), { headers: { cookie: cookieA } })).json()).data.links;
    expect(
      live
        .filter(
          (l: { from_industry_id: string; to_industry_id: string }) =>
            l.from_industry_id === IND[0] && l.to_industry_id === IND[1],
        )
        .map((l: { id: string }) => l.id),
    ).toEqual([j.data.link.id]);
    const hist = (await (await nextRequest(`${base()}?history=1`, { headers: { cookie: cookieA } })).json()).data.links;
    expect(hist.map((l: { id: string }) => l.id)).toContain(old);
  });
  test("reason missing: 400 supersede_reason_required", async () => {
    const old = await create(1, 2);
    const res = await revise(old, rev({ reason: "  " }));
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("supersede_reason_required");
  });
  test("endpoint change: 400 edge_immutable", async () => {
    const old = await create(2, 3);
    const res = await revise(old, rev({ from_industry_id: IND[5], to_industry_id: IND[3] }));
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("edge_immutable");
  });
  test("no value changed: 422 revision_unchanged", async () => {
    const old = await create(3, 4);
    const res = await revise(old, { direction: "downstream", elasticity: 0.5, reason: "same" });
    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe("revision_unchanged");
  });
  test("invalid direction: 400", async () => {
    const old = await create(4, 5);
    expect((await revise(old, rev({ direction: "sideways" }))).status).toBe(400);
  });
  test("already revised: 409 link_superseded with current_link_id", async () => {
    const old = await create(5, 6);
    const first = await (await revise(old, rev())).json();
    const res = await revise(old, rev({ elasticity: 1.1 }));
    expect(res.status).toBe(409);
    const j = await res.json();
    expect(j.error.code).toBe("link_superseded");
    expect(j.error.details.current_link_id).toBe(first.data.link.id);
  });
  test("unknown link id and another project's id: 404 link_not_found", async () => {
    expect((await revise("nope", rev())).status).toBe(404);
    const old = await create(6, 7);
    const other = await revise(old, rev(), cookieA, undefined, "other-project");
    expect(other.status).toBe(404);
  });
  test("idempotent replay 200, reused key 422, invalid key 400, single audit row", async () => {
    const old = await create(0, 7);
    const k = key();
    const before = audits("value_chain_link_revise");
    const first = await revise(old, rev(), cookieA, k);
    expect(first.status).toBe(201);
    const id = (await first.json()).data.link.id;
    const again = await revise(old, rev(), cookieA, k);
    expect(again.status).toBe(200);
    const aj = await again.json();
    expect(aj.data.link.id).toBe(id);
    expect(aj.meta.idempotent_replay).toBe(true);
    expect(audits("value_chain_link_revise")).toBe(before + 1);
    expect((await revise(old, rev({ elasticity: 7 }), cookieA, k)).status).toBe(422);
    expect((await revise(old, rev(), cookieA, "short")).status).toBe(400);
  });
  test("permission: viewer 403, outsider 404, read-only bearer 403, CSRF mismatch 403", async () => {
    const old = await create(0, 2);
    expect((await revise(old, rev(), cookieViewer)).status).toBe(403);
    expect((await revise(old, rev(), cookieOutsider)).status).toBe(404);
    const bearer = await nextRequest(`${base()}/${old}/revisions`, {
      method: "POST",
      headers: { authorization: `Bearer ${readBearer}` },
      body: JSON.stringify(rev()),
    });
    expect(bearer.status).toBe(403);
    const csrf = await revise(old, rev(), `${cookieA}; co_newbiz_csrf=aaa`, undefined, projectId, {
      "x-csrf-token": "bbb",
    });
    expect(csrf.status).toBe(403);
    expect((await csrf.json()).error.code).toBe("csrf_token_mismatch");
  });
});

describe("retire", () => {
  test("200 retired row, audit row, drops out of live list, shows in history", async () => {
    const id = await create(1, 3);
    const before = audits("value_chain_link_retire");
    const res = await retire(id, { reason: "wrong edge" });
    expect(res.status).toBe(200);
    const j = await res.json();
    expect(j.data.link.id).toBe(id);
    expect(j.data.link.supersede_reason).toBe("wrong edge");
    expect(audits("value_chain_link_retire")).toBe(before + 1);
    const live = (await (await nextRequest(base(), { headers: { cookie: cookieA } })).json()).data.links;
    expect(live.map((l: { id: string }) => l.id)).not.toContain(id);
    const hist = (await (await nextRequest(`${base()}?history=1`, { headers: { cookie: cookieA } })).json()).data.links;
    expect(hist.map((l: { id: string }) => l.id)).toContain(id);
  });
  test("reason missing 400; second retire 409 link_superseded with null current; unknown 404", async () => {
    const id = await create(2, 4);
    expect((await retire(id, {})).status).toBe(400);
    expect((await retire(id, { reason: "x" })).status).toBe(200);
    const again = await retire(id, { reason: "x" });
    expect(again.status).toBe(409);
    const j = await again.json();
    expect(j.error.code).toBe("link_superseded");
    expect(j.error.details.current_link_id).toBeNull();
    expect((await retire("nope", { reason: "x" })).status).toBe(404);
    expect((await revise(id, rev())).status).toBe(409);
  });
  test("idempotent replay 200 and reused key 422", async () => {
    const id = await create(3, 5);
    const k = key();
    expect((await retire(id, { reason: "gone" }, cookieA, k)).status).toBe(200);
    const again = await retire(id, { reason: "gone" }, cookieA, k);
    expect(again.status).toBe(200);
    expect((await again.json()).meta.idempotent_replay).toBe(true);
    expect((await retire(id, { reason: "different" }, cookieA, k)).status).toBe(422);
  });
  test("permission: viewer 403, outsider 404, cross-project id 404", async () => {
    const id = await create(4, 6);
    expect((await retire(id, { reason: "x" }, cookieViewer)).status).toBe(403);
    expect((await retire(id, { reason: "x" }, cookieOutsider)).status).toBe(404);
    expect((await retire(id, { reason: "x" }, cookieA, undefined, "other-project")).status).toBe(404);
  });
});
