// Localization job enqueue helpers (ADR-0230 / design 2026-12-16-llm-output-locale
// §9.2-§9.3): eager enqueue after a source write and idempotent on-demand enqueue
// for POST /api/localization/requests. One active (queued/running) job per
// entity + target locale; completed localization is detected from current rows.
import type { Database } from "bun:sqlite";
import { submitJob, type ExecutionJobRow } from "../execution-jobs.ts";
import { defaultLocale, defaultLocaleConfig, type Locale, type LocaleConfig } from "../../i18n/config.ts";
import { manifestFor } from "./manifest.ts";
import { loadCurrentLocalizedRows, pendingLocalizationFieldsFromRows, resolveEntitySourceLocale } from "./read.ts";
import { LOCALIZATION_JOB_KIND } from "./job.ts";
import { LocalizationBudgetExhaustedError, localizationBudgetExhausted, localizationBudgetStatus } from "./budget.ts";
import { assertLocalizationPolicy, localizationPolicyCheck } from "./scope.ts";

export interface EnqueueLocalizationArgs {
  entityType: string;
  entityId: string;
  targetLocale: Locale;
  fields?: string[] | null;
  createdBy: string;
  /** Submitter's resolved locale captured on the job payload (PR 4 convention). */
  outputLocale?: Locale;
  config?: LocaleConfig;
  /** Optional per-job token cap carried on the job payload (backfill batches). */
  tokenCap?: number;
  /** Optional batch id (script-driven localize-backfill batches). */
  batchId?: string;
  /** Requester identity re-checked for project membership at execution (ADR-0237 decision 8). */
  requestedBy?: string;
}

export interface EnqueueLocalizationResult {
  job: ExecutionJobRow;
  reused: boolean;
}

/** Active locales that must be localized eagerly on a new artifact (status
 * active + eagerLocalization true, excluding the artifact's source locale). */
export function eagerLocalizationLocales(sourceLocale: string, config: LocaleConfig = defaultLocaleConfig): Locale[] {
  return config.localeEntries
    .filter((entry) => entry.status === "active" && entry.eagerLocalization && entry.code !== sourceLocale)
    .map((entry) => entry.code);
}

/** Field paths that still need a translation row for `targetLocale`:
 * source rows minus fresh rows with matching source_hash and human_edited rows. */
export function pendingLocalizationFields(
  db: Database,
  entityType: string,
  entityId: string,
  targetLocale: Locale,
  fields?: string[] | null,
  config: LocaleConfig = defaultLocaleConfig,
): string[] {
  const rows = loadCurrentLocalizedRows(db, entityType, entityId);
  const sourceLocale = resolveEntitySourceLocale(rows, config);
  return pendingLocalizationFieldsFromRows(rows, sourceLocale, targetLocale, fields);
}

/** Existing queued/running localization job for the same entity + target locale. */
export function findActiveLocalizationJob(
  db: Database,
  entityType: string,
  entityId: string,
  targetLocale: string,
): ExecutionJobRow | null {
  const row = db
    .query(
      `SELECT * FROM execution_job
       WHERE kind = ? AND status IN ('queued','running')
         AND json_extract(payload_json, '$.entityType') = ?
         AND json_extract(payload_json, '$.entityId') = ?
         AND COALESCE(json_extract(payload_json, '$.targetLocale'), json_extract(payload_json, '$.target_locale')) = ?
       ORDER BY created_at ASC, id ASC LIMIT 1`,
    )
    .get(LOCALIZATION_JOB_KIND, entityType, entityId, targetLocale) as ExecutionJobRow | null;
  return row ?? null;
}

/** Enqueue one localization job idempotently: reuses an active queued/running
 * job for the same entity + target locale instead of stacking duplicates. */
export function enqueueLocalizationJob(db: Database, args: EnqueueLocalizationArgs): EnqueueLocalizationResult {
  const config = args.config ?? defaultLocaleConfig;
  if (!manifestFor(args.entityType)) {
    throw new Error(`localize_artifact: unknown entityType '${args.entityType}' (no localization manifest).`);
  }
  if (!config.isLocale(args.targetLocale)) {
    throw new Error(`localize_artifact: unsupported targetLocale '${args.targetLocale}'.`);
  }
  if (args.tokenCap !== undefined && (!Number.isInteger(args.tokenCap) || args.tokenCap <= 0)) {
    throw new Error("localize_artifact: tokenCap must be a positive integer when provided.");
  }
  const requestedBy = args.requestedBy ?? args.createdBy;
  const scope = assertLocalizationPolicy(db, {
    entityType: args.entityType,
    entityId: args.entityId,
    actor: requestedBy,
  });
  if (localizationBudgetExhausted(db)) {
    throw new LocalizationBudgetExhaustedError(localizationBudgetStatus(db));
  }
  const existing = findActiveLocalizationJob(db, args.entityType, args.entityId, args.targetLocale);
  if (existing) return { job: existing, reused: true };
  const fields = args.fields && args.fields.length > 0 ? [...new Set(args.fields)] : undefined;
  const job = submitJob(db, {
    kind: LOCALIZATION_JOB_KIND,
    payload: {
      entityType: args.entityType,
      entityId: args.entityId,
      targetLocale: args.targetLocale,
      ...(fields ? { fields } : {}),
      ...(args.tokenCap !== undefined ? { tokenCap: args.tokenCap } : {}),
      ...(args.batchId ? { batchId: args.batchId } : {}),
      requestedBy,
      ...(scope.projectId ? { projectId: scope.projectId } : {}),
      ...(scope.opportunityId ? { opportunityId: scope.opportunityId } : {}),
    },
    resourceClass: "llm",
    createdBy: args.createdBy,
    timeoutSec: 900,
    outputLocale: args.outputLocale ?? defaultLocale,
  });
  return { job, reused: false };
}

/** Eager localization (§9.2, Q1): after a source write, enqueue one job for
 * every other active eagerLocalization locale. Safe to call in a try/catch —
 * a failed enqueue must not fail an already committed artifact write. */
export function enqueueEagerLocalizationJobs(
  db: Database,
  args: {
    entityType: string;
    entityId: string;
    sourceLocale: string | null | undefined;
    createdBy: string;
    requestedBy?: string;
    config?: LocaleConfig;
  },
): EnqueueLocalizationResult[] {
  const config = args.config ?? defaultLocaleConfig;
  const sourceLocale = config.isLocale(args.sourceLocale) ? (args.sourceLocale as string) : config.defaultLocale;
  const out: EnqueueLocalizationResult[] = [];
  // Request-only locales (eagerLocalization: false everywhere): nothing is
  // enqueued, so skip the policy check entirely — a source write on a project
  // without the actor's membership must not emit a spurious enqueue warning.
  const eagerLocales = eagerLocalizationLocales(sourceLocale, config);
  if (eagerLocales.length === 0) return out;
  // Eager enqueue never breaks an already-committed source write: MNPI-flagged
  // projects are silently excluded, and a monthly budget cap stops new jobs
  // (existing queued jobs stay queued for the next tick). Membership refusal
  // still throws so a real user without project access leaves a visible error
  // in the caller's catch log.
  const policy = localizationPolicyCheck(db, {
    entityType: args.entityType,
    entityId: args.entityId,
    actor: args.requestedBy ?? args.createdBy,
  });
  if (!policy.allowed) {
    if (policy.reason === "mnpi_refused") return out;
    assertLocalizationPolicy(db, {
      entityType: args.entityType,
      entityId: args.entityId,
      actor: args.requestedBy ?? args.createdBy,
    });
  }
  if (localizationBudgetExhausted(db)) return out;
  for (const targetLocale of eagerLocales) {
    try {
      out.push(
        enqueueLocalizationJob(db, {
          entityType: args.entityType,
          entityId: args.entityId,
          targetLocale,
          createdBy: args.createdBy,
          requestedBy: args.requestedBy ?? args.createdBy,
          outputLocale: sourceLocale,
          config,
        }),
      );
    } catch (err) {
      if (err instanceof LocalizationBudgetExhaustedError) break;
      throw err;
    }
  }
  return out;
}

/** Per-user in-memory sliding-window rate limit for POST /api/localization/requests
 * (10 requests / 60 s — the search-assist convention). */
export const LOCALIZATION_REQUEST_RATE_LIMIT_MAX = 10;
export const LOCALIZATION_REQUEST_RATE_LIMIT_WINDOW_MS = 60_000;
/** Batch requests count every requested item against a higher per-user window
 * (design 2026-12-21-localization-request-workflow §5): 200 items / 60 s. */
export const LOCALIZATION_BATCH_RATE_LIMIT_MAX_ITEMS = 200;
const rateBuckets = new Map<string, number[]>();
const batchRateBuckets = new Map<string, number[]>();

export function checkLocalizationRequestRateLimit(
  userId: string,
  now: number = Date.now(),
): { allowed: true } | { allowed: false; retryAfterSeconds: number } {
  const existing = rateBuckets.get(userId) ?? [];
  const withinWindow = existing.filter((t) => now - t < LOCALIZATION_REQUEST_RATE_LIMIT_WINDOW_MS);
  if (withinWindow.length >= LOCALIZATION_REQUEST_RATE_LIMIT_MAX) {
    rateBuckets.set(userId, withinWindow);
    const oldest = withinWindow[0] ?? now;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((LOCALIZATION_REQUEST_RATE_LIMIT_WINDOW_MS - (now - oldest)) / 1_000),
    );
    return { allowed: false, retryAfterSeconds };
  }
  withinWindow.push(now);
  rateBuckets.set(userId, withinWindow);
  if (rateBuckets.size > 5_000) {
    for (const [key, stamps] of rateBuckets) {
      if (stamps.length === 0 || now - stamps[stamps.length - 1] >= LOCALIZATION_REQUEST_RATE_LIMIT_WINDOW_MS) {
        rateBuckets.delete(key);
      }
    }
  }
  return { allowed: true };
}

export function checkLocalizationBatchRateLimit(
  userId: string,
  itemCount: number,
  now: number = Date.now(),
): { allowed: true } | { allowed: false; retryAfterSeconds: number } {
  const count = Math.max(1, Math.trunc(itemCount));
  const existing = batchRateBuckets.get(userId) ?? [];
  const withinWindow = existing.filter((t) => now - t < LOCALIZATION_REQUEST_RATE_LIMIT_WINDOW_MS);
  if (withinWindow.length + count > LOCALIZATION_BATCH_RATE_LIMIT_MAX_ITEMS) {
    batchRateBuckets.set(userId, withinWindow);
    const oldest = withinWindow[0] ?? now;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((LOCALIZATION_REQUEST_RATE_LIMIT_WINDOW_MS - (now - oldest)) / 1_000),
    );
    return { allowed: false, retryAfterSeconds };
  }
  for (let i = 0; i < count; i++) withinWindow.push(now);
  batchRateBuckets.set(userId, withinWindow);
  if (batchRateBuckets.size > 5_000) {
    for (const [key, stamps] of batchRateBuckets) {
      if (stamps.length === 0 || now - stamps[stamps.length - 1] >= LOCALIZATION_REQUEST_RATE_LIMIT_WINDOW_MS) {
        batchRateBuckets.delete(key);
      }
    }
  }
  return { allowed: true };
}

/** Test seam: clear rate-limit buckets. */
export function resetLocalizationRequestRateLimits(): void {
  rateBuckets.clear();
  batchRateBuckets.clear();
}
