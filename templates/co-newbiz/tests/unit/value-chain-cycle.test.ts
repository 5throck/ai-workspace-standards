// @version 1.0.0
/**
 * Link write-path protection (design 2026-12-09-link-write-path-protection):
 * findClosingPath helper, registerValueChainLink cycle check, locale parity,
 * client fallback. Repository tests use a temp-file SQLite built from the
 * migrations under the OS temp dir (never db/data).
 */
import { test, expect, describe, beforeAll, afterAll } from "bun:test";
import { Database } from "bun:sqlite";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findClosingPath } from "../../db/lib/value-chain-cycle.ts";
import { getDb, resetDb } from "../../db/client.ts";
import { runMigrations } from "../../db/migrate.ts";
import { DuplicateLinkError, LinkCycleError, registerValueChainLink } from "../../db/repositories/value-chain-link.repository.ts";
import { describeLinkFailure } from "../../app/web-next/lib/idempotency-key.ts";
import en from "../../app/web-next/locales/en.json";
import ko from "../../app/web-next/locales/ko.json";

const e = (id: string, from: string, to: string) => ({ id, from_industry_id: from, to_industry_id: to });

describe("findClosingPath", () => {
  test("empty graph and unreachable start: no path", () => {
    expect(findClosingPath([], "A", "B")).toBeNull();
    expect(findClosingPath([e("1", "A", "C")], "A", "B")).toBeNull();
  });
  test("reverse pair is the length-1 case", () => {
    expect(findClosingPath([e("1", "A", "B")], "B", "A")).toEqual({ industryIds: ["B", "A", "B"], linkIds: ["1"] });
  });
  test("self-reachable start", () => {
    expect(findClosingPath([], "A", "A")).toEqual({ industryIds: ["A", "A"], linkIds: [] });
  });
  test("three-cycle path order", () => {
    const edges = [e("1", "A", "B"), e("2", "B", "C")];
    expect(findClosingPath(edges, "C", "A")).toEqual({ industryIds: ["C", "A", "B", "C"], linkIds: ["1", "2"] });
  });
  test("deterministic shortest path, ties broken by link id", () => {
    const edges = [e("9", "A", "X"), e("8", "X", "D"), e("1", "A", "Y"), e("2", "Y", "D"), e("3", "A", "B"), e("4", "B", "C"), e("5", "C", "D")];
    const r = findClosingPath(edges, "D", "A")!;
    expect(r.industryIds).toEqual(["D", "A", "Y", "D"]);
    expect(r.linkIds).toEqual(["1", "2"]);
  });
  test("terminates on a graph that already holds a cycle", () => {
    expect(findClosingPath([e("1", "B", "C"), e("2", "C", "B")], "A", "B")).toBeNull();
  });
});

const DIR = mkdtempSync(join(tmpdir(), "co-newbiz-cycle-"));
const DB_PATH = join(DIR, "t.sqlite");
const NOW = "2026-12-09T00:00:00.000Z";
let db: Database;
const IND = Array.from({ length: 6 }, (_, i) => `ind-${i}`);
const input = (project: string, from: string, to: string) => ({
  project_id: project, from_industry_id: from, to_industry_id: to, direction: "downstream" as const, assessed_by: "u1",
});
const rows = (p: string) => (db.query("SELECT COUNT(*) c FROM value_chain_link WHERE project_id = ?").get(p) as { c: number }).c;
const audits = () => (db.query("SELECT COUNT(*) c FROM audit_log WHERE action = 'value_chain_link_create'").get() as { c: number }).c;
const keys = () => (db.query("SELECT COUNT(*) c FROM request_idempotency").get() as { c: number }).c;
function reg(project: string, from: string, to: string, key: string | null = null) {
  return registerValueChainLink(db as never, input(project, from, to), key, NOW);
}
function thrown(fn: () => unknown): unknown {
  try { fn(); } catch (err) { return err; }
  return null;
}

describe("registerValueChainLink cycle check", () => {
  beforeAll(() => {
    process.env.CO_NEWBIZ_DB_PATH = DB_PATH;
    resetDb();
    runMigrations(DB_PATH);
    db = getDb(DB_PATH) as unknown as Database;
    db.run("PRAGMA foreign_keys = OFF"); // scratch projects P-*: the project FK is exercised by the route test
    [...IND, "x-0", "x-1", "x-2", "x-3"].forEach((id, i) => {
      db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?)", [id, `9${String(i).padStart(4, "0")}`, id, id, NOW]);
    });
    for (let i = 0; i < 2001; i++) {
      db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?)", [`c-${i}`, `8${String(i).padStart(4, "0")}`, `c${i}`, `c${i}`, NOW]);
    }
  });
  afterAll(() => {
    resetDb();
    rmSync(DIR, { recursive: true, force: true });
    expect(existsSync(DB_PATH)).toBe(false);
  });

  test("reverse pair is refused with the closed path; nothing stored", () => {
    const ab = reg("P-rev", IND[0], IND[1]).link;
    const a = audits();
    const err = thrown(() => reg("P-rev", IND[1], IND[0], "k-rev")) as LinkCycleError;
    expect(err).toBeInstanceOf(LinkCycleError);
    expect(err.cycleIndustryIds).toEqual([IND[1], IND[0], IND[1]]);
    expect(err.cycleLinkIds).toEqual([ab.id]);
    expect(rows("P-rev")).toBe(1);
    expect(audits()).toBe(a);
    expect(keys()).toBe(0);
    // resubmitting the same key is refused again, never replayed
    expect(thrown(() => reg("P-rev", IND[1], IND[0], "k-rev"))).toBeInstanceOf(LinkCycleError);
    expect(keys()).toBe(0);
  });

  test("three-cycle", () => {
    reg("P-3", IND[0], IND[1]);
    reg("P-3", IND[1], IND[2]);
    const err = thrown(() => reg("P-3", IND[2], IND[0])) as LinkCycleError;
    expect(err.cycleIndustryIds).toEqual([IND[2], IND[0], IND[1], IND[2]]);
    expect(err.cycleLinkIds).toHaveLength(2);
  });

  test("diamond and parallel branch are accepted", () => {
    const [A, B, C, D] = ["x-0", "x-1", "x-2", "x-3"];
    for (const [f, t] of [[A, B], [A, C], [B, D], [C, D], [A, D]]) reg("P-dia", f, t);
    expect(rows("P-dia")).toBe(5);
  });

  test("2,000-edge chain: no false positive, closing edge refused", () => {
    for (let i = 0; i < 2000; i++) {
      db.run(
        "INSERT INTO value_chain_link (id, project_id, from_industry_id, to_industry_id, direction, assessed_at) VALUES (?,?,?,?,?,?)",
        [`L${String(i).padStart(5, "0")}`, "P-long", `c-${i}`, `c-${i + 1}`, "downstream", NOW],
      );
    }
    expect(reg("P-long", "c-0", "c-2000").link.id).toBeTruthy(); // shortcut, not a cycle
    const err = thrown(() => reg("P-long", "c-2000", "c-0")) as LinkCycleError;
    expect(err).toBeInstanceOf(LinkCycleError);
    expect(err.cycleIndustryIds[0]).toBe("c-2000");
    expect(err.cycleIndustryIds.at(-1)).toBe("c-2000");
    expect(err.cycleIndustryIds).toHaveLength(3); // shortest: the shortcut edge
  });

  test("same-pair duplicate is duplicate_link with direction and assessed_at, not link_cycle", () => {
    const ab = reg("P-dup", IND[0], IND[1]).link;
    const err = thrown(() => reg("P-dup", IND[0], IND[1])) as DuplicateLinkError;
    expect(err).toBeInstanceOf(DuplicateLinkError);
    expect(err.existingLinkId).toBe(ab.id);
    expect(err.existingDirection).toBe("downstream");
    expect(err.existingAssessedAt).toBe(NOW);
  });

  test("replay of an earlier success skips the check", () => {
    const first = reg("P-rp", IND[0], IND[1], "k-rp");
    reg("P-rp", IND[1], IND[2]);
    // A -> B again with the same key would now be fine as a replay (and B -> A closes nothing to re-check)
    const replay = reg("P-rp", IND[0], IND[1], "k-rp");
    expect(replay.replayed).toBe(true);
    expect(replay.link.id).toBe(first.link.id);
  });

  test("project isolation", () => {
    const p2 = reg("P-iso2", IND[1], IND[0]).link;
    const ok = reg("P-iso1", IND[0], IND[1]);
    expect(ok.replayed).toBe(false);
    const err = thrown(() => reg("P-iso1", IND[1], IND[0])) as LinkCycleError;
    expect(err.cycleLinkIds).toEqual([ok.link.id]);
    expect(err.cycleLinkIds).not.toContain(p2.id);
  });
});

describe("client and locales", () => {
  test("link_cycle takes the generic error fallback", () => {
    expect(describeLinkFailure({ code: "link_cycle", typedFrom: "a", typedTo: "b" }, { links: [], bindings: [] }))
      .toMatchObject({ kind: "error", textKey: "linkCreateFailed", useErrorMessage: true, existingLinkId: null });
  });
  test("errors.codes.link_cycle exists in en and ko", () => {
    const codes = (l: unknown) => (l as { errors: { codes: Record<string, string> } }).errors.codes;
    expect(codes(en).link_cycle).toMatch(/cycle/);
    expect(codes(ko).link_cycle).toContain("순환");
  });
});
