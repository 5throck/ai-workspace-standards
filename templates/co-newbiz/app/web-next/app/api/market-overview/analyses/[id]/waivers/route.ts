// Uniform waiver records — create (analyst+ AND human-only) and list
// (design 2026-12-14 s1-single-source-pinning §8.3, R-11; migration
// 0214_market_sizing_waiver.sql). Append-only: no update/delete path.
import { getDb } from "../../../../../../../../db/client.ts";
import { appendAudit } from "../../../../../../../../db/lib/access-control.ts";
import { authenticate, humanOnlyDenied, requireBusinessActor } from "../../../../../../lib/auth.ts";
import { badRequest, notFound, ok } from "../../../../../../lib/envelope.ts";
import { createWaiver, listWaivers, parseWaiverBody, uniformWaiverOf } from "../../../../../../lib/market-waiver.ts";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "read");
  if (denied) return denied;
  const { id } = await params;
  const db = getDb();
  const analysis = db.query("SELECT id FROM market_sizing_analysis WHERE id = ?").get(id) as { id: string } | null;
  if (!analysis) return notFound("Analysis not found.");
  const waivers = listWaivers(db, id).map((w) => ({
    ...uniformWaiverOf(w),
    id: w.id,
    industryId: w.industryId,
    analysisId: w.analysisId,
    subjectKey: w.subjectKey,
  }));
  return ok({ waivers });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const ctx = auth.auth;
  const denied = requireBusinessActor(ctx, "write", {
    viewerMessage: "Recording waivers requires the analyst role or higher.",
  });
  if (denied) return denied;
  const human = humanOnlyDenied(ctx, "Recording a waiver is a human-only decision.");
  if (human) return human;

  const { id } = await params;
  const db = getDb();
  const analysis = db.query("SELECT id, industry_id FROM market_sizing_analysis WHERE id = ?").get(id) as {
    id: string;
    industry_id: string;
  } | null;
  if (!analysis) return notFound("Analysis not found.");

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return badRequest("invalid_json", "Request body must be JSON.");
  }
  const parsed = parseWaiverBody(body);
  if (!parsed.ok) return badRequest(parsed.code, parsed.message);

  const now = new Date().toISOString();
  const record = createWaiver(db, {
    industryId: analysis.industry_id,
    analysisId: id,
    scope: parsed.value.scope,
    subjectKey: parsed.value.subjectKey,
    actor: ctx.userId,
    reason: parsed.value.reason,
    decId: parsed.value.decId,
    at: now,
    ...(parsed.value.expiresAt ? { expiresAt: parsed.value.expiresAt } : {}),
  });
  appendAudit(db, {
    actor: ctx.userId,
    action: "market_sizing_waiver.record",
    target: `${id}#waiver:${record.scope}:${record.subjectKey}`,
    now,
  });
  return ok(
    {
      waiver: {
        ...uniformWaiverOf(record),
        id: record.id,
        industryId: record.industryId,
        analysisId: record.analysisId,
        subjectKey: record.subjectKey,
      },
    },
    201,
  );
}
