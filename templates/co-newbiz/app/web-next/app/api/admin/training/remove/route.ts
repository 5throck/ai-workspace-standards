import { getDb } from "../../../../../../../db/client.ts";
import { authenticate, requireAdmin } from "../../../../../lib/auth.ts";
import { badRequest, fail, ok } from "../../../../../lib/envelope.ts";
import { backupDirFromEnv, checkReauth, noStore, trainingErrorResponse } from "../../../../../lib/training/api.ts";
import { removeTrainingScenario } from "../../../../../lib/training/engine.ts";
import { getRunById } from "../../../../../lib/training/runs.ts";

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
  }
  const confirm = body?.confirm_scenario_id ?? body?.confirm;
  if (confirm !== expectedScenario) {
    return badRequest("confirmation_mismatch", "Typed confirmation must match the scenario id.");
  }
  const reauth = await checkReauth(db, ctx.userId, body?.password);
  if (reauth) return reauth;
  try {
    const summary = removeTrainingScenario({
      runId: runId ?? undefined,
      scenarioId: scenarioId ?? undefined,
      actor: ctx.userId,
      backupDir: backupDirFromEnv(),
    });
    return noStore(ok(summary));
  } catch (err) {
    return trainingErrorResponse(err);
  }
}
