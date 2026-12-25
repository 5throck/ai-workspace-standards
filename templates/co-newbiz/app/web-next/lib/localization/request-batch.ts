// Server-side batch localization request helper (design
// 2026-12-21-localization-request-workflow-design §5).
//
// Reuses the single-request policy, budget, idempotent enqueue and pending
// field rules. The batch is fail-closed on validation/policy/budget: nothing is
// enqueued when any item is structurally invalid, policy-refused or when the
// monthly cap is exhausted. Source-less/up-to-date items are reported per item
// without failing the batch. All new jobs and the audit row land in one
// transaction so a mid-batch failure rolls them all back.
import type { Database } from "bun:sqlite";
import { appendAudit } from "../../../../db/lib/access-control.ts";
import { defaultLocaleConfig, isLocale, type Locale } from "../../i18n/config.ts";
import { manifestFor } from "./manifest.ts";
import { loadCurrentLocalizedRows } from "./read.ts";
import { enqueueLocalizationJob, pendingLocalizationFields } from "./enqueue.ts";
import { localizationBudgetExhausted, localizationBudgetStatus, LocalizationBudgetExhaustedError } from "./budget.ts";
import { localizationPolicyCheck, type LocalizationPolicyReason } from "./scope.ts";

export {
  MAX_BATCH_ITEMS,
  MAX_BATCH_FIELDS,
  MAX_BATCH_FIELD_CHARS,
  chunkBatchItems,
} from "./batch-limits.ts";
import { MAX_BATCH_ITEMS, MAX_BATCH_FIELDS, MAX_BATCH_FIELD_CHARS } from "./batch-limits.ts";
export const LOCALIZATION_BATCH_AUDIT_ACTION = "localization.request.batch";

export interface LocalizationRequestItemInput {
  entityType: string;
  entityId: string;
  locale: string;
  fields?: string[] | null;
}

export interface LocalizationRequestBatchResultItem {
  entityType: string;
  entityId: string;
  locale: string;
  status: "queued" | "running" | "up_to_date" | "reused" | "skipped";
  jobId: string | null;
  pendingFields: number;
  code?: string;
}

export interface LocalizationRequestBatchResult {
  results: LocalizationRequestBatchResultItem[];
  totals: {
    queued: number;
    reused: number;
    up_to_date: number;
    skipped: number;
  };
}

export class LocalizationBatchValidationError extends Error {
  readonly code: string;
  readonly itemIndex: number | null;
  constructor(code: string, message: string, itemIndex: number | null = null) {
    super(message);
    this.name = "LocalizationBatchValidationError";
    this.code = code;
    this.itemIndex = itemIndex;
  }
}

export class LocalizationBatchPolicyError extends Error {
  readonly reason: LocalizationPolicyReason;
  readonly itemIndex: number;
  constructor(reason: LocalizationPolicyReason, itemIndex: number) {
    super(`localization request refused for item ${itemIndex}: ${reason}`);
    this.name = "LocalizationBatchPolicyError";
    this.reason = reason;
    this.itemIndex = itemIndex;
  }
}

/** Validate + coalesce duplicate (entityType, entityId, locale) items. An item
 * without fields means all pending fields (dominates a subset). */
export function normalizeBatchItems(
  items: readonly LocalizationRequestItemInput[],
  config = defaultLocaleConfig,
): LocalizationRequestItemInput[] {
  if (!Array.isArray(items) || items.length === 0) {
    throw new LocalizationBatchValidationError("invalid_request", "items must be a non-empty array.");
  }
  if (items.length > MAX_BATCH_ITEMS) {
    throw new LocalizationBatchValidationError(
      "localization_batch_too_large",
      `A localization request batch can contain at most ${MAX_BATCH_ITEMS} items.`,
    );
  }
  const byKey = new Map<string, LocalizationRequestItemInput>();
  items.forEach((raw, index) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new LocalizationBatchValidationError("invalid_request", "Each item must be an object.", index);
    }
    const entityType = typeof raw.entityType === "string" ? raw.entityType.trim() : "";
    if (!entityType || !manifestFor(entityType)) {
      throw new LocalizationBatchValidationError(
        "invalid_entity_type",
        "entityType must name an entity type declared in the localization manifest.",
        index,
      );
    }
    const entityId = typeof raw.entityId === "string" ? raw.entityId.trim() : "";
    if (!entityId) {
      throw new LocalizationBatchValidationError("invalid_request", "entityId is required.", index);
    }
    const locale = typeof raw.locale === "string" ? raw.locale.trim() : "";
    if (!locale || !isLocale(locale) || !config.isLocale(locale)) {
      throw new LocalizationBatchValidationError(
        "invalid_locale",
        "locale must be a supported locale code from the locale registry.",
        index,
      );
    }
    let fields: string[] | null = null;
    const rawFields: unknown = raw.fields;
    if (rawFields !== undefined && rawFields !== null) {
      if (
        !Array.isArray(rawFields) ||
        rawFields.length === 0 ||
        rawFields.length > MAX_BATCH_FIELDS ||
        rawFields.some((f: unknown) => typeof f !== "string" || f.trim() === "" || f.length > MAX_BATCH_FIELD_CHARS)
      ) {
        throw new LocalizationBatchValidationError(
          "invalid_fields",
          `fields must be a non-empty array of up to ${MAX_BATCH_FIELDS} JSON Pointer strings.`,
          index,
        );
      }
      fields = [...new Set((rawFields as string[]).map((f) => f.trim()))];
    }
    const key = `${entityType}\u0000${entityId}\u0000${locale}`;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, { entityType, entityId, locale, fields });
      return;
    }
    const existingFields = existing.fields;
    if (existingFields === null || existingFields === undefined || fields === null) existing.fields = null;
    else existing.fields = [...new Set([...existingFields, ...fields])].sort();
  });
  return [...byKey.values()];
}

export function requestLocalizationBatch(
  db: Database,
  actor: string,
  rawItems: readonly LocalizationRequestItemInput[],
  opts: { config?: typeof defaultLocaleConfig; outputLocale?: Locale } = {},
): LocalizationRequestBatchResult {
  const config = opts.config ?? defaultLocaleConfig;
  const items = normalizeBatchItems(rawItems, config);
  const { outputLocale = config.defaultLocale } = opts;

  // Fail closed on any policy refusal before writing any job: one MNPI or
  // non-member item rejects the whole batch.
  for (const [index, item] of items.entries()) {
    const policy = localizationPolicyCheck(db, {
      entityType: item.entityType,
      entityId: item.entityId,
      actor,
    });
    if (!policy.allowed) throw new LocalizationBatchPolicyError(policy.reason ?? "membership_required", index);
  }
  if (localizationBudgetExhausted(db)) {
    throw new LocalizationBudgetExhaustedError(localizationBudgetStatus(db));
  }

  const results: LocalizationRequestBatchResultItem[] = [];
  const totals = { queued: 0, reused: 0, up_to_date: 0, skipped: 0 };
  const run = db.transaction(() => {
    for (const item of items) {
      const rows = loadCurrentLocalizedRows(db, item.entityType, item.entityId);
      if (!rows.some((row) => row.is_source === 1)) {
        totals.skipped += 1;
        results.push({
          entityType: item.entityType,
          entityId: item.entityId,
          locale: item.locale,
          status: "skipped",
          jobId: null,
          pendingFields: 0,
          code: "localization_source_missing",
        });
        continue;
      }
      const pending = pendingLocalizationFields(db, item.entityType, item.entityId, item.locale, item.fields, config);
      if (pending.length === 0) {
        totals.up_to_date += 1;
        results.push({
          entityType: item.entityType,
          entityId: item.entityId,
          locale: item.locale,
          status: "up_to_date",
          jobId: null,
          pendingFields: 0,
        });
        continue;
      }
      const enqueued = enqueueLocalizationJob(db, {
        entityType: item.entityType,
        entityId: item.entityId,
        targetLocale: item.locale,
        fields: item.fields,
        createdBy: actor,
        requestedBy: actor,
        outputLocale,
        config,
      });
      if (enqueued.reused) {
        totals.reused += 1;
        results.push({
          entityType: item.entityType,
          entityId: item.entityId,
          locale: item.locale,
          status: "reused",
          jobId: enqueued.job.id,
          pendingFields: pending.length,
        });
      } else {
        totals.queued += 1;
        results.push({
          entityType: item.entityType,
          entityId: item.entityId,
          locale: item.locale,
          status: enqueued.job.status === "running" ? "running" : "queued",
          jobId: enqueued.job.id,
          pendingFields: pending.length,
        });
      }
    }
    if (totals.queued > 0) {
      const locales = [...new Set(results.filter((r) => r.jobId).map((r) => r.locale))].sort().join(",");
      appendAudit(db, {
        actor,
        action: LOCALIZATION_BATCH_AUDIT_ACTION,
        target: `items=${items.length};queued=${totals.queued};reused=${totals.reused};up_to_date=${totals.up_to_date};skipped=${totals.skipped};locales=${locales}`,
        now: new Date().toISOString(),
      });
    }
  });
  run();
  return { results, totals };
}
