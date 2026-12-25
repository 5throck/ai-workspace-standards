import { getDb } from "../../../../../../../db/client.ts";
import { authenticate, requireAdmin } from "../../../../../lib/auth.ts";
import { badRequest, ok } from "../../../../../lib/envelope.ts";
import { backupDirFromEnv, checkReauth, noStore, trainingErrorResponse } from "../../../../../lib/training/api.ts";
import { applyTrainingScenario } from "../../../../../lib/training/engine.ts";
import { resolveClientIdentity } from "../../../../../lib/client-identity.ts";

export async function POST(request: Request) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const adminCheck = requireAdmin(auth.auth);
  if (adminCheck) return adminCheck;
  const ctx = auth.auth;
  const body = (await request.json().catch(() => null)) as {
    scenarioId?: string;
    scenario_id?: string;
    locale?: string;
    learners?: number;
    planHash?: string;
    plan_hash?: string;
    confirm_scenario_id?: string;
    confirm?: string;
    password?: string;
  } | null;
  const scenarioId = body?.scenarioId ?? body?.scenario_id;
  if (!scenarioId || typeof scenarioId !== "string") {
    return badRequest("invalid_request", "scenarioId is required.");
  }
  const confirm = body?.confirm_scenario_id ?? body?.confirm;
  if (confirm !== scenarioId) {
    return badRequest("confirmation_mismatch", "Typed confirmation must match the scenario id.");
  }
  const planHash = body?.planHash ?? body?.plan_hash;
  if (!planHash || typeof planHash !== "string") {
    return badRequest("plan_hash_required", "planHash from the dry-run plan is required.");
  }
  const db = getDb();
  const reauth = await checkReauth(db, ctx.userId, body?.password);
  if (reauth) return reauth;
  try {
    const result = await applyTrainingScenario({
      scenarioId,
      actor: ctx.userId,
      learners: body?.learners,
      locale: body?.locale,
      planHash,
      backupDir: backupDirFromEnv(),
      ip: resolveClientIdentity(request).ip,
    });
    // credentials[] are returned once in this no-store response; never persisted or logged.
    return noStore(ok(result));
  } catch (err) {
    return trainingErrorResponse(err);
  }
}
