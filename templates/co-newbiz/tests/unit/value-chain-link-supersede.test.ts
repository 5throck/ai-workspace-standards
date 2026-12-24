// @version 1.0.0
/**
 * ADR-0210 PR E-1 (design 2026-12-09-value-chain-link-supersede-design 7, tests 1-5):
 * migration 0206 applied to a database built from db/migrations up to 0205 (the
 * previous schema), the immutability trigger and partial live index, the rollback
 * block, repository revise/retire, duplicate and cycle semantics on live rows,
 * idempotent replay interplay, and a reader inventory that fails when a new SQL
 * reader of value_chain_link skips the live predicate.
 * Temp-file SQLite under the OS temp directory only; no dev or production database.
 */
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { splitSqlStatements } from "../../db/migrate.ts";
import {
  DuplicateLinkError,
  EdgeImmutableError,
  LinkCycleError,
  LinkNotFoundError,
  LinkSupersededError,
  RevisionUnchangedError,
  SupersedeReasonRequiredError,
  getLinkById,
  listLinks,
  registerValueChainLink,
  retireValueChainLink,
  reviseValueChainLink,
  type ReviseLinkInput,
} from "../../db/repositories/value-chain-link.repository.ts";
import { IdempotencyKeyReusedError } from "../../db/lib/request-idempotency.ts";

const ROOT = join(import.meta.dirname, "../..");
const MIGRATIONS = join(ROOT, "db/migrations");
const FILE_0206 = "0206_value_chain_link_supersede.sql";
const SQL_0206 = readFileSync(join(MIGRATIONS, FILE_0206), "utf-8");
const TMP = mkdtempSync(join(tmpdir(), "vcl-supersede-test-"));
afterAll(() => rmSync(TMP, { recursive: true, force: true }));

const NOW = "2026-12-10T00:00:00.000Z";
const LATER = "2026-12-10T01:00:00.000Z";
let dbSeq = 0;
function runFile(db: Database, sql: string): void {
  if (sql.startsWith("-- @notransaction")) {
    for (const s of splitSqlStatements(sql)) db.run(s);
  } else {
    db.transaction(() => {
      for (const s of splitSqlStatements(sql)) db.run(s);
    })();
  }
}
/** db/migrate.ts shape (foreign_keys ON, one transaction per file) over files strictly below `stopAt`. */
function migratedDb(stopAt = "9999"): Database {
  const db = new Database(join(TMP, `t${++dbSeq}.sqlite`));
  db.run("PRAGMA foreign_keys = ON");
  db.run("CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, filename TEXT NOT NULL UNIQUE, applied_at TEXT NOT NULL)");
  for (const f of readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort()) {
    if (f.slice(0, 4) >= stopAt) break;
    runFile(db, readFileSync(join(MIGRATIONS, f), "utf-8"));
    db.run("INSERT INTO schema_migrations (id, filename, applied_at) VALUES (?,?,?)", [f, f, NOW]);
  }
  return db;
}
function seed(db: Database, projects = ["P1", "P2"], industries = ["A", "B", "C", "D"]): void {
  for (const p of projects) db.run("INSERT INTO md_project (id, project_no, created_at) VALUES (?,?,?)", [p, `NO-${p}`, NOW]);
  for (const i of industries) db.run("INSERT INTO md_industry (id, name_ko, name_en, created_at) VALUES (?,?,?,?)", [i, i, i, NOW]);
}
function rawLink(db: Database, id: string, from: string, to: string, project = "P1"): void {
  db.run(
    "INSERT INTO value_chain_link (id, project_id, from_industry_id, to_industry_id, direction, elasticity, assessed_at) VALUES (?,?,?,?,?,?,?)",
    [id, project, from, to, "downstream", 0.5, NOW],
  );
}
const names = (db: Database, type: string) =>
  (db.query("SELECT name FROM sqlite_master WHERE type = ?").all(type) as { name: string }[]).map((r) => r.name);
const count = (db: Database, sql: string, ...args: string[]) => (db.query(sql).get(...args) as { c: number }).c;
const rollbackSql = (): string => {
  const block = SQL_0206.split("-- ROLLBACK-SQL-BEGIN")[1]!.split("-- ROLLBACK-SQL-END")[0]!;
  return block.split("\n").map((l) => l.replace(/^--\s{0,3}/, "")).join("\n");
};

// ---------------------------------------------------------------------------
// 1. Migration 0206 from the previous schema
// ---------------------------------------------------------------------------

describe("migration 0206 on a database migrated to 0205", () => {
  const prev = migratedDb("0206");
  seed(prev);
  rawLink(prev, "L1", "A", "B");
  rawLink(prev, "L2", "B", "C");
  const before = prev.query("SELECT * FROM value_chain_link ORDER BY id").all();

  test("previous schema has the 0204 index and no supersede columns", () => {
    expect(names(prev, "index")).toContain("ux_value_chain_link_edge");
    expect(prev.query("SELECT name FROM pragma_table_info('value_chain_link') WHERE name = 'superseded_by'").all()).toHaveLength(0);
  });

  test("applies; existing rows stay live and unchanged; index swapped; trigger present", () => {
    runFile(prev, SQL_0206);
    const after = prev.query("SELECT * FROM value_chain_link ORDER BY id").all() as Record<string, unknown>[];
    expect(after).toHaveLength(2);
    for (const [i, row] of after.entries()) {
      expect(row).toMatchObject(before[i] as Record<string, unknown>);
      expect(row).toMatchObject({ superseded_by: null, superseded_at: null, superseded_actor: null, supersede_reason: null, assessed_by: null });
    }
    expect(names(prev, "index")).toContain("ux_value_chain_link_edge_live");
    expect(names(prev, "index")).not.toContain("ux_value_chain_link_edge");
    expect(names(prev, "index")).toContain("idx_value_chain_link_project");
    expect(names(prev, "trigger")).toContain("value_chain_link_append_only");
    expect(prev.query("SELECT name FROM sqlite_temp_master WHERE name = '_vcl_supersede_precheck'").all()).toHaveLength(0);
  });

  test("two live rows on one edge abort with the named guard and change nothing", () => {
    const db = migratedDb("0206");
    seed(db);
    db.run("DROP INDEX ux_value_chain_link_edge"); // simulate data that slipped past 0204
    rawLink(db, "L1", "A", "B");
    rawLink(db, "L2", "A", "B");
    expect(() => runFile(db, SQL_0206)).toThrow(/vcl_live_duplicate_edges_must_be_zero/);
    expect(db.query("SELECT name FROM pragma_table_info('value_chain_link') WHERE name = 'superseded_by'").all()).toHaveLength(0);
    expect(names(db, "trigger")).not.toContain("value_chain_link_append_only");
    expect(count(db, "SELECT COUNT(*) c FROM value_chain_link")).toBe(2);
  });
});

describe("partial live index, trigger, rollback, cascade (0206 applied)", () => {
  let db: Database;
  beforeEach(() => {
    db = migratedDb();
    seed(db);
    rawLink(db, "L1", "A", "B");
  });
  const retire = (id: string) =>
    db.run("UPDATE value_chain_link SET superseded_by = id, superseded_at = ?, superseded_actor = 'u', supersede_reason = 'r' WHERE id = ?", [NOW, id]);

  test("many superseded rows per edge, but only one live", () => {
    retire("L1");
    rawLink(db, "L2", "A", "B");
    retire("L2");
    rawLink(db, "L3", "A", "B");
    expect(() => rawLink(db, "L4", "A", "B")).toThrow(/UNIQUE constraint failed/);
    expect(count(db, "SELECT COUNT(*) c FROM value_chain_link WHERE superseded_by IS NULL")).toBe(1);
  });

  test("trigger blocks a value-column update on a live row", () => {
    expect(() => db.run("UPDATE value_chain_link SET elasticity = 0.9 WHERE id = 'L1'")).toThrow(/value_chain_link_append_only/);
    expect(() => db.run("UPDATE value_chain_link SET to_industry_id = 'C' WHERE id = 'L1'")).toThrow(/value_chain_link_append_only/);
    expect(() => db.run("UPDATE value_chain_link SET assessed_by = 'x' WHERE id = 'L1'")).toThrow(/value_chain_link_append_only/);
  });

  test("trigger freezes a retired row, even its lifecycle columns", () => {
    retire("L1");
    expect(() => db.run("UPDATE value_chain_link SET superseded_by = NULL WHERE id = 'L1'")).toThrow(/value_chain_link_append_only/);
    expect(() => db.run("UPDATE value_chain_link SET supersede_reason = 'edited' WHERE id = 'L1'")).toThrow(/value_chain_link_append_only/);
  });

  test("superseded_by must reference an existing link (self-FK)", () => {
    expect(() => db.run("UPDATE value_chain_link SET superseded_by = 'nope' WHERE id = 'L1'")).toThrow(/FOREIGN KEY/);
  });

  test("rollback SQL succeeds with zero superseded rows and restores the 0204 shape", () => {
    runFile(db, rollbackSql());
    expect(names(db, "index")).toContain("ux_value_chain_link_edge");
    expect(names(db, "index")).not.toContain("ux_value_chain_link_edge_live");
    expect(names(db, "trigger")).not.toContain("value_chain_link_append_only");
    const cols = (db.query("SELECT name FROM pragma_table_info('value_chain_link')").all() as { name: string }[]).map((c) => c.name);
    for (const c of ["superseded_by", "superseded_at", "superseded_actor", "supersede_reason", "assessed_by"]) expect(cols).not.toContain(c);
    expect(count(db, "SELECT COUNT(*) c FROM value_chain_link")).toBe(1);
  });

  test("rollback SQL fails with the named guard once a row is superseded, changing nothing", () => {
    retire("L1");
    expect(() => runFile(db, rollbackSql())).toThrow(/vcl_rollback_requires_no_superseded_rows/);
    expect(names(db, "index")).toContain("ux_value_chain_link_edge_live");
    expect(names(db, "trigger")).toContain("value_chain_link_append_only");
  });

  test("the industry DELETE cascade statement removes a whole supersede chain (self-FK checked at statement end)", () => {
    const r1 = reviseValueChainLink(db as never, { project_id: "P1", link_id: "L1", direction: "downstream", elasticity: 0.6, reason: "r1", actor: "u" }, null, NOW);
    reviseValueChainLink(db as never, { project_id: "P1", link_id: r1.link.id, direction: "downstream", elasticity: 0.7, reason: "r2", actor: "u" }, null, LATER);
    expect(count(db, "SELECT COUNT(*) c FROM value_chain_link")).toBe(3);
    // Same statement as app/web-next/app/api/market-overview/industry/[industryId]/route.ts cascade.
    db.run("DELETE FROM value_chain_link WHERE from_industry_id = ? OR to_industry_id = ?", ["A", "A"]);
    expect(count(db, "SELECT COUNT(*) c FROM value_chain_link")).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// 2. Repository revise / retire, duplicates, cycles, idempotency
// ---------------------------------------------------------------------------

describe("repository supersede path", () => {
  let db: Database;
  let base: string;
  const create = (from: string, to: string, opts: { project?: string; key?: string | null; elasticity?: number; actor?: string } = {}) =>
    registerValueChainLink(
      db as never,
      { project_id: opts.project ?? "P1", from_industry_id: from, to_industry_id: to, direction: "downstream", elasticity: opts.elasticity ?? 0.5, assessed_by: opts.actor ?? "analyst-1" },
      opts.key ?? null,
      NOW,
    );
  const revise = (linkId: string, patch: Partial<ReviseLinkInput> = {}, key: string | null = null, now = LATER) =>
    reviseValueChainLink(db as never, { project_id: "P1", link_id: linkId, direction: "downstream", elasticity: 0.7, reason: "new evidence", actor: "analyst-2", ...patch }, key, now);
  const retire = (linkId: string, patch: { reason?: string; project_id?: string } = {}, key: string | null = null) =>
    retireValueChainLink(db as never, { project_id: patch.project_id ?? "P1", link_id: linkId, reason: patch.reason ?? "edge does not exist", actor: "analyst-2" }, key, LATER);
  const audits = (action: string) => count(db, "SELECT COUNT(*) c FROM audit_log WHERE action = ?", action);
  const keys = () => count(db, "SELECT COUNT(*) c FROM request_idempotency");

  beforeEach(() => {
    db = migratedDb();
    seed(db);
    base = create("A", "B").link.id;
  });

  test("create fills assessed_by and starts live", () => {
    expect(getLinkById(db as never, "P1", base)).toMatchObject({ assessed_by: "analyst-1", superseded_by: null });
  });

  test("revise: successor live, predecessor superseded with actor, reason and time; one audit row", () => {
    const r = revise(base);
    expect(r.replayed).toBe(false);
    expect(r.superseded_link_id).toBe(base);
    expect(r.link).toMatchObject({ from_industry_id: "A", to_industry_id: "B", elasticity: 0.7, superseded_by: null, assessed_by: "analyst-2", assessed_at: LATER });
    expect(getLinkById(db as never, "P1", base)).toMatchObject({
      superseded_by: r.link.id, superseded_at: LATER, superseded_actor: "analyst-2", supersede_reason: "new evidence", elasticity: 0.5,
    });
    expect(listLinks(db as never, "P1").map((l) => l.id)).toEqual([r.link.id]);
    expect(listLinks(db as never, "P1", { history: true }).map((l) => l.id)).toEqual([base, r.link.id]);
    expect(audits("value_chain_link_revise")).toBe(1);
    expect(db.query("SELECT target FROM audit_log WHERE action = 'value_chain_link_revise'").get()).toEqual({ target: `P1:${base}->${r.link.id}` });
  });

  test("retire: self-reference signature, frozen, audit, edge free again for a new live row", () => {
    const r = retire(base);
    expect(r.link).toMatchObject({ id: base, superseded_by: base, superseded_at: LATER, superseded_actor: "analyst-2", supersede_reason: "edge does not exist" });
    expect(listLinks(db as never, "P1")).toHaveLength(0);
    expect(audits("value_chain_link_retire")).toBe(1);
    expect(db.query("SELECT target FROM audit_log WHERE action = 'value_chain_link_retire'").get()).toEqual({ target: `P1:${base}` });
    // A superseded (retired) row never blocks a new live row on the same edge.
    expect(() => create("A", "B")).not.toThrow();
  });

  test("revising a superseded row is link_superseded with the current live id; a retired row gives null", () => {
    const r = revise(base);
    try {
      revise(base);
      throw new Error("expected link_superseded");
    } catch (e) {
      expect(e).toBeInstanceOf(LinkSupersededError);
      expect((e as LinkSupersededError).currentLinkId).toBe(r.link.id);
    }
    retire(r.link.id);
    try {
      retire(r.link.id);
      throw new Error("expected link_superseded");
    } catch (e) {
      expect(e).toBeInstanceOf(LinkSupersededError);
      expect((e as LinkSupersededError).currentLinkId).toBeNull();
    }
  });

  test("another project's link id is link_not_found (ids never confirm cross-project existence)", () => {
    const other = create("A", "B", { project: "P2" }).link.id;
    expect(() => revise(other)).toThrow(LinkNotFoundError);
    expect(() => retire(other)).toThrow(LinkNotFoundError);
    expect(() => revise("missing")).toThrow(LinkNotFoundError);
  });

  test("edge_immutable, supersede_reason_required, revision_unchanged and validation refuse without writing", () => {
    const rows = () => count(db, "SELECT COUNT(*) c FROM value_chain_link");
    expect(() => revise(base, { to_industry_id: "C" })).toThrow(EdgeImmutableError);
    expect(() => revise(base, { from_industry_id: "A", to_industry_id: "B", elasticity: 0.9 })).not.toThrow();
    const live = listLinks(db as never, "P1")[0]!.id;
    expect(() => revise(live, { reason: "   " })).toThrow(SupersedeReasonRequiredError);
    expect(() => retire(live, { reason: "" })).toThrow(SupersedeReasonRequiredError);
    expect(() => revise(live, { elasticity: 0.9 })).toThrow(RevisionUnchangedError);
    expect(() => revise(live, { r2: 2 })).toThrow(/value_chain_link_write_rejected/);
    expect(() => revise(live, { direction: "sideways" as never })).toThrow(/value_chain_link_write_rejected/);
    expect(rows()).toBe(2);
    expect(audits("value_chain_link_revise")).toBe(1);
  });

  test("an omitted value field is stored as NULL (full replacement), which counts as a change", () => {
    const r = revise(base, { elasticity: undefined, lag_months: 3 });
    expect(r.link).toMatchObject({ elasticity: null, lag_months: 3 });
  });

  test("a failure mid-transaction leaves no successor, no supersede and no audit row", () => {
    db.run(
      `CREATE TRIGGER vcl_force_revise_audit_failure BEFORE INSERT ON audit_log WHEN NEW.action = 'value_chain_link_revise'
       BEGIN SELECT RAISE(ABORT, 'forced'); END`,
    );
    expect(() => revise(base)).toThrow(/forced/);
    expect(count(db, "SELECT COUNT(*) c FROM value_chain_link")).toBe(1);
    expect(getLinkById(db as never, "P1", base)).toMatchObject({ superseded_by: null, superseded_at: null });
  });

  test("duplicate semantics: after a revise, create on the edge reports the live successor", () => {
    const r = revise(base);
    try {
      create("A", "B");
      throw new Error("expected duplicate_link");
    } catch (e) {
      expect(e).toBeInstanceOf(DuplicateLinkError);
      expect((e as DuplicateLinkError).existingLinkId).toBe(r.link.id);
      expect((e as DuplicateLinkError).existingAssessedAt).toBe(LATER);
    }
  });

  test("cycle check reads live rows: a retired B -> A does not block A -> B; a revised B -> A still does", () => {
    retire(base); // A -> B retired
    const ba = create("B", "A").link.id; // allowed: the only A -> B is retired
    expect(() => create("A", "B")).toThrow(LinkCycleError);
    const rev = revise(ba, { elasticity: 0.9 }); // B -> A still live through its successor
    try {
      create("A", "B");
      throw new Error("expected link_cycle");
    } catch (e) {
      expect(e).toBeInstanceOf(LinkCycleError);
      expect((e as LinkCycleError).cycleLinkIds).toEqual([rev.link.id]);
    }
    retire(rev.link.id);
    expect(() => create("A", "B")).not.toThrow();
  });

  test("revise refuses a version on an edge of a pre-existing cycle; retire still clears it", () => {
    rawLink(db, "LEGACY", "B", "A"); // legacy cycle inserted outside the repository
    expect(() => revise(base)).toThrow(LinkCycleError);
    expect(() => retire("LEGACY")).not.toThrow();
    expect(() => revise(base)).not.toThrow();
  });

  test("idempotent revise: replay returns the same successor, no second audit row; other body is key reuse", () => {
    const key = "revise-key-0000000001";
    const first = revise(base, {}, key);
    const again = revise(base, {}, key, "2026-12-10T02:00:00.000Z");
    expect(again).toMatchObject({ replayed: true, superseded_link_id: base });
    expect(again.link.id).toBe(first.link.id);
    expect(audits("value_chain_link_revise")).toBe(1);
    expect(() => revise(base, { elasticity: 0.8 }, key)).toThrow(IdempotencyKeyReusedError);
  });

  test("a refused revise stores no key; the same key and body is refused again, not replayed", () => {
    const key = "revise-key-0000000002";
    const before = keys();
    expect(() => revise(base, { elasticity: 0.5 }, key)).toThrow(RevisionUnchangedError);
    expect(keys()).toBe(before);
    expect(() => revise(base, { elasticity: 0.5 }, key)).toThrow(RevisionUnchangedError);
  });

  test("replay of a create whose row was later revised returns the stored row (not resource_gone)", () => {
    const key = "create-key-000000000001";
    const created = create("C", "D", { key });
    const rev = revise(created.link.id);
    const replay = create("C", "D", { key });
    expect(replay.replayed).toBe(true);
    expect(replay.link.id).toBe(created.link.id);
    expect(replay.link.superseded_by).toBe(rev.link.id);
  });

  test("idempotent retire replays the retired row", () => {
    const key = "retire-key-000000000001";
    const first = retire(base, {}, key);
    const again = retire(base, {}, key);
    expect(again.replayed).toBe(true);
    expect(again.link.id).toBe(first.link.id);
    expect(audits("value_chain_link_retire")).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// 3. Reader inventory (design risk R2): every SQL read of value_chain_link applies the live predicate
// ---------------------------------------------------------------------------

describe("reader inventory", () => {
  /** Reads that intentionally see every row, with the reason. Anything else must be live-filtered. */
  const ALLOWED: { file: string; snippet: string }[] = [
    // History view and by-id lookups (replay, revise/retire targets) ignore liveness on purpose.
    { file: "db/repositories/value-chain-link.repository.ts", snippet: "WHERE v.project_id = ? ORDER BY v.from_industry_id" },
    { file: "db/repositories/value-chain-link.repository.ts", snippet: "SELECT * FROM value_chain_link WHERE id = ? AND project_id = ?" },
    // Industry DELETE cascade removes whole chains (existing behaviour, ADR-0210 out of scope 11).
    { file: "app/web-next/app/api/market-overview/industry/[industryId]/route.ts", snippet: "DELETE FROM value_chain_link WHERE" },
  ];
  const LIVE = /LIVE_LINK_PREDICATE|liveLinkPredicate\(|\$\{live\}/;

  function sources(dir: string): string[] {
    const out: string[] = [];
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name === ".next" || e.name === "migrations" || e.name === "data") continue;
      const p = join(dir, e.name);
      if (e.isDirectory()) out.push(...sources(p));
      else if (/\.(ts|tsx)$/.test(e.name) && !e.name.endsWith(".generated.ts")) out.push(p);
    }
    return out;
  }

  test("each FROM value_chain_link statement carries the live predicate or is an allowed history read", () => {
    const offenders: string[] = [];
    for (const file of ["app/web-next/app", "app/web-next/lib", "db/lib", "db/repositories", "scripts", "mcp"].flatMap((d) => sources(join(ROOT, d)))) {
      const rel = relative(ROOT, file);
      const text = readFileSync(file, "utf-8");
      for (const m of text.matchAll(/FROM value_chain_link\b/g)) {
        const at = m.index!;
        const lineStart = text.lastIndexOf("\n", at) + 1;
        const line = text.slice(lineStart, text.indexOf("\n", at));
        if (/^\s*(\/\/|\*|--)/.test(line)) continue; // comment
        const window = text.slice(Math.max(0, at - 20), at + 260);
        if (LIVE.test(window)) continue;
        if (ALLOWED.some((a) => a.file === rel && window.includes(a.snippet))) continue;
        offenders.push(`${rel}: ${line.trim()}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
