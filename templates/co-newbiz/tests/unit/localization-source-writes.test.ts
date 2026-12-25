// localized_content source-row writes (design 2026-12-16-llm-output-locale
// §7.3, §7.6): fields/hashes/locale/provenance, same-transaction rollback, the
// unique current-row index, and no rows for deterministic ProseRef fields.
import { describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { splitSqlStatements } from "../../db/migrate.ts";
import { prose } from "../../app/web-next/lib/localization/prose.ts";
import {
  buildLocalizedSourceRows,
  insertLocalizedSourceRows,
  withLocalizedSourceRows,
} from "../../app/web-next/lib/localization/source-writes.ts";

const MIGRATION_SQL = readFileSync(
  join(import.meta.dirname, "..", "..", "db", "migrations", "0225_localized_content.sql"),
  "utf-8",
);
const NOW = "2026-12-16T00:00:00.000Z";

function freshDb(): Database {
  const db = new Database(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  db.run("CREATE TABLE app_user (id TEXT PRIMARY KEY NOT NULL, user_id TEXT)");
  db.run("CREATE TABLE market_sizing_analysis (id TEXT PRIMARY KEY NOT NULL)");
  for (const statement of splitSqlStatements(MIGRATION_SQL)) db.run(statement);
  db.run("INSERT INTO md_locale (code, status, synced_at) VALUES ('ko','active',?), ('en','active',?)", [NOW, NOW]);
  return db;
}

function fixturePayload() {
  return {
    stepSummaries: [{ step: 1, summary: "English summary", pendingInputs: [prose("payload.s1.pending.hops")] }],
    matrix: {
      chainDirection: { position: "midstream", note: "Value-chain note", relatedIndustries: [] },
      consistency: { tolerance: prose("payload.s1.tolerance.same_source") },
      limitations: ["English limitation", prose("payload.s1.limitations.anchor_unset")],
      anchor: {
        sources: [
          { label: "S", estimate: 1, status: "consensus", note: [prose("payload.s1.source_note.web_extract_note")] },
        ],
        total: 1,
      },
    },
    meta: { outputLocale: "en" },
  };
}

describe("buildLocalizedSourceRows", () => {
  test("extracts manifest narrative fields with sha256 content hashes and source fields", () => {
    const rows = buildLocalizedSourceRows({
      entityType: "market_sizing_version",
      entityId: "v1",
      payload: fixturePayload(),
      locale: "en",
      createdBy: "market-sizing-pipeline",
      createdAt: NOW,
    });
    expect(rows.map((r) => r.field_path).sort()).toEqual([
      "/matrix/chainDirection/note",
      "/matrix/limitations/0",
      "/stepSummaries/0/summary",
    ]);
    for (const row of rows) {
      expect(row.entity_type).toBe("market_sizing_version");
      expect(row.entity_id).toBe("v1");
      expect(row.locale).toBe("en");
      expect(row.is_source).toBe(1);
      expect(row.provenance).toBe("generated");
      expect(row.status).toBe("fresh");
      expect(row.content_hash).toBe(createHash("sha256").update(row.content, "utf8").digest("hex"));
      expect(row.source_hash).toBe(row.content_hash);
      expect(row.created_by).toBe("market-sizing-pipeline");
      expect(row.created_at).toBe(NOW);
      expect(row.llm_call_id).toBeNull();
      expect(row.id.length).toBeGreaterThanOrEqual(20);
    }
    expect(rows.find((r) => r.field_path === "/stepSummaries/0/summary")?.prompt_key).toBe("s1.sizing_summarize");
    expect(rows.some((r) => r.field_path.includes("tolerance"))).toBe(false);
    expect(rows.some((r) => r.field_path.includes("pendingInputs"))).toBe(false);
  });

  test("missing/unknown locale falls back to the default locale; explicit locale is honoured", () => {
    expect(
      buildLocalizedSourceRows({
        entityType: "market_sizing_version",
        entityId: "v1",
        payload: fixturePayload(),
        createdAt: NOW,
        createdBy: "u",
      })[0].locale,
    ).toBe("ko");
    expect(
      buildLocalizedSourceRows({
        entityType: "market_sizing_version",
        entityId: "v1",
        payload: fixturePayload(),
        locale: "fr",
        createdAt: NOW,
        createdBy: "u",
      })[0].locale,
    ).toBe("ko");
    expect(
      buildLocalizedSourceRows({
        entityType: "market_sizing_version",
        entityId: "v1",
        payload: fixturePayload(),
        locale: "en",
        createdAt: NOW,
        createdBy: "u",
      })[0].locale,
    ).toBe("en");
  });
});

describe("insertLocalizedSourceRows + transaction semantics", () => {
  test("writes rows in the caller transaction with the exact schema columns and ensures md_locale", () => {
    const db = freshDb();
    db.run("DELETE FROM md_locale");
    const inserted = db.transaction(() => {
      db.run("INSERT INTO app_user (id, user_id) VALUES ('u','alice')");
      return insertLocalizedSourceRows(db, {
        entityType: "market_sizing_version",
        entityId: "v1",
        payload: fixturePayload(),
        locale: "en",
        createdBy: "user:alice",
        createdAt: NOW,
      });
    })();
    expect(inserted).toHaveLength(3);
    const stored = db
      .query(
        "SELECT id, entity_type, entity_id, field_path, locale, content, is_source, provenance, status, source_hash, content_hash, prompt_key, llm_call_id, created_by, created_at, superseded_at, superseded_by FROM localized_content ORDER BY field_path",
      )
      .all() as Array<Record<string, unknown>>;
    expect(stored).toHaveLength(3);
    for (const row of stored) {
      expect(row.locale).toBe("en");
      expect(row.is_source).toBe(1);
      expect(row.provenance).toBe("generated");
      expect(row.status).toBe("fresh");
      expect(row.superseded_at).toBeNull();
      expect(row.superseded_by).toBeNull();
    }
    expect(db.query("SELECT code, status FROM md_locale ORDER BY code").all()).toEqual([
      { code: "en", status: "active" },
    ]);
  });

  test("A failure inside the transaction rolls back both the parent row and source rows", () => {
    const db = freshDb();
    db.run("CREATE TABLE parent_versions (id TEXT PRIMARY KEY)");
    expect(() =>
      withLocalizedSourceRows(
        db,
        {
          entityType: "market_sizing_version",
          entityId: "v1",
          payload: fixturePayload(),
          locale: "ko",
          createdBy: "system",
          createdAt: NOW,
        },
        () => {
          db.run("INSERT INTO parent_versions (id) VALUES ('v1')");
          throw new Error("boom after source rows");
        },
      ),
    ).toThrow("boom after source rows");
    expect(db.query("SELECT COUNT(*) AS n FROM localized_content").get()).toEqual({ n: 0 });
    expect(db.query("SELECT COUNT(*) AS n FROM parent_versions").get()).toEqual({ n: 0 });
  });

  test("a source-row insert failure rolls back the version row (same transaction)", () => {
    const db = freshDb();
    db.run("CREATE TABLE parent_versions (id TEXT PRIMARY KEY)");
    // Abort the third localized_content row to prove the parent insert rolls back.
    db.run(`CREATE TRIGGER fail_second BEFORE INSERT ON localized_content
            WHEN NEW.field_path = '/stepSummaries/0/summary'
            BEGIN SELECT RAISE(ABORT, 'simulated localized_content failure'); END`);
    expect(() =>
      withLocalizedSourceRows(
        db,
        {
          entityType: "market_sizing_version",
          entityId: "v1",
          payload: fixturePayload(),
          locale: "ko",
          createdBy: "system",
          createdAt: NOW,
        },
        () => {
          db.run("INSERT INTO parent_versions (id) VALUES ('v1')");
          return "v1";
        },
      ),
    ).toThrow("simulated localized_content failure");
    expect(db.query("SELECT COUNT(*) AS n FROM parent_versions").get()).toEqual({ n: 0 });
    expect(db.query("SELECT COUNT(*) AS n FROM localized_content").get()).toEqual({ n: 0 });
  });

  test("the partial unique index allows only one current row per entity/field/locale", () => {
    const db = freshDb();
    insertLocalizedSourceRows(db, {
      entityType: "market_sizing_version",
      entityId: "v1",
      payload: fixturePayload(),
      locale: "ko",
      createdBy: "system",
      createdAt: NOW,
    });
    expect(() =>
      insertLocalizedSourceRows(db, {
        entityType: "market_sizing_version",
        entityId: "v1",
        payload: fixturePayload(),
        locale: "ko",
        createdBy: "system",
        createdAt: NOW,
      }),
    ).toThrow(/UNIQUE constraint failed/);
  });

  test("narrative-only rows: deterministic ProseRef payload writes zero rows", () => {
    const db = freshDb();
    const rows = insertLocalizedSourceRows(db, {
      entityType: "market_sizing_version",
      entityId: "v-det",
      payload: {
        stepSummaries: [
          {
            step: 1,
            summary: "",
            summaryCodes: [prose("payload.s1.summary.fallback", { industry: "i", title: "t" })],
            pendingInputs: [prose("payload.s1.pending.hops")],
          },
        ],
        matrix: {
          consistency: { tolerance: prose("payload.s1.tolerance.same_source") },
          limitations: [prose("payload.s1.limitations.anchor_unset")],
        },
      },
      locale: "en",
      createdBy: "system",
      createdAt: NOW,
    });
    expect(rows).toEqual([]);
    expect(db.query("SELECT COUNT(*) AS n FROM localized_content").get()).toEqual({ n: 0 });
  });
});
