// GET /api/companies/[companyId]/financial-sources/failures — cursor-paginated
// fetch attempt history (design §9.1). viewer+. limit default 50, max 200.
import { getDb } from "../../../../../../../../db/client.ts";
import { authenticate, requireBusinessActor } from "../../../../../../lib/auth.ts";
import { fail, ok } from "../../../../../../lib/envelope.ts";
import { isFinancialSourceReasonCode } from "../../../../../../lib/financial-source-reason-codes.ts";
import {
  listFetchAttempts,
  lookupSourceByCode,
} from "../../../../../../../../db/repositories/overseas-financial.repository.ts";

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
  const sourceCode = url.searchParams.get("source_code")?.trim().toLowerCase() ?? null;
  const code = url.searchParams.get("code")?.trim() ?? null;
  const cursor = url.searchParams.get("cursor");
  const limitRaw = url.searchParams.get("limit");
  const limit = limitRaw === null ? 50 : Number(limitRaw);
  if (!Number.isInteger(limit) || limit <= 0 || limit > 200) {
    return fail(400, "BAD_REQUEST", "limit must be an integer between 1 and 200.");
  }
  if (code && !isFinancialSourceReasonCode(code)) {
    return fail(400, "BAD_REQUEST", `Unknown reason code: ${code}`);
  }
  let sourceId: string | null = null;
  if (sourceCode) {
    const source = lookupSourceByCode(db, sourceCode);
    if (!source) return fail(400, "BAD_REQUEST", `Unknown source_code: ${sourceCode}`);
    sourceId = source.id;
  }
  let offset = 0;
  if (cursor) {
    try {
      const decoded = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as { offset?: number };
      if (!Number.isInteger(decoded.offset) || (decoded.offset as number) < 0) throw new Error("bad cursor");
      offset = decoded.offset as number;
    } catch {
      return fail(400, "BAD_REQUEST", "Invalid cursor.");
    }
  }
  let rows = listFetchAttempts(db, companyId, sourceId ?? undefined);
  if (code) rows = rows.filter((r) => r.outcome_code === code);
  // newest first for stable pagination
  rows = [...rows].sort((a, b) => {
    const at = String(b.attempted_at ?? "").localeCompare(String(a.attempted_at ?? ""));
    return at !== 0 ? at : String(b.id ?? "").localeCompare(String(a.id ?? ""));
  });
  const page = rows.slice(offset, offset + limit);
  const nextOffset = offset + page.length;
  const nextCursor =
    nextOffset < rows.length ? Buffer.from(JSON.stringify({ offset: nextOffset }), "utf8").toString("base64url") : null;
  const items = page.map((r) => ({
    attempt_id: r.id,
    attempted_at: r.attempted_at,
    outcome_code: r.outcome_code,
    outcome_detail: r.outcome_detail,
    resource_type: r.resource_type,
    resource_key: r.resource_key,
    http_status: r.http_status,
    fact_count: r.fact_count,
    derived_count: r.derived_count,
    request_cost: r.request_cost,
  }));
  return ok({ items, next_cursor: nextCursor }, 200, { next_cursor: nextCursor, limit, count: items.length });
}
