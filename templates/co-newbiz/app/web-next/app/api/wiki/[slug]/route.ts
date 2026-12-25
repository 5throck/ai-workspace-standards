// 위키 한 페이지 본문(읽기 전용). slug는 wiki.generated.ts의 키 집합에서만
// 해석한다 — 클라이언트가 통제하는 경로 구성요소가 fs에 닿지 않는다(/api/
// library/[docId]와 같은 포즈, 2026-10-23 위키 인앱 뷰어 설계 D3). 키에 없는
// slug는 404 봉투. Locale resolution adds `_locale` metadata and walks the
// registry fallback chain when the requested locale tree/page is missing.
// Legacy filename-slug aliases resolve to the canonical slug via a 308 redirect.
import { authenticate } from "../../../../lib/auth.ts";
import { getDb } from "../../../../../../db/client.ts";
import { decodePathSegment, resolveWikiPage } from "../../../../lib/wiki.ts";
import { resolveRequestLocale } from "../../../../lib/request-locale.ts";
import { resolveTrainingTokens } from "../../../../lib/training/tokens.ts";
import { notFound, ok } from "../../../../lib/envelope.ts";

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const { slug: rawSlug } = await params;
  const slug = decodePathSegment(rawSlug);
  const requested = await resolveRequestLocale(request, auth.auth, { db: getDb() });
  const resolved = resolveWikiPage(slug, requested);
  if (!resolved) return notFound(`No wiki page with slug ${slug}.`);
  if (resolved.aliasUsed && resolved.canonicalSlug !== slug) {
    const next = new URL(request.url);
    next.pathname = `/api/wiki/${encodeURIComponent(resolved.canonicalSlug)}`;
    return new Response(null, { status: 308, headers: { Location: next.toString() } });
  }
  const tokenized = resolveTrainingTokens(resolved.page.body, { db: getDb(), locale: resolved.locale.served });
  return ok({ ...resolved.page, body: tokenized.body, _locale: resolved.locale }, 200);
}
