// PATCH /api/companies/[companyId] — partial update of company jurisdiction /
// listing hints (design 2026-12-15-overseas-financial-sourcing §5.2, §9.1, §12).
// analyst/admin only; country_iso and every listing_jurisdictions entry must be
// an officially assigned ISO 3166-1 alpha-2 code present in md_country; 400
// INVALID_ISO_CODE otherwise. Success is audit-logged COMPANY_JURISDICTION_UPDATED.
import { getDb } from "../../../../../../db/client.ts";
import { appendAudit } from "../../../../../../db/lib/access-control.ts";
import { withRouteRefusalAudit } from "../../../../lib/auth-refusal-audit.ts";
import { authenticate } from "../../../../lib/auth.ts";
import { fail, ok } from "../../../../lib/envelope.ts";
import {
  CompanyPatchValidationError,
  getCompanyHintsRow,
  hintsFromRow,
  normalizeCompanyPatch,
} from "../../../../lib/overseas-financial-api.ts";

export async function PATCH(request: Request, { params }: { params: Promise<{ companyId: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  if (auth.auth.role === "viewer") {
    return withRouteRefusalAudit(auth.auth, { code: "role_required", detail: "analyst_role_required" }, () =>
      fail(403, "FORBIDDEN", "This action requires the analyst or admin role."),
    );
  }
  const { companyId } = await params;
  const db = getDb();
  const beforeRow = getCompanyHintsRow(db, companyId);
  if (!beforeRow) return fail(404, "NOT_FOUND", "Company not found.");
  const rawBody = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    return fail(400, "BAD_REQUEST", "Request body must be a JSON object.");
  }
  const allowed = ["country_iso", "ticker", "exchange", "listing_jurisdictions"];
  if (!allowed.some((k) => k in rawBody)) {
    return fail(400, "BAD_REQUEST", "At least one jurisdiction hint field is required.");
  }
  let patch: ReturnType<typeof normalizeCompanyPatch>;
  try {
    patch = normalizeCompanyPatch(db, rawBody);
  } catch (err) {
    if (err instanceof CompanyPatchValidationError) return fail(400, err.code, err.message);
    throw err;
  }
  const sets: string[] = [];
  const vals: unknown[] = [];
  if ("country_iso" in patch) {
    sets.push("country_iso = ?");
    vals.push(patch.country_iso ?? null);
  }
  if ("ticker" in patch) {
    sets.push("ticker = ?");
    vals.push(patch.ticker ?? null);
  }
  if ("exchange" in patch) {
    sets.push("exchange = ?");
    vals.push(patch.exchange ?? null);
  }
  if ("listing_jurisdictions" in patch) {
    sets.push("listing_jurisdictions_json = ?");
    vals.push(patch.listing_jurisdictions === null ? null : JSON.stringify(patch.listing_jurisdictions));
  }
  const now = new Date().toISOString();
  const before = hintsFromRow(beforeRow);
  try {
    db.run(`UPDATE md_company SET ${sets.join(", ")} WHERE id = ?`, [...vals, companyId]);
  } catch (err) {
    return fail(400, "INVALID_ISO_CODE", err instanceof Error ? err.message : "Update failed.");
  }
  const afterRow = getCompanyHintsRow(db, companyId);
  if (!afterRow) return fail(404, "NOT_FOUND", "Company not found.");
  const after = hintsFromRow(afterRow);
  appendAudit(db, {
    actor: auth.auth.userId,
    action: "COMPANY_JURISDICTION_UPDATED",
    target: `${companyId}:${JSON.stringify({ before, after })}`,
    now,
  });
  return ok({
    id: afterRow.id,
    name_ko: afterRow.name_ko,
    name_en: afterRow.name_en,
    ...after,
    previous: before,
    company: {
      id: afterRow.id,
      name_ko: afterRow.name_ko,
      name_en: afterRow.name_en,
      ...after,
    },
  });
}
