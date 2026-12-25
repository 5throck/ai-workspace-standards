// 경쟁사 웹검색 재제안 (md_company 주체) — member 라우트와 동일 계약.
import { authenticate, requireBusinessActor } from "../../../../../../lib/auth.ts";
import { notFound, ok } from "../../../../../../lib/envelope.ts";
import { resolveRequestLocale } from "../../../../../../lib/request-locale.ts";
import { getDb } from "../../../../../../../../db/client.ts";
import { resolveCompanySubject } from "../../../../../../lib/company-profile-pipeline.ts";
import { webSearchCompetitorProposals } from "../../../../../../lib/competitor-web-proposals.ts";

export async function POST(request: Request, { params }: { params: Promise<{ companyId: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "write", {
    viewerMessage: "Web-search proposal generation requires the analyst role or higher.",
  });
  if (denied) return denied;
  const { companyId } = await params;
  const db = getDb();
  const outputLocale = await resolveRequestLocale(request, auth.auth, { db });
  if (!db.query("SELECT id FROM md_company WHERE id = ?").get(companyId)) return notFound();
  const result = await webSearchCompetitorProposals(
    db,
    resolveCompanySubject(db, companyId),
    auth.auth.userId,
    outputLocale,
  );
  return ok(result, 200, { suggestions: result.suggestions.length });
}
