// Port of app/server/glossary.ts GET /api/glossary/:term
// Additive locale support (design 2026-12-19-multilingual-coverage §10.2):
// returns the full term (locale maps + derived compatibility fields) and
// `_locale` resolution metadata for the request/explicit ?locale=.
import { getDb } from "../../../../../../db/client.ts";
import { authenticate } from "../../../../lib/auth.ts";
import { notFound, ok } from "../../../../lib/envelope.ts";
import { findTerm, projectGlossaryTerm, resolveGlossaryTerm } from "../../../../lib/glossary.ts";
import { resolveRequestLocale } from "../../../../lib/request-locale.ts";

export async function GET(request: Request, { params }: { params: Promise<{ term: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const { term: raw } = await params;
  const term = findTerm(decodeURIComponent(raw));
  if (!term) return notFound("Term not found in the glossary.");
  const locale = await resolveRequestLocale(request, auth.auth, { db: getDb() });
  return ok({
    ...projectGlossaryTerm(term),
    _locale: resolveGlossaryTerm(term, locale),
  });
}
