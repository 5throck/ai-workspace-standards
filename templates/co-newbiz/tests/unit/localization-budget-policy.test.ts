// OD-1 localization budget caps and policy guards (ADR-0237 decisions 6 & 8,
// design 2026-12-19-multilingual-coverage §12.2-§12.3, §13.1.15 & §13.1.13):
// monthly USD/token caps, enqueue/worker enforcement, MNPI exclusion,
// requester project-membership checks at enqueue and execution, eager
// exclusion, and backfill skip.
import { describe, expect, test } from "bun:test";
import type { Database } from "bun:sqlite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { localizationMemoryDb, LOCALIZATION_TEST_NOW } from "./helpers/localization-db.ts";
import { createLocaleConfig, type LocaleRegistry } from "../../app/web-next/i18n/config.ts";
import { insertLocalizedSourceRows } from "../../app/web-next/lib/localization/source-writes.ts";
import {
  DEFAULT_LOCALIZATION_MONTHLY_TOKEN_CAP,
  DEFAULT_LOCALIZATION_MONTHLY_USD_CAP,
  LocalizationBudgetExhaustedError,
  localizationBudgetExhausted,
  localizationBudgetStatus,
  localizationMonthlyCaps,
} from "../../app/web-next/lib/localization/budget.ts";
import {
  LocalizationPolicyError,
  assertLocalizationPolicy,
  localizationPolicyCheck,
} from "../../app/web-next/lib/localization/scope.ts";
import { enqueueEagerLocalizationJobs, enqueueLocalizationJob } from "../../app/web-next/lib/localization/enqueue.ts";
import { runLocalizeArtifact } from "../../app/web-next/lib/localization/job.ts";
import { NonRetryableJobError, submitJob } from "../../app/web-next/lib/execution-jobs.ts";
import { runJobWorker } from "../../scripts/co-newbiz/job-worker.ts";
import { runLocalizeBackfill } from "../../scripts/co-newbiz/localize-backfill.ts";

const ACTOR = "analyst-1";

const baseRegistry = JSON.parse(
  readFileSync(join(import.meta.dirname, "../../app/web-next/i18n/locales.json"), "utf8"),
) as LocaleRegistry;
// Explicit eager config used only to exercise the eager-enqueue guard seams;
// the production default registry is request-only (all eager flags false).
const EAGER_TEST_CONFIG = createLocaleConfig({
  ...baseRegistry,
  locales: baseRegistry.locales.map((entry) => ({ ...entry, eagerLocalization: true })),
});

function nowParts(): { iso: string; month: string } {
  const iso = new Date().toISOString();
  return { iso, month: iso.slice(0, 7) };
}

function priorMonthIso(): string {
  const d = new Date();
  d.setUTCMonth(d.getUTCMonth() - 1);
  return d.toISOString();
}

function addBudgetTables(db: Database): void {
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
    cost_usd REAL,
    ok INTEGER NOT NULL DEFAULT 1,
    is_dry_run INTEGER NOT NULL DEFAULT 0,
    model TEXT,
    provider TEXT,
    project_id TEXT,
    function_name TEXT
  )`);
}

function insertLlmRow(
  db: Database,
  row: {
    id: string;
    agentKey?: string;
    createdAt: string;
    costUsd?: number | null;
    inputTokens?: number;
    outputTokens?: number;
  },
): void {
  db.run(
    `INSERT INTO llm_call_log
       (id, agent_key, created_at, cost_usd, input_tokens, output_tokens)
     VALUES (?,?,?,?,?,?)`,
    [
      row.id,
      row.agentKey ?? "i18n-specialist",
      row.createdAt,
      row.costUsd ?? null,
      row.inputTokens ?? 0,
      row.outputTokens ?? 0,
    ],
  );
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
  db.run("INSERT INTO app_user (id, user_id) VALUES ('u-analyst-1', ?)", [ACTOR]);
}

function seedProjectEntity(
  db: Database,
  args: { entityId: string; projectId: string; mnpi?: boolean; source?: boolean },
): void {
  db.run("INSERT OR IGNORE INTO md_project (id, source_opportunity_id) VALUES (?, NULL)", [args.projectId]);
  db.run("INSERT OR REPLACE INTO project_classification (project_id, mnpi_flag) VALUES (?, ?)", [
    args.projectId,
    args.mnpi ? 1 : 0,
  ]);
  db.run("INSERT INTO project_checklist_item_custom (id, project_id) VALUES (?, ?)", [args.entityId, args.projectId]);
  if (args.source) {
    insertLocalizedSourceRows(db, {
      entityType: "project_checklist_item_custom",
      entityId: args.entityId,
      payload: { item_label: `항목 ${args.entityId}`, rationale: `사유 ${args.entityId}` },
      locale: "ko",
      createdBy: "test-source",
      createdAt: LOCALIZATION_TEST_NOW,
    });
  }
}

function grantMembership(db: Database, projectId: string, userId = ACTOR, revokedAt: string | null = null): void {
  db.run("INSERT OR REPLACE INTO project_member (project_id, user_id, revoked_at) VALUES (?,?,?)", [
    projectId,
    userId,
    revokedAt,
  ]);
}

describe("localization monthly budget caps", () => {
  test("defaults are 25 USD and 2,000,000 tokens per month; env overrides apply", () => {
    expect(DEFAULT_LOCALIZATION_MONTHLY_USD_CAP).toBe(25);
    expect(DEFAULT_LOCALIZATION_MONTHLY_TOKEN_CAP).toBe(2_000_000);
    expect(localizationMonthlyCaps({})).toEqual({ usdCap: 25, tokenCap: 2_000_000 });
    expect(
      localizationMonthlyCaps({ LOCALIZATION_MONTHLY_USD_CAP: "10", LOCALIZATION_MONTHLY_TOKEN_CAP: "5000" }),
    ).toEqual({ usdCap: 10, tokenCap: 5000 });
    expect(localizationMonthlyCaps({ LOCALIZATION_MONTHLY_USD_CAP: "not-a-number" })).toEqual({
      usdCap: 25,
      tokenCap: 2_000_000,
    });
  });

  test("status sums only current-month i18n-specialist rows: priced cost in USD, unpriced rows by tokens", () => {
    const db = localizationMemoryDb();
    addBudgetTables(db);
    const { month } = nowParts();
    const current = new Date().toISOString();
    insertLlmRow(db, { id: "l1", createdAt: current, costUsd: 10 });
    insertLlmRow(db, { id: "l2", createdAt: current, costUsd: null, inputTokens: 1_000_000, outputTokens: 500_000 });
    insertLlmRow(db, { id: "other-agent", agentKey: "financial-analyst", createdAt: current, costUsd: 99 });
    insertLlmRow(db, { id: "prev-month", createdAt: priorMonthIso(), costUsd: 30 });

    const status = localizationBudgetStatus(db, { now: current, env: {} });
    expect(status.month).toBe(month);
    expect(status.usdSpent).toBe(10);
    expect(status.unpricedTokens).toBe(1_500_000);
    expect(status.exhausted).toBe(false);
    expect(status.reason).toBeNull();
    expect(localizationBudgetExhausted(db, { now: current, env: {} })).toBe(false);

    const usdCap = localizationBudgetStatus(db, {
      now: current,
      env: { LOCALIZATION_MONTHLY_USD_CAP: "5", LOCALIZATION_MONTHLY_TOKEN_CAP: "2000000" },
    });
    expect(usdCap.exhausted).toBe(true);
    expect(usdCap.reason).toBe("usd_cap");

    const tokenCap = localizationBudgetStatus(db, {
      now: current,
      env: { LOCALIZATION_MONTHLY_USD_CAP: "25", LOCALIZATION_MONTHLY_TOKEN_CAP: "1000000" },
    });
    expect(tokenCap.exhausted).toBe(true);
    expect(tokenCap.reason).toBe("token_cap");
  });

  test("enqueue refuses with LocalizationBudgetExhaustedError and writes no job when the cap is reached", () => {
    const db = localizationMemoryDb();
    addBudgetTables(db);
    insertLlmRow(db, { id: "spend", createdAt: new Date().toISOString(), costUsd: 25 });
    expect(() =>
      enqueueLocalizationJob(db, {
        entityType: "market_sizing_version",
        entityId: "ver-blocked",
        targetLocale: "en",
        createdBy: "market-sizing-pipeline",
      }),
    ).toThrow(LocalizationBudgetExhaustedError);
    const jobs = db.query("SELECT COUNT(*) AS n FROM execution_job").get() as { n: number };
    expect(jobs.n).toBe(0);
    expect(
      enqueueEagerLocalizationJobs(db, {
        entityType: "market_sizing_version",
        entityId: "ver-blocked-eager",
        sourceLocale: "ko",
        createdBy: "market-sizing-pipeline",
        config: EAGER_TEST_CONFIG,
      }),
    ).toEqual([]);
    expect((db.query("SELECT COUNT(*) AS n FROM execution_job").get() as { n: number }).n).toBe(0);
  });

  test("an unpriced model exhausts the token cap instead of an estimated USD cap", () => {
    const db = localizationMemoryDb();
    addBudgetTables(db);
    insertLlmRow(db, {
      id: "unpriced",
      createdAt: new Date().toISOString(),
      costUsd: null,
      inputTokens: 1_200_000,
      outputTokens: 800_000,
    });
    const status = localizationBudgetStatus(db, { env: {} });
    expect(status.usdSpent).toBe(0);
    expect(status.unpricedTokens).toBe(2_000_000);
    expect(status.reason).toBe("token_cap");
    expect(() =>
      enqueueLocalizationJob(db, {
        entityType: "market_sizing_version",
        entityId: "ver-unpriced-blocked",
        targetLocale: "en",
        createdBy: "test",
      }),
    ).toThrow(LocalizationBudgetExhaustedError);
  });

  test("job-worker leaves localize_artifact jobs queued on budget exhaustion without claiming or calling the handler", async () => {
    const db = localizationMemoryDb();
    addBudgetTables(db);
    insertLlmRow(db, { id: "spend", createdAt: new Date().toISOString(), costUsd: 25 });
    const localize = submitJob(db, {
      kind: "localize_artifact",
      payload: {},
      resourceClass: "llm",
      createdBy: "test",
    });
    const other = submitJob(db, {
      kind: "market-sizing.rerun",
      payload: {},
      resourceClass: "llm",
      createdBy: "test",
    });
    const calls: string[] = [];
    const getHandler = (kind: string) => ({
      key: kind,
      resourceClass: "llm" as const,
      timeoutSec: 30,
      run: async () => {
        calls.push(kind);
        return { ok: true, usageTokens: 1 };
      },
    });
    const blocked = await runJobWorker({
      db,
      loop: true,
      resourceClass: "llm",
      kinds: ["localize_artifact"],
      maxJobs: 10,
      maxSeconds: 60,
      staleReclaimSec: 3600,
      loadEnv: false,
      workerId: "budget-test",
      getHandler,
    });
    expect(blocked.claimed).toBe(0);
    expect(blocked.stoppedBy).toBe("budget_exhausted");
    expect(blocked.exitCode).toBe(0);
    expect(blocked.remainingQueued).toBe(1);
    expect(calls).toEqual([]);
    const localizeRow = db
      .query("SELECT status, attempt, locked_by FROM execution_job WHERE id = ?")
      .get(localize.id) as { status: string; attempt: number; locked_by: string | null };
    expect(localizeRow).toEqual({ status: "queued", attempt: 0, locked_by: null });

    // A drain filtered to a non-localization kind is not blocked by the translation budget.
    const otherRun = await runJobWorker({
      db,
      loop: false,
      resourceClass: "llm",
      kinds: ["market-sizing.rerun"],
      maxJobs: 10,
      maxSeconds: 60,
      staleReclaimSec: 3600,
      loadEnv: false,
      workerId: "budget-test-other",
      getHandler,
    });
    expect(otherRun.stoppedBy).toBe("single");
    expect(otherRun.claimed).toBe(1);
    expect(calls).toEqual(["market-sizing.rerun"]);
    expect((db.query("SELECT status FROM execution_job WHERE id = ?").get(other.id) as { status: string }).status).toBe(
      "succeeded",
    );
  });

  test("an unfiltered drain keeps processing non-localization jobs and blocks only localize_artifact", async () => {
    const db = localizationMemoryDb();
    addBudgetTables(db);
    insertLlmRow(db, { id: "spend2", createdAt: new Date().toISOString(), costUsd: 25 });
    const localize = submitJob(db, {
      kind: "localize_artifact",
      payload: {},
      resourceClass: "llm",
      createdBy: "test",
    });
    const market = submitJob(db, {
      kind: "market-sizing.rerun",
      payload: {},
      resourceClass: "llm",
      createdBy: "test",
    });
    const calls: string[] = [];
    const getHandler = (kind: string) => ({
      key: kind,
      resourceClass: "llm" as const,
      timeoutSec: 30,
      run: async () => {
        calls.push(kind);
        return { ok: true, usageTokens: 1 };
      },
    });
    const summary = await runJobWorker({
      db,
      loop: true,
      resourceClass: "llm",
      maxJobs: 10,
      maxSeconds: 60,
      staleReclaimSec: 3600,
      loadEnv: false,
      workerId: "budget-unfiltered",
      getHandler,
    });
    expect(summary.claimed).toBe(1);
    expect(summary.succeeded).toBe(1);
    expect(summary.stoppedBy).toBe("budget_exhausted");
    expect(calls).toEqual(["market-sizing.rerun"]);
    const locRow = db.query("SELECT status, attempt, locked_by FROM execution_job WHERE id = ?").get(localize.id) as {
      status: string;
      attempt: number;
      locked_by: string | null;
    };
    expect(locRow).toEqual({ status: "queued", attempt: 0, locked_by: null });
    expect(
      (db.query("SELECT status FROM execution_job WHERE id = ?").get(market.id) as { status: string }).status,
    ).toBe("succeeded");

    // Explicit --job targeting: non-localization runs; localize stays queued.
    const market2 = submitJob(db, {
      kind: "market-sizing.rerun",
      payload: {},
      resourceClass: "llm",
      createdBy: "test",
    });
    const explicitOther = await runJobWorker({
      db,
      loop: false,
      resourceClass: "llm",
      jobId: market2.id,
      maxJobs: 10,
      maxSeconds: 60,
      staleReclaimSec: 3600,
      loadEnv: false,
      workerId: "budget-job-other",
      getHandler,
    });
    expect(explicitOther.claimed).toBe(1);
    expect(explicitOther.succeeded).toBe(1);
    expect(explicitOther.stoppedBy).toBe("single");
    const explicitLocalize = await runJobWorker({
      db,
      loop: false,
      resourceClass: "llm",
      jobId: localize.id,
      maxJobs: 10,
      maxSeconds: 60,
      staleReclaimSec: 3600,
      loadEnv: false,
      workerId: "budget-job-localize",
      getHandler,
    });
    expect(explicitLocalize.claimed).toBe(0);
    expect(explicitLocalize.stoppedBy).toBe("budget_exhausted");
    expect(
      (db.query("SELECT attempt FROM execution_job WHERE id = ?").get(localize.id) as { attempt: number }).attempt,
    ).toBe(0);
  });
});

describe("localization MNPI and requester membership guards", () => {
  test("policy check refuses MNPI projects for every actor and requires active membership for real users", () => {
    const db = localizationMemoryDb();
    addPolicyTables(db);
    seedProjectEntity(db, { entityId: "custom-mnpi", projectId: "proj-mnpi", mnpi: true });
    seedProjectEntity(db, { entityId: "custom-normal", projectId: "proj-normal" });

    const mnpi = localizationPolicyCheck(db, {
      entityType: "project_checklist_item_custom",
      entityId: "custom-mnpi",
      actor: "script:localize-backfill",
    });
    expect(mnpi).toMatchObject({ allowed: false, reason: "mnpi_refused", projectId: "proj-mnpi" });

    const nonMember = localizationPolicyCheck(db, {
      entityType: "project_checklist_item_custom",
      entityId: "custom-normal",
      actor: ACTOR,
    });
    expect(nonMember).toMatchObject({ allowed: false, reason: "membership_required" });

    const service = localizationPolicyCheck(db, {
      entityType: "project_checklist_item_custom",
      entityId: "custom-normal",
      actor: "market-sizing-pipeline",
    });
    expect(service.allowed).toBe(true);

    grantMembership(db, "proj-normal");
    expect(
      localizationPolicyCheck(db, {
        entityType: "project_checklist_item_custom",
        entityId: "custom-normal",
        actor: ACTOR,
      }).allowed,
    ).toBe(true);

    grantMembership(db, "proj-normal", ACTOR, "2026-12-20T00:00:00.000Z");
    expect(() =>
      assertLocalizationPolicy(db, {
        entityType: "project_checklist_item_custom",
        entityId: "custom-normal",
        actor: ACTOR,
      }),
    ).toThrow(LocalizationPolicyError);
  });

  test("eager enqueue skips MNPI, refuses non-member real users, and records requestedBy/projectId", () => {
    const db = localizationMemoryDb();
    addPolicyTables(db);
    seedProjectEntity(db, { entityId: "custom-eager-mnpi", projectId: "proj-mnpi-2", mnpi: true });
    seedProjectEntity(db, { entityId: "custom-eager-normal", projectId: "proj-normal-2" });
    expect(
      enqueueEagerLocalizationJobs(db, {
        entityType: "project_checklist_item_custom",
        entityId: "custom-eager-mnpi",
        sourceLocale: "ko",
        createdBy: "market-sizing-pipeline",
        config: EAGER_TEST_CONFIG,
      }),
    ).toEqual([]);
    expect(() =>
      enqueueEagerLocalizationJobs(db, {
        entityType: "project_checklist_item_custom",
        entityId: "custom-eager-normal",
        sourceLocale: "ko",
        createdBy: ACTOR,
        config: EAGER_TEST_CONFIG,
      }),
    ).toThrow(LocalizationPolicyError);
    expect((db.query("SELECT COUNT(*) AS n FROM execution_job").get() as { n: number }).n).toBe(0);

    grantMembership(db, "proj-normal-2");
    const jobs = enqueueEagerLocalizationJobs(db, {
      entityType: "project_checklist_item_custom",
      entityId: "custom-eager-normal",
      sourceLocale: "ko",
      createdBy: ACTOR,
      config: EAGER_TEST_CONFIG,
    });
    expect(jobs.map((job) => JSON.parse(job.job.payload_json).targetLocale)).toEqual(["en", "ja"]);
    for (const job of jobs) {
      const payload = JSON.parse(job.job.payload_json) as Record<string, unknown>;
      expect(payload.requestedBy).toBe(ACTOR);
      expect(payload.projectId).toBe("proj-normal-2");
    }
  });

  test("execution re-checks MNPI and revoked membership before calling the model, writing no rows", async () => {
    const db = localizationMemoryDb();
    addPolicyTables(db);
    seedProjectEntity(db, {
      entityId: "custom-exec",
      projectId: "proj-exec",
      source: true,
    });
    grantMembership(db, "proj-exec");
    const job = enqueueLocalizationJob(db, {
      entityType: "project_checklist_item_custom",
      entityId: "custom-exec",
      targetLocale: "en",
      createdBy: ACTOR,
    });
    const payload = JSON.parse(job.job.payload_json) as Record<string, unknown>;
    let calls = 0;
    const callLlm = async () => {
      calls += 1;
      return { text: JSON.stringify({ "/item_label": "Item", "/rationale": "Reason" }), callId: "c1" };
    };

    db.run("UPDATE project_classification SET mnpi_flag = 1 WHERE project_id = 'proj-exec'");
    await expect(
      runLocalizeArtifact(payload, { db }, { callLlm, now: () => LOCALIZATION_TEST_NOW }),
    ).rejects.toBeInstanceOf(NonRetryableJobError);
    expect(calls).toBe(0);
    expect(
      (
        db
          .query(
            "SELECT COUNT(*) AS n FROM localized_content WHERE entity_id = 'custom-exec' AND locale = 'en' AND superseded_at IS NULL",
          )
          .get() as { n: number }
      ).n,
    ).toBe(0);

    db.run("UPDATE project_classification SET mnpi_flag = 0 WHERE project_id = 'proj-exec'");
    grantMembership(db, "proj-exec", ACTOR, "2026-12-20T00:00:00.000Z");
    await expect(
      runLocalizeArtifact(payload, { db }, { callLlm, now: () => LOCALIZATION_TEST_NOW }),
    ).rejects.toBeInstanceOf(NonRetryableJobError);
    expect(calls).toBe(0);

    grantMembership(db, "proj-exec", ACTOR, null);
    const result = await runLocalizeArtifact(payload, { db }, { callLlm, now: () => LOCALIZATION_TEST_NOW });
    expect(result.translated.sort()).toEqual(["/item_label", "/rationale"]);
    expect(calls).toBe(1);
  });
});

describe("localize-backfill policy and budget", () => {
  test("dry-run and apply skip MNPI projects; budget exhaustion aborts apply before enqueue", () => {
    const db = localizationMemoryDb();
    addPolicyTables(db);
    addBudgetTables(db);
    db.run(
      "CREATE TABLE audit_log (id TEXT PRIMARY KEY NOT NULL, actor_user_id TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL, created_at TEXT NOT NULL)",
    );
    seedProjectEntity(db, { entityId: "custom-bf-mnpi", projectId: "proj-bf-mnpi", mnpi: true, source: true });
    seedProjectEntity(db, { entityId: "custom-bf-normal", projectId: "proj-bf-normal", source: true });

    const dry = runLocalizeBackfill(db, {
      locale: "en",
      entity: "project_checklist_item_custom",
      dryRun: true,
      now: LOCALIZATION_TEST_NOW,
      model: null,
    });
    expect(dry.counts.entities_total).toBe(2);
    expect(dry.counts.entities_skipped_mnpi).toBe(1);
    expect(dry.counts.entities_pending).toBe(1);
    expect(dry.entities.filter((e) => e.entity_id === "custom-bf-mnpi")).toHaveLength(0);
    expect((db.query("SELECT COUNT(*) AS n FROM execution_job").get() as { n: number }).n).toBe(0);

    insertLlmRow(db, { id: "spend-backfill", createdAt: new Date().toISOString(), costUsd: 25 });
    expect(() =>
      runLocalizeBackfill(db, {
        locale: "en",
        entity: "project_checklist_item_custom",
        dryRun: false,
        now: LOCALIZATION_TEST_NOW,
        model: null,
      }),
    ).toThrow(LocalizationBudgetExhaustedError);
    expect((db.query("SELECT COUNT(*) AS n FROM execution_job").get() as { n: number }).n).toBe(0);

    db.run("DELETE FROM llm_call_log");
    const applied = runLocalizeBackfill(db, {
      locale: "en",
      entity: "project_checklist_item_custom",
      dryRun: false,
      now: LOCALIZATION_TEST_NOW,
      model: null,
    });
    expect(applied.counts.entities_skipped_mnpi).toBe(1);
    expect(applied.jobs_queued).toBe(1);
    const jobs = db.query("SELECT payload_json FROM execution_job WHERE kind = 'localize_artifact'").all() as Array<{
      payload_json: string;
    }>;
    expect(jobs).toHaveLength(1);
    const payload = JSON.parse(jobs[0]!.payload_json) as { entityId: string; projectId?: string };
    expect(payload.entityId).toBe("custom-bf-normal");
    expect(payload.projectId).toBe("proj-bf-normal");
  });
});
