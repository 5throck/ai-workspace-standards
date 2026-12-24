// training-docs — runtime helpers for the in-app training documentation
// projection. `docs/training/{ko,en,ja}/**` and the root `docs/training/README.md`
// are projected by scripts/co-newbiz/sync-training-docs-projection.ts into
// training-docs.generated.ts; this module resolves pages and route segments
// against the generated key sets only (never a filesystem path).
import { TRAINING_DOCS, TRAINING_DOC_LOCALES } from "./training-docs.generated.ts";
import { decodePathSegment } from "./wiki.ts";

export interface TrainingDocSummary {
  locale: string;
  slug: string;
  title: string;
  doc_type: string;
  updated: string;
  review_status: string;
  lang: string;
}

export interface TrainingDocPage extends TrainingDocSummary {
  /** Frontmatter and the top-level heading are stripped; links are projected. */
  body: string;
}

export function listTrainingDocLocales(): string[] {
  return [...TRAINING_DOC_LOCALES];
}

export function isTrainingDocLocale(locale: string): boolean {
  return TRAINING_DOC_LOCALES.includes(locale) && Object.hasOwn(TRAINING_DOCS, locale);
}

export function listTrainingDocSummaries(): TrainingDocSummary[] {
  const out: TrainingDocSummary[] = [];
  for (const locale of TRAINING_DOC_LOCALES) {
    const pages = TRAINING_DOCS[locale];
    if (!pages) continue;
    for (const slug of Object.keys(pages).sort()) {
      const page = pages[slug];
      out.push({
        locale: page.locale,
        slug: page.slug,
        title: page.title,
        doc_type: page.doc_type,
        updated: page.updated,
        review_status: page.review_status,
        lang: page.lang,
      });
    }
  }
  return out;
}

export function getTrainingDoc(locale: string, slug: string): TrainingDocPage | null {
  if (!Object.hasOwn(TRAINING_DOCS, locale)) return null;
  const pages = TRAINING_DOCS[locale];
  if (!Object.hasOwn(pages, slug)) return null;
  return pages[slug];
}

function decodeTrainingSegment(value: string): string {
  return decodePathSegment(value);
}

/** Normalize a catch-all `[...slug]` param (array or raw string) to a lookup slug. */
export function normalizeTrainingSlug(parts: string | string[] | undefined): string {
  const segments = Array.isArray(parts) ? parts : parts === undefined ? [] : [parts];
  return segments
    .filter((segment) => segment.length > 0)
    .map(decodeTrainingSegment)
    .join("/");
}

export function trainingDocHref(locale: string, slug: string): string {
  const path = slug
    .split("/")
    .filter((segment) => segment.length > 0)
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  return `/wiki/training/${encodeURIComponent(locale)}/${path}`;
}

export function trainingDocLocaleLinks(slug: string): Array<{ locale: string; href: string }> {
  const links: Array<{ locale: string; href: string }> = [];
  for (const locale of TRAINING_DOC_LOCALES) {
    if (!getTrainingDoc(locale, slug)) continue;
    links.push({ locale, href: trainingDocHref(locale, slug) });
  }
  return links;
}

/** Pick the requested UI locale when that training document exists, else the first available. */
export function resolveTrainingDocLocale(requested: string, slug = "setup"): string {
  if (getTrainingDoc(requested, slug)) return requested;
  for (const locale of TRAINING_DOC_LOCALES) {
    if (getTrainingDoc(locale, slug)) return locale;
  }
  return TRAINING_DOC_LOCALES[0];
}
