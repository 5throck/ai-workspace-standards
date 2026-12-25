// One projected training document (read-only). The locale and catch-all slug
// are resolved only against the generated key sets (Object.hasOwn lookups) —
// client-controlled path segments never touch the filesystem. Unknown locale
// or slug is a 404 envelope.
import { authenticate } from "../../../../../../lib/auth.ts";
import { decodePathSegment } from "../../../../../../lib/wiki.ts";
import { getTrainingDoc, normalizeTrainingSlug } from "../../../../../../lib/training-docs.ts";
import { notFound, ok } from "../../../../../../lib/envelope.ts";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ locale: string; slug: string | string[] }> },
) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const { locale: rawLocale, slug: rawSlug } = await params;
  const locale = decodePathSegment(rawLocale);
  const slug = normalizeTrainingSlug(rawSlug);
  const page = getTrainingDoc(locale, slug);
  if (!page) return notFound(`No training document for locale ${locale} and slug ${slug}.`);
  return ok(page, 200);
}
