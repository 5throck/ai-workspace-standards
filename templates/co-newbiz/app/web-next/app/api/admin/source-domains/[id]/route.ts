// Admin source-domain partial update (design 2026-12-15-s1-search-source-acquisition-design
// D-4 follow-up). Deactivation is a PATCH with `{ "active": false }` — there is no hard
// DELETE route. Audit records the field names that changed (never row contents).
import { getDb } from "../../../../../../../db/client.ts";
import { appendAudit } from "../../../../../../../db/lib/access-control.ts";
import { authenticate, requireAdmin } from "../../../../../lib/auth.ts";
import { badRequest, fail, ok } from "../../../../../lib/envelope.ts";
import {
  SourceDomainStoreError,
  type SourceDomainAdminItem,
  getSourceDomain,
  updateSourceDomain,
} from "../../../../../lib/s1-source-domains-store.ts";

const UPDATE_FIELDS = new Set([
  "name_ko",
  "name_en",
  "site_url",
  "domains",
  "category",
  "markets",
  "priority",
  "active",
  "source",
  "notes",
]);

const AUDITED_FIELDS = [
  "name_ko",
  "name_en",
  "site_url",
  "domains",
  "category",
  "markets",
  "priority",
  "active",
  "source",
  "notes",
] as const;

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireAdmin(auth.auth);
  if (denied) return denied;

  const { id } = await params;
  const body = (await request.json().catch(() => null)) as unknown;
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return badRequest("invalid_request", "request body must be a JSON object.");
  }
  const patch = body as Record<string, unknown>;
  const keys = Object.keys(patch);
  const unknownFields = keys.filter((key) => !UPDATE_FIELDS.has(key));
  if (unknownFields.length > 0) {
    return badRequest("invalid_request", `unknown field(s): ${unknownFields.join(", ")}.`);
  }
  if (keys.length === 0) {
    return badRequest("invalid_request", "at least one field is required.");
  }

  const db = getDb();
  const now = new Date().toISOString();
  try {
    const item = db.transaction(() => {
      const before = getSourceDomain(db, id);
      const updated = updateSourceDomain(db, id, patch, auth.auth.userId, { now });
      const changed = AUDITED_FIELDS.filter((field) => {
        if (!Object.hasOwn(patch, field)) return false;
        if (!before) return true;
        return (
          JSON.stringify(before[field as keyof SourceDomainAdminItem]) !==
          JSON.stringify(updated[field as keyof SourceDomainAdminItem])
        );
      });
      appendAudit(db, {
        actor: auth.auth.userId,
        action: "s1_source_domain.update",
        target: `${id}: ${changed.join(",") || "noop"}`,
        now,
      });
      return updated;
    })();
    return ok({ item });
  } catch (err) {
    if (err instanceof SourceDomainStoreError) return fail(err.status, err.code, err.message, err.details);
    throw err;
  }
}
