// GET /api/financial-source-registry — public registry records (design §2.3,
// §9.1). viewer+. Internal approval evidence refs stay masked (only `approved`).
import { authenticate, requireBusinessActor } from "../../../lib/auth.ts";
import { ok } from "../../../lib/envelope.ts";
import { listRegistryRecords, publicRegistryRecord } from "../../../lib/financial-source-registry.ts";

export async function GET(request: Request) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "read");
  if (denied) return denied;
  const records = listRegistryRecords().map(publicRegistryRecord);
  return ok({ records }, 200, { count: records.length });
}
