import { getDb } from "../../../../../../../../db/client.ts";
import { authenticate, callPathOf, requireBusinessActor } from "../../../../../../lib/auth.ts";
import { fail, notFound, ok } from "../../../../../../lib/envelope.ts";
import {
  listMarketSupportingSources,
  recordMarketSupportingSource,
  supportingSourceSchema,
} from "../../../../../../lib/market-supporting-source.ts";

type RouteContext = { params: Promise<{ industryId: string }> };

export async function GET(request: Request, { params }: RouteContext) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "read");
  if (denied) return denied;
  const { industryId } = await params;
  const db = getDb();
  if (!db.query("SELECT id FROM md_industry WHERE id = ?").get(industryId)) return notFound();
  return ok({ sources: listMarketSupportingSources(db, industryId) });
}

export async function POST(request: Request, { params }: RouteContext) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "write", {
    viewerMessage: "Recording supporting sources requires the analyst role or higher.",
  });
  if (denied) return denied;
  const parsed = supportingSourceSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return fail(400, "invalid_supporting_source", "Invalid supporting source.", {
      issues: parsed.error.issues.map(({ path, message }) => ({ path, message })),
    });
  }
  const { industryId } = await params;
  const db = getDb();
  if (!db.query("SELECT id FROM md_industry WHERE id = ?").get(industryId)) return notFound();
  const result = recordMarketSupportingSource(db, industryId, parsed.data, auth.auth.userId, callPathOf(auth.auth));
  if (!result) return notFound("No such analysis version for this industry.");
  return ok(result, result.created ? 201 : 200);
}
