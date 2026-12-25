// @version 1.1.0
// prerelease-db-check: scratch temp-file fixtures only, never a production DB.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  backupAgeHours,
  exitCodeFor,
  runChecks,
  snapshot,
  verifyEvidence,
  main,
  type CheckOptions,
  type Report,
} from "../../scripts/co-newbiz/prerelease-db-check.ts";

let dir: string;
let migDir: string;
const MIGS = ["0201_a.sql", "0202_b.sql", "0203_request_idempotency.sql", "0204_unique.sql"];
const ID = "01HZZZZZZZZZZZZZZZZZZZZZZZ";

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "prc-test-"));
  migDir = join(dir, "migrations");
  Bun.spawnSync(["mkdir", migDir]);
  for (const f of MIGS) writeFileSync(join(migDir, f), "-- fixture\n");
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

interface Fx {
  applied?: string[];
  links?: [string, string, string, string?][]; // project, from, to, direction
  skipLink?: boolean;
  idem?: boolean;
  ux?: boolean;
}
function fixture(f: Fx = {}): Database {
  const db = new Database(":memory:");
  db.run(
    "CREATE TABLE schema_migrations (id TEXT PRIMARY KEY, filename TEXT NOT NULL UNIQUE, applied_at TEXT NOT NULL)",
  );
  for (const [i, m] of (f.applied ?? MIGS.slice(0, 2)).entries())
    db.run("INSERT INTO schema_migrations VALUES (?,?,?)", [`i${i}`, m, "t"]);
  if (!f.skipLink) {
    db.run(
      "CREATE TABLE value_chain_link (id TEXT PRIMARY KEY, project_id TEXT, from_industry_id TEXT, to_industry_id TEXT, direction TEXT)",
    );
    for (const [i, [p, a, b, d]] of (f.links ?? []).entries()) {
      db.run("INSERT INTO value_chain_link VALUES (?,?,?,?,?)", [`l${i}`, p, a, b, d ?? "upstream"]);
    }
  }
  if (f.idem) db.run("CREATE TABLE request_idempotency (id TEXT)");
  if (f.ux && !f.skipLink)
    db.run(
      "CREATE UNIQUE INDEX ux_value_chain_link_edge ON value_chain_link(project_id, from_industry_id, to_industry_id)",
    );
  return db;
}
const opts = (o: Partial<CheckOptions> = {}): CheckOptions => ({
  migrationsDir: migDir,
  expectTarget: "0204",
  source: "backup-copy",
  sourceAgeHours: 1,
  maxBackupAgeHours: 72,
  postDeploy: false,
  prisma: "pass",
  ...o,
});

describe("runChecks", () => {
  test("clean: go, exit 0, pending lists 0203 and 0204", () => {
    const r = runChecks(fixture(), opts());
    expect(r.verdicts.ship_0204).toBe("go");
    expect(exitCodeFor(r)).toBe(0);
    expect(r.migrations.pending).toEqual(["0203", "0204"]);
    expect(r.migrations.highest_applied).toBe("0202");
    expect(r.counts.value_chain_link).toBe(0);
  });
  test("duplicate edge holds 0204 and prints no ids", () => {
    const r = runChecks(
      fixture({
        links: [
          ["P1", "A", "B"],
          ["P1", "A", "B"],
        ],
      }),
      opts(),
    );
    expect(r.duplicate_edges.by_ordered_pair).toEqual({ groups: 1, rows: 2 });
    expect(r.verdicts.ship_0204).toBe("hold");
    expect(exitCodeFor(r)).toBe(1);
    const json = JSON.stringify(r);
    expect(json).not.toMatch(/\b[0-9A-HJKMNP-TV-Z]{26}\b/);
    expect(json).not.toContain("P1");
    expect(json).not.toContain('"l0"');
  });
  test("duplicate differing only by direction", () => {
    const r = runChecks(
      fixture({
        links: [
          ["P1", "A", "B", "upstream"],
          ["P1", "A", "B", "downstream"],
        ],
      }),
      opts(),
    );
    expect(r.duplicate_edges.by_ordered_pair.groups).toBe(1);
    expect(r.duplicate_edges.with_direction.groups).toBe(0);
  });
  test("reverse pair is a cycle but flag-only (not a hold)", () => {
    const r = runChecks(
      fixture({
        links: [
          ["P1", "A", "B"],
          ["P1", "B", "A"],
        ],
      }),
      opts(),
    );
    expect(r.reverse_pairs).toBe(1);
    expect(r.cycles).toEqual({ projects_with_cycle: 1, edges_on_cycle: 2 });
    expect(r.verdicts.ship_0204).toBe("go");
    expect(r.verdicts.reasons).toContain("existing_cycles_flagged");
  });
  test("3-cycle plus acyclic project", () => {
    const r = runChecks(
      fixture({
        links: [
          ["P1", "A", "B"],
          ["P1", "B", "C"],
          ["P1", "C", "A"],
          ["P2", "A", "B"],
          ["P2", "B", "C"],
        ],
      }),
      opts(),
    );
    expect(r.cycles).toEqual({ projects_with_cycle: 1, edges_on_cycle: 3 });
  });
  test("self-loop counts as a cycle", () => {
    const r = runChecks(fixture({ links: [["P1", "A", "A"]] }), opts());
    expect(r.cycles.edges_on_cycle).toBe(1);
  });
  test("missing value_chain_link: unknown, exit 2, never go", () => {
    const r = runChecks(fixture({ skipLink: true }), opts());
    expect(r.tables_missing).toEqual(["value_chain_link"]);
    expect(r.verdicts.ship_0204).toBe("unknown");
    expect(exitCodeFor(r)).toBe(2);
  });
  test("migration gap below highest holds", () => {
    const r = runChecks(fixture({ applied: [MIGS[0]!, MIGS[2]!] }), opts());
    expect(r.migrations.gap_below_highest).toBe(1);
    expect(r.verdicts.ship_0204).toBe("hold");
  });
  test("objects already present hold", () => {
    expect(runChecks(fixture({ idem: true }), opts()).verdicts.reasons).toContain(
      "request_idempotency_already_present",
    );
    expect(runChecks(fixture({ ux: true }), opts()).verdicts.reasons).toContain("unique_edge_index_already_present");
  });
  test("prisma drift holds; prisma unknown is unknown (exit 2)", () => {
    expect(exitCodeFor(runChecks(fixture(), opts({ prisma: "drift" })))).toBe(1);
    expect(exitCodeFor(runChecks(fixture(), opts({ prisma: "unknown" })))).toBe(2);
  });
  test("stale backup copy is unknown; unparseable age is unknown", () => {
    expect(runChecks(fixture(), opts({ sourceAgeHours: 73 })).verdicts.reasons).toContain("backup_copy_stale");
    expect(exitCodeFor(runChecks(fixture(), opts({ sourceAgeHours: null })))).toBe(2);
  });
  test("live source needs no age", () => {
    expect(exitCodeFor(runChecks(fixture(), opts({ source: "live", sourceAgeHours: null })))).toBe(0);
  });
  test("post-deploy: applied target passes, pending 0204 fails", () => {
    const ok = fixture({ applied: MIGS, idem: true, ux: true });
    expect(exitCodeFor(runChecks(ok, opts({ postDeploy: true })))).toBe(0);
    const bad = fixture({ applied: MIGS.slice(0, 3), idem: true });
    const r = runChecks(bad, opts({ postDeploy: true }));
    expect(r.verdicts.reasons).toEqual(
      expect.arrayContaining([
        "pending_migrations_after_deploy",
        "target_migration_not_applied",
        "unique_edge_index_missing_after_deploy",
      ]),
    );
    expect(exitCodeFor(r)).toBe(1);
  });
  test("output key set is fixed (no free-form fields)", () => {
    const r = runChecks(fixture(), opts());
    expect(Object.keys(r).sort()).toEqual(
      [
        "counts",
        "cycles",
        "duplicate_edges",
        "indexes",
        "meta",
        "migrations",
        "prisma_drift",
        "reverse_pairs",
        "tables",
        "tables_missing",
        "target_costing",
        "verdicts",
      ].sort(),
    );
  });
});

describe("read-only and reuse guards", () => {
  test("a read-only handle refuses writes", () => {
    const p = join(dir, "ro.db");
    const w = new Database(p);
    w.run("CREATE TABLE t (a)");
    w.close();
    const ro = new Database(p, { readonly: true });
    expect(() => ro.run("INSERT INTO t VALUES (1)")).toThrow();
    ro.close();
  });
  const src = readFileSync(join(import.meta.dir, "../../scripts/co-newbiz/prerelease-db-check.ts"), "utf-8");
  test("source contains no write keywords or checkpoint", () => {
    expect(src).not.toMatch(/\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|VACUUM)\b|wal_checkpoint/);
  });
  test("reuses the shared cycle helper", () => {
    expect(src).toContain('from "../../db/lib/value-chain-cycle.ts"');
    expect(src).not.toMatch(/function\s+\w*(cycle|closing)\w*/i);
  });
});

describe("main (CLI)", () => {
  function file(name: string, build: (db: Database) => void): string {
    const p = join(dir, name);
    const db = new Database(p);
    db.run(
      "CREATE TABLE schema_migrations (id TEXT PRIMARY KEY, filename TEXT NOT NULL UNIQUE, applied_at TEXT NOT NULL)",
    );
    db.run(
      "CREATE TABLE value_chain_link (id TEXT PRIMARY KEY, project_id TEXT, from_industry_id TEXT, to_industry_id TEXT, direction TEXT)",
    );
    build(db);
    db.close();
    return p;
  }
  test("bad arguments exit 64; missing db exits 2", () => {
    expect(main([])).toBe(64);
    expect(main(["--db", "x", "--source", "bogus"])).toBe(64);
    expect(main(["--db", join(dir, "nope.db"), "--source", "live"])).toBe(2);
  });
  test("original file is untouched by a run", () => {
    const p = file("orig.db", (db) => db.run("INSERT INTO schema_migrations VALUES ('a','0201_a.sql','t')"));
    const before = [statSync(p).mtimeMs, statSync(p).size];
    const log = console.log;
    console.log = () => {};
    try {
      // Prisma check inside main is real and may be slow/unavailable; exit is 0, 1 or 2, never 64.
      expect([0, 1, 2]).toContain(main(["--db", p, "--source", "live", "--migrations-dir", migDir, "--summary"]));
    } finally {
      console.log = log;
    }
    expect([statSync(p).mtimeMs, statSync(p).size]).toEqual(before);
  }, 240_000);
});

describe("backup age and evidence", () => {
  const now = new Date("2026-12-10T12:00:00Z");
  test("backup stamp age", () => {
    expect(backupAgeHours("/b/pre-deploy-20261210-060000.db", now)).toBe(6);
    expect(backupAgeHours("/b/other.db", now)).toBeNull();
  });
  const rep = (over: object) =>
    JSON.stringify({
      meta: { checked_at: "2026-12-10T00:00:00Z", db_opened_readonly: true },
      verdicts: { ship_0204: "go" },
      ...over,
    });
  test("fresh go passes", () => expect(verifyEvidence(rep({}), 72, now).code).toBe(0));
  test("stale beyond 72h fails", () =>
    expect(
      verifyEvidence(rep({ meta: { checked_at: "2026-12-06T00:00:00Z", db_opened_readonly: true } }), 72, now),
    ).toEqual({ code: 1, reason: "evidence_stale" }));
  test("hold or unknown report fails", () => {
    expect(verifyEvidence(rep({ verdicts: { ship_0204: "hold" } }), 72, now).code).toBe(1);
    expect(verifyEvidence(rep({ verdicts: { ship_0204: "unknown" } }), 72, now).code).toBe(1);
  });
  test("future-dated, malformed, unreadable", () => {
    expect(
      verifyEvidence(rep({ meta: { checked_at: "2027-01-01T00:00:00Z", db_opened_readonly: true } }), 72, now).code,
    ).toBe(1);
    expect(verifyEvidence("{}", 72, now).code).toBe(2);
    expect(verifyEvidence("not json", 72, now).code).toBe(2);
  });
});

describe("runChecks after 0206 (ADR-0210 live rows only)", () => {
  function supersedeFixture(
    rows: [id: string, from: string, to: string, supersededBy: string | null][],
    liveIndex = true,
  ): Database {
    const db = fixture({ skipLink: true, applied: MIGS, idem: true });
    db.run(
      "CREATE TABLE value_chain_link (id TEXT PRIMARY KEY, project_id TEXT, from_industry_id TEXT, to_industry_id TEXT, direction TEXT, superseded_by TEXT)",
    );
    for (const [id, a, b, s] of rows)
      db.run("INSERT INTO value_chain_link VALUES (?,?,?,?,?,?)", [id, "P1", a, b, "upstream", s]);
    if (liveIndex)
      db.run(
        "CREATE UNIQUE INDEX ux_value_chain_link_edge_live ON value_chain_link(project_id, from_industry_id, to_industry_id) WHERE superseded_by IS NULL",
      );
    return db;
  }
  test("a superseded version on the edge is not a duplicate; a retired reverse edge is not a cycle", () => {
    const r = runChecks(
      supersedeFixture([
        ["v1", "A", "B", "v2"],
        ["v2", "A", "B", null],
        ["r1", "B", "A", "r1"],
      ]),
      opts({ postDeploy: true }),
    );
    expect(r.duplicate_edges.by_ordered_pair).toEqual({ groups: 0, rows: 0 });
    expect(r.reverse_pairs).toBe(0);
    expect(r.cycles).toEqual({ projects_with_cycle: 0, edges_on_cycle: 0 });
    expect(r.counts.value_chain_link).toBe(3);
    expect(r.indexes).toEqual({ ux_value_chain_link_edge_present: false, ux_value_chain_link_edge_live_present: true });
    expect(r.verdicts.reasons).not.toContain("unique_edge_index_missing_after_deploy");
  });
  test("a live reverse pair is still flagged", () => {
    const r = runChecks(
      supersedeFixture([
        ["v1", "A", "B", null],
        ["v2", "B", "A", null],
      ]),
      opts({ postDeploy: true }),
    );
    expect(r.reverse_pairs).toBe(1);
    expect(r.cycles.projects_with_cycle).toBe(1);
  });
  test("post-deploy without either edge index holds", () => {
    const r = runChecks(supersedeFixture([], false), opts({ postDeploy: true }));
    expect(r.verdicts.reasons).toContain("unique_edge_index_missing_after_deploy");
  });
});

/**
 * The shape a cleanly stopped container leaves behind: the writer closed
 * cleanly, SQLite checkpointed the WAL and removed both sidecars, and the
 * operator copies the bare database file. Opening that copy read-only failed
 * with SQLITE_CANTOPEN on 2026-12-12 (`{"error":"check_failed"}`, exit 2) on
 * both `--source live` and `--source backup-copy`. The checker now initializes
 * SQLite's coordination files on its own disposable copy, so these cases must
 * reach a verdict, and the named source must stay byte-identical.
 */
describe("quiescent WAL source with no sidecars (2026-12-12 defect)", () => {
  function quiescentWalCopy(name: string): string {
    const writerPath = join(dir, `${name}.writer`);
    const writer = new Database(writerPath);
    writer.run(
      "CREATE TABLE schema_migrations (id TEXT PRIMARY KEY, filename TEXT NOT NULL UNIQUE, applied_at TEXT NOT NULL)",
    );
    writer.run("INSERT INTO schema_migrations VALUES ('a','0201_a.sql','t')");
    writer.run(
      "CREATE TABLE value_chain_link (id TEXT PRIMARY KEY, project_id TEXT, from_industry_id TEXT, to_industry_id TEXT, direction TEXT)",
    );
    writer.exec("PRAGMA journal_mode=WAL");
    writer.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    writer.close();
    const copyPath = join(dir, name);
    copyFileSync(writerPath, copyPath);
    // Pin the WAL shape on the copy. What close() leaves in header bytes 18/19
    // (SQLite file-format write/read versions; 2 = WAL) is a bundled-SQLite
    // build property, so the copy is forced to the defect shape instead of
    // inheriting it. Only the copy is touched; the writer file is left alone.
    const header = readFileSync(copyPath);
    header[18] = 2;
    header[19] = 2;
    writeFileSync(copyPath, header);
    expect(readFileSync(copyPath)[18]).toBe(2);
    expect(readFileSync(copyPath)[19]).toBe(2);
    return copyPath;
  }

  const hashOf = (p: string) => createHash("sha256").update(readFileSync(p)).digest("hex");

  /** UTC stamp in the pre-deploy-YYYYMMDD-HHMMSS.db form the age parser reads. */
  function stampNow(): string {
    const d = new Date();
    const two = (n: number) => String(n).padStart(2, "0");
    return (
      `${d.getUTCFullYear()}${two(d.getUTCMonth() + 1)}${two(d.getUTCDate())}` +
      `-${two(d.getUTCHours())}${two(d.getUTCMinutes())}${two(d.getUTCSeconds())}`
    );
  }

  function runMain(argv: string[]): { code: number; text: string } {
    const log = console.log;
    const out: string[] = [];
    console.log = (...parts: unknown[]) => out.push(parts.map(String).join(" "));
    try {
      return { code: main(argv), text: out.join("\n") };
    } finally {
      console.log = log;
    }
  }

  test("the fixture is the defect shape: WAL mode, no -wal and no -shm", () => {
    const p = quiescentWalCopy("q-shape.db");
    // Bytes 18/19 are SQLite's file-format write/read versions; 2 = WAL.
    // The helper pins them on the copy and re-reads them from disk.
    expect(readFileSync(p)[18]).toBe(2);
    expect(readFileSync(p)[19]).toBe(2);
    expect(existsSync(`${p}-wal`)).toBe(false);
    expect(existsSync(`${p}-shm`)).toBe(false);
    // No readonly-open assertion here on purpose: whether a readonly open of a
    // WAL-mode file with absent sidecars then errors is a bundled-SQLite build
    // property, not a fixture property — SQLite >= 3.22 can open it read-only
    // silently (readonly fallback), while other builds surface SQLITE_CANTOPEN
    // on the first query. That build dependence made this test green on macOS
    // and red on Ubuntu CI (run 48933760507). The fixture pins the SHAPE the
    // production defect left behind; the sibling verdict tests pin the
    // checker's behaviour on that shape.
  });

  test("--source live reaches a verdict instead of check_failed", () => {
    const p = quiescentWalCopy("q-live.db");
    const { code, text } = runMain([
      "--db",
      p,
      "--source",
      "live",
      "--migrations-dir",
      migDir,
      "--expect-target",
      "0204",
    ]);
    expect(text).not.toContain("check_failed");
    const report = JSON.parse(text) as Report;
    expect(report.verdicts.ship_0204).toBe("go");
    expect(report.meta.source).toBe("live");
    expect(exitCodeFor(report)).toBe(0);
    expect(code).toBe(0);
  });

  test("--source backup-copy without the attestation also reaches a verdict", () => {
    const p = quiescentWalCopy(`pre-deploy-${stampNow()}.db`);
    const { code, text } = runMain([
      "--db",
      p,
      "--source",
      "backup-copy",
      "--migrations-dir",
      migDir,
      "--expect-target",
      "0204",
    ]);
    expect(text).not.toContain("check_failed");
    const report = JSON.parse(text) as Report;
    expect(report.verdicts.ship_0204).toBe("go");
    expect(report.verdicts.reasons).toContain("backup_copy_not_live");
    expect(report.meta.source).toBe("backup-copy");
    expect(exitCodeFor(report)).toBe(0);
    expect(code).toBe(0);
  });

  test("the named source stays byte-identical and gains no sidecars", () => {
    const p = quiescentWalCopy("q-source.db");
    const before = hashOf(p);
    const beforeSize = statSync(p).size;
    const beforeMtime = statSync(p).mtimeMs;
    const { code } = runMain(["--db", p, "--source", "live", "--migrations-dir", migDir]);
    expect(code).toBe(0);
    expect(hashOf(p)).toBe(before);
    expect(statSync(p).size).toBe(beforeSize);
    expect(statSync(p).mtimeMs).toBe(beforeMtime);
    // The writable open that initializes coordination files must hit the copy only.
    expect(existsSync(`${p}-wal`)).toBe(false);
    expect(existsSync(`${p}-shm`)).toBe(false);
  });

  test("snapshot() initializes coordination files on the copy only", () => {
    const p = quiescentWalCopy("q-snapshot.db");
    const before = hashOf(p);
    const snap = snapshot(p);
    try {
      const read = new Database(snap.path, { readonly: true });
      expect(read.query("SELECT COUNT(*) AS n FROM schema_migrations").get()).toEqual({ n: 1 });
      read.close();
      expect(hashOf(p)).toBe(before);
      expect(existsSync(`${p}-wal`)).toBe(false);
      expect(existsSync(`${p}-shm`)).toBe(false);
    } finally {
      snap.cleanup();
    }
    expect(existsSync(snap.path)).toBe(false);
  });

  test("--verified-standalone-backup still refuses a nonempty source WAL", () => {
    const p = quiescentWalCopy("q-attested.db");
    const writer = new Database(p);
    writer.exec("PRAGMA journal_mode=WAL");
    writer.run("INSERT INTO schema_migrations VALUES ('b','0202_b.sql','t')");
    expect(statSync(`${p}-wal`).size).toBeGreaterThan(0);
    const before = hashOf(p);
    const walBefore = hashOf(`${p}-wal`);
    try {
      expect(() => snapshot(p, true)).toThrow("active_wal_not_standalone");
      const { code, text } = runMain([
        "--db",
        p,
        "--source",
        "backup-copy",
        "--verified-standalone-backup",
        "--migrations-dir",
        migDir,
      ]);
      expect(code).toBe(2);
      expect(JSON.parse(text)).toEqual({ error: "active_wal_not_standalone" });
      expect(hashOf(p)).toBe(before);
      expect(hashOf(`${p}-wal`)).toBe(walBefore);
    } finally {
      writer.close();
    }
  });

  test("a source that changes while it is copied fails closed", () => {
    const p = quiescentWalCopy("q-changed.db");
    expect(() =>
      snapshot(p, false, (from, to) => {
        copyFileSync(from, to);
        writeFileSync(from, "not the database that was copied");
      }),
    ).toThrow("source_changed_during_copy");
  });
});
