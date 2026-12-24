import { getDb } from "../../../../../../../db/client.ts";
import { authenticate, requireAdmin } from "../../../../../lib/auth.ts";
import { ok } from "../../../../../lib/envelope.ts";
import { noStore } from "../../../../../lib/training/api.ts";
import { listTrainingScenarios } from "../../../../../lib/training/overview.ts";

export async function GET(request: Request) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const adminCheck = requireAdmin(auth.auth);
  if (adminCheck) return adminCheck;
  return noStore(ok(listTrainingScenarios(getDb())));
}
