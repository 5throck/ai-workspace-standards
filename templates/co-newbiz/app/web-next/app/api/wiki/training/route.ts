// Training documentation index (read-only). GET /api/wiki/training returns the
// projected training-doc locales and page summaries from
// lib/training-docs.generated.ts — no filesystem access. Authentication matches
// the wiki read routes: authenticate() first, every authenticated role may read.
import { authenticate } from "../../../../lib/auth.ts";
import { listTrainingDocLocales, listTrainingDocSummaries } from "../../../../lib/training-docs.ts";
import { ok } from "../../../../lib/envelope.ts";

export async function GET(request: Request) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const pages = listTrainingDocSummaries();
  return ok({ locales: listTrainingDocLocales(), pages }, 200, { count: pages.length });
}
