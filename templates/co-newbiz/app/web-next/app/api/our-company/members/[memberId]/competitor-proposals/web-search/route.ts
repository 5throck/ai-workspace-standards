// 경쟁사 웹검색 재제안 — 실검색 근거 기반 후보 도출(ADR-0142 후속, 브라운필드
// web-search 사다리 준용). 저장은 없다 — 수용은 사람.
import { authenticate, requireBusinessActor } from "../../../../../../../lib/auth.ts";
import { notFound, ok } from "../../../../../../../lib/envelope.ts";
import { resolveRequestLocale } from "../../../../../../../lib/request-locale.ts";
import { getDb } from "../../../../../../../../../db/client.ts";
import { resolveMemberSubject } from "../../../../../../../lib/company-profile-pipeline.ts";
import { webSearchCompetitorProposals } from "../../../../../../../lib/competitor-web-proposals.ts";

export async function POST(request: Request, { params }: { params: Promise<{ memberId: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "write", {
    viewerMessage: "Web-search proposal generation requires the analyst role or higher.",
  });
  if (denied) return denied;
  const { memberId } = await params;
  const db = getDb();
  const outputLocale = await resolveRequestLocale(request, auth.auth, { db });
  if (!db.query("SELECT id FROM company_group_member WHERE id = ?").get(memberId)) return notFound();
  const result = await webSearchCompetitorProposals(
    db,
    resolveMemberSubject(db, memberId),
    auth.auth.userId,
    outputLocale,
  );
  return ok(result, 200, { suggestions: result.suggestions.length });
}
