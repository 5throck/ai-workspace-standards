// GET /api/companies/[companyId]/financial-sources — registry status array
// for one company (design §9.1). viewer+.
import { getDb } from "../../../../../../../db/client.ts";
import { authenticate, requireBusinessActor } from "../../../../../lib/auth.ts";
import { fail, ok } from "../../../../../lib/envelope.ts";
import { getRegistryRecord, listRegistryRecords } from "../../../../../lib/financial-source-registry.ts";

export async function GET(request: Request, { params }: { params: Promise<{ companyId: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "read");
  if (denied) return denied;
  const { companyId } = await params;
  const db = getDb();
  const company = db.query("SELECT id FROM md_company WHERE id = ?").get(companyId);
  if (!company) return fail(404, "NOT_FOUND", "Company not found.");
  const url = new URL(request.url);
  const sourceCodeParam = url.searchParams.get("source_code");
  if (sourceCodeParam && !getRegistryRecord(sourceCodeParam)) {
    return fail(400, "BAD_REQUEST", `Unknown source_code: ${sourceCodeParam}`);
  }
  const links = db
    .query(
      `SELECT l.*, s.code AS source_code
         FROM company_financial_source_link l
         JOIN md_source s ON s.id = l.source_id
        WHERE l.company_id = ?`,
    )
    .all(companyId) as Array<{
    source_code: string;
    resolution_state: string;
    resolution_path: string | null;
    identifier_kind: string | null;
    identifier_value: string | null;
    candidates_json: string | null;
    last_fetch_at: string | null;
    last_filing_date: string | null;
    last_failure_code: string | null;
    last_failure_detail: string | null;
    updated_at: string;
  }>;
  const bySource = new Map(links.map((l) => [l.source_code, l]));
  const records = listRegistryRecords().filter(
    (r) => !sourceCodeParam || r.code === sourceCodeParam.trim().toLowerCase(),
  );
  const data = records.map((rec) => {
    const link = bySource.get(rec.code) ?? null;
    let candidates: unknown[] = [];
    if (link?.candidates_json) {
      try {
        const parsed = JSON.parse(link.candidates_json);
        if (Array.isArray(parsed)) candidates = parsed;
      } catch {
        candidates = [];
      }
    }
    return {
      source_code: rec.code,
      display_name: rec.displayName,
      tier: rec.tier,
      tier_state: rec.tierState,
      attribution: rec.attributionText,
      resolution_state: link?.resolution_state ?? null,
      resolution_path: link?.resolution_path ?? null,
      identifier_kind: link?.identifier_kind ?? null,
      identifier_value: link?.identifier_value ?? null,
      candidates_count: candidates.length,
      last_fetch_at: link?.last_fetch_at ?? null,
      last_filing_date: link?.last_filing_date ?? null,
      last_failure_code: link?.last_failure_code ?? null,
      last_failure_detail: link?.last_failure_detail ?? null,
      updated_at: link?.updated_at ?? null,
    };
  });
  return ok(data, 200, { count: data.length });
}
