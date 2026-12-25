"use client";

// /wiki/training/[locale]/[...slug] — read-only viewer for the projected
// training documentation set (docs/training/{ko,en,ja}/** + root index).
// Content comes from /api/wiki/training/[locale]/[...slug] only; the viewer
// never touches the filesystem. Links inside the declared markdown were
// rewritten at projection time to /wiki/training/..., /wiki/... or /library.
import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { api, ApiError } from "../../../../../lib/api.ts";
import { decodePathSegment, renderWikiMarkdown } from "../../../../../lib/wiki.ts";
import {
  normalizeTrainingSlug,
  trainingDocLocaleLinks,
  type TrainingDocPage,
} from "../../../../../lib/training-docs.ts";

function TrainingMarkdown({ text }: { text: string }) {
  const t = useTranslations("pages.wiki");
  const html = renderWikiMarkdown(text, {
    fullSizeLabel: (alt) => (alt ? t("openFullSize", { alt }) : t("openFullSizeNoAlt")),
  });
  // biome-ignore lint/security/noDangerouslySetInnerHtml: content comes from the static generated projection of committed docs/training sources (no user input, no write path)
  return <div className="library-doc-body" dangerouslySetInnerHTML={{ __html: html }} />;
}

export function TrainingDocView() {
  const t = useTranslations("pages.wiki");
  const tc = useTranslations("common");
  const params = useParams<{ locale: string; slug: string | string[] }>();
  const locale = decodePathSegment(params.locale ?? "");
  const slug = normalizeTrainingSlug(params.slug);
  const localeLinks = trainingDocLocaleLinks(slug);
  const [page, setPage] = useState<TrainingDocPage | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setMissing(false);
    setError(null);
    setPage(null);
    const slugPath = slug
      .split("/")
      .filter((segment) => segment.length > 0)
      .map((segment) => encodeURIComponent(segment))
      .join("/");
    api
      .get<TrainingDocPage>(`/api/wiki/training/${encodeURIComponent(locale)}/${slugPath}`)
      .then((res) => setPage(res.data))
      .catch((err) => {
        if (err instanceof ApiError && err.status === 404) setMissing(true);
        else setError(err instanceof Error ? err.message : tc("errors.loadFailed"));
      });
  }, [locale, slug, tc]);

  return (
    <main>
      <div className="wiki-layout">
        <nav className="wiki-toc" aria-label={t("training.navAria")}>
          <ul className="wiki-group-items">
            <li>
              <Link href="/wiki" className="wiki-toc-item">
                {t("training.backToWiki")}
              </Link>
            </li>
          </ul>
          {localeLinks.length > 0 && (
            <div className="wiki-toc-group">
              <h3 className="wiki-group-title">{t("training.localesHeading")}</h3>
              <ul className="wiki-group-items">
                {localeLinks.map((link) => (
                  <li key={link.locale}>
                    <Link
                      href={link.href}
                      className={link.locale === locale ? "wiki-toc-item wiki-toc-current" : "wiki-toc-item"}
                      aria-current={link.locale === locale ? "page" : undefined}
                    >
                      {t(`training.locales.${link.locale}`)}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </nav>
        <div className="wiki-content-pane">
          {missing ? (
            <p role="alert">{t("training.missing")}</p>
          ) : error ? (
            <p role="alert" className="text-[color:var(--red-fg)]">
              {error}
            </p>
          ) : !page ? (
            <p>{tc("loading")}</p>
          ) : (
            <article>
              <p className="mt-0 mb-2 text-[color:var(--muted-fg)] text-[length:var(--fs-caption)]">
                {t("training.intro")}
              </p>
              <h1>{page.title}</h1>
              <ul className="wiki-badges" aria-label={t("badgesAria")}>
                <li className="wiki-badge">{page.doc_type}</li>
                {page.updated && <li className="wiki-badge">{t("training.updated", { date: page.updated })}</li>}
              </ul>
              <TrainingMarkdown text={page.body} />
            </article>
          )}
        </div>
      </div>
    </main>
  );
}

export default TrainingDocView;
