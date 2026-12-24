// Batch on-demand localization request (design
// 2026-12-21-localization-request-workflow-design §5).
//
// POST /api/localization/requests/batch
//   body { items: [{ entityType|entity_type, entityId|entity_id, locale, fields? }] }
//   -> 202/200 { results: [...], totals: { queued, reused, up_to_date, skipped } }
// Fail-closed on validation/policy/budget: nothing enqueued when any item is
// invalid/refused or the monthly cap is exhausted. Never calls an LLM.
import { getDb } from "../../../../../../../db/client.ts";
import { authenticate, requireBusinessActor } from "../../../../../lib/auth.ts";
import { badRequest, fail, ok } from "../../../../../lib/envelope.ts";
import {
  isLocalizationBudgetExhaustedError,
  localizationBudgetStatus,
} from "../../../../../lib/localization/budget.ts";
import { checkLocalizationBatchRateLimit } from "../../../../../lib/localization/enqueue.ts";
import { isLocalizationPolicyError } from "../../../../../lib/localization/scope.ts";
import { localizationBudgetRefusal, localizationPolicyRefusal } from "../../../../../lib/localization/http.ts";
import {
  LocalizationBatchPolicyError,
  LocalizationBatchValidationError,
  MAX_BATCH_FIELD_CHARS,
  MAX_BATCH_FIELDS,
  MAX_BATCH_ITEMS,
  normalizeBatchItems,
  requestLocalizationBatch,
  type LocalizationRequestItemInput,
} from "../../../../../lib/localization/request-batch.ts";
import { resolveRequestLocale } from "../../../../../lib/request-locale.ts";
import { route } from "../../../../../lib/route.ts";

function asNonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function parseItem(raw: unknown, index: number): LocalizationRequestItemInput {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new LocalizationBatchValidationError("invalid_request", "Each batch item must be a JSON object.", index);
  }
  const rec = raw as Record<string, unknown>;
  const entityType = asNonEmptyString(rec.entityType ?? rec.entity_type);
  const entityId = asNonEmptyString(rec.entityId ?? rec.entity_id);
  const locale = asNonEmptyString(rec.locale ?? rec.targetLocale ?? rec.target_locale);
  if (!entityType) throw new LocalizationBatchValidationError("invalid_entity_type", "entity_type is required.", index);
  if (!entityId) throw new LocalizationBatchValidationError("invalid_request", "entity_id is required.", index);
  if (!locale) throw new LocalizationBatchValidationError("invalid_locale", "locale is required.", index);
  let fields: string[] | null = null;
  if (rec.fields !== undefined && rec.fields !== null) {
    if (
      !Array.isArray(rec.fields) ||
      rec.fields.length === 0 ||
      rec.fields.length > MAX_BATCH_FIELDS ||
      rec.fields.some((f) => typeof f !== "string" || f.trim() === "" || f.length > MAX_BATCH_FIELD_CHARS)
    ) {
      throw new LocalizationBatchValidationError(
        "invalid_fields",
        `fields must be a non-empty array of up to ${MAX_BATCH_FIELDS} JSON Pointer strings.`,
        index,
      );
    }
    fields = [...new Set((rec.fields as string[]).map((f) => f.trim()))];
  }
  return { entityType, entityId, locale, fields };
}

export const POST = route(async (request: Request) => {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "write", {
    viewerMessage: "Localization requests require the analyst role or higher.",
  });
  if (denied) return denied;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return badRequest("invalid_json", "Request body must be JSON.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return badRequest("invalid_request", "Request body must be a JSON object.");
  }
  const rawItems = (body as Record<string, unknown>).items;
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return badRequest("invalid_request", "items must be a non-empty array.");
  }
  if (rawItems.length > MAX_BATCH_ITEMS) {
    return badRequest(
      "localization_batch_too_large",
      `A localization request batch can contain at most ${MAX_BATCH_ITEMS} items.`,
    );
  }

  const db = getDb();
  const requestLocale = await resolveRequestLocale(request, auth.auth, { db });

  let items: LocalizationRequestItemInput[];
  try {
    items = rawItems.map((raw, index) => parseItem(raw, index));
    // Validate manifest/locale/fields before charging the rate limiter so a
    // malformed batch does not consume quota.
    normalizeBatchItems(items);
  } catch (err) {
    if (err instanceof LocalizationBatchValidationError) {
      return badRequest(err.code, err.message);
    }
    throw err;
  }
  const rate = checkLocalizationBatchRateLimit(auth.auth.userId, rawItems.length);
  if (!rate.allowed) {
    return fail(429, "rate_limited", "Too many localization batch items. Try again shortly.", {
      retry_after_seconds: rate.retryAfterSeconds,
    });
  }

  try {
    const result = requestLocalizationBatch(db, auth.auth.userId, items, { outputLocale: requestLocale });
    const status = result.totals.queued + result.totals.reused > 0 ? 202 : 200;
    return ok(result, status);
  } catch (err) {
    if (err instanceof LocalizationBatchValidationError) return badRequest(err.code, err.message);
    if (err instanceof LocalizationBatchPolicyError) {
      return localizationPolicyRefusal(err.reason, { item_index: err.itemIndex });
    }
    if (isLocalizationPolicyError(err)) return localizationPolicyRefusal(err.reason);
    if (isLocalizationBudgetExhaustedError(err)) return localizationBudgetRefusal(localizationBudgetStatus(db));
    throw err;
  }
});
