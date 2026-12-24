#!/usr/bin/env bun
// @version 1.0.0
/**
 * localize-backfill — count and enqueue translation of existing source rows to
 * a target locale (ADR-0230 / design 2026-12-16-llm-output-locale §9.4, §12 row 10).
 *
 *   bun scripts/co-newbiz/localize-backfill.ts --locale <code> --entity <type> --dry-run
 *       [--token-cap <n>] [--db-path <path>] [--json]
 *   bun scripts/co-newbiz/localize-backfill.ts --locale <code> --entity <type>
 *       [--token-cap <n>] [--db-path <path>] [--json]
 *
 * - Dry-run (--dry-run) is read-only: it validates the target locale against the locale
 *   registry, counts pending translation fields/characters across every entity of the manifest
 *   type that has current source rows, and reports a token/cost estimate. It performs NO writes,
 *   NO job submission and NO LLM calls.
 * - Real run (no --dry-run; --apply is accepted as an explicit alias) validates the locale and
 *   entity, syncs md_locale from the registry via scripts/co-newbiz/sync-locales.ts, selects a
 *   deterministic prefix of pending entities whose estimated tokens fit within --token-cap
 *   (default: LOCALIZATION_RUN_TOKEN_CAP / 120,000), and enqueues one resumable
 *   `localize_artifact` execution_job per selected entity (resource_class llm) with the pending
 *   fields, payload tokenCap and a batchId. Jobs are consumed by the normal job worker; this
 *   script never calls an LLM itself. One audit_log row (localized_content.localize_backfill) is
 *   appended per batch that enqueues a new job.
 * - Idempotent/resumable: fields with a current target row that is fresh and matches the source
 *   hash are skipped; human_edited rows are never overwritten; an active queued/running job for
 *   the same entity + target locale is reused. Re-running after jobs run (or after a cap-deferred
 *   run) picks up only the still-pending fields/entities.
 * - Validation before any write: the locale must be an active or preview code in
 *   app/web-next/i18n/locales.json (retired/unknown locales are refused with no writes), and the
 *   entity type must have a localization manifest entry. No locale outside the registry is ever
 *   written.
 * - Prerequisite for a new/preview locale (design §9.4 step 2): dry-run i18n.localize_fields in
 *   the Flow Console on sample artifacts and compare with existing locales before running the
 *   backfill for real. The script does not block an explicit run. This is documented here and in
 *   --help.
 * - Cost estimate formula: for each entity's pending field map, render i18n.localize_fields via
 *   renderPrompt() with the target locale; input_tokens = estimateTokens(messages joined),
 *   output_tokens = estimateTokens(JSON.stringify(sourceMap)) * 2 + 100 (the same estimator as
 *   lib/localization/job.ts); estimated_cost_usd = costUsd() over config/llm-pricing.yaml using
 *   CO_NEWBIZ_LLM_MODEL (null when no model is configured or the model has no price entry —
 *   never a guessed price).
 * - Live-database runs happen only through the dba procedure (agents never touch Docker 7749).
 */
import type { Database } from "bun:sqlite";
import { resolve } from "node:path";
import { getDb } from "../../db/client.ts";
import { appendAudit } from "../../db/lib/access-control.ts";
import { ulid } from "../../db/lib/ulid.ts";
import { defaultLocaleConfig, type LocaleConfig } from "../../app/web-next/i18n/config.ts";
import { costUsd, estimateTokens } from "../../app/web-next/lib/llm-usage.ts";
import { manifestFor } from "../../app/web-next/lib/localization/manifest.ts";
import { loadCurrentLocalizedRows, resolveEntitySourceLocale } from "../../app/web-next/lib/localization/read.ts";
import { LOCALIZATION_PROMPT_KEY, localizationRunTokenCap } from "../../app/web-next/lib/localization/job.ts";
import { enqueueLocalizationJob } from "../../app/web-next/lib/localization/enqueue.ts";
import {
  LocalizationBudgetExhaustedError,
  localizationBudgetExhausted,
  localizationBudgetStatus,
} from "../../app/web-next/lib/localization/budget.ts";
import { localizationPolicyCheck } from "../../app/web-next/lib/localization/scope.ts";
import { renderPrompt } from "../../app/web-next/lib/prompts.ts";
import { syncLocales } from "./sync-locales.ts";

export const SCRIPT_VERSION = "1.0.0";
export const BACKFILL_ACTOR = "script:localize-backfill";
export const AUDIT_ACTION_ENQUEUE = "localized_content.localize_backfill";
export const DEFAULT_LOCALIZE_BACKFILL_TOKEN_CAP = 120_000;
export const CONSOLE_SAMPLE_PREREQUISITE =
  "Before running a new or preview locale for real, dry-run i18n.localize_fields in the Flow Console on sample artifacts and compare it with existing locales (design §9.4 step 2).";

export const COST_ESTIMATE_FORMULA =
  "per entity with pending fields: input_tokens = estimateTokens(renderPrompt('i18n.localize_fields') messages joined), output_tokens = estimateTokens(JSON.stringify(sourceFieldMap)) * 2 + 100 (same estimator as lib/localization/job.ts); estimated_cost_usd = costUsd() over config/llm-pricing.yaml using CO_NEWBIZ_LLM_MODEL — null when no model is configured or the model has no price entry";

export interface ParsedLocalizeBackfillArgs {
  locale?: string;
  entity?: string;
  dryRun: boolean;
  json: boolean;
  dbPath?: string;
  tokenCap?: number;
  help?: boolean;
}

export interface LocalizeBackfillEntityRow {
  entity_id: string;
  pending_fields: number;
  pending_characters: number;
  estimated_input_tokens: number;
  estimated_output_tokens: number;
  estimated_tokens: number;
  selected: boolean;
  job_id: string | null;
  reused: boolean;
}

export interface LocalizeBackfillReport {
  script: "localize-backfill.ts";
  script_version: string;
  mode: "dry-run" | "apply";
  locale: string;
  entity: string;
  locale_status: string;
  locale_row_present: boolean;
  db_path: string | null;
  token_cap: number;
  counts: {
    entities_total: number;
    entities_pending: number;
    entities_selected: number;
    entities_deferred_by_cap: number;
    entities_skipped_mnpi: number;
    fields_pending: number;
    fields_skipped_fresh: number;
    fields_skipped_human_edited: number;
    fields_skipped_source_locale: number;
    characters_pending: number;
  };
  estimate: {
    prompt_key: string;
    model: string | null;
    input_tokens: number;
    output_tokens: number;
    total_tokens: number;
    estimated_cost_usd: number | null;
    formula: string;
  };
  batch_id: string | null;
  jobs_queued: number;
  jobs_reused: number;
  audits_written: number;
  entities: LocalizeBackfillEntityRow[];
}

export interface RunLocalizeBackfillOptions {
  locale: string;
  entity: string;
  /** Defaults to true (dry-run) when omitted. */
  dryRun?: boolean;
  tokenCap?: number;
  now?: string;
  dbPath?: string | null;
  config?: LocaleConfig;
  /** Pricing model override for the estimate (tests); defaults to CO_NEWBIZ_LLM_MODEL. */
  model?: string | null;
}

interface EntityPlan {
  entity_id: string;
  pendingPaths: string[];
  pendingCharacters: number;
  inputTokens: number;
  outputTokens: number;
  estimatedTokens: number;
}

function tableExists(db: Database, table: string): boolean {
  const row = db.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
  return Boolean(row);
}

export function parseArgs(argv: string[]): ParsedLocalizeBackfillArgs {
  const args: ParsedLocalizeBackfillArgs = { dryRun: false, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dry-run") args.dryRun = true;
    else if (a === "--apply") args.dryRun = false;
    else if (a === "--json") args.json = true;
    else if (a === "--help" || a === "-h") args.help = true;
    else if (a === "--locale") {
      args.locale = argv[++i];
      if (!args.locale) throw new Error("--locale requires a locale code");
    } else if (a === "--entity") {
      args.entity = argv[++i];
      if (!args.entity) throw new Error("--entity requires a manifest entity type");
    } else if (a === "--db-path") {
      args.dbPath = argv[++i];
      if (!args.dbPath) throw new Error("--db-path requires a path");
    } else if (a === "--token-cap") {
      const raw = argv[++i];
      if (raw === undefined) throw new Error("--token-cap requires a positive integer");
      const n = Number(raw);
      if (!Number.isFinite(n) || !Number.isInteger(n) || n <= 0) {
        throw new Error("--token-cap requires a positive integer");
      }
      args.tokenCap = n;
    } else {
      throw new Error(`unknown argument: ${a}`);
    }
  }
  return args;
}

/** Validate a target locale against the registry (active/preview only). */
export function validateTargetLocale(locale: string | undefined, config: LocaleConfig = defaultLocaleConfig) {
  if (!locale || locale.trim() === "") throw new Error("--locale is required");
  if (!config.isLocale(locale)) {
    throw new Error(
      `unsupported target locale '${locale}' — not an active or preview entry in the locale registry (app/web-next/i18n/locales.json)`,
    );
  }
  const entry = config.getLocaleEntry(locale);
  if (!entry) throw new Error(`locale '${locale}' is missing from the locale registry`);
  return entry;
}

export function validateEntity(entity: string | undefined): string {
  if (!entity || entity.trim() === "") throw new Error("--entity is required");
  if (!manifestFor(entity)) {
    throw new Error(`unknown entity type '${entity}' — no localization manifest entry`);
  }
  return entity;
}

function resolveEstimateModel(override: string | null | undefined): string | null {
  if (override !== undefined) return override && override.trim() !== "" ? override.trim() : null;
  const env = process.env.CO_NEWBIZ_LLM_MODEL?.trim();
  return env ? env : null;
}

function estimateCostUsd(inputTokens: number, outputTokens: number, model: string | null): number | null {
  if (!model) return null;
  return costUsd({
    inputTokens,
    outputTokens,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    model,
    provider: process.env.CO_NEWBIZ_LLM_PROVIDER?.trim() || "unknown",
  });
}

function buildEntityPlans(
  db: Database,
  entity: string,
  targetLocale: string,
  config: LocaleConfig,
): {
  plans: EntityPlan[];
  entitiesTotal: number;
  entitiesSkippedMnpi: number;
  fieldsSkippedFresh: number;
  fieldsSkippedHumanEdited: number;
  fieldsSkippedSourceLocale: number;
} {
  const ids = db
    .query(
      "SELECT DISTINCT entity_id FROM localized_content WHERE entity_type = ? AND superseded_at IS NULL AND is_source = 1 ORDER BY entity_id",
    )
    .all(entity) as Array<{ entity_id: string }>;

  const plans: EntityPlan[] = [];
  let entitiesSkippedMnpi = 0;
  let fieldsSkippedFresh = 0;
  let fieldsSkippedHumanEdited = 0;
  let fieldsSkippedSourceLocale = 0;

  for (const { entity_id: entityId } of ids) {
    // MNPI-flagged projects stay source-locale: never backfilled for external
    // translation (ADR-0237 decision 8).
    const policy = localizationPolicyCheck(db, {
      entityType: entity,
      entityId,
      actor: BACKFILL_ACTOR,
    });
    if (!policy.allowed) {
      entitiesSkippedMnpi += 1;
      continue;
    }
    const rows = loadCurrentLocalizedRows(db, entity, entityId);
    const sourceLocale = resolveEntitySourceLocale(rows, config);
    const sourceRows = rows
      .filter((row) => row.is_source === 1 && row.locale === sourceLocale)
      .sort((a, b) => a.field_path.localeCompare(b.field_path));
    if (targetLocale === sourceLocale) {
      fieldsSkippedSourceLocale += sourceRows.length;
      continue;
    }
    const targetByPath = new Map(
      rows.filter((row) => row.locale === targetLocale).map((row) => [row.field_path, row] as const),
    );
    const pending: Array<{ path: string; content: string }> = [];
    for (const source of sourceRows) {
      const existing = targetByPath.get(source.field_path);
      if (existing && existing.provenance === "human_edited") {
        fieldsSkippedHumanEdited += 1;
        continue;
      }
      if (existing && existing.status === "fresh" && existing.source_hash === source.content_hash) {
        fieldsSkippedFresh += 1;
        continue;
      }
      pending.push({ path: source.field_path, content: source.content });
    }
    if (pending.length === 0) continue;
    pending.sort((a, b) => a.path.localeCompare(b.path));
    const sourceMap = Object.fromEntries(pending.map((item) => [item.path, item.content]));
    const rendered = renderPrompt(LOCALIZATION_PROMPT_KEY, {
      outputLocale: targetLocale,
      params: { fields: JSON.stringify(sourceMap) },
    });
    const inputTokens = estimateTokens(rendered.messages.map((m) => m.content).join("\n"));
    const outputTokens = estimateTokens(JSON.stringify(sourceMap)) * 2 + 100;
    plans.push({
      entity_id: entityId,
      pendingPaths: pending.map((item) => item.path),
      pendingCharacters: pending.reduce((sum, item) => sum + item.content.length, 0),
      inputTokens,
      outputTokens,
      estimatedTokens: inputTokens + outputTokens,
    });
  }

  return {
    plans,
    entitiesTotal: ids.length,
    entitiesSkippedMnpi,
    fieldsSkippedFresh,
    fieldsSkippedHumanEdited,
    fieldsSkippedSourceLocale,
  };
}

interface SelectedPlan {
  plan: EntityPlan;
  jobTokenCap: number;
}

/** Deterministic greedy selection of pending entities within the batch token cap. */
function selectPlans(plans: readonly EntityPlan[], tokenCap: number): SelectedPlan[] {
  const selected: SelectedPlan[] = [];
  let remaining = tokenCap;
  for (const plan of plans) {
    if (plan.estimatedTokens <= remaining) {
      selected.push({ plan, jobTokenCap: remaining });
      remaining -= plan.estimatedTokens;
      if (remaining <= 0) break;
      continue;
    }
    if (selected.length === 0) {
      // The first pending entity exceeds the whole cap: still enqueue it with the cap so the
      // job handler translates a prefix and defers the rest (resumable) instead of stalling.
      selected.push({ plan, jobTokenCap: remaining });
      remaining = 0;
      break;
    }
  }
  return selected;
}

export function runLocalizeBackfill(db: Database, opts: RunLocalizeBackfillOptions): LocalizeBackfillReport {
  const config = opts.config ?? defaultLocaleConfig;
  const entry = validateTargetLocale(opts.locale, config);
  const entity = validateEntity(opts.entity);
  const dryRun = opts.dryRun !== false;
  const tokenCap = opts.tokenCap ?? localizationRunTokenCap();
  if (!Number.isFinite(tokenCap) || !Number.isInteger(tokenCap) || tokenCap <= 0) {
    throw new Error("tokenCap must be a positive integer");
  }
  if (!tableExists(db, "localized_content")) {
    throw new Error("migration 0225_localized_content.sql is not applied: table 'localized_content' is missing");
  }
  if (!tableExists(db, "md_locale")) {
    throw new Error("migration 0225_localized_content.sql is not applied: table 'md_locale' is missing");
  }
  if (!dryRun && !tableExists(db, "execution_job")) {
    throw new Error("migration 0117_execution_job.sql is not applied: table 'execution_job' is missing");
  }

  const now = opts.now ?? new Date().toISOString();
  if (!dryRun) {
    // Ensure the target locale row exists in md_locale from the registry SSOT before enqueueing.
    // Only sync when missing or out of date so an idempotent no-op run writes nothing.
    const currentLocaleRow = db.query("SELECT code, status FROM md_locale WHERE code = ?").get(opts.locale) as {
      code: string;
      status: string;
    } | null;
    if (!currentLocaleRow || currentLocaleRow.status !== entry.status) {
      syncLocales(db, { now });
    }
  }
  const localeRowPresent = Boolean(
    db.query("SELECT code FROM md_locale WHERE code = ?").get(opts.locale) as { code: string } | undefined,
  );

  const {
    plans,
    entitiesTotal,
    entitiesSkippedMnpi,
    fieldsSkippedFresh,
    fieldsSkippedHumanEdited,
    fieldsSkippedSourceLocale,
  } = buildEntityPlans(db, entity, opts.locale, config);
  const selected = selectPlans(plans, tokenCap);
  const selectedIds = new Set(selected.map((item) => item.plan.entity_id));

  const totalInput = plans.reduce((sum, plan) => sum + plan.inputTokens, 0);
  const totalOutput = plans.reduce((sum, plan) => sum + plan.outputTokens, 0);
  const totalTokens = totalInput + totalOutput;
  const model = resolveEstimateModel(opts.model);

  const report: LocalizeBackfillReport = {
    script: "localize-backfill.ts",
    script_version: SCRIPT_VERSION,
    mode: dryRun ? "dry-run" : "apply",
    locale: opts.locale,
    entity,
    locale_status: entry.status,
    locale_row_present: localeRowPresent,
    db_path: opts.dbPath ?? null,
    token_cap: tokenCap,
    counts: {
      entities_total: entitiesTotal,
      entities_pending: plans.length,
      entities_selected: selected.length,
      entities_deferred_by_cap: plans.length - selected.length,
      entities_skipped_mnpi: entitiesSkippedMnpi,
      fields_pending: plans.reduce((sum, plan) => sum + plan.pendingPaths.length, 0),
      fields_skipped_fresh: fieldsSkippedFresh,
      fields_skipped_human_edited: fieldsSkippedHumanEdited,
      fields_skipped_source_locale: fieldsSkippedSourceLocale,
      characters_pending: plans.reduce((sum, plan) => sum + plan.pendingCharacters, 0),
    },
    estimate: {
      prompt_key: LOCALIZATION_PROMPT_KEY,
      model,
      input_tokens: totalInput,
      output_tokens: totalOutput,
      total_tokens: totalTokens,
      estimated_cost_usd: estimateCostUsd(totalInput, totalOutput, model),
      formula: COST_ESTIMATE_FORMULA,
    },
    batch_id: null,
    jobs_queued: 0,
    jobs_reused: 0,
    audits_written: 0,
    entities: plans.map((plan) => ({
      entity_id: plan.entity_id,
      pending_fields: plan.pendingPaths.length,
      pending_characters: plan.pendingCharacters,
      estimated_input_tokens: plan.inputTokens,
      estimated_output_tokens: plan.outputTokens,
      estimated_tokens: plan.estimatedTokens,
      selected: selectedIds.has(plan.entity_id),
      job_id: null,
      reused: false,
    })),
  };

  if (dryRun) return report;

  if (localizationBudgetExhausted(db)) {
    throw new LocalizationBudgetExhaustedError(localizationBudgetStatus(db));
  }

  const batchId = ulid();
  const jobByEntity = new Map<string, { jobId: string; reused: boolean }>();
  let auditsWritten = 0;
  db.transaction(() => {
    for (const item of selected) {
      const result = enqueueLocalizationJob(db, {
        entityType: entity,
        entityId: item.plan.entity_id,
        targetLocale: opts.locale,
        fields: item.plan.pendingPaths,
        createdBy: BACKFILL_ACTOR,
        requestedBy: BACKFILL_ACTOR,
        config,
        tokenCap: item.jobTokenCap,
        batchId,
      });
      jobByEntity.set(item.plan.entity_id, { jobId: result.job.id, reused: result.reused });
      if (result.reused) report.jobs_reused += 1;
      else report.jobs_queued += 1;
    }
    if (report.jobs_queued > 0) {
      appendAudit(db, {
        actor: BACKFILL_ACTOR,
        action: AUDIT_ACTION_ENQUEUE,
        target: `locale=${opts.locale};entity=${entity};batch=${batchId};queued=${report.jobs_queued};reused=${report.jobs_reused};token_cap=${tokenCap}`,
        now,
      });
      auditsWritten = 1;
    }
  })();

  report.audits_written = auditsWritten;
  report.batch_id = report.jobs_queued > 0 ? batchId : null;
  report.entities = report.entities.map((row) => {
    const job = jobByEntity.get(row.entity_id);
    return job ? { ...row, job_id: job.jobId, reused: job.reused } : row;
  });
  return report;
}

function printUsage(): void {
  console.log(
    "Usage:\n" +
      "  bun scripts/co-newbiz/localize-backfill.ts --locale <code> --entity <type> --dry-run [--token-cap <n>] [--db-path <path>] [--json]\n" +
      "  bun scripts/co-newbiz/localize-backfill.ts --locale <code> --entity <type> [--token-cap <n>] [--db-path <path>] [--json]\n\n" +
      "- Dry-run is read-only (no writes, no jobs, no LLM calls) and reports counts + estimated cost.\n" +
      "- Real run syncs md_locale from the registry and enqueues resumable localize_artifact\n" +
      "  execution_job rows within --token-cap (default LOCALIZATION_RUN_TOKEN_CAP / 120000).\n" +
      `- ${CONSOLE_SAMPLE_PREREQUISITE}\n` +
      "- Cost estimate: see docs/designs/2026-12-16-llm-output-locale-design.md §9.4 and the script header.\n" +
      "- Live-database runs happen only through the dba procedure.",
  );
}

function printHumanReport(report: LocalizeBackfillReport): void {
  const c = report.counts;
  const e = report.estimate;
  console.log(
    `[localize-backfill] mode=${report.mode} locale=${report.locale}(${report.locale_status}) entity=${report.entity} ` +
      `token_cap=${report.token_cap}`,
  );
  console.log(
    `  entities total=${c.entities_total} pending=${c.entities_pending} selected=${c.entities_selected} ` +
      `deferred_by_cap=${c.entities_deferred_by_cap} skipped_mnpi=${c.entities_skipped_mnpi}; fields pending=${c.fields_pending} ` +
      `chars=${c.characters_pending} skipped(fresh=${c.fields_skipped_fresh}, human_edited=${c.fields_skipped_human_edited}, source_locale=${c.fields_skipped_source_locale})`,
  );
  console.log(
    `  estimate prompt=${e.prompt_key} model=${e.model ?? "(none)"} input_tokens=${e.input_tokens} ` +
      `output_tokens=${e.output_tokens} total_tokens=${e.total_tokens} cost_usd=${e.estimated_cost_usd ?? "n/a"}`,
  );
  console.log(`  locale_row_present=${report.locale_row_present}`);
  if (report.mode === "dry-run") {
    console.log("  dry-run — no rows, jobs or audit entries were written; no LLM calls were made.");
  } else {
    console.log(
      `  jobs queued=${report.jobs_queued} reused=${report.jobs_reused} batch_id=${report.batch_id ?? "(none)"} audits=${report.audits_written}`,
    );
  }
}

if (import.meta.main) {
  try {
    const args = parseArgs(process.argv.slice(2));
    if (args.help) {
      printUsage();
      process.exit(0);
    }
    // Validate before opening any database: an unknown locale/entity must never touch the DB.
    validateTargetLocale(args.locale);
    const entity = validateEntity(args.entity);
    const dbPath = args.dbPath ? resolve(args.dbPath) : undefined;
    const db = getDb(dbPath) as Database;
    const report = runLocalizeBackfill(db, {
      locale: args.locale as string,
      entity,
      dryRun: args.dryRun,
      tokenCap: args.tokenCap,
      dbPath: dbPath ?? null,
    });
    if (args.json) console.log(JSON.stringify(report, null, 2));
    else printHumanReport(report);
  } catch (err) {
    console.error(`[localize-backfill] failed: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
