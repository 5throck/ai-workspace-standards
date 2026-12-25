// backfill-industry-name-en.ts (design 2026-12-15-industry-name-en-auto, ADR-0229): runs on a
// temp copy only, with an injected translator (no network, never the real DB).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resetDb } from "../../db/client.ts";
import { runMigrations } from "../../db/migrate.ts";
import {
  AUDIT_ACTION_BACKFILL,
  AUDIT_ACTION_ROLLBACK,
  runBackfillIndustryNameEn,
  runRollbackIndustryNameEn,
} from "../../scripts/co-newbiz/backfill-industry-name-en.ts";
import { lastAutoNameEn, NAME_EN_LLM_FILL_ACTION } from "../../app/web-next/lib/industry-name-en-suggest.ts";

const ROOT = join(import.meta.dirname, "../..");
const NOW = "2026-12-15T00:00:00.000Z";

const DICTIONARY: Record<string, string> = {
  "산업용 센서": "Operational technology (OT) security",
  "철도 신호 시스템": "Railway signaling system",
};
const translator = async (nameKo: string) => DICTIONARY[nameKo] ?? null;

let dir: string;
let dbPath: string;
let db: Database;

function seed(d: Database) {
  const ins = d.query(
    "INSERT INTO md_industry (id, ksic_code, naics_code, isic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?,?,?)",
  );
  ins.run("i-copy", null, null, null, "산업용 센서 [시연]", "산업용 센서 [시연]", NOW);
  ins.run("i-rail", null, null, null, "철도 신호 시스템", "철도 신호 시스템", NOW);
  ins.run("i-human", null, null, null, "초음파 센서", "Ultrasonic sensors", NOW);
  ins.run("i-unknown", null, null, null, "알 수 없는 산업", "알 수 없는 산업", NOW);
}
const nameEn = (id: string) =>
  (db.query("SELECT name_en FROM md_industry WHERE id = ?").get(id) as { name_en: string }).name_en;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "name-en-backfill-"));
  dbPath = join(dir, "copy.sqlite");
  resetDb();
  runMigrations(dbPath);
  resetDb();
  db = new Database(dbPath);
  db.run("PRAGMA foreign_keys = ON");
  seed(db);
});
afterAll(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("backfill-industry-name-en", () => {
  test("dry-run lists Hangul name_en candidates only, makes no LLM call and writes nothing", async () => {
    let calls = 0;
    const report = await runBackfillIndustryNameEn(db, {
      apply: false,
      now: NOW,
      translator: async () => {
        calls += 1;
        return null;
      },
    });
    expect(calls).toBe(0);
    expect(report.mode).toBe("dry-run");
    expect(report.changed).toBe(0);
    expect(report.would_change).toBeNull();
    expect(report.counts.candidates).toBe(3);
    expect(report.counts.human_set_untouched).toBe(1);
    expect(report.rows.map((r) => r.id).sort()).toEqual(["i-copy", "i-rail", "i-unknown"]);
    expect(report.rows.every((r) => r.source === "not_requested")).toBe(true);
    expect(nameEn("i-copy")).toBe("산업용 센서 [시연]");
  });

  test("dry-run --suggest previews the suggestions (tags stripped) and still writes nothing", async () => {
    const report = await runBackfillIndustryNameEn(db, { apply: false, suggest: true, now: NOW, translator });
    expect(report.would_change).toBe(2);
    expect(report.counts.unavailable).toBe(1);
    const byId = Object.fromEntries(report.rows.map((r) => [r.id, r]));
    expect(byId["i-copy"].suggested_name_en).toBe("Operational technology (OT) security");
    expect(byId["i-rail"].suggested_name_en).toBe("Railway signaling system");
    expect(byId["i-unknown"].suggested_name_en).toBeNull();
    expect(nameEn("i-rail")).toBe("철도 신호 시스템");
    expect(db.query("SELECT COUNT(*) AS n FROM audit_log WHERE action = ?").get(AUDIT_ACTION_BACKFILL)).toEqual({
      n: 0,
    });
  });

  test("apply writes validated suggestions only, keeps human-set and unavailable rows, audits, and is idempotent", async () => {
    const backupDir = join(dir, "backups");
    const first = await runBackfillIndustryNameEn(db, { apply: true, now: NOW, dbPath, backupDir, translator });
    expect(first.changed).toBe(2);
    expect(first.audits_written).toBe(3); // 2 llm_fill provenance rows + 1 summary
    expect(first.backup_file && existsSync(first.backup_file)).toBe(true);
    expect(first.manifest_file && existsSync(first.manifest_file)).toBe(true);
    expect(nameEn("i-copy")).toBe("Operational technology (OT) security");
    expect(nameEn("i-rail")).toBe("Railway signaling system");
    expect(nameEn("i-human")).toBe("Ultrasonic sensors");
    expect(nameEn("i-unknown")).toBe("알 수 없는 산업");
    expect(db.query("SELECT COUNT(*) AS n FROM audit_log WHERE action = ?").get(AUDIT_ACTION_BACKFILL)).toEqual({
      n: 1,
    });
    expect(db.query("SELECT COUNT(*) AS n FROM audit_log WHERE action = ?").get(NAME_EN_LLM_FILL_ACTION)).toEqual({
      n: 2,
    });
    // Provenance lets a later Korean rename keep following the automatic value.
    expect(lastAutoNameEn(db, "i-copy")).toBe("Operational technology (OT) security");

    // Idempotent: only the still-unavailable row is a candidate, nothing is written.
    const second = await runBackfillIndustryNameEn(db, { apply: true, now: NOW, dbPath, backupDir, translator });
    expect(second.changed).toBe(0);
    expect(second.audits_written).toBe(0);
    expect(second.counts.candidates).toBe(1);
    expect(db.query("SELECT COUNT(*) AS n FROM audit_log WHERE action = ?").get(AUDIT_ACTION_BACKFILL)).toEqual({
      n: 1,
    });

    const manifest = JSON.parse(readFileSync(first.manifest_file as string, "utf-8"));
    expect(manifest.rows.map((r: { id: string }) => r.id).sort()).toEqual(["i-copy", "i-rail"]);

    // Rollback: dry-run reports, --apply restores the recorded prior values and audits once.
    const dry = runRollbackIndustryNameEn(db, first.manifest_file as string, { apply: false, dbPath });
    expect(dry.would_change).toBe(2);
    expect(nameEn("i-rail")).toBe("Railway signaling system");
    const applied = runRollbackIndustryNameEn(db, first.manifest_file as string, { apply: true, dbPath, now: NOW });
    expect(applied.changed).toBe(2);
    expect(nameEn("i-copy")).toBe("산업용 센서 [시연]");
    expect(nameEn("i-rail")).toBe("철도 신호 시스템");
    expect(db.query("SELECT COUNT(*) AS n FROM audit_log WHERE action = ?").get(AUDIT_ACTION_ROLLBACK)).toEqual({
      n: 1,
    });
  });

  test("a human edit made after apply is never overwritten by rollback", async () => {
    db.run("DELETE FROM md_industry WHERE id IN ('i-copy','i-rail','i-unknown','i-human')");
    db.run("INSERT INTO md_industry (id, name_ko, name_en, created_at) VALUES (?,?,?,?)", [
      "i-a",
      "산업용 센서",
      "산업용 센서",
      NOW,
    ]);
    db.run("INSERT INTO md_industry (id, name_ko, name_en, created_at) VALUES (?,?,?,?)", [
      "i-b",
      "철도 신호 시스템",
      "철도 신호 시스템",
      NOW,
    ]);
    const applied = await runBackfillIndustryNameEn(db, {
      apply: true,
      now: NOW,
      dbPath,
      backupDir: join(dir, "backups2"),
      translator,
    });
    expect(applied.changed).toBe(2);
    db.run("UPDATE md_industry SET name_en = ? WHERE id = ?", ["Rail signalling (house term)", "i-b"]);
    const rolled = runRollbackIndustryNameEn(db, applied.manifest_file as string, { apply: true, dbPath, now: NOW });
    expect(rolled.changed).toBe(1);
    expect(nameEn("i-a")).toBe("산업용 센서");
    expect(nameEn("i-b")).toBe("Rail signalling (house term)");
  });

  test("a missing rollback manifest fails loudly", () => {
    expect(() => runRollbackIndustryNameEn(db, join(dir, "nope.json"), { apply: false })).toThrow(/manifest not found/);
  });
});

describe("backfill CLI — explicit targets for writes", () => {
  const run = (args: string[]) =>
    Bun.spawnSync(["bun", join(ROOT, "scripts/co-newbiz/backfill-industry-name-en.ts"), ...args], {
      cwd: ROOT,
      env: { ...process.env, CO_NEWBIZ_LLM_PROVIDER: "none" },
    });
  test("--apply without --db-path and/or --backup-dir exits non-zero and touches nothing", () => {
    const noBoth = run(["--apply"]);
    expect(noBoth.exitCode).not.toBe(0);
    expect(noBoth.stderr.toString()).toContain("--apply requires explicit --db-path and --backup-dir");
    const noBackup = run(["--apply", "--db-path", "/tmp/never-opened-name-en.sqlite"]);
    expect(noBackup.exitCode).not.toBe(0);
    expect(noBackup.stderr.toString()).toContain("--apply requires explicit --backup-dir");
    const rollback = run(["--rollback", "/tmp/m.json", "--apply"]);
    expect(rollback.exitCode).not.toBe(0);
    expect(existsSync("/tmp/never-opened-name-en.sqlite")).toBe(false);
  });
  test("a dry-run against a copy lists candidates without writes (CLI, no LLM)", () => {
    const res = run(["--dry-run", "--json", "--db-path", dbPath]);
    expect(res.exitCode).toBe(0);
    const report = JSON.parse(res.stdout.toString());
    expect(report.mode).toBe("dry-run");
    expect(report.changed).toBe(0);
  });
});
