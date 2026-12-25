// @version 1.0.0
/**
 * resolveChainTopology regression tests (design 2026-12-09-value-chain-topology-edge-direction).
 * In-memory SQLite only; no migrations, no file DB. The fixture table is created
 * WITHOUT the unique index on (project_id, from_industry_id, to_industry_id) that
 * migration 0204 adds, on purpose: the resolver must stay robust for legacy
 * duplicate rows, so the duplicate-edge case needs to be insertable here.
 */
import { test, expect, describe } from "bun:test";
import { Database } from "bun:sqlite";
import { resolveChainTopology } from "../../db/lib/value-chain-topology.ts";

function makeDb(): Database {
  const db = new Database(":memory:");
  db.run(`CREATE TABLE value_chain_link (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    from_industry_id TEXT NOT NULL,
    to_industry_id TEXT NOT NULL,
    direction TEXT NOT NULL CHECK (direction IN ('upstream','downstream')),
    elasticity REAL,
    pass_through_rate REAL,
    superseded_by TEXT
  )`);
  return db;
}

type Edge = [from: string, to: string, opts?: { id?: string; direction?: "upstream" | "downstream"; project?: string; supersededBy?: string }];

function seed(db: Database, edges: Edge[]): void {
  edges.forEach(([from, to, opts], i) => {
    db.run(
      "INSERT INTO value_chain_link (id, project_id, from_industry_id, to_industry_id, direction, superseded_by) VALUES (?,?,?,?,?,?)",
      [opts?.id ?? `L${i + 1}`, opts?.project ?? "P1", from, to, opts?.direction ?? "downstream", opts?.supersededBy ?? null],
    );
  });
}

function layersOf(edges: Edge[], project = "P1") {
  const db = makeDb();
  seed(db, edges);
  return resolveChainTopology(db, project);
}

const ids = (t: ReturnType<typeof resolveChainTopology>) => t.layers.map((l) => l.industryIds);

describe("resolveChainTopology: acyclic", () => {
  test("empty project", () => {
    const t = layersOf([]);
    expect(t.layers).toEqual([]);
    expect(t.links).toEqual([]);
    expect(t.nodeCount).toBe(0);
  });

  test("single edge", () => {
    const t = layersOf([["A", "B"]]);
    expect(t.layers).toEqual([
      { layer: 0, industryIds: ["A"] },
      { layer: 1, industryIds: ["B"] },
    ]);
    expect(t.links.length).toBe(1);
    expect(t.nodeCount).toBe(2);
  });

  test("direction is ignored for layering and kept as stored", () => {
    const t = layersOf([["A", "B", { direction: "upstream" }]]);
    expect(ids(t)).toEqual([["A"], ["B"]]);
    expect(t.links[0].direction).toBe("upstream");
  });

  test("chain", () => {
    expect(ids(layersOf([["A", "B"], ["B", "C"]]))).toEqual([["A"], ["B"], ["C"]]);
  });

  test("diamond", () => {
    const t = layersOf([["A", "B"], ["A", "C"], ["B", "D"], ["C", "D"]]);
    expect(ids(t)).toEqual([["A"], ["B", "C"], ["D"]]);
    expect(t.nodeCount).toBe(4);
  });

  test("longest path wins", () => {
    const t = layersOf([["A", "B"], ["B", "C"], ["A", "C"]]);
    expect(t.layers.find((l) => l.industryIds.includes("C"))?.layer).toBe(2);
    expect(ids(t)).toEqual([["A"], ["B"], ["C"]]);
  });

  test("duplicate edge is tolerated and both rows are returned", () => {
    const t = layersOf([["A", "B", { id: "L1" }], ["A", "B", { id: "L2" }]]);
    expect(ids(t)).toEqual([["A"], ["B"]]);
    expect(t.links.length).toBe(2);
    expect(t.nodeCount).toBe(2);
  });

  test("project isolation: another project's reverse edge is not a cycle", () => {
    const db = makeDb();
    seed(db, [["A", "B", { project: "P1" }], ["B", "A", { project: "P2" }]]);
    expect(ids(resolveChainTopology(db, "P1"))).toEqual([["A"], ["B"]]);
    expect(ids(resolveChainTopology(db, "P2"))).toEqual([["B"], ["A"]]);
  });

  test("links are ordered by id regardless of insert order", () => {
    const t = layersOf([["A", "B", { id: "L3" }], ["B", "C", { id: "L1" }], ["A", "C", { id: "L2" }]]);
    expect(t.links.map((l) => l.id)).toEqual(["L1", "L2", "L3"]);
  });
});

describe("resolveChainTopology: cycles", () => {
  const CYCLE = (n: number) => new RegExp(`cycle detected among industries \\(${n} unresolved nodes\\)`);

  test("true 2-cycle", () => {
    expect(() => layersOf([["A", "B"], ["B", "A"]])).toThrow(CYCLE(2));
  });

  test("true 3-cycle", () => {
    expect(() => layersOf([["A", "B"], ["B", "C"], ["C", "A"]])).toThrow(CYCLE(3));
  });

  test("fed cycle (every member has an acyclic predecessor) is rejected", () => {
    expect(() => layersOf([["A", "B"], ["A", "C"], ["B", "C"], ["C", "B"]])).toThrow(CYCLE(2));
  });

  test("cycle hanging off a separate chain counts only unresolved nodes", () => {
    expect(() => layersOf([["X", "Y"], ["A", "B"], ["B", "C"], ["C", "B"]])).toThrow(CYCLE(2));
  });

  test("error text is unchanged", () => {
    expect(() => layersOf([["A", "B"], ["B", "A"]])).toThrow(
      "value-chain topology: cycle detected among industries (2 unresolved nodes) — fix value_chain_link rows.",
    );
  });
});

describe("resolveChainTopology: live rows only (ADR-0210)", () => {
  test("a superseded and a live row on the same edge are layered once; only the live row is returned", () => {
    const t = layersOf([["A", "B", { id: "L1", supersededBy: "L2" }], ["A", "B", { id: "L2" }], ["B", "C", { id: "L3" }]]);
    expect(ids(t)).toEqual([["A"], ["B"], ["C"]]);
    expect(t.links.map((l) => l.id)).toEqual(["L2", "L3"]);
  });

  test("a retired reverse edge is not a cycle", () => {
    const t = layersOf([["A", "B", { id: "L1" }], ["B", "A", { id: "L2", supersededBy: "L2" }]]);
    expect(ids(t)).toEqual([["A"], ["B"]]);
  });
});
