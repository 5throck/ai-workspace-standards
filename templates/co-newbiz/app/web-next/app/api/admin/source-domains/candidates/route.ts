// Admin candidate suggestions for the source-domain registry: external-reference
// domains not yet registered (design 2026-12-15-s1-search-source-acquisition-design
// D-4 follow-up). Read-only GET.
import { getDb } from "../../../../../../../db/client.ts";
import { authenticate, requireAdmin } from "../../../../../lib/auth.ts";
import { ok } from "../../../../../lib/envelope.ts";
import { sourceDomainCandidates } from "../../../../../lib/s1-source-domains-store.ts";

export async function GET(request: Request) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireAdmin(auth.auth);
  if (denied) return denied;
  const candidates = sourceDomainCandidates(getDb());
  return ok({ candidates });
}
