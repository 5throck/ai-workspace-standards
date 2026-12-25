// @version 1.0.0
/**
 * localize-backfill (ADR-0230 / design 2026-12-16-llm-output-locale §9.4,
 * §12 row 10): registry validation, dry-run counts/cost with no writes, real
 * batch enqueue (execution_job tokenCap/batchId/audit), fake-executor
 * execution with fresh/human_edited skip, resume after token cap, validator
 * failure no-write, and CLI parsing/validation. No live DB and no live LLM.
 */
import { afterEach, describe, expect, test } from "bun:test";
import type { Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  localizationMemoryDb,
  seedVersionSourceRows,
  insertLocalizedRow,
  LOCALIZATION_TEST_NOW,
} from "./helpers/localization-db.ts";
import { localizedFields } from "../../app/web-next/lib/localization/manifest.ts";
import {
  LOCALIZATION_PROMPT_KEY,
  runLocalizeArtifact,
  type LocalizeDeps,
} from "../../app/web-next/lib/localization/job.ts";
import { loadCurrentLocalizedRows } from "../../app/web-next/lib/localization/read.ts";
import { renderPrompt } from "../../app/web-next/lib/prompts.ts";
import { estimateTokens, setPricingTableForTests } from "../../app/web-next/lib/llm-usage.ts";
import { NonRetryableJobError, claimJobById, completeJob } from "../../app/web-next/lib/execution-jobs.ts";
import { sha256Hex } from "../../app/web-next/lib/localization/source-writes.ts";
import {
  AUDIT_ACTION_ENQUEUE,
  BACKFILL_ACTOR,
  CONSOLE_SAMPLE_PREREQUISITE,
  parseArgs,
  runLocalizeBackfill,
  validateEntity,
  validateTargetLocale,
} from "../../scripts/co-newbiz/localize-backfill.ts";

const ROOT = join(import.meta.dirname, "../..");
const NOW = "2026-12-16T00:00:00.000Z";

const TRANSLATION_MAP: Record<string, string> = {
  "/matrix/competitive/players/0/note/params/note": "Player note",
  "/matrix/competitive/structure": "Competitive structure",
  "/matrix/chainDirection/note": "Value-chain explanation",
  "/matrix/limitations/0": "Limitation explanation",
  "/stepSummaries/0/summary": "Market size grew 12.5% [U1] [[needs_verification]] https://example.com/a — KSIC 2611.",
};

function makeDb(): Database {
  const db = localizationMemoryDb();
  db.run(
    "CREATE TABLE audit_log (id TEXT PRIMARY KEY NOT NULL, actor_user_id TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL, created_at TEXT NOT NULL)",
  );
  return db;
}

function auditCount(db: Database, action: string): number {
  return (db.query("SELECT COUNT(*) AS n FROM audit_log WHERE action = ?").get(action) as { n: number }).n;
}

function queuedJobs(db: Database) {
  return db.query("SELECT * FROM execution_job WHERE status = 'queued' ORDER BY created_at, id").all() as Array<{
    id: string;
    kind: string;
    resource_class: string;
    payload_json: string;
    created_by: string;
    status: string;
  }>;
}

function targetRows(db: Database, entityId: string, locale: string) {
  return db
    .query(
      `SELECT id, field_path, content, is_source, provenance, status, source_hash, content_hash,
              prompt_key, llm_call_id, created_by, created_at
       FROM localized_content WHERE entity_type = 'market_sizing_version' AND entity_id = ? AND locale = ?
       ORDER BY field_path`,
    )
    .all(entityId, locale) as Array<Record<string, unknown>>;
}

function parseMapFromUser(messages: Array<{ role: string; content: string }>): Record<string, string> {
  const user = messages.find((m) => m.role === "user")?.content ?? "";
  const start = user.indexOf("{");
  const end = user.lastIndexOf("}");
  return JSON.parse(user.slice(start, end + 1)) as Record<string, string>;
}

function fakeCall(options: { replyFor?: (map: Record<string, string>) => string } = {}) {
  const calls: Array<{ keys: string[]; agentOp?: unknown }> = [];
  const callLlm: LocalizeDeps["callLlm"] = async (messages, opts) => {
    const map = parseMapFromUser(messages);
    calls.push({ keys: Object.keys(map).sort(), agentOp: opts.agent.detail });
    if (options.replyFor) {
      return {
        text: options.replyFor(map),
        usage: {
          inputTokens: 10,
          outputTokens: 5,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          model: "test",
          provider: "test",
        },
        callId: `call-${calls.length}`,
      };
    }
    const out: Record<string, string> = {};
    for (const key of Object.keys(map)) out[key] = TRANSLATION_MAP[key] ?? `Translated ${key}`;
    return {
      text: JSON.stringify(out),
      usage: {
        inputTokens: 10,
        outputTokens: 5,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        model: "test",
        provider: "test",
      },
      callId: `call-${calls.length}`,
    };
  };
  return { calls, callLlm };
}

async function processQueuedJobs(db: Database, callLlm: LocalizeDeps["callLlm"]) {
  const jobs = queuedJobs(db);
  const results = [];
  for (const job of jobs) {
    const claimed = claimJobById(db, job.id, { worker: "test" });
    if (!claimed) continue;
    const payload = JSON.parse(claimed.payload_json) as unknown;
    const result = await runLocalizeArtifact(
      payload,
      { db, job: { id: claimed.id, created_by: claimed.created_by } },
      { callLlm, now: () => LOCALIZATION_TEST_NOW },
    );
    completeJob(db, claimed.id, result);
    results.push(result);
  }
  return results;
}

afterEach(() => {
  setPricingTableForTests(null);
});

describe("parseArgs / validation", () => {
  test("parses flags and rejects malformed values", () => {
    expect(parseArgs(["--locale", "en", "--entity", "market_sizing_version", "--dry-run"])).toEqual({
      locale: "en",
      entity: "market_sizing_version",
      dryRun: true,
      json: false,
    });
    expect(parseArgs(["--locale", "en", "--entity", "market_sizing_version", "--token-cap", "250", "--json"])).toEqual({
      locale: "en",
      entity: "market_sizing_version",
      dryRun: false,
      tokenCap: 250,
      json: true,
    });
    expect(parseArgs(["--help"]).help).toBe(true);
    expect(() => parseArgs(["--locale"])).toThrow("--locale requires a locale code");
    expect(() => parseArgs(["--entity"])).toThrow("--entity requires a manifest entity type");
    expect(() => parseArgs(["--db-path"])).toThrow("--db-path requires a path");
    expect(() => parseArgs(["--token-cap"])).toThrow("positive integer");
    expect(() => parseArgs(["--token-cap", "0"])).toThrow("positive integer");
    expect(() => parseArgs(["--token-cap", "1.5"])).toThrow("positive integer");
    expect(() => parseArgs(["--wat"])).toThrow("unknown argument");
  });

  test("validates the locale against the registry and the entity against the manifest", () => {
    expect(validateTargetLocale("en").code).toBe("en");
    expect(validateTargetLocale("ko").status).toBe("active");
    expect(() => validateTargetLocale(undefined)).toThrow("--locale is required");
    expect(() => validateTargetLocale("zz")).toThrow("unsupported target locale");
    expect(validateEntity("market_sizing_version")).toBe("market_sizing_version");
    expect(() => validateEntity(undefined)).toThrow("--entity is required");
    expect(() => validateEntity("unknown_entity")).toThrow("unknown entity type");
  });
});

describe("localize-backfill dry-run", () => {
  test("reports counts/characters/token+null-cost estimate and writes no rows, jobs, audit or md_locale changes", () => {
    const db = makeDb();
    seedVersionSourceRows(db, { entityId: "ver-a" });
    seedVersionSourceRows(db, { entityId: "ver-b" });
    const sourceCount = (
      db.query("SELECT COUNT(*) AS n FROM localized_content WHERE locale = 'ko' AND is_source = 1").get() as {
        n: number;
      }
    ).n;
    const sourceChars = (
      db
        .query(
          "SELECT COALESCE(SUM(LENGTH(content)),0) AS n FROM localized_content WHERE locale = 'ko' AND is_source = 1",
        )
        .get() as { n: number }
    ).n;
    const syncedBefore = JSON.stringify(db.query("SELECT code, status, synced_at FROM md_locale ORDER BY code").all());

    const report = runLocalizeBackfill(db, {
      locale: "en",
      entity: "market_sizing_version",
      dryRun: true,
      now: NOW,
      model: null,
    });
    expect(report.mode).toBe("dry-run");
    expect(report.locale).toBe("en");
    expect(report.locale_status).toBe("active");
    expect(report.locale_row_present).toBe(true);
    expect(report.counts.entities_total).toBe(2);
    expect(report.counts.entities_pending).toBe(2);
    expect(report.counts.fields_pending).toBe(sourceCount);
    expect(report.counts.characters_pending).toBe(sourceChars);
    expect(report.estimate.prompt_key).toBe(LOCALIZATION_PROMPT_KEY);
    expect(report.estimate.model).toBeNull();
    expect(report.estimate.input_tokens).toBeGreaterThan(0);
    expect(report.estimate.total_tokens).toBe(report.estimate.input_tokens + report.estimate.output_tokens);
    expect(report.estimate.estimated_cost_usd).toBeNull();
    expect(report.estimate.formula).toContain("CO_NEWBIZ_LLM_MODEL");
    expect(report.jobs_queued).toBe(0);
    expect(report.jobs_reused).toBe(0);
    expect(report.audits_written).toBe(0);
    expect(queuedJobs(db)).toHaveLength(0);
    expect(auditCount(db, AUDIT_ACTION_ENQUEUE)).toBe(0);
    expect(targetRows(db, "ver-a", "en")).toHaveLength(0);
    expect(JSON.stringify(db.query("SELECT code, status, synced_at FROM md_locale ORDER BY code").all())).toBe(
      syncedBefore,
    );
    db.close();
  });

  test("computes cost from config/llm-pricing.yaml when a model is supplied", () => {
    const db = makeDb();
    seedVersionSourceRows(db, { entityId: "ver-cost" });
    setPricingTableForTests({ "claude-sonnet-4-5": { input: 3, output: 15 } });
    const report = runLocalizeBackfill(db, {
      locale: "en",
      entity: "market_sizing_version",
      dryRun: true,
      now: NOW,
      model: "claude-sonnet-4-5",
    });
    const expected = (report.estimate.input_tokens * 3 + report.estimate.output_tokens * 15) / 1_000_000;
    expect(report.estimate.model).toBe("claude-sonnet-4-5");
    expect(report.estimate.estimated_cost_usd).toBeCloseTo(expected, 10);
    db.close();
  });

  test("counts skipped fresh, human_edited and source-locale fields", () => {
    const db = makeDb();
    const { entityId, payload } = seedVersionSourceRows(db, { entityId: "ver-skip" });
    const sourceFields = localizedFields("market_sizing_version", payload);
    const byPath = new Map(sourceFields.map((f) => [f.path, f.text]));
    insertLocalizedRow(db, {
      entityId,
      fieldPath: "/matrix/limitations/0",
      locale: "en",
      content: "Already translated",
      status: "fresh",
      sourceHash: sha256(byPath.get("/matrix/limitations/0") as string),
      createdAt: NOW,
    });
    insertLocalizedRow(db, {
      entityId,
      fieldPath: "/matrix/chainDirection/note",
      locale: "en",
      content: "Human edit",
      provenance: "human_edited",
      status: "fresh",
      sourceHash: "old",
      createdAt: NOW,
    });
    const report = runLocalizeBackfill(db, {
      locale: "en",
      entity: "market_sizing_version",
      dryRun: true,
      now: NOW,
      model: null,
    });
    expect(report.counts.fields_skipped_fresh).toBe(1);
    expect(report.counts.fields_skipped_human_edited).toBe(1);
    expect(report.counts.fields_pending).toBe(sourceFields.length - 2);

    const same = runLocalizeBackfill(db, {
      locale: "ko",
      entity: "market_sizing_version",
      dryRun: true,
      now: NOW,
      model: null,
    });
    expect(same.counts.fields_skipped_source_locale).toBe(sourceFields.length);
    expect(same.counts.fields_pending).toBe(0);
    expect(same.counts.entities_pending).toBe(0);
    db.close();
  });

  test("reports locale_row_present=false for a missing md_locale row without writing it", () => {
    const db = makeDb();
    db.run("DELETE FROM md_locale WHERE code = 'en'");
    seedVersionSourceRows(db, { entityId: "ver-missing-locale" });
    const report = runLocalizeBackfill(db, {
      locale: "en",
      entity: "market_sizing_version",
      dryRun: true,
      now: NOW,
      model: null,
    });
    expect(report.locale_row_present).toBe(false);
    expect(db.query("SELECT code FROM md_locale WHERE code = 'en'").get()).toBeNull();
    db.close();
  });
});

describe("localize-backfill real batch", () => {
  test("enqueues resumable localize_artifact jobs with tokenCap/batchId, syncs locale row, audits once, reuses active jobs", () => {
    const db = makeDb();
    db.run("DELETE FROM md_locale WHERE code = 'en'");
    const { entityId } = seedVersionSourceRows(db, { entityId: "ver-apply" });
    const sourceCount = (
      db.query("SELECT COUNT(*) AS n FROM localized_content WHERE entity_id = ? AND is_source = 1").get(entityId) as {
        n: number;
      }
    ).n;

    const report = runLocalizeBackfill(db, {
      locale: "en",
      entity: "market_sizing_version",
      dryRun: false,
      now: NOW,
      model: null,
    });
    expect(report.mode).toBe("apply");
    expect(report.locale_row_present).toBe(true);
    expect(
      (db.query("SELECT code, status FROM md_locale WHERE code = 'en'").get() as { code: string; status: string }) ??
        null,
    ).toEqual({ code: "en", status: "active" });
    expect(report.counts.entities_selected).toBe(1);
    expect(report.counts.fields_pending).toBe(sourceCount);
    expect(report.jobs_queued).toBe(1);
    expect(report.jobs_reused).toBe(0);
    expect(report.audits_written).toBe(1);
    expect(report.batch_id).toBeTruthy();
    expect(auditCount(db, AUDIT_ACTION_ENQUEUE)).toBe(1);
    const audit = db
      .query("SELECT actor_user_id, action, target FROM audit_log WHERE action = ?")
      .get(AUDIT_ACTION_ENQUEUE) as { actor_user_id: string; action: string; target: string };
    expect(audit.actor_user_id).toBe(BACKFILL_ACTOR);
    expect(audit.target).toContain("locale=en");
    expect(audit.target).toContain("entity=market_sizing_version");

    const jobs = queuedJobs(db);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.kind).toBe("localize_artifact");
    expect(jobs[0]!.resource_class).toBe("llm");
    expect(jobs[0]!.created_by).toBe(BACKFILL_ACTOR);
    const payload = JSON.parse(jobs[0]!.payload_json) as {
      entityType: string;
      entityId: string;
      targetLocale: string;
      fields: string[];
      tokenCap: number;
      batchId: string;
    };
    expect(payload.entityType).toBe("market_sizing_version");
    expect(payload.entityId).toBe(entityId);
    expect(payload.targetLocale).toBe("en");
    expect(payload.fields).toHaveLength(sourceCount);
    expect(payload.tokenCap).toBeGreaterThan(0);
    expect(report.batch_id).not.toBeNull();
    expect(payload.batchId).toBe(String(report.batch_id));

    // Active queued job is reused; no duplicate job and no second audit.
    const reused = runLocalizeBackfill(db, {
      locale: "en",
      entity: "market_sizing_version",
      dryRun: false,
      now: NOW,
      model: null,
    });
    expect(reused.jobs_queued).toBe(0);
    expect(reused.jobs_reused).toBe(1);
    expect(reused.audits_written).toBe(0);
    expect(queuedJobs(db)).toHaveLength(1);
    expect(auditCount(db, AUDIT_ACTION_ENQUEUE)).toBe(1);
    db.close();
  });

  test("fake executor translates queued jobs; fresh/human_edited rows are protected and rerun enqueues nothing", async () => {
    const db = makeDb();
    const { entityId, payload } = seedVersionSourceRows(db, { entityId: "ver-run" });
    const fields = localizedFields("market_sizing_version", payload);
    const sourceByPath = new Map(fields.map((f) => [f.path, f.text]));
    insertLocalizedRow(db, {
      entityId,
      fieldPath: "/matrix/limitations/0",
      locale: "en",
      content: "Existing fresh translation",
      provenance: "machine_translated",
      status: "fresh",
      sourceHash: sha256(sourceByPath.get("/matrix/limitations/0") as string),
      createdBy: "earlier-job",
      createdAt: NOW,
    });
    insertLocalizedRow(db, {
      entityId,
      fieldPath: "/matrix/chainDirection/note",
      locale: "en",
      content: "Human edited translation",
      provenance: "human_edited",
      status: "fresh",
      sourceHash: "stale-source-hash",
      createdBy: "person-1",
      createdAt: NOW,
    });

    const report = runLocalizeBackfill(db, {
      locale: "en",
      entity: "market_sizing_version",
      dryRun: false,
      now: NOW,
      model: null,
    });
    expect(report.counts.fields_skipped_fresh).toBe(1);
    expect(report.counts.fields_skipped_human_edited).toBe(1);
    expect(report.counts.fields_pending).toBe(fields.length - 2);
    expect(report.jobs_queued).toBe(1);
    const payloadJob = JSON.parse(queuedJobs(db)[0]!.payload_json) as { fields: string[] };
    expect(payloadJob.fields.sort()).toEqual(
      fields
        .map((f) => f.path)
        .filter((p) => p !== "/matrix/limitations/0" && p !== "/matrix/chainDirection/note")
        .sort(),
    );

    const { calls, callLlm } = fakeCall();
    const results = await processQueuedJobs(db, callLlm);
    expect(results).toHaveLength(1);
    expect(results[0]!.translated).toHaveLength(fields.length - 2);
    expect(calls).toHaveLength(1);

    const enRows = targetRows(db, entityId, "en");
    const byPath = new Map(enRows.map((r) => [r.field_path as string, r]));
    expect(byPath.get("/matrix/limitations/0")!.content).toBe("Existing fresh translation");
    expect(byPath.get("/matrix/limitations/0")!.created_by).toBe("earlier-job");
    expect(byPath.get("/matrix/chainDirection/note")!.content).toBe("Human edited translation");
    expect(byPath.get("/matrix/chainDirection/note")!.provenance).toBe("human_edited");
    expect(byPath.get("/matrix/chainDirection/note")!.created_by).toBe("person-1");
    const translatedRow = byPath.get("/stepSummaries/0/summary")!;
    expect(translatedRow.provenance).toBe("machine_translated");
    expect(translatedRow.is_source).toBe(0);
    expect(translatedRow.status).toBe("fresh");
    expect(translatedRow.prompt_key).toBe("i18n.localize_fields");
    expect(translatedRow.created_by).toBe("localization-job");
    expect(translatedRow.llm_call_id).toBe("call-1");
    expect(translatedRow.source_hash).toBe(sha256(sourceByPath.get("/stepSummaries/0/summary") as string));

    const beforeJobs = (db.query("SELECT COUNT(*) AS n FROM execution_job").get() as { n: number }).n;
    const rerun = runLocalizeBackfill(db, {
      locale: "en",
      entity: "market_sizing_version",
      dryRun: false,
      now: NOW,
      model: null,
    });
    expect(rerun.counts.fields_pending).toBe(0);
    expect(rerun.counts.entities_pending).toBe(0);
    expect(rerun.jobs_queued).toBe(0);
    expect(rerun.jobs_reused).toBe(0);
    expect(auditCount(db, AUDIT_ACTION_ENQUEUE)).toBe(1);
    expect((db.query("SELECT COUNT(*) AS n FROM execution_job").get() as { n: number }).n).toBe(beforeJobs);
    db.close();
  });

  test("token cap selects a partial batch and is resumable across runs until every field is fresh", async () => {
    const db = makeDb();
    const { entityId } = seedVersionSourceRows(db, { entityId: "ver-cap" });
    const rows = loadCurrentLocalizedRows(db, "market_sizing_version", entityId)
      .filter((row) => row.is_source === 1 && row.locale === "ko")
      .sort((a, b) => a.field_path.localeCompare(b.field_path));
    const first = rows[0]!;
    const firstMap = { [first.field_path]: first.content };
    const renderedFirst = renderPrompt(LOCALIZATION_PROMPT_KEY, {
      outputLocale: "en",
      params: { fields: JSON.stringify(firstMap) },
    });
    const firstEstimate =
      estimateTokens(renderedFirst.messages.map((m) => m.content).join("\n")) +
      estimateTokens(JSON.stringify(firstMap)) * 2 +
      100;
    const fullMap = Object.fromEntries(rows.map((r) => [r.field_path, r.content]));
    const renderedFull = renderPrompt(LOCALIZATION_PROMPT_KEY, {
      outputLocale: "en",
      params: { fields: JSON.stringify(fullMap) },
    });
    const fullEstimate =
      estimateTokens(renderedFull.messages.map((m) => m.content).join("\n")) +
      estimateTokens(JSON.stringify(fullMap)) * 2 +
      100;
    expect(fullEstimate).toBeGreaterThan(firstEstimate);

    const capped = runLocalizeBackfill(db, {
      locale: "en",
      entity: "market_sizing_version",
      dryRun: false,
      tokenCap: firstEstimate,
      now: NOW,
      model: null,
    });
    expect(capped.token_cap).toBe(firstEstimate);
    expect(capped.counts.entities_selected).toBe(1);
    expect(capped.jobs_queued).toBe(1);
    const jobPayload = JSON.parse(queuedJobs(db)[0]!.payload_json) as { tokenCap: number };
    expect(jobPayload.tokenCap).toBe(firstEstimate);

    const { callLlm } = fakeCall();
    const firstRun = await processQueuedJobs(db, callLlm);
    expect(firstRun).toHaveLength(1);
    expect(firstRun[0]!.translated.length).toBeGreaterThanOrEqual(1);
    expect(firstRun[0]!.translated.length).toBeLessThan(rows.length);
    expect(firstRun[0]!.deferred.length).toBeGreaterThan(0);
    expect(firstRun[0]!.tokenCapHit).toBe(true);
    const afterFirst = targetRows(db, entityId, "en");
    expect(afterFirst).toHaveLength(firstRun[0]!.translated.length);

    // Resume: a second batch enqueues only the deferred fields (fresh rows are skipped).
    const resumed = runLocalizeBackfill(db, {
      locale: "en",
      entity: "market_sizing_version",
      dryRun: false,
      now: NOW,
      model: null,
    });
    expect(resumed.counts.fields_pending).toBe(rows.length - afterFirst.length);
    expect(resumed.counts.entities_pending).toBe(1);
    expect(resumed.jobs_queued).toBe(1);
    expect(auditCount(db, AUDIT_ACTION_ENQUEUE)).toBe(2);
    const secondPayload = JSON.parse(queuedJobs(db)[0]!.payload_json) as { fields: string[] };
    expect(secondPayload.fields).toHaveLength(rows.length - afterFirst.length);
    const secondRun = await processQueuedJobs(db, callLlm);
    expect(secondRun[0]!.deferred).toEqual([]);
    expect(targetRows(db, entityId, "en")).toHaveLength(rows.length);

    const done = runLocalizeBackfill(db, {
      locale: "en",
      entity: "market_sizing_version",
      dryRun: false,
      now: NOW,
      model: null,
    });
    expect(done.counts.fields_pending).toBe(0);
    expect(done.jobs_queued).toBe(0);
    expect(auditCount(db, AUDIT_ACTION_ENQUEUE)).toBe(2);
    db.close();
  });

  test("validator failure (retry also invalid) writes no target rows", async () => {
    const db = makeDb();
    const { entityId } = seedVersionSourceRows(db, { entityId: "ver-invalid" });
    const report = runLocalizeBackfill(db, {
      locale: "en",
      entity: "market_sizing_version",
      dryRun: false,
      now: NOW,
      model: null,
    });
    expect(report.jobs_queued).toBe(1);
    const job = queuedJobs(db)[0]!;
    const claimed = claimJobById(db, job.id, { worker: "test" });
    const { calls, callLlm } = fakeCall({ replyFor: () => JSON.stringify({ "wrong/path": "Text" }) });
    await expect(
      runLocalizeArtifact(
        JSON.parse(claimed!.payload_json),
        { db, job: { id: claimed!.id, created_by: claimed!.created_by } },
        { callLlm, now: () => LOCALIZATION_TEST_NOW },
      ),
    ).rejects.toThrow(NonRetryableJobError);
    expect(calls).toHaveLength(2);
    expect(targetRows(db, entityId, "en")).toHaveLength(0);
    db.close();
  });

  test("unknown/retired locale is refused before any write or job", () => {
    const db = makeDb();
    const { entityId } = seedVersionSourceRows(db, { entityId: "ver-invalid-locale" });
    const auditBefore = auditCount(db, AUDIT_ACTION_ENQUEUE);
    expect(() =>
      runLocalizeBackfill(db, { locale: "zz", entity: "market_sizing_version", dryRun: false, now: NOW }),
    ).toThrow("unsupported target locale");
    expect(() =>
      runLocalizeBackfill(db, { locale: "ko-retired", entity: "market_sizing_version", dryRun: false, now: NOW }),
    ).toThrow("unsupported target locale");
    expect(queuedJobs(db)).toHaveLength(0);
    expect(auditCount(db, AUDIT_ACTION_ENQUEUE)).toBe(auditBefore);
    expect(targetRows(db, entityId, "zz")).toHaveLength(0);
    db.close();
  });
});

describe("localize-backfill CLI", () => {
  const run = (args: string[]) =>
    Bun.spawnSync(["bun", join(ROOT, "scripts/co-newbiz/localize-backfill.ts"), ...args], {
      cwd: ROOT,
      env: { ...process.env, CO_NEWBIZ_DB_PATH: "/tmp/never-opened-localize-backfill.sqlite" },
    });

  test("--help documents the console dry-run prerequisite and exits 0", () => {
    const res = run(["--help"]);
    expect(res.exitCode).toBe(0);
    const out = res.stdout.toString();
    expect(out).toContain("Flow Console");
    expect(out).toContain(CONSOLE_SAMPLE_PREREQUISITE.slice(0, 30));
    expect(out).toContain("--token-cap");
  });

  test("invalid locale/entity/missing args exit non-zero before opening the DB", () => {
    const badLocale = run([
      "--locale",
      "zz",
      "--entity",
      "market_sizing_version",
      "--dry-run",
      "--db-path",
      "/tmp/never-opened-localize-backfill.sqlite",
    ]);
    expect(badLocale.exitCode).not.toBe(0);
    expect(badLocale.stderr.toString()).toContain("unsupported target locale");
    const badEntity = run([
      "--locale",
      "en",
      "--entity",
      "nope",
      "--dry-run",
      "--db-path",
      "/tmp/never-opened-localize-backfill.sqlite",
    ]);
    expect(badEntity.exitCode).not.toBe(0);
    expect(badEntity.stderr.toString()).toContain("unknown entity type");
    const missingLocale = run(["--entity", "market_sizing_version", "--dry-run"]);
    expect(missingLocale.exitCode).not.toBe(0);
    expect(missingLocale.stderr.toString()).toContain("--locale is required");
    expect(existsSync("/tmp/never-opened-localize-backfill.sqlite")).toBe(false);
  });
});

function sha256(text: string): string {
  return sha256Hex(text);
}
