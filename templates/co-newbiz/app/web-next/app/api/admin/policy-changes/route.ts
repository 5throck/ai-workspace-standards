// POST /api/admin/policy-changes (ADR-0021, migration 0011 tables).
//
// Records one policy change plus its enumerated impact set in a single
// transaction and fires the notification path — the pipeline ADR-0021
// specifies (change -> impact analysis -> explicit retroactivity decision ->
// notification) that had no write surface. Retroactivity itself stays a human
// decision: project_policy_pin rows are never touched here, so an in-flight
// project stays on its pinned version until a person records the re-pin.
//
// Role gate: admin. The ADR names compliance-officer as a decider and the
// brief asked for analyst+, but every route under /api/admin/** must call
// requireAdmin — the C-4 tripwire (tests/unit/admin-require-admin-tripwire)
// and ADR-0146 (admin is the system operator, separated from content) both
// depend on it. Admin is a strict subset of analyst+, so this is the safe
// gate for this path. Recording a policy change as an analyst belongs on a
// content-scope route (a separate decision), not on this admin path.
import { getDb } from "../../../../../../db/client.ts";
import { PolicyChangeValidationError, recordPolicyChange } from "../../../../../../db/lib/policy-change.ts";
import { authenticate, requireAdmin } from "../../../../lib/auth.ts";
import { badRequest, ok } from "../../../../lib/envelope.ts";

interface ImpactBody {
  target_type?: unknown;
  target_id?: unknown;
  impact?: unknown;
  action?: unknown;
  status?: unknown;
}

export async function POST(request: Request) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const adminCheck = requireAdmin(auth.auth);
  if (adminCheck) return adminCheck;

  const body = (await request.json().catch(() => null)) as {
    policy_id?: unknown;
    doc_path?: unknown;
    from_version?: unknown;
    to_version?: unknown;
    summary?: unknown;
    adr_ref?: unknown;
    impacts?: unknown;
  } | null;
  if (!body || typeof body !== "object") return badRequest("invalid_request", "A JSON body is required.");

  const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
  const impactsRaw = Array.isArray(body.impacts) ? (body.impacts as ImpactBody[]) : null;
  if (impactsRaw === null) {
    return badRequest("invalid_request", "impacts must be an array (possibly empty) of {target_type, target_id} rows.");
  }

  try {
    const impacts = impactsRaw.map((row, i) => {
      const targetType = str(row?.target_type);
      const targetId = str(row?.target_id);
      if (!targetType || !targetId) {
        throw new PolicyChangeValidationError("invalid_request", `impacts[${i}] requires target_type and target_id.`);
      }
      return {
        target_type: targetType as never,
        target_id: targetId,
        impact: str(row?.impact),
        action: str(row?.action),
        status: (str(row?.status) ?? "pending") as "pending" | "applied" | "rejected",
      };
    });
    const result = recordPolicyChange(
      getDb(),
      {
        policy_id: str(body.policy_id),
        doc_path: str(body.doc_path),
        from_version: str(body.from_version),
        to_version: str(body.to_version) ?? "",
        summary: str(body.summary) ?? "",
        adr_ref: str(body.adr_ref),
        impacts,
      },
      { actor: auth.auth.userId, now: new Date().toISOString() },
    );
    return ok({ ...result, impact_count: result.impact_ids.length }, 201);
  } catch (err) {
    if (err instanceof PolicyChangeValidationError) return badRequest(err.code, err.message);
    throw err;
  }
}
