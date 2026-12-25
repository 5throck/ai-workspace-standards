import { getDb } from "../../../../../../../db/client.ts";
import { authenticate, requireAdmin } from "../../../../../lib/auth.ts";
import { badRequest, ok } from "../../../../../lib/envelope.ts";
import { noStore, trainingErrorResponse } from "../../../../../lib/training/api.ts";
import { computeTrainingPlan } from "../../../../../lib/training/plan.ts";

export async function POST(request: Request) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const adminCheck = requireAdmin(auth.auth);
  if (adminCheck) return adminCheck;
  const body = (await request.json().catch(() => null)) as {
    scenarioId?: string;
    scenario_id?: string;
    learners?: number;
    locale?: string;
  } | null;
  const scenarioId = body?.scenarioId ?? body?.scenario_id;
  if (!scenarioId || typeof scenarioId !== "string") {
    return badRequest("invalid_request", "scenarioId is required.");
  }
  try {
    const plan = computeTrainingPlan(getDb(), {
      scenarioId,
      learners: body?.learners,
      locale: body?.locale,
    });
    return noStore(ok(plan));
  } catch (err) {
    return trainingErrorResponse(err);
  }
}
