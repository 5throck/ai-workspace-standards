// @version 1.0.0
/**
 * GET /api/projects/:id/value-chain/topology — real route handler + scratch
 * SQLite file (worker temporary directory, never the dev DB). Covers Kahn layering
 * edge cases (single link, chain, diamond, cycles incl. cycle fed by an
 * acyclic predecessor) and project isolation.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";

const TEST_DB_PATH = testDataPath("test-value-chain-topology-route.sqlite");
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
const U = "vct-analyst";
let cookie = "";

function makeProject(label: string): string {
  const opp = ulid();
  db.run("INSERT INTO opportunity (id, name, market_scope, status, created_by, created_at) VALUES (?,?,?,?,?,?)", [
    opp,
    `vct ${label}`,
    "테스트 산업",
    "selected",
    U,
    NOW,
  ]);
  db.run(
    "INSERT INTO route_decision (id, opportunity_id, track, rationale, decided_by, decided_at, is_current) VALUES (?,?,?,?,?,?,1)",
    [ulid(), opp, "greenfield", "test", U, NOW],
  );
  db.run(
    `INSERT INTO greenfield_assessment (id, opportunity_id, entry_strategy, alternatives_considered, rationale, created_by, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?)`,
    [ulid(), opp, "직접 진출", "M&A 대안 검토", "test", U, NOW, NOW],
  );
  db.run("UPDATE opportunity SET capability_gap_json = ? WHERE id = ?", [
    JSON.stringify({ rows: [{ id: "gap-1", capability: "g1", resolution: "hire" }], updatedAt: NOW }),
    opp,
  ]);
  for (const gate of ["screening", "pre_fs"]) {
    db.run(
      "INSERT INTO gate_decision (id, entity_type, entity_id, gate, decision, rationale, decided_by, decided_at) VALUES (?,?,?,?,?,?,?,?)",
      [ulid(), "opportunity", opp, gate, "go", "test", U, NOW],
    );
  }
  return promoteOpportunity(opp, { promotedBy: U, needToKnowBasis: "topology route test" }).project.id;
}

const IND: Record<string, string> = {};
function industry(name: string): string {
  if (!IND[name]) {
    IND[name] = `ind-${name}`;
    db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?)", [
      IND[name],
      `vct-${name}`,
      name,
      name,
      NOW,
    ]);
  }
  return IND[name];
}

function link(projectId: string, from: string, to: string) {
  db.run(
    "INSERT INTO value_chain_link (id, project_id, from_industry_id, to_industry_id, direction, assessed_at) VALUES (?,?,?,?,?,?)",
    [ulid(), projectId, industry(from), industry(to), "downstream", NOW],
  );
}

const get = (projectId: string) =>
  nextRequest(`/api/projects/${projectId}/value-chain/topology`, { method: "GET", headers: { cookie } });
const layersOf = (data: { layers: Array<{ industryIds: string[] }> }) => data.layers.map((l) => l.industryIds);
const ids = (...names: string[]) => names.map((n) => IND[n]).sort();

beforeAll(async () => {
  await createUser(db, {
    userId: U,
    role: "analyst",
    password: testPassword("vct-a-12345678"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: U, approvedBy: "test", now: NOW });
  db.run("UPDATE app_user SET must_change_password = 0");
  const res = await nextRequest("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ userId: U, password: testPassword("vct-a-12345678") }),
  });
  cookie = (res.headers.getSetCookie()[0] ?? "").split(";")[0];
});

afterAll(() => {
  resetDb();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
});

describe("GET value-chain/topology", () => {
  test("no links -> 200 with empty layers and the unchanged envelope", async () => {
    const p = makeProject("empty");
    const res = await get(p);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual(["data", "error", "meta"]);
    expect(body.error).toBeNull();
    expect(body.data).toEqual({ layers: [], links: [], nodeCount: 0 });
    expect(body.meta.layer_count).toBe(0);
    expect(typeof body.meta.as_of).toBe("string");
  });

  test("one link A->B -> 200, layers [[A],[B]], link field names preserved", async () => {
    const p = makeProject("single");
    link(p, "s-A", "s-B");
    const res = await get(p);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(layersOf(body.data)).toEqual([ids("s-A"), ids("s-B")]);
    expect(body.data.layers.map((l: { layer: number }) => l.layer)).toEqual([0, 1]);
    expect(body.data.nodeCount).toBe(2);
    expect(body.meta.layer_count).toBe(2);
    expect(Object.keys(body.data).sort()).toEqual(["layers", "links", "nodeCount"]);
    expect(Object.keys(body.data.links[0]).sort()).toEqual([
      "direction",
      "elasticity",
      "from_industry_id",
      "id",
      "pass_through_rate",
      "to_industry_id",
    ]);
    expect(body.data.links[0]).toMatchObject({
      from_industry_id: IND["s-A"],
      to_industry_id: IND["s-B"],
      direction: "downstream",
      elasticity: null,
      pass_through_rate: null,
    });
  });

  test("chain A->B->C -> three layers", async () => {
    const p = makeProject("chain");
    link(p, "c-A", "c-B");
    link(p, "c-B", "c-C");
    const body = await (await get(p)).json();
    expect(layersOf(body.data)).toEqual([ids("c-A"), ids("c-B"), ids("c-C")]);
  });

  test("diamond A->B, A->C, B->D, C->D -> [[A],[B,C],[D]]", async () => {
    const p = makeProject("diamond");
    link(p, "d-A", "d-B");
    link(p, "d-A", "d-C");
    link(p, "d-B", "d-D");
    link(p, "d-C", "d-D");
    const res = await get(p);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(layersOf(body.data)).toEqual([ids("d-A"), ids("d-B", "d-C"), ids("d-D")]);
    expect(body.data.nodeCount).toBe(4);
    expect(body.data.links).toHaveLength(4);
  });

  test("true cycle A->B->A -> 400 topology_failed", async () => {
    const p = makeProject("cycle");
    link(p, "y-A", "y-B");
    link(p, "y-B", "y-A");
    const res = await get(p);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.data).toBeNull();
    expect(body.error.code).toBe("topology_failed");
    expect(body.error.message).toContain("cycle");
  });

  test("cycle fed by an acyclic predecessor (A->B, B->C, C->B) -> 400 topology_failed", async () => {
    const p = makeProject("fedcycle");
    link(p, "f-A", "f-B");
    link(p, "f-B", "f-C");
    link(p, "f-C", "f-B");
    const res = await get(p);
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("topology_failed");
  });

  test("another project's links are not mixed in", async () => {
    const p1 = makeProject("iso1");
    const p2 = makeProject("iso2");
    link(p1, "i-A", "i-B");
    link(p2, "i-X", "i-Y");
    link(p2, "i-Y", "i-Z");
    const b1 = await (await get(p1)).json();
    expect(layersOf(b1.data)).toEqual([ids("i-A"), ids("i-B")]);
    expect(b1.data.links).toHaveLength(1);
    const b2 = await (await get(p2)).json();
    expect(layersOf(b2.data)).toEqual([ids("i-X"), ids("i-Y"), ids("i-Z")]);
    // A cycle in one project does not poison another.
    link(p1, "i-B", "i-A");
    expect((await get(p1)).status).toBe(400);
    expect((await get(p2)).status).toBe(200);
  });

  test("unauthenticated -> 401; unknown project -> 404", async () => {
    const p = makeProject("authz");
    const anon = await nextRequest(`/api/projects/${p}/value-chain/topology`, { method: "GET" });
    expect(anon.status).toBe(401);
    expect((await get("does-not-exist")).status).toBe(404);
  });
});
