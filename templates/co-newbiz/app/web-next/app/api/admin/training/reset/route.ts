import { getDb } from "../../../../../../../db/client.ts";
import { authenticate, requireAdmin } from "../../../../../lib/auth.ts";
import { badRequest, fail, ok } from "../../../../../lib/envelope.ts";
import { backupDirFromEnv, checkReauth, noStore, trainingErrorResponse } from "../../../../../lib/training/api.ts";
import { resetTrainingScenario } from "../../../../../lib/training/engine.ts";
import { getActiveRun, getRunById } from "../../../../../lib/training/runs.ts";
import { resolveClientIdentity } from "../../../../../lib/client-identity.ts";

export async function POST(request: Request) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const adminCheck = requireAdmin(auth.auth);
  if (adminCheck) return adminCheck;
  const ctx = auth.auth;
  const body = (await request.json().catch(() => null)) as {
    runId?: string;
    run_id?: string;
    scenarioId?: string;
    scenario_id?: string;
    locale?: string;
    learners?: number;
    password?: string;
    confirm_scenario_id?: string;
    confirm?: string;
  } | null;
  const runId = body?.runId ?? body?.run_id;
  const scenarioId = body?.scenarioId ?? body?.scenario_id;
  if (!runId && !scenarioId) return badRequest("invalid_request", "runId or scenarioId is required.");
  const db = getDb();
  let expectedScenario = scenarioId ?? null;
  if (runId) {
    const run = getRunById(db, runId);
    if (!run) return noStore(fail(404, "run_not_found", `Training run '${runId}' not found.`));
    expectedScenario = run.scenario_id;
  } else if (scenarioId) {
    const active = getActiveRun(db, scenarioId);
    if (!active) return noStore(fail(409, "run_not_active", `Scenario '${scenarioId}' has no active run.`));
    expectedScenario = active.scenario_id;
  }
  const confirm = body?.confirm_scenario_id ?? body?.confirm;
  if (confirm !== expectedScenario) {
    return badRequest("confirmation_mismatch", "Typed confirmation must match the scenario id.");
  }
  const reauth = await checkReauth(db, ctx.userId, body?.password);
  if (reauth) return reauth;
  try {
    const result = await resetTrainingScenario({
      runId: runId ?? undefined,
      scenarioId: scenarioId ?? undefined,
      actor: ctx.userId,
      locale: body?.locale,
      learners: body?.learners,
      backupDir: backupDirFromEnv(),
      ip: resolveClientIdentity(request).ip,
    });
    return noStore(ok(result));
  } catch (err) {
    return trainingErrorResponse(err);
  }
}
