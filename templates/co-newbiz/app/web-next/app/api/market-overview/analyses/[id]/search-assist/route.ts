// S1 user-assisted source acquisition (design 2026-12-15-s1-search-source-acquisition-design
// D-9/D-10/D-11, §4.4, §5.3).
//
// POST {mode:"url", url} | {mode:"keywords", keywords:string[]}
//   → 200 {candidates, reference_prefill, quotes, warnings}
//   → 400/401/403/404/422/429 on validation/auth/rate-limit errors.
//
// Auth write required (viewer 403). No DB writes other than one audit row
// (`market_sizing_analysis.search_assist`, summary only — never raw URL/keywords).
// Never saves an external reference and never triggers a pipeline run.
import { getDb } from "../../../../../../../../db/client.ts";
import { authenticate, requireBusinessActor } from "../../../../../../lib/auth.ts";
import { fail, ok } from "../../../../../../lib/envelope.ts";
import { runSearchAssist } from "../../../../../../lib/s1-search-assist.ts";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "write", {
    viewerMessage: "Source search assist requires the analyst role or higher.",
  });
  if (denied) return denied;

  const { id } = await params;
  const body = await request.json().catch(() => null);
  const db = getDb();
  const result = await runSearchAssist(db, {
    analysisId: id,
    userId: auth.auth.userId,
    body,
  });
  if (result.status !== 200) {
    return fail(result.status, result.code, result.message, result.details);
  }
  return ok(result.data);
}
