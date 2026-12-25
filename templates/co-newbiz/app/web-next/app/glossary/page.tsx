"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { api, type GlossaryTermSummary } from "../../lib/api.ts";
import { glossaryCategoryLabel } from "../../lib/labels.ts";
import { localizedTermNames, resolveGlossaryTerm, resolveLocalizedAliases } from "../../lib/glossary-locale.ts";
import { LocaleFallbackBadge } from "../../components/LocaleFallbackBadge.tsx";

// 용어집 (Glossary) — 목록 카드(정의 미리보기 포함) + 클릭 시 상세 사이드
// 패널(정의·중요성·별칭·관련 용어·사용 프로시저/스킬·소유 에이전트). 상세는
// GET /api/glossary/:term의 전체 레코드를 사용하며, 정의·중요성은 로케일 맵을
// 레지스트리 폴백 체인으로 해석해 현재 UI 로케일로 표시한다.

interface GlossaryTermDetail extends GlossaryTermSummary {
  definition?: Record<string, string>;
  why_it_matters?: Record<string, string>;
  definition_ko?: string;
  why_it_matters_ko?: string;
  aliases?: string[];
  aliases_localized?: Record<string, string[]>;
  related?: string[];
  used_in?: string[];
  owner?: string;
}

export function GlossaryView() {
  const t = useTranslations("pages.glossary");
  const tc = useTranslations("common");
  const locale = useLocale();
  const [terms, setTerms] = useState<GlossaryTermSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [detail, setDetail] = useState<GlossaryTermDetail | null>(null);

  useEffect(() => {
    api
      .get<GlossaryTermSummary[]>("/api/glossary")
      .then((r) => setTerms(r.data))
      .catch((e) => setError(e instanceof Error ? e.message : tc("errors.loadFailed")));
  }, [tc]);

  const loadDetail = useCallback(
    (key: string) => {
      setSelectedKey(key);
      api
        .get<GlossaryTermDetail>(`/api/glossary/${encodeURIComponent(key)}?locale=${encodeURIComponent(locale)}`)
        .then((r) => setDetail(r.data))
        .catch(() => setDetail(null));
    },
    [locale],
  );

  const filtered = useMemo(() => {
    if (terms === null) return null;
    const needle = query.trim().toLowerCase();
    if (needle === "") return terms;
    return terms.filter((term) =>
      [term.key, term.ko, term.en, term.category].some((f) => f.toLowerCase().includes(needle)),
    );
  }, [terms, query]);

  return (
    <main>
      <h1>{t("heading")}</h1>
      <input
        type="search"
        aria-label={t("searchAria")}
        placeholder={t("phSearch")}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {error && (
        <p role="alert" className="text-[color:var(--red-fg)]">
          {error}
        </p>
      )}
      {filtered === null ? (
        <p>{tc("loading")}</p>
      ) : filtered.length === 0 ? (
        <p className="text-[color:var(--muted-fg)] italic">{t("empty")}</p>
      ) : (
        <>
          <p className="mt-[0.15rem] mb-0 text-[color:var(--muted-fg)] text-[length:var(--fs-body)]">
            {t("totalCount", { count: filtered.length })}
          </p>
          <div className="glossary-split">
            <ul className="glossary-grid">
              {filtered.map((term) => {
                const names = localizedTermNames(term, locale);
                return (
                  <li key={term.key} className="glossary-card">
                    <button
                      type="button"
                      className={`glossary-card-open ${selectedKey === term.key ? "glossary-card-active" : ""}`}
                      onClick={() => loadDetail(term.key)}
                    >
                      <div className="glossary-card-head">
                        <strong lang={names.primaryLocale !== locale ? names.primaryLocale : undefined}>
                          {names.primary}
                        </strong>
                        {term.category && (
                          <span className="dd-category-badge">
                            {glossaryCategoryLabel(term.category, locale).label}
                          </span>
                        )}
                      </div>
                      <p className="mt-[0.15rem] mb-0 text-[color:var(--muted-fg)] text-[length:var(--fs-body)]">
                        {names.secondary && (
                          <>
                            <span lang={names.secondaryLocale ?? undefined}>{names.secondary}</span>
                            {" · "}
                          </>
                        )}
                        <code>{term.key}</code>
                      </p>
                      <GlossaryPreview termKey={term.key} locale={locale} />
                    </button>
                  </li>
                );
              })}
            </ul>
            <GlossaryDetailPanel
              detail={detail}
              loading={!!selectedKey && !detail}
              onOpenTerm={loadDetail}
              onClose={() => {
                setSelectedKey(null);
                setDetail(null);
              }}
            />
          </div>
        </>
      )}
    </main>
  );
}

// 목록 카드의 정의 미리보기 — 상세 로딩 없이 목록 API 범위에서 첫 줄만 노출.
// (목록 페이로드에 정의가 없으므로 상세를 한 번 가져와 로케일별로 캐시한다.)
interface PreviewState {
  value: string;
  requestedLocale: string;
  servedLocale: string;
  isFallback: boolean;
}

const previewCache = new Map<string, PreviewState>();

function previewFromDetail(detail: GlossaryTermDetail, locale: string): PreviewState {
  const resolved = resolveGlossaryTerm(detail, locale);
  const definition = resolved.definition;
  const line = (definition.value || "").split(/[.。]/)[0].trim();
  return {
    value: line,
    requestedLocale: resolved.requested,
    servedLocale: definition.locale,
    isFallback: definition.isFallback && definition.locale !== resolved.requested,
  };
}

function GlossaryPreview({ termKey, locale }: { termKey: string; locale: string }) {
  const cacheKey = `${termKey}\u0000${locale}`;
  const [preview, setPreview] = useState<PreviewState | null>(() => previewCache.get(cacheKey) ?? null);
  useEffect(() => {
    const cached = previewCache.get(cacheKey);
    if (cached) {
      setPreview(cached);
      return;
    }
    setPreview(null);
    let alive = true;
    api
      .get<GlossaryTermDetail>(`/api/glossary/${encodeURIComponent(termKey)}?locale=${encodeURIComponent(locale)}`)
      .then((r) => {
        const next = previewFromDetail(r.data, locale);
        previewCache.set(cacheKey, next);
        if (alive) setPreview(next);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [termKey, locale, cacheKey]);
  if (!preview) return null;
  return (
    <>
      {preview.value && (
        <p className="glossary-preview" lang={preview.servedLocale}>
          {preview.value}
        </p>
      )}
      {preview.isFallback && (
        <LocaleFallbackBadge isFallback requestedLocale={preview.requestedLocale} servedLocale={preview.servedLocale} />
      )}
    </>
  );
}

export function GlossaryDetailPanel({
  detail,
  loading,
  onOpenTerm,
  onClose,
}: {
  detail: GlossaryTermDetail | null;
  loading: boolean;
  onOpenTerm: (key: string) => void;
  onClose: () => void;
}) {
  const t = useTranslations("pages.glossary");
  const tc = useTranslations("common");
  const locale = useLocale();
  if (!detail) {
    return (
      <aside className="glossary-detail" aria-label={t("detailAriaEmpty")}>
        <p className="text-[color:var(--muted-fg)] italic">{loading ? tc("loading") : t("detailEmptyPrompt")}</p>
      </aside>
    );
  }
  const names = localizedTermNames(detail, locale);
  const resolved = resolveGlossaryTerm(detail, locale);
  const definition = resolved.definition;
  const why = resolved.why_it_matters;
  const aliases = resolveLocalizedAliases(detail, locale);
  return (
    <aside className="glossary-detail" aria-label={t("detailAria", { name: names.primary })}>
      <div className="glossary-detail-head">
        <h2 lang={names.primaryLocale !== locale ? names.primaryLocale : undefined}>{names.primary}</h2>
        <button type="button" className="btn-ghost" onClick={onClose} aria-label={t("closeAria")}>
          {tc("close")}
        </button>
      </div>
      <p className="glossary-detail-en">
        {names.secondary && (
          <>
            <span lang={names.secondaryLocale ?? undefined}>{names.secondary}</span>
            {" · "}
          </>
        )}
        <code>{detail.key}</code>
        {detail.category && (
          <span className="dd-category-badge ml-2">{glossaryCategoryLabel(detail.category, locale).label}</span>
        )}
      </p>
      <section aria-label={t("secDefinition")}>
        <h3>{t("secDefinition")}</h3>
        {definition.isFallback && definition.locale !== resolved.requested && (
          <LocaleFallbackBadge isFallback requestedLocale={resolved.requested} servedLocale={definition.locale} />
        )}
        <p lang={definition.value ? definition.locale : undefined}>{definition.value || "—"}</p>
      </section>
      <section aria-label={t("secWhy")}>
        <h3>{t("secWhy")}</h3>
        {why.isFallback && why.locale !== resolved.requested && (
          <LocaleFallbackBadge isFallback requestedLocale={resolved.requested} servedLocale={why.locale} />
        )}
        <p lang={why.value ? why.locale : undefined}>{why.value || "—"}</p>
      </section>
      {aliases.values.length > 0 && (
        <section aria-label={t("secAliases")}>
          <h3>{t("secAliases")}</h3>
          <p lang={aliases.locale}>{aliases.values.join(", ")}</p>
        </section>
      )}
      {detail.related && detail.related.length > 0 && (
        <section aria-label={t("secRelated")}>
          <h3>{t("secRelated")}</h3>
          <div className="glossary-related">
            {detail.related.map((r) => (
              <button key={r} type="button" className="btn-ghost" onClick={() => onOpenTerm(r)}>
                {r}
              </button>
            ))}
          </div>
        </section>
      )}
      {detail.used_in && detail.used_in.length > 0 && (
        <section aria-label={t("secUsedIn")}>
          <h3>{t("secUsedIn")}</h3>
          <ul className="glossary-usedin">
            {detail.used_in.map((u) => (
              <li key={u}>
                <code>{u}</code>
              </li>
            ))}
          </ul>
        </section>
      )}
      {detail.owner && (
        <section aria-label={t("secOwner")}>
          <h3>{t("secOwner")}</h3>
          <p>
            <code>{detail.owner}</code>
          </p>
        </section>
      )}
    </aside>
  );
}

export default GlossaryView;
