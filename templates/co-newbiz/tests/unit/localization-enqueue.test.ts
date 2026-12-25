// Eager localization enqueue (ADR-0230 / design §9.2 Q1, §11.4, §12 row 8):
// after a source write one localize_artifact job is enqueued per other active
// eagerLocalization locale, idempotently; preview/non-eager locales are not
// eagerly localized; pending-field computation skips fresh and human_edited.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createLocaleConfig, type LocaleRegistry } from "../../app/web-next/i18n/config.ts";
import { localizationMemoryDb, seedVersionSourceRows, insertLocalizedRow } from "./helpers/localization-db.ts";
import {
  eagerLocalizationLocales,
  enqueueEagerLocalizationJobs,
  enqueueLocalizationJob,
  findActiveLocalizationJob,
  pendingLocalizationFields,
} from "../../app/web-next/lib/localization/enqueue.ts";

describe("eager localization jobs", () => {
  test("the default registry is request-only: no eager jobs are enqueued on a source write", () => {
    const db = localizationMemoryDb();
    const { entityId } = seedVersionSourceRows(db);
    const jobs = enqueueEagerLocalizationJobs(db, {
      entityType: "market_sizing_version",
      entityId,
      sourceLocale: "ko",
      createdBy: "market-sizing-pipeline",
    });
    expect(jobs).toEqual([]);
    expect((db.query("SELECT COUNT(*) AS n FROM execution_job").get() as { n: number }).n).toBe(0);
  });

  test("an explicitly eager locale config still enqueues one job per other active eager locale and is idempotent", () => {
    const db = localizationMemoryDb();
    const { entityId } = seedVersionSourceRows(db);
    const base = JSON.parse(
      readFileSync(join(import.meta.dirname, "../../app/web-next/i18n/locales.json"), "utf8"),
    ) as LocaleRegistry;
    const eagerConfig = createLocaleConfig({
      ...base,
      locales: base.locales.map((entry) => ({ ...entry, eagerLocalization: entry.code !== "ko" })),
    });
    const jobs = enqueueEagerLocalizationJobs(db, {
      entityType: "market_sizing_version",
      entityId,
      sourceLocale: "ko",
      createdBy: "market-sizing-pipeline",
      config: eagerConfig,
    });
    expect(jobs).toHaveLength(2);
    expect(jobs.map((j) => j.reused)).toEqual([false, false]);
    for (const job of jobs) {
      const row = db.query("SELECT * FROM execution_job WHERE id = ?").get(job.job.id) as {
        kind: string;
        resource_class: string;
        payload_json: string;
        timeout_sec: number;
        created_by: string;
      };
      expect(row.kind).toBe("localize_artifact");
      expect(row.resource_class).toBe("llm");
      expect(row.timeout_sec).toBe(900);
      expect(row.created_by).toBe("market-sizing-pipeline");
      const payload = JSON.parse(row.payload_json) as Record<string, unknown>;
      const targetLocale = (JSON.parse(row.payload_json) as { targetLocale: string }).targetLocale;
      expect(payload).toEqual({
        entityType: "market_sizing_version",
        entityId,
        targetLocale,
        requestedBy: "market-sizing-pipeline",
        outputLocale: "ko",
      });
    }
    expect(jobs.map((j) => JSON.parse(j.job.payload_json).targetLocale)).toEqual(["en", "ja"]);
    const again = enqueueEagerLocalizationJobs(db, {
      entityType: "market_sizing_version",
      entityId,
      sourceLocale: "ko",
      createdBy: "market-sizing-pipeline",
      config: eagerConfig,
    });
    expect(again).toHaveLength(2);
    expect(again.map((j) => j.reused)).toEqual([true, true]);
    expect(again.map((j) => j.job.id)).toEqual(jobs.map((j) => j.job.id));
    expect(
      (db.query("SELECT COUNT(*) AS n FROM execution_job WHERE kind = 'localize_artifact'").get() as { n: number }).n,
    ).toBe(2);
    expect(findActiveLocalizationJob(db, "market_sizing_version", entityId, "en")?.id).toBe(jobs[0]!.job.id);
    expect(findActiveLocalizationJob(db, "market_sizing_version", entityId, "ja")?.id).toBe(jobs[1]!.job.id);
  });

  test("source locale en enqueues ko and ja when eager config is enabled; a preview locale is not eagerly localized (§11.4)", () => {
    expect(eagerLocalizationLocales("en")).toEqual([]);
    const base = JSON.parse(
      readFileSync(join(import.meta.dirname, "../../app/web-next/i18n/locales.json"), "utf8"),
    ) as LocaleRegistry;
    const jaEntry = base.locales.find((entry) => entry.code === "ja");
    expect(jaEntry?.status).toBe("active");
    expect(jaEntry?.eagerLocalization).toBe(false);
    const eagerConfig = createLocaleConfig({
      ...base,
      locales: base.locales.map((entry) => ({ ...entry, eagerLocalization: true })),
    });
    expect(eagerLocalizationLocales("en", eagerConfig)).toEqual(["ko", "ja"]);
    // Preview variants are never eager targets even if the flag stays on.
    const previewConfig = createLocaleConfig({
      ...base,
      locales: base.locales.map((entry) =>
        entry.code === "ja"
          ? { ...entry, status: "preview" as const, eagerLocalization: true }
          : { ...entry, eagerLocalization: true },
      ),
    });
    expect(eagerLocalizationLocales("en", previewConfig)).toEqual(["ko"]);
    const db = localizationMemoryDb();
    const { entityId } = seedVersionSourceRows(db);
    const jobs = enqueueEagerLocalizationJobs(db, {
      entityType: "market_sizing_version",
      entityId,
      sourceLocale: "ko",
      createdBy: "test",
      config: eagerConfig,
    });
    expect(jobs.map((j) => JSON.parse(j.job.payload_json).targetLocale)).toEqual(["en", "ja"]);
  });

  test("pendingLocalizationFields skips fresh matching rows and human_edited rows", () => {
    const db = localizationMemoryDb();
    const { entityId } = seedVersionSourceRows(db);
    const sourceRows = db
      .query(
        "SELECT field_path, content_hash FROM localized_content WHERE entity_id = ? AND locale = 'ko' AND is_source = 1 ORDER BY field_path",
      )
      .all(entityId) as Array<{ field_path: string; content_hash: string }>;
    expect(sourceRows.length).toBeGreaterThan(1);
    const [freshPath, humanPath] = [sourceRows[0]!.field_path, sourceRows[1]!.field_path];
    insertLocalizedRow(db, {
      entityId,
      fieldPath: freshPath,
      locale: "en",
      content: "Fresh translation",
      status: "fresh",
      sourceHash: sourceRows[0]!.content_hash,
    });
    insertLocalizedRow(db, {
      entityId,
      fieldPath: humanPath,
      locale: "en",
      content: "Human edit",
      provenance: "human_edited",
      status: "fresh",
      sourceHash: "stale-source-hash",
    });
    const pending = pendingLocalizationFields(db, "market_sizing_version", entityId, "en");
    expect(pending).not.toContain(freshPath);
    expect(pending).not.toContain(humanPath);
    expect(pending.length).toBe(sourceRows.length - 2);
    expect(pendingLocalizationFields(db, "market_sizing_version", entityId, "ko")).toEqual([]);
    expect(() =>
      enqueueLocalizationJob(db, {
        entityType: "unknown_entity",
        entityId,
        targetLocale: "en",
        createdBy: "test",
      }),
    ).toThrow(/unknown entityType/);
  });
});
