import { z } from "zod";

import { getDb } from "../../../../../../../../../db/client.ts";
import { authenticate, requireBusinessActor } from "../../../../../../../lib/auth.ts";
import { badRequest, fail, notFound, ok } from "../../../../../../../lib/envelope.ts";
import {
  getPublisherEvidenceRun,
  latestPublisherBaseVersion,
  listPublisherEvidenceDrafts,
  listPublisherEvidenceRuns,
  recordPublisherEvidenceRun,
} from "../../../../../../../lib/s1-publisher-evidence-store.ts";
import { runSearchAssist } from "../../../../../../../lib/s1-search-assist.ts";
import { getEvidenceReview } from "../../../../../../../lib/s1-evidence-review-store.ts";

const inputSchema = z.strictObject({ url: z.string().min(1).max(2000) });
type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "read");
  if (denied) return denied;
  const { id } = await params;
  const db = getDb();
  if (!db.query("SELECT 1 FROM market_sizing_analysis WHERE id = ?").get(id)) return notFound();
  const runId = new URL(request.url).searchParams.get("run_id");
  if (runId === null) return ok({ runs: listPublisherEvidenceRuns(db, id) });
  const run = getPublisherEvidenceRun(db, id, runId);
  if (!run) return notFound("Publisher evidence run not found.");
  const review = getEvidenceReview(db, id);
  return ok({
    run,
    drafts: listPublisherEvidenceDrafts(db, run.id),
    evidence_review: review && (review.run_id === run.id || review.run_id === null) ? review : null,
  });
}

export async function POST(request: Request, { params }: Context) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "write");
  if (denied) return denied;
  const parsed = inputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return badRequest("invalid_request", "Provide a public publisher report URL.");
  const { id } = await params;
  const db = getDb();
  const baseVersion = latestPublisherBaseVersion(db, id);
  const result = await runSearchAssist(db, {
    analysisId: id,
    userId: auth.auth.userId,
    body: { mode: "publisher_series", url: parsed.data.url },
  });
  if (result.status !== 200) return fail(result.status, result.code, result.message, result.details);
  if (!result.data.publisher_series)
    return fail(500, "publisher_evidence_missing", "Publisher evidence is unavailable.");
  const run = recordPublisherEvidenceRun(db, id, baseVersion, result.data.publisher_series, auth.auth.userId);
  return ok({ ...result.data, run });
}
