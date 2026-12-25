// @version 1.0.0
/**
 * One-time S1 cleanup script (design 2026-12-15-s1-data-source-required-gate-design
 * D-7/D-8, DEC-20261215-06): dry-run counts (31/86/46/22/18/14/4/4), --apply
 * quarantine/reset branches, audit one per changed analysis, idempotent re-run,
 * active-run precondition, migration precondition and no deletions.
 */
import { describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { splitSqlStatements } from "../../db/migrate.ts";
import {
  INVALIDATED_BY,
  ResetUngroundedPreconditionError,
  runResetUngroundedS1,
} from "../../scripts/co-newbiz/reset-ungrounded-s1.ts";
import { DATA_SOURCE_REQUIRED_RESET_ACTION } from "../../app/web-next/lib/s1-quarantine.ts";
import { classifyStoredVersionGrounding, dataSourceRequiredErrorMessage } from "../../app/web-next/lib/s1-grounding.ts";

const DIR = join(import.meta.dirname, "..", "..", "db", "migrations");
const ALL = readdirSync(DIR)
  .filter((f) => f.endsWith(".sql"))
  .sort();
const NOW = "2026-12-15T00:00:00.000Z";

const runSql = (db: Database, sql: string) => {
  for (const s of splitSqlStatements(sql)) db.run(s);
};
const applyFile = (db: Database, f: string) => {
  const sql = readFileSync(join(DIR, f), "utf-8");
  if (sql.startsWith("-- @notransaction")) {
    runSql(db, sql);
    db.exec("PRAGMA foreign_keys = ON");
  } else {
    db.transaction(() => runSql(db, sql))();
  }
};
function migratedDb(until = "9999"): Database {
  const db = new Database(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  db.run(
    "CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, filename TEXT NOT NULL UNIQUE, applied_at TEXT NOT NULL)",
  );
  for (const f of ALL) {
    if (f > until) break;
    applyFile(db, f);
  }
  return db;
}

const groundedPayload = (n: number): string =>
  JSON.stringify({
    matrix: {
      anchor: {
        total: 10 + n,
        sources: [{ label: `Web ${n}`, sourceUrl: `https://example.com/src-${n}`, evidenceClass: "verified" }],
      },
    },
  });
const legacyNoUrlPayload = (n: number): string =>
  JSON.stringify({ matrix: { anchor: { total: 10 + n, sources: [{ label: `Legacy ${n}`, estimate: 10 }] } } });
const legacySynthesizedPayload = (n: number): string =>
  JSON.stringify({ matrix: { synthesized: true, anchor: { total: 10 + n, sources: [] } } });
const llmPriorPayload = (n: number): string =>
  JSON.stringify({
    matrix: {
      primarySource: {
        label: "LLM prior",
        url: null,
        origin: "pool",
        raw: { sizeB: 10 + n, year: 2026, sourceType: "llm_prior" },
      },
      anchor: { total: 10 + n, sources: [{ label: "LLM prior", evidenceClass: "recollection" }] },
    },
  });

function seedSnapshot(db: Database): void {
  db.run(
    "INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES ('ind-snap','99001','스냅샷 산업','Snapshot',?)",
    [NOW],
  );
  const analyses: Array<{ id: string; status: string; versions: Array<{ no: number; payload: string }> }> = [];
  const variants = [legacyNoUrlPayload, legacySynthesizedPayload, llmPriorPayload];
  let variantIdx = 0;
  const ungrounded = (n: number, ordinal: number) => variants[(variantIdx + ordinal) % variants.length](n);
  // 11 reset analyses × 1 ungrounded + 3 reset analyses × 2 ungrounded = 17 ungrounded / 14 analyses
  for (let i = 0; i < 11; i++) {
    analyses.push({ id: `a-reset-${i}`, status: "completed", versions: [{ no: 1, payload: ungrounded(i, 0) }] });
    variantIdx++;
  }
  for (let i = 0; i < 3; i++) {
    analyses.push({
      id: `a-reset2-${i}`,
      status: "completed",
      versions: [
        { no: 1, payload: ungrounded(100 + i, 0) },
        { no: 2, payload: ungrounded(100 + i, 1) },
      ],
    });
    variantIdx++;
  }
  // 4 keep-latest-grounded analyses: v1 grounded, v2 ungrounded (4 ungrounded)
  for (let i = 0; i < 4; i++) {
    analyses.push({
      id: `a-keep-${i}`,
      status: "completed",
      versions: [
        { no: 1, payload: groundedPayload(i) },
        { no: 2, payload: ungrounded(200 + i, 0) },
      ],
    });
    variantIdx++;
  }
  // 4 history-only analyses: ungrounded history [7,6,6,6]=25 + latest grounded (4 grounded)
  for (let i = 0; i < 4; i++) {
    const hist = [7, 6, 6, 6][i];
    const versions: Array<{ no: number; payload: string }> = [];
    for (let v = 1; v <= hist; v++) versions.push({ no: v, payload: ungrounded(300 + i * 10 + v, 0) });
    versions.push({ no: hist + 1, payload: groundedPayload(10 + i) });
    analyses.push({ id: `a-hist-${i}`, status: "completed", versions });
  }
  // 9 unaffected analyses, all grounded: 5×4 + 4×3 = 32 grounded
  const counts = [4, 4, 4, 4, 4, 3, 3, 3, 3];
  for (let i = 0; i < counts.length; i++) {
    const versions = Array.from({ length: counts[i] }, (_, j) => ({
      no: j + 1,
      payload: groundedPayload(50 + i * 10 + j),
    }));
    analyses.push({ id: `a-clean-${i}`, status: "completed", versions });
  }
  for (const a of analyses) {
    db.run(
      `INSERT INTO market_sizing_analysis (id, industry_id, status, current_step, methodology_version, created_by, created_at, completed_at, rerun_in_progress)
       VALUES (?,'ind-snap',?,0,'1.1.0','test',?,?,0)`,
      [a.id, a.status, NOW, a.status === "completed" ? NOW : null],
    );
    for (const v of a.versions) {
      db.run(
        `INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, created_by, created_at)
         VALUES (?,?,?,?,'test',?)`,
        [`${a.id}-v${v.no}`, a.id, v.no, v.payload, NOW],
      );
    }
  }
}

function counts(db: Database) {
  const one = (sql: string) => (db.query(sql).get() as { c: number }).c;
  return {
    analyses: one("SELECT COUNT(*) c FROM market_sizing_analysis"),
    versions: one("SELECT COUNT(*) c FROM market_sizing_version"),
    invalidated: one("SELECT COUNT(*) c FROM market_sizing_version WHERE invalidated_at IS NOT NULL"),
    dataSourceRequired: one("SELECT COUNT(*) c FROM market_sizing_analysis WHERE status = 'data_source_required'"),
    completedNotice: one(
      "SELECT COUNT(*) c FROM market_sizing_analysis WHERE status = 'completed' AND error_message LIKE '%data_source_required%'",
    ),
    activeLlmPrior: one(
      `SELECT COUNT(*) c FROM market_sizing_version
       WHERE invalidated_at IS NULL AND json_extract(payload, '$.matrix.primarySource.raw.sourceType') = 'llm_prior'`,
    ),
    audits: one(`SELECT COUNT(*) c FROM audit_log WHERE action = '${DATA_SOURCE_REQUIRED_RESET_ACTION}'`),
  };
}

describe("reset-ungrounded-s1 — dry-run", () => {
  test("writes nothing and reports the 2026-12-15 snapshot inventory counts", () => {
    const db = migratedDb();
    seedSnapshot(db);
    const before = counts(db);
    expect(before).toMatchObject({
      analyses: 31,
      versions: 86,
      invalidated: 0,
      dataSourceRequired: 0,
      completedNotice: 0,
      audits: 0,
    });
    const report = runResetUngroundedS1(db, { apply: false, dbPath: ":memory:" });
    expect(report.mode).toBe("dry-run");
    expect(report.changed).toBe(0);
    expect(report.audits_written).toBe(0);
    expect(report.counts).toEqual({
      analyses_scanned: 31,
      versions_scanned: 86,
      ungrounded_versions: 46,
      analyses_with_ungrounded: 22,
      latest_ungrounded_analyses: 18,
      reset_data_source_required: 14,
      keep_latest_grounded: 4,
      quarantined_history_only: 4,
    });
    expect(report.analyses).toHaveLength(22);
    expect(report.state.invalidated_versions_total).toBe(0);
    expect(counts(db)).toEqual(before);
  });
});

describe("reset-ungrounded-s1 — --apply", () => {
  test("quarantines 46 versions, resets 14 analyses, keeps 4 with notice, audits 22, never deletes, and is idempotent", () => {
    const db = migratedDb();
    seedSnapshot(db);
    const allBefore = db.query("SELECT id, payload FROM market_sizing_version ORDER BY id").all() as Array<{
      id: string;
      payload: string;
    }>;
    const groundedBefore = allBefore.filter((v) => classifyStoredVersionGrounding(v.payload).grounded);
    expect(groundedBefore).toHaveLength(40);
    const beforeVersionCount = counts(db).versions;

    const report = runResetUngroundedS1(db, { apply: true, dbPath: ":memory:", now: NOW });
    expect(report.mode).toBe("apply");
    expect(report.changed).toBe(22);
    expect(report.would_change).toBe(22);
    expect(report.audits_written).toBe(22);
    expect(report.state).toEqual({
      invalidated_versions_total: 46,
      data_source_required_analyses: 14,
      completed_needs_data_analyses: 4,
      active_llm_prior_primaries: 0,
    });
    const after = counts(db);
    expect(after).toMatchObject({
      analyses: 31,
      versions: beforeVersionCount,
      invalidated: 46,
      dataSourceRequired: 14,
      completedNotice: 4,
      activeLlmPrior: 0,
      audits: 22,
    });
    // branches per audit target
    const targets = db
      .query(`SELECT target FROM audit_log WHERE action = '${DATA_SOURCE_REQUIRED_RESET_ACTION}'`)
      .all() as Array<{ target: string }>;
    const suffix = (s: string) => s.split("#")[1];
    expect(targets.filter((t) => suffix(t.target) === "data_source_required")).toHaveLength(14);
    expect(targets.filter((t) => suffix(t.target) === "keep_latest_grounded")).toHaveLength(4);
    expect(targets.filter((t) => suffix(t.target) === "quarantined_history_only")).toHaveLength(4);
    for (const t of targets) expect(t.target.split("#")[0]).toMatch(/^a-/);
    // audit actor is the script
    const interim = db
      .query("SELECT DISTINCT actor_user_id AS a FROM audit_log WHERE action = ?")
      .all(DATA_SOURCE_REQUIRED_RESET_ACTION) as Array<{ a: string }>;
    expect(interim.map((x) => x.a)).toEqual([INVALIDATED_BY]);

    // 14 reset analyses: full D-5 reset state
    const resetRows = db
      .query(
        "SELECT status, current_step, completed_at, rerun_in_progress, error_message FROM market_sizing_analysis WHERE status = 'data_source_required' ORDER BY id",
      )
      .all() as Array<{
      status: string;
      current_step: number;
      completed_at: string | null;
      rerun_in_progress: number;
      error_message: string | null;
    }>;
    expect(resetRows).toHaveLength(14);
    for (const r of resetRows) {
      expect(r.current_step).toBe(0);
      expect(r.completed_at).toBeNull();
      expect(r.rerun_in_progress).toBe(0);
      expect(r.error_message?.startsWith("시장 분석 자료 필요(data_source_required)")).toBe(true);
    }
    // 4 keep analyses: completed + prefix notice
    const keepRows = db
      .query(
        "SELECT id, status, completed_at, current_step, error_message FROM market_sizing_analysis WHERE id LIKE 'a-keep-%' ORDER BY id",
      )
      .all() as Array<{
      id: string;
      status: string;
      completed_at: string | null;
      current_step: number;
      error_message: string | null;
    }>;
    expect(keepRows).toHaveLength(4);
    for (const r of keepRows) {
      expect(r.status).toBe("completed");
      expect(r.completed_at).toBe(NOW);
      expect(r.current_step).toBe(0);
      expect(r.error_message).toBe(dataSourceRequiredErrorMessage("global"));
    }
    // 4 history-only: status/error_message untouched
    const histRows = db
      .query("SELECT status, error_message FROM market_sizing_analysis WHERE id LIKE 'a-hist-%'")
      .all() as Array<{ status: string; error_message: string | null }>;
    expect(histRows).toHaveLength(4);
    for (const r of histRows) {
      expect(r.status).toBe("completed");
      expect(r.error_message).toBeNull();
    }
    // Grounded rows are untouched (payload byte-identical, invalidated_at NULL);
    // every ungrounded row is only quarantined (still present, never deleted).
    const groundedIds = new Set(groundedBefore.map((g) => g.id));
    const allAfter = db
      .query("SELECT id, payload, invalidated_at FROM market_sizing_version ORDER BY id")
      .all() as Array<{ id: string; payload: string; invalidated_at: string | null }>;
    expect(allAfter).toHaveLength(beforeVersionCount);
    const beforeById = new Map(allBefore.map((g) => [g.id, g.payload]));
    for (const row of allAfter) {
      expect(row.payload).toBe(beforeById.get(row.id)!);
      if (groundedIds.has(row.id)) expect(row.invalidated_at).toBeNull();
      else expect(row.invalidated_at).toBe(NOW);
    }
    // Quarantine columns on the 46 ungrounded rows
    const quarantined = db
      .query(
        "SELECT invalidated_at, invalidated_reason, invalidated_by FROM market_sizing_version WHERE invalidated_at IS NOT NULL",
      )
      .all() as Array<{ invalidated_at: string; invalidated_reason: string; invalidated_by: string }>;
    expect(quarantined).toHaveLength(46);
    for (const q of quarantined) {
      expect(q.invalidated_at).toBe(NOW);
      expect(q.invalidated_by).toBe(INVALIDATED_BY);
      expect(q.invalidated_reason).toBeTruthy();
    }
    // Idempotent re-run: changed 0, no new audits
    const rerun = runResetUngroundedS1(db, { apply: true, now: NOW });
    expect(rerun.changed).toBe(0);
    expect(rerun.audits_written).toBe(0);
    expect(rerun.counts.ungrounded_versions).toBe(0);
    expect(counts(db).audits).toBe(22);
    expect(counts(db).invalidated).toBe(46);
  });
});

describe("reset-ungrounded-s1 — preconditions", () => {
  test("aborts with active analysis (in_progress/pending or rerun_in_progress=1) and writes nothing", () => {
    const db = migratedDb();
    seedSnapshot(db);
    db.run("UPDATE market_sizing_analysis SET status = 'in_progress' WHERE id = 'a-clean-0'");
    const before = counts(db);
    expect(() => runResetUngroundedS1(db, { apply: true })).toThrow(ResetUngroundedPreconditionError);
    try {
      runResetUngroundedS1(db, { apply: true });
    } catch (err) {
      expect(err instanceof ResetUngroundedPreconditionError).toBe(true);
      if (err instanceof ResetUngroundedPreconditionError) expect(err.code).toBe("active_analysis");
    }
    expect(counts(db)).toEqual(before);
    db.run("UPDATE market_sizing_analysis SET status = 'completed' WHERE id = 'a-clean-0'");
    db.run("UPDATE market_sizing_analysis SET rerun_in_progress = 1 WHERE id = 'a-clean-1'");
    expect(() => runResetUngroundedS1(db, { apply: false })).toThrow(/active analysis/);
    expect(counts(db)).toEqual(before);
  });

  test("aborts when migration 0220 is not applied", () => {
    const db = migratedDb("0219");
    expect(() => runResetUngroundedS1(db, { apply: false })).toThrow(ResetUngroundedPreconditionError);
    try {
      runResetUngroundedS1(db, { apply: false });
    } catch (err) {
      if (err instanceof ResetUngroundedPreconditionError) expect(err.code).toBe("migration_missing");
      else throw err;
    }
  });
});
