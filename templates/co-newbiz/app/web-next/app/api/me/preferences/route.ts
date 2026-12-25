// Self-service locale preference (ADR-0230, design 2026-12-16-llm-output-locale
// §4.1/§4.2). PUT /api/me/preferences writes app_user.preferred_locale for the
// authenticated caller; the LocaleSwitcher persists the choice here so
// non-browser callers (MCP tools, API tokens) inherit the user's language.
import { getDb } from "../../../../../../db/client.ts";
import { appendAudit } from "../../../../../../db/lib/access-control.ts";
import { authenticate } from "../../../../lib/auth.ts";
import { badRequest, notFound, ok } from "../../../../lib/envelope.ts";
import { isLocale } from "../../../../i18n/config.ts";
import { route } from "../../../../lib/route.ts";

// biome-ignore lint/suspicious/noExplicitAny: parsed JSON body is validated field by field
function parsePreferenceBody(
  body: unknown,
): { ok: true; value: string | null } | { ok: false; code: string; message: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, code: "invalid_request", message: "Request body must be a JSON object." };
  }
  const record = body as Record<string, unknown>;
  const hasPreferred = Object.hasOwn(record, "preferredLocale");
  const hasLocale = Object.hasOwn(record, "locale");
  if (!hasPreferred && !hasLocale) {
    return {
      ok: false,
      code: "invalid_request",
      message: "preferredLocale is required — a supported locale code, or null to clear.",
    };
  }
  const raw = hasPreferred ? record.preferredLocale : record.locale;
  if (raw === null) return { ok: true, value: null };
  if (typeof raw !== "string" || !isLocale(raw)) {
    return {
      ok: false,
      code: "invalid_locale",
      message: "preferredLocale must be a supported locale code from the locale registry, or null.",
    };
  }
  return { ok: true, value: raw };
}

export const PUT = route(async (request: Request) => {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const actor = auth.auth.userId;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return badRequest("invalid_json", "Request body must be JSON.");
  }
  const parsed = parsePreferenceBody(body);
  if (!parsed.ok) return badRequest(parsed.code, parsed.message);

  const db = getDb();
  const current = db.query("SELECT preferred_locale FROM app_user WHERE user_id = ?").get(actor) as
    | { preferred_locale: string | null }
    | undefined;
  if (!current) return notFound("Account not found.");

  const next = parsed.value;
  db.run("UPDATE app_user SET preferred_locale = ? WHERE user_id = ?", [next, actor]);
  appendAudit(db, {
    actor,
    action: "user.preferences_update",
    target: `${actor}#preferred_locale:${current.preferred_locale ?? "null"}->${next ?? "null"}`,
    now: new Date().toISOString(),
  });
  return ok({ preferredLocale: next });
});
