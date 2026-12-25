// Localization request workflow server foundation (design
// 2026-12-21-localization-request-workflow §2/§4/§5/§6): request metadata on
// `_localization`, job status, batch fail-closed guards and gate readiness.
import { describe, expect, test } from "bun:test";
import type { Database } from "bun:sqlite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { localizationMemoryDb, seedVersionSourceRows, insertLocalizedRow } from "./helpers/localization-db.ts";
import { insertLocalizedSourceRows } from "../../app/web-next/lib/localization/source-writes.ts";
import { overlayLocalized } from "../../app/web-next/lib/localization/read.ts";
import { localizationRequestState, sanitizeLocalizationJobError } from "../../app/web-next/lib/localization/status.ts";
import { submitJob } from "../../app/web-next/lib/execution-jobs.ts";
import {
  LocalizationBatchPolicyError,
  LocalizationBatchValidationError,
  normalizeBatchItems,
  requestLocalizationBatch,
} from "../../app/web-next/lib/localization/request-batch.ts";
import { LocalizationBudgetExhaustedError } from "../../app/web-next/lib/localization/budget.ts";
import { gateLocalizationReadiness } from "../../app/web-next/lib/localization/gate-readiness.ts";
import { createLocaleConfig } from "../../app/web-next/i18n/config.ts";
import { enqueueLocalizationJob } from "../../app/web-next/lib/localization/enqueue.ts";

function addAuditAndBudget(db: Database): void {
  db.run(
    "CREATE TABLE audit_log (id TEXT PRIMARY KEY NOT NULL, actor_user_id TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL, created_at TEXT NOT NULL)",
  );
  db.run(`CREATE TABLE llm_call_log (
    id TEXT PRIMARY KEY,
    agent_key TEXT NOT NULL,
    purpose TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT 'llm',
    created_by TEXT NOT NULL DEFAULT 'test',
    created_at TEXT NOT NULL,
    input_tokens INTEGER,
    output_tokens INTEGER,
    cache_read_tokens INTEGER,
    cache_write_tokens INTEGER,
    cost_usd REAL
  )`);
}

function addPolicyTables(db: Database): void {
  db.run(
    "CREATE TABLE opportunity (id TEXT PRIMARY KEY, project_id TEXT, sizing_analysis_id TEXT, sizing_version_id TEXT)",
  );
  db.run("CREATE TABLE md_project (id TEXT PRIMARY KEY, source_opportunity_id TEXT)");
  db.run("CREATE TABLE market_sizing_version (id TEXT PRIMARY KEY, analysis_id TEXT)");
  db.run("CREATE TABLE project_classification (project_id TEXT PRIMARY KEY, mnpi_flag INTEGER NOT NULL DEFAULT 0)");
  db.run(
    "CREATE TABLE project_member (project_id TEXT NOT NULL, user_id TEXT NOT NULL, revoked_at TEXT, PRIMARY KEY (project_id, user_id))",
  );
  db.run("CREATE TABLE project_checklist_item_custom (id TEXT PRIMARY KEY, project_id TEXT NOT NULL)");
  db.run("INSERT INTO app_user (id, user_id) VALUES ('u-1', 'analyst-1')");
}

describe("localization request metadata and status", () => {
  test("overlay attaches request target/fields and latest job state; human_edited rows are excluded", () => {
    const db = localizationMemoryDb();
    addBudgetAndAuditless(db);
    const { entityId, payload } = seedVersionSourceRows(db);
    const rows = db
      .query(
        "SELECT field_path, content_hash FROM localized_content WHERE entity_id = ? AND locale = 'ko' AND is_source = 1 ORDER BY field_path",
      )
      .all(entityId) as Array<{ field_path: string; content_hash: string }>;
    const humanPath = rows[0]!.field_path;
    insertLocalizedRow(db, {
      entityId,
      fieldPath: humanPath,
      locale: "en",
      content: "Human edit",
      provenance: "human_edited",
      status: "fresh",
      sourceHash: rows[0]!.content_hash,
    });

    const first = overlayLocalized(payload, "market_sizing_version", entityId, "en", { db });
    const req = first._localization?.request;
    expect(req?.entityType).toBe("market_sizing_version");
    expect(req?.entityId).toBe(entityId);
    expect(req?.locale).toBe("en");
    expect(req?.state).toBe("idle");
    expect(req?.fields).not.toContain(humanPath);
    expect(req?.fields.length).toBe(rows.length - 1);

    const job = submitJob(db, {
      kind: "localize_artifact",
      payload: { entityType: "market_sizing_version", entityId, targetLocale: "en" },
      resourceClass: "llm",
      createdBy: "analyst-1",
    });
    const queued = overlayLocalized(payload, "market_sizing_version", entityId, "en", { db });
    expect(queued._localization?.request).toMatchObject({ state: "queued", jobId: job.id });
    db.run("UPDATE execution_job SET status = 'running', updated_at = '2026-12-21T01:00:00.000Z' WHERE id = ?", [
      job.id,
    ]);
    expect(
      overlayLocalized(payload, "market_sizing_version", entityId, "en", { db })._localization?.request?.state,
    ).toBe("running");
    db.run("UPDATE execution_job SET status = 'failed', error = 'job timeout (30s)' WHERE id = ?", [job.id]);
    expect(
      overlayLocalized(payload, "market_sizing_version", entityId, "en", { db })._localization?.request,
    ).toMatchObject({
      state: "failed",
      jobId: job.id,
      errorCode: "timeout",
    });
    db.run("UPDATE execution_job SET status = 'failed', error = 'secret provider body: key=abc' WHERE id = ?", [
      job.id,
    ]);
    expect(
      overlayLocalized(payload, "market_sizing_version", entityId, "en", { db })._localization?.request?.errorCode,
    ).toBe("job_failed");
  });

  test("requestState ignores other kinds/entities and sanitizes failures", () => {
    const db = localizationMemoryDb();
    expect(localizationRequestState(db, "market_sizing_version", "missing", "en").state).toBe("idle");
    const job = submitJob(db, {
      kind: "localize_artifact",
      payload: { entityType: "market_sizing_version", entityId: "v1", target_locale: "ja" },
      resourceClass: "llm",
      createdBy: "test",
    });
    submitJob(db, {
      kind: "market_size.rerun",
      payload: { entityType: "market_sizing_version", entityId: "v1" },
      resourceClass: "llm",
      createdBy: "test",
    });
    expect(localizationRequestState(db, "market_sizing_version", "v1", "ja")).toMatchObject({
      state: "queued",
      jobId: job.id,
      errorCode: null,
    });
    expect(localizationRequestState(db, "market_sizing_version", "v1", "en").state).toBe("idle");
    expect(sanitizeLocalizationJobError("no source rows for x")).toBe("localization_source_missing");
    expect(sanitizeLocalizationJobError("validation failed after retry")).toBe("validation_failed");
    expect(sanitizeLocalizationJobError("anything else")).toBe("job_failed");
  });
});

function addBudgetAndAuditless(db: Database): void {
  // Overlay tests need no extra tables; execution_job is already created by the fixture.
  db.run("SELECT 1");
}

describe("localization batch request helper", () => {
  test("validates, coalesces duplicates, enqueues jobs and writes one batch audit", () => {
    const db = localizationMemoryDb();
    addAuditAndBudget(db);
    const { entityId: a } = seedVersionSourceRows(db, { entityId: "ver-batch-a" });
    const { entityId: b } = seedVersionSourceRows(db, { entityId: "ver-batch-b" });
    expect(() => normalizeBatchItems([])).toThrow(LocalizationBatchValidationError);
    expect(() =>
      normalizeBatchItems(
        Array.from({ length: 51 }, () => ({ entityType: "market_sizing_version", entityId: "x", locale: "en" })),
      ),
    ).toThrow(/at most 50/);
    expect(() => normalizeBatchItems([{ entityType: "nope", entityId: "x", locale: "en" }])).toThrow(/manifest/);
    expect(() => normalizeBatchItems([{ entityType: "market_sizing_version", entityId: "x", locale: "zz" }])).toThrow(
      /locale/,
    );
    const coalesced = normalizeBatchItems([
      { entityType: "market_sizing_version", entityId: "x", locale: "en", fields: ["/a"] },
      { entityType: "market_sizing_version", entityId: "x", locale: "en", fields: ["/b"] },
    ]);
    expect(coalesced).toHaveLength(1);
    expect(coalesced[0]!.fields).toEqual(["/a", "/b"]);

    const result = requestLocalizationBatch(
      db,
      "analyst-1",
      [
        { entityType: "market_sizing_version", entityId: a, locale: "en" },
        { entityType: "market_sizing_version", entityId: b, locale: "ja" },
        { entityType: "market_sizing_version", entityId: "missing-source", locale: "en" },
      ],
      { outputLocale: "ko" },
    );
    expect(result.totals).toEqual({ queued: 2, reused: 0, up_to_date: 0, skipped: 1 });
    expect(result.results.find((r) => r.entityId === "missing-source")).toMatchObject({
      status: "skipped",
      code: "localization_source_missing",
    });
    expect(
      (db.query("SELECT COUNT(*) AS n FROM execution_job WHERE kind = 'localize_artifact'").get() as { n: number }).n,
    ).toBe(2);
    const audits = db.query("SELECT action, target FROM audit_log").all() as Array<{ action: string; target: string }>;
    expect(audits).toHaveLength(1);
    expect(audits[0]!.action).toBe("localization.request.batch");
    expect(audits[0]!.target).toContain("queued=2");
    expect(audits[0]!.target).not.toContain("시장");

    const again = requestLocalizationBatch(
      db,
      "analyst-1",
      [
        { entityType: "market_sizing_version", entityId: a, locale: "en" },
        { entityType: "market_sizing_version", entityId: b, locale: "ja" },
      ],
      { outputLocale: "ko" },
    );
    expect(again.totals.reused).toBe(2);
    expect(again.totals.queued).toBe(0);
    expect((db.query("SELECT COUNT(*) AS n FROM audit_log").get() as { n: number }).n).toBe(1);
  });

  test("fail-closed: one policy refusal or an exhausted budget enqueues no job", () => {
    const db = localizationMemoryDb();
    addAuditAndBudget(db);
    addPolicyTables(db);
    const { entityId: normal } = seedVersionSourceRows(db, { entityId: "ver-batch-policy-normal" });
    db.run("INSERT INTO project_checklist_item_custom (id, project_id) VALUES ('mnpi-1', 'proj-mnpi')");
    db.run("INSERT INTO project_classification (project_id, mnpi_flag) VALUES ('proj-mnpi', 1)");
    insertLocalizedSourceRows(db, {
      entityType: "project_checklist_item_custom",
      entityId: "mnpi-1",
      payload: { item_label: "항목", rationale: "사유" },
      locale: "ko",
      createdBy: "test",
      createdAt: "2026-12-16T00:00:00.000Z",
    });
    expect(() =>
      requestLocalizationBatch(db, "analyst-1", [
        { entityType: "market_sizing_version", entityId: normal, locale: "en" },
        { entityType: "project_checklist_item_custom", entityId: "mnpi-1", locale: "en" },
      ]),
    ).toThrow(LocalizationBatchPolicyError);
    expect((db.query("SELECT COUNT(*) AS n FROM execution_job").get() as { n: number }).n).toBe(0);

    db.run(
      "INSERT INTO llm_call_log (id, agent_key, created_at, cost_usd) VALUES ('spend', 'i18n-specialist', ?, 25)",
      [new Date().toISOString()],
    );
    expect(() =>
      requestLocalizationBatch(db, "analyst-1", [
        { entityType: "market_sizing_version", entityId: normal, locale: "en" },
      ]),
    ).toThrow(LocalizationBudgetExhaustedError);
    expect((db.query("SELECT COUNT(*) AS n FROM execution_job").get() as { n: number }).n).toBe(0);
  });
});

describe("gate localization readiness", () => {
  test("reports missing active-locale translations for in-scope opportunity artifacts and tracks queued state", () => {
    const db = localizationMemoryDb();
    addPolicyTables(db);
    db.run(
      "INSERT INTO opportunity (id, project_id, sizing_analysis_id, sizing_version_id) VALUES ('opp-1', NULL, NULL, NULL)",
    );
    insertLocalizedSourceRows(db, {
      entityType: "opportunity",
      entityId: "opp-1",
      payload: { rationale: "근거 설명", synergy_rationale: "시너지 근거" },
      locale: "ko",
      createdBy: "test",
      createdAt: "2026-12-16T00:00:00.000Z",
    });
    const config = createLocaleConfig(JSON.parse(JSON.stringify(defaultRegistry())));

    const before = gateLocalizationReadiness(db, "opportunity", "opp-1", "screening", { config });
    expect(before.mode).toBe("advisory");
    expect(before.items.map((i) => i.locale).sort()).toEqual(["en", "ja"]);
    expect(before.totals.missing_fields).toBeGreaterThan(0);
    expect(before.totals.entities).toBe(1);
    expect(before.locales.map((l) => l.locale).sort()).toEqual(["en", "ja"]);
    expect(JSON.stringify(before)).not.toContain("근거 설명");

    enqueueLocalizationJob(db, {
      entityType: "opportunity",
      entityId: "opp-1",
      targetLocale: "en",
      createdBy: "analyst-1",
    });
    const queued = gateLocalizationReadiness(db, "opportunity", "opp-1", "screening", { config });
    expect(queued.items.find((i) => i.locale === "en")?.state).toBe("queued");
    expect(queued.items.find((i) => i.locale === "ja")?.state).toBe("idle");
    expect(queued.totals.queued).toBe(1);
    // Unrelated opportunity artifacts are not included.
    insertLocalizedSourceRows(db, {
      entityType: "opportunity",
      entityId: "opp-2",
      payload: { rationale: "다른 기회 근거", synergy_rationale: "다른 시너지" },
      locale: "ko",
      createdBy: "test",
      createdAt: "2026-12-16T00:00:00.000Z",
    });
    db.run(
      "INSERT INTO opportunity (id, project_id, sizing_analysis_id, sizing_version_id) VALUES ('opp-2', NULL, NULL, NULL)",
    );
    const scoped = gateLocalizationReadiness(db, "opportunity", "opp-1", "screening", { config });
    expect(scoped.items.every((i) => i.entityId === "opp-1")).toBe(true);
  });

  test("suppresses readiness for MNPI-flagged scopes (no request button/audit noise)", () => {
    const db = localizationMemoryDb();
    addPolicyTables(db);
    db.run("INSERT INTO project_classification (project_id, mnpi_flag) VALUES ('proj-mnpi-gate', 1)");
    db.run("INSERT INTO project_checklist_item_custom (id, project_id) VALUES ('custom-mnpi-gate', 'proj-mnpi-gate')");
    insertLocalizedSourceRows(db, {
      entityType: "project_checklist_item_custom",
      entityId: "custom-mnpi-gate",
      payload: { item_label: "항목", rationale: "사유" },
      locale: "ko",
      createdBy: "test",
      createdAt: "2026-12-16T00:00:00.000Z",
    });
    const readiness = gateLocalizationReadiness(db, "project", "proj-mnpi-gate", "dd");
    expect(readiness.excluded_reason).toBe("mnpi");
    expect(readiness.items).toEqual([]);
    expect(readiness.totals).toMatchObject({ entities: 0, missing_fields: 0, source_missing: 0 });
    expect(readiness.locales).toEqual([]);
  });
});

function defaultRegistry(): Record<string, unknown> {
  return JSON.parse(readFileSync(join(import.meta.dirname, "../../app/web-next/i18n/locales.json"), "utf8")) as Record<
    string,
    unknown
  >;
}
