"use client";

// /wiki — 사용자 안내서 위키 인덱스(2026-10-23 위키 인앱 뷰어 설계 D1/§4).
// docs/wiki/<locale>/ source trees are projected into wiki.generated.ts; this
// screen only reads the projection through /api/wiki with the current locale
// (explicit ?locale= for deep links first, then next-intl locale) and displays
// fallback metadata when the requested locale tree/page is not available.
import { useEffect, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { api } from "../../lib/api.ts";
import { defaultRewriteContext, renderWikiMarkdown, rewriteWikiLinks, wikiHref } from "../../lib/wiki.ts";
import type { WikiPageContent, WikiPageSummary, WikiSidebarGroup, WikiLocaleInfo } from "../../lib/wiki.ts";
import { defaultLocale, getLocaleEntry, isLocale } from "../../i18n/config.ts";

interface WikiIndexData {
  pages: WikiPageSummary[];
  groups: WikiSidebarGroup[];
  footer: string;
  _locale?: WikiLocaleInfo;
}

interface WikiPageData extends WikiPageContent {
  _locale?: WikiLocaleInfo;
}

function localeDisplayName(code: string): string {
  return getLocaleEntry(code)?.endonym ?? code;
}

// Home 본문의 첫 h1은 화면 제목(사용 안내서)과 겹치므로 인덱스에서만 벗기고
// 렌더한다. 원본은 재작성하지 않고 렌더 직전 문자열에서만 뗀다.
function stripLeadingH1(body: string): string {
  return body.replace(/^#\s+.+?\n+/, "");
}

// Render only committed wiki sources (no user input path) — same trust model as /library.
function WikiMarkdown({
  text,
  stripTitle = false,
  locale,
  lang,
}: {
  text: string;
  stripTitle?: boolean;
  locale: string;
  lang?: string;
}) {
  const t = useTranslations("pages.wiki");
  const rewritten = rewriteWikiLinks(stripTitle ? stripLeadingH1(text) : text, defaultRewriteContext(locale));
  const html = renderWikiMarkdown(rewritten, {
    locale,
    fullSizeLabel: (alt) => (alt ? t("openFullSize", { alt }) : t("openFullSizeNoAlt")),
  });
  // biome-ignore lint/security/noDangerouslySetInnerHtml: content comes from the static generated projection of committed wiki docs (no user input, no write path)
  return <div className="library-doc-body" lang={lang} dangerouslySetInnerHTML={{ __html: html }} />;
}

export function WikiIndexView() {
  const t = useTranslations("pages.wiki");
  const tw = useTranslations("components.wiki");
  const tc = useTranslations("common");
  const uiLocale = useLocale();
  const [queryLocale, setQueryLocale] = useState<string | null>(null);
  const [index, setIndex] = useState<WikiIndexData | null>(null);
  const [home, setHome] = useState<WikiPageData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("locale");
    setQueryLocale(q && isLocale(q) ? q : null);
  }, []);

  const baseLocale = isLocale(uiLocale) ? uiLocale : defaultLocale;
  const requestedLocale = queryLocale ?? baseLocale;
  const localeQuery = `?locale=${encodeURIComponent(requestedLocale)}`;

  useEffect(() => {
    setError(null);
    api
      .get<WikiIndexData>(`/api/wiki${localeQuery}`)
      .then((r) => setIndex(r.data))
      .catch((err) => setError(err instanceof Error ? err.message : tc("errors.loadFailed")));
    api
      .get<WikiPageData>(`/api/wiki/Home${localeQuery}`)
      .then((r) => setHome(r.data))
      .catch(() => setHome(null)); // Home absent still leaves the index list usable
  }, [localeQuery, tc]);

  const meta = index?._locale ?? home?._locale;
  const servedLocale = meta?.served ?? requestedLocale;

  return (
    <main>
      <h1>{t("heading")}</h1>
      <p className="mt-[0.15rem] mb-3 text-[color:var(--muted-fg)] text-[length:var(--fs-body)]">
        {t("introPre")}
        <code className="library-doc-path">{t("sourcePath", { locale: servedLocale })}</code>
        {t("introPost")}
      </p>
      {meta?.isFallback && (
        <p role="status" aria-live="polite" className="wiki-badge mb-3">
          {t("fallbackNotice", {
            requested: localeDisplayName(meta.requested),
            served: localeDisplayName(meta.served),
          })}
        </p>
      )}
      {error && (
        <p role="alert" className="text-[color:var(--red-fg)]">
          {error}
        </p>
      )}
      {home && (
        <section className="wiki-home-body" aria-label={t("homeSectionAria")}>
          {home.captures_pending && <p className="wiki-badge mb-3">{tw("capturePending")}</p>}
          <WikiMarkdown text={home.body} stripTitle locale={servedLocale} lang={home.lang ?? servedLocale} />
        </section>
      )}
      {index && (
        <section aria-label={t("listSectionAria")}>
          <h2 className="wiki-list-title">{t("listHeading")}</h2>
          <div className="wiki-groups">
            {index.groups.map((g) => (
              <div key={g.group} className="wiki-group">
                <h3 className="wiki-group-title">{g.group}</h3>
                <ul className="wiki-group-items">
                  {g.items.map((item) => (
                    <li key={item.slug}>
                      <Link className="wiki-index-link" href={wikiHref(item.slug, requestedLocale)}>
                        {item.title}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <div className="wiki-footer-note">
            <WikiMarkdown text={index.footer} locale={servedLocale} lang={servedLocale} />
          </div>
        </section>
      )}
      {!index && !error && <p>{tc("loading")}</p>}
    </main>
  );
}

export default WikiIndexView;
