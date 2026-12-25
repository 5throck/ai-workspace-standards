// GET /api/companies/[companyId]/financial-sources/candidates?source_code=…
// Returns the stored ambiguous candidate list for human pick (design §9.1).
import { getDb } from "../../../../../../../../db/client.ts";
import { authenticate, requireBusinessActor } from "../../../../../../lib/auth.ts";
import { fail, ok } from "../../../../../../lib/envelope.ts";
import { getRegistryRecord } from "../../../../../../lib/financial-source-registry.ts";
import { lookupSourceByCode } from "../../../../../../../../db/repositories/overseas-financial.repository.ts";

export async function GET(request: Request, { params }: { params: Promise<{ companyId: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "read");
  if (denied) return denied;
  const { companyId } = await params;
  const url = new URL(request.url);
  const sourceCode = url.searchParams.get("source_code")?.trim().toLowerCase() ?? "";
  if (!sourceCode) return fail(400, "BAD_REQUEST", "source_code query parameter is required.");
  if (!getRegistryRecord(sourceCode)) return fail(400, "BAD_REQUEST", `Unknown source_code: ${sourceCode}`);
  const db = getDb();
  const company = db.query("SELECT id FROM md_company WHERE id = ?").get(companyId);
  if (!company) return fail(404, "NOT_FOUND", "Company not found.");
  const source = lookupSourceByCode(db, sourceCode);
  if (!source) return fail(404, "NOT_FOUND", "Source not found.");
  const link = db
    .query("SELECT * FROM company_financial_source_link WHERE company_id = ? AND source_id = ?")
    .get(companyId, source.id) as {
    candidates_json: string | null;
    resolution_state: string;
    updated_at: string;
  } | null;
  let candidates: Array<Record<string, unknown>> = [];
  if (link?.candidates_json) {
    try {
      const parsed = JSON.parse(link.candidates_json);
      if (Array.isArray(parsed)) {
        candidates = parsed.map((c) => {
          const raw = c as Record<string, unknown>;
          return {
            name: raw.name ?? "",
            identifier_kind: raw.identifierKind ?? raw.identifier_kind ?? null,
            identifier_value: raw.identifierValue ?? raw.identifier_value ?? null,
            exchange: raw.exchange ?? null,
            ticker: raw.ticker ?? null,
            score_label: raw.scoreLabel ?? raw.score_label ?? raw.scoreLabel ?? "exact",
            former_name: Boolean(raw.formerName ?? raw.former_name),
            successor: Boolean(raw.successor),
            predecessor: Boolean(raw.predecessor),
          };
        });
      }
    } catch {
      candidates = [];
    }
  }
  const expiresAt = link?.updated_at ? new Date(Date.parse(link.updated_at) + 24 * 60 * 60 * 1000).toISOString() : null;
  return ok(
    {
      source_code: sourceCode,
      resolution_state: link?.resolution_state ?? null,
      candidates,
      expires_at: expiresAt,
    },
    200,
    { count: candidates.length },
  );
}
