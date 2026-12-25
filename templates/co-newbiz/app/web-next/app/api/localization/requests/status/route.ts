// Localization request status (design 2026-12-21-localization-request-workflow §4).
//
// GET /api/localization/requests/status?entity_type=&entity_id=&locale=
// Read-only: returns the latest localize_artifact job state for one entity +
// target locale and the remaining pending-field count. No content, no writes,
// no LLM calls; same entity visibility/policy guard as the request route.
import { getDb } from "../../../../../../../db/client.ts";
import { authenticate, requireBusinessActor } from "../../../../../lib/auth.ts";
import { badRequest, ok } from "../../../../../lib/envelope.ts";
import { isLocale, type Locale } from "../../../../../i18n/config.ts";
import { localizationBudgetExhausted } from "../../../../../lib/localization/budget.ts";
import { localizationPolicyRefusal } from "../../../../../lib/localization/http.ts";
import { manifestFor } from "../../../../../lib/localization/manifest.ts";
import { pendingLocalizationFields } from "../../../../../lib/localization/enqueue.ts";
import { localizationPolicyCheck } from "../../../../../lib/localization/scope.ts";
import { localizationRequestState } from "../../../../../lib/localization/status.ts";
import { resolveRequestLocale } from "../../../../../lib/request-locale.ts";
import { route } from "../../../../../lib/route.ts";

function asNonEmptyString(value: string | null): string | null {
  return value && value.trim() !== "" ? value.trim() : null;
}

export const GET = route(async (request: Request) => {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "read");
  if (denied) return denied;

  const url = new URL(request.url);
  const entityType = asNonEmptyString(url.searchParams.get("entityType") ?? url.searchParams.get("entity_type"));
  const entityId = asNonEmptyString(url.searchParams.get("entityId") ?? url.searchParams.get("entity_id"));
  if (!entityType || !manifestFor(entityType)) {
    return badRequest(
      "invalid_entity_type",
      "entity_type must name an entity type declared in the localization manifest.",
    );
  }
  if (!entityId) return badRequest("invalid_request", "entity_id is required.");
  const db = getDb();
  const rawLocale = asNonEmptyString(url.searchParams.get("locale"));
  let locale: string;
  if (rawLocale) {
    if (!isLocale(rawLocale)) {
      return badRequest("invalid_locale", "locale must be a supported locale code from the locale registry.");
    }
    locale = rawLocale;
  } else {
    locale = await resolveRequestLocale(request, auth.auth, { db });
  }

  const policy = localizationPolicyCheck(db, {
    entityType,
    entityId,
    actor: auth.auth.userId,
  });
  if (!policy.allowed) return localizationPolicyRefusal(policy.reason);

  const state = localizationRequestState(db, entityType, entityId, locale);
  let pendingFields = 0;
  try {
    pendingFields = pendingLocalizationFields(db, entityType, entityId, locale as Locale).length;
  } catch {
    pendingFields = 0;
  }
  return ok({
    entityType,
    entityId,
    locale,
    ...state,
    pendingFields,
    budgetExhausted: localizationBudgetExhausted(db),
  });
});
