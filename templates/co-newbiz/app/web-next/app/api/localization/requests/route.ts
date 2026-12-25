// On-demand localization request (ADR-0230 / design
// 2026-12-16-llm-output-locale §7.5, §9.2-§9.3, §12 row 8).
//
// POST /api/localization/requests
//   body { entity_type | entityType, entity_id | entityId, locale, fields? }
//   -> 202 { entityType, entityId, locale, jobId, status: "queued"|"running", reused, pendingFields }
//   -> 200 { ..., status: "up_to_date", jobId: null } when every requested field is already fresh
// Never translates synchronously: enqueues (or reuses) one `localize_artifact`
// execution job. GET reads stay side-effect free; this route is the explicit
// write-side trigger the UI calls once when a field is missing.
import { getDb } from "../../../../../../db/client.ts";
import { appendAudit } from "../../../../../../db/lib/access-control.ts";
import { authenticate, requireBusinessActor } from "../../../../lib/auth.ts";
import { badRequest, fail, notFound, ok } from "../../../../lib/envelope.ts";
import { localizationBudgetRefusal, localizationPolicyRefusal } from "../../../../lib/localization/http.ts";
import { isLocale } from "../../../../i18n/config.ts";
import { manifestFor } from "../../../../lib/localization/manifest.ts";
import { loadCurrentLocalizedRows } from "../../../../lib/localization/read.ts";
import {
  checkLocalizationRequestRateLimit,
  enqueueLocalizationJob,
  pendingLocalizationFields,
} from "../../../../lib/localization/enqueue.ts";
import { isLocalizationBudgetExhaustedError, localizationBudgetStatus } from "../../../../lib/localization/budget.ts";
import {
  isLocalizationPolicyError,
  localizationPolicyCheck,
  type LocalizationPolicyReason,
} from "../../../../lib/localization/scope.ts";
import { resolveRequestLocale } from "../../../../lib/request-locale.ts";
import { route } from "../../../../lib/route.ts";

const MAX_FIELDS = 200;
const MAX_FIELD_CHARS = 300;

function asNonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function policyRefusal(reason: LocalizationPolicyReason | null) {
  return localizationPolicyRefusal(reason);
}

function budgetRefusal() {
  return localizationBudgetRefusal(localizationBudgetStatus(getDb()));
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
  const raw = body as Record<string, unknown>;
  const entityType = asNonEmptyString(raw.entityType ?? raw.entity_type);
  const entityId = asNonEmptyString(raw.entityId ?? raw.entity_id);
  if (!entityType || !manifestFor(entityType)) {
    return badRequest(
      "invalid_entity_type",
      "entity_type must name an entity type declared in the localization manifest.",
    );
  }
  if (!entityId) {
    return badRequest("invalid_request", "entity_id is required.");
  }
  const db = getDb();

  const requestLocale = await resolveRequestLocale(request, auth.auth, { db });
  const localeRaw = raw.locale ?? raw.targetLocale ?? raw.target_locale;
  let targetLocale: string;
  if (localeRaw !== undefined && localeRaw !== null && localeRaw !== "") {
    if (typeof localeRaw !== "string" || !isLocale(localeRaw)) {
      return badRequest("invalid_locale", "locale must be a supported locale code from the locale registry.");
    }
    targetLocale = localeRaw;
  } else {
    targetLocale = requestLocale;
  }

  let fields: string[] | null = null;
  if (raw.fields !== undefined && raw.fields !== null) {
    if (
      !Array.isArray(raw.fields) ||
      raw.fields.length === 0 ||
      raw.fields.length > MAX_FIELDS ||
      raw.fields.some((f) => typeof f !== "string" || f.trim() === "" || f.length > MAX_FIELD_CHARS)
    ) {
      return badRequest(
        "invalid_fields",
        `fields must be a non-empty array of up to ${MAX_FIELDS} JSON Pointer strings.`,
      );
    }
    fields = [...new Set((raw.fields as string[]).map((f) => f.trim()))];
  }

  const rate = checkLocalizationRequestRateLimit(auth.auth.userId);
  if (!rate.allowed) {
    return fail(429, "rate_limited", "Too many localization requests. Try again shortly.", {
      retry_after_seconds: rate.retryAfterSeconds,
    });
  }

  // MNPI exclusion and requester project membership (ADR-0237 decision 8):
  // checked before any read/enqueue so a refused request has no side effect.
  const policy = localizationPolicyCheck(db, {
    entityType,
    entityId,
    actor: auth.auth.userId,
  });
  if (!policy.allowed) return policyRefusal(policy.reason);

  if (entityType === "market_sizing_version") {
    const exists = db.query("SELECT id FROM market_sizing_version WHERE id = ?").get(entityId) as { id: string } | null;
    if (!exists) return notFound("Localization entity not found.");
  }
  const rows = loadCurrentLocalizedRows(db, entityType, entityId);
  if (!rows.some((row) => row.is_source === 1)) {
    return fail(
      409,
      "localization_source_missing",
      "No source localized_content rows exist for this entity — localization needs source rows first.",
    );
  }
  if (fields) {
    const sourcePaths = new Set(rows.filter((row) => row.is_source === 1).map((row) => row.field_path));
    if (!fields.some((field) => sourcePaths.has(field))) {
      return badRequest("invalid_fields", "fields does not match any source field path of this entity.");
    }
  }

  const pendingFields = pendingLocalizationFields(db, entityType, entityId, targetLocale, fields);
  if (pendingFields.length === 0) {
    return ok({
      entityType,
      entityId,
      locale: targetLocale,
      jobId: null,
      status: "up_to_date",
      reused: true,
      pendingFields: 0,
    });
  }

  let enqueued: ReturnType<typeof enqueueLocalizationJob>;
  try {
    enqueued = enqueueLocalizationJob(db, {
      entityType,
      entityId,
      targetLocale,
      fields,
      createdBy: auth.auth.userId,
      requestedBy: auth.auth.userId,
      outputLocale: requestLocale,
    });
  } catch (err) {
    if (isLocalizationBudgetExhaustedError(err)) return budgetRefusal();
    if (isLocalizationPolicyError(err)) return policyRefusal(err.reason);
    throw err;
  }
  if (!enqueued.reused) {
    appendAudit(db, {
      actor: auth.auth.userId,
      action: "localization.request",
      target: `${entityType}:${entityId}#locale:${targetLocale}#fields:${fields?.length ?? "all"}`,
      now: new Date().toISOString(),
    });
  }
  return ok(
    {
      entityType,
      entityId,
      locale: targetLocale,
      jobId: enqueued.job.id,
      status: enqueued.job.status,
      reused: enqueued.reused,
      pendingFields: pendingFields.length,
    },
    202,
  );
});
