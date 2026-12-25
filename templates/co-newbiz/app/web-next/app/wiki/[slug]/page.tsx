"use client";

// /wiki/[slug] — 위키 본문 열람(2026-10-23 위키 인앱 뷰어 설계 D1/§4/D7).
// Locale-aware: fetches with ?locale=<current> (explicit query first, then the
// next-intl locale), renders fallback metadata when the requested locale
// falls back to another tree, and replaces legacy filename-slug aliases with
// the canonical slug URL and re-renders against the canonical id.
import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { api, ApiError } from "../../../lib/api.ts";
import {
  decodePathSegment,
  defaultRewriteContext,
  renderWikiMarkdown,
  rewriteWikiLinks,
  wikiHref,
} from "../../../lib/wiki.ts";
import type { WikiPageContent, WikiSidebarGroup, WikiLocaleInfo } from "../../../lib/wiki.ts";
import { defaultLocale, getLocaleEntry, isLocale } from "../../../i18n/config.ts";

function localeDisplayName(code: string): string {
  return getLocaleEntry(code)?.endonym ?? code;
}

// Render only committed wiki sources (same trust model as the index screen).
function WikiMarkdown({ text, locale, lang }: { text: string; locale: string; lang?: string }) {
  const t = useTranslations("pages.wiki");
  const rewritten = rewriteWikiLinks(text, defaultRewriteContext(locale));
  const html = renderWikiMarkdown(rewritten, {
    locale,
    fullSizeLabel: (alt) => (alt ? t("openFullSize", { alt }) : t("openFullSizeNoAlt")),
  });
  // biome-ignore lint/security/noDangerouslySetInnerHtml: content comes from the static generated projection of committed wiki docs (no user input, no write path)
  return <div className="library-doc-body" lang={lang} dangerouslySetInnerHTML={{ __html: html }} />;
}

// Document attribute badges ([how-to] [S9] [공통] [P1] · verified date).
function PageBadges({ page }: { page: WikiPageContent }) {
  const t = useTranslations("pages.wiki");
  return (
    <ul className="wiki-badges" aria-label={t("badgesAria")}>
      <li className="wiki-badge">{page.doc_type}</li>
      {page.stage && <li className="wiki-badge">{page.stage}</li>}
      {(page.tracks ?? []).map((t) => (
        <li key={t} className="wiki-badge">
          {t}
        </li>
      ))}
      {(page.personas ?? []).map((p) => (
        <li key={p} className="wiki-badge">
          {p}
        </li>
      ))}
      {page.review_status === "draft" && <li className="wiki-badge">{t("draftBadge")}</li>}
      {page.stale && (
        <li className="wiki-badge">
          {t("staleBadge", { date: page.stale_source_date ?? page.source_verified_on ?? "" })}
        </li>
      )}
      {page.verified_on && (
        <li className="wiki-badge wiki-badge-verified">{t("verifiedSuffix", { date: page.verified_on })}</li>
      )}
    </ul>
  );
}

function JourneyNav({
  groups,
  current,
  locale,
}: {
  groups: WikiSidebarGroup[];
  current: string | null;
  locale: string;
}) {
  const t = useTranslations("pages.wiki");
  return (
    <nav className="wiki-toc" aria-label={t("tocAria")}>
      <ul className="wiki-group-items">
        <li>
          <Link
            href={wikiHref(null, locale)}
            className={current === null ? "wiki-toc-item wiki-toc-current" : "wiki-toc-item"}
            aria-current={current === null ? "page" : undefined}
          >
            {t("home")}
          </Link>
        </li>
      </ul>
      {groups.map((g) => (
        <div key={g.group} className="wiki-toc-group">
          <h3 className="wiki-group-title">{g.group}</h3>
          <ul className="wiki-group-items">
            {g.items.map((item) => (
              <li key={item.slug}>
                <Link
                  href={wikiHref(item.slug, locale)}
                  className={item.slug === current ? "wiki-toc-item wiki-toc-current" : "wiki-toc-item"}
                  aria-current={item.slug === current ? "page" : undefined}
                >
                  {item.title}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

type WikiPageData = WikiPageContent & { _locale?: WikiLocaleInfo };

export function WikiPageView() {
  const t = useTranslations("pages.wiki");
  const tw = useTranslations("components.wiki");
  const tc = useTranslations("common");
  const router = useRouter();
  const uiLocale = useLocale();
  const rawSlug = useParams<{ slug: string }>().slug;
  const slug = decodePathSegment(rawSlug ?? "");
  const [queryLocale, setQueryLocale] = useState<string | null>(null);
  const [groups, setGroups] = useState<WikiSidebarGroup[]>([]);
  const [footer, setFooter] = useState("");
  const [indexLocale, setIndexLocale] = useState<WikiLocaleInfo | null>(null);
  const [page, setPage] = useState<WikiPageData | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("locale");
    setQueryLocale(q && isLocale(q) ? q : null);
  }, []);

  const baseLocale = isLocale(uiLocale) ? uiLocale : defaultLocale;
  const requestedLocale = queryLocale ?? baseLocale;
  const localeQuery = `?locale=${encodeURIComponent(requestedLocale)}`;

  useEffect(() => {
    api
      .get<{ groups: WikiSidebarGroup[]; footer: string; _locale?: WikiLocaleInfo }>(`/api/wiki${localeQuery}`)
      .then((r) => {
        setGroups(r.data.groups);
        setFooter(r.data.footer);
        setIndexLocale(r.data._locale ?? null);
      })
      .catch(() => setGroups([])); // index failure must not block page reading
  }, [localeQuery]);

  useEffect(() => {
    setMissing(false);
    setError(null);
    setPage(null);
    api
      .get<WikiPageData>(`/api/wiki/${encodeURIComponent(slug)}${localeQuery}`)
      .then((r) => {
        setPage(r.data);
        // Legacy filename-slug alias resolved to a canonical id — replace the URL.
        if (r.data.slug && r.data.slug !== slug) {
          router.replace(wikiHref(r.data.slug, requestedLocale));
        }
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 404) setMissing(true);
        else setError(err instanceof Error ? err.message : tc("errors.loadFailed"));
      });
  }, [slug, localeQuery, requestedLocale, router, tc]);

  const meta = page?._locale ?? indexLocale;
  const servedLocale = meta?.served ?? requestedLocale;
  const currentSlug = page?.slug ?? slug;

  return (
    <main>
      <div className="wiki-layout">
        <JourneyNav groups={groups} current={currentSlug} locale={requestedLocale} />
        <div className="wiki-content-pane">
          {meta?.isFallback && (
            <p role="status" aria-live="polite" className="wiki-badge mb-3">
              {t("fallbackNotice", {
                requested: localeDisplayName(meta.requested),
                served: localeDisplayName(meta.served),
              })}
            </p>
          )}
          {missing ? (
            <p role="alert">{t("missing")}</p>
          ) : error ? (
            <p role="alert" className="text-[color:var(--red-fg)]">
              {error}
            </p>
          ) : !page ? (
            <p>{tc("loading")}</p>
          ) : (
            <>
              <PageBadges page={page} />
              {page.captures_pending && <p className="wiki-badge mb-3">{tw("capturePending")}</p>}
              <WikiMarkdown text={page.body} locale={servedLocale} lang={page.lang ?? servedLocale} />
              {footer && (
                <div className="wiki-footer-note wiki-content-footer">
                  <WikiMarkdown text={footer} locale={servedLocale} lang={servedLocale} />
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </main>
  );
}

export default WikiPageView;
