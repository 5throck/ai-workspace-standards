"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { Marked, type Tokens } from "marked";
import { api } from "../../lib/api.ts";
import { SectionToolbar } from "../../components/layout.tsx";
import { ReviewBadgeChip } from "../../components/ReviewBadge.tsx";
import type { ReviewStatus } from "../../lib/checklist-review-status.ts";
import type { LibraryDocSummary } from "../../lib/library.ts";
import { counterpartViewLabel, libraryLocaleOptions, type LibraryLangFilter } from "../../lib/library-locales.ts";
import type { Locale } from "../../i18n/config.ts";

// 문서 허브 — 정책집·절차서·체크리스트·매뉴얼·참고문서·템플릿·디자인·DD 실사
// 문서 전체를 저장소 원본에서 실시간으로 읽어 열람하는 단일 화면(ADR-0108).
// 예전에는 이 화면과 별도로 정적 빌드되는 knowledge-hub 포털이 있었으나,
// 두 표면이 같은 원본을 서로 다른 방식으로 복제해 SSOT가 깨지는 문제가 있어
// 폐기하고 이 화면 하나로 합쳤다.

type Category =
  | "checklist"
  | "manual"
  | "policy"
  | "procedure"
  | "reference"
  | "template"
  | "design"
  | "dd"
  | "runbook"
  | "guideline";

interface DocSummary {
  id: string;
  category: Category;
  title: string;
  file: string;
  gate?: string;
  enforceability?: string;
  version?: string;
  owner_agent?: string;
  item_count?: number;
  lang: LibraryDocSummary["lang"];
}

interface DocContent {
  id: string;
  title: string;
  file: string;
  content: string;
  version?: string;
  enforceability?: string;
  owner_agent?: string;
  review_items?: Array<{ id: string; review_status?: ReviewStatus; reviewer?: string; verified_on?: string }>;
  counterparts?: Array<{ id: string; lang: Locale; title: string }>;
}

function catalogLabel(t: ReturnType<typeof useTranslations>, key: string, fallback: string): string {
  if (!key) return fallback;
  return t.has(key as never) ? t(key as never) : fallback;
}

// ── 문서 열람 탭 ─────────────────────────────────────────────────────────
// `marked`로 렌더링(표 포함 CommonMark 전체 지원) — 이전의 손수 만든 파서는
// 표 문법이 없어 design/dd 문서(표를 광범위하게 씀)가 깨져 보였다. 렌더 대상은
// 저장소에 커밋된 내부 문서(정책/절차/체크리스트/설계 가이드)뿐이고 사용자
// 입력이 이 경로로 들어올 방법이 없으므로(lib/library.ts는 고정 파일 목록만
// 읽음, 쓰기 경로 없음) XSS 표면이 아니다 — 이전 손수 파서도 동일 신뢰 모델로
// dangerouslySetInnerHTML을 이미 쓰고 있었다.
// The page owns the single h1 (heading); document bodies start at h2 so
// embedded markdown/YAML headings never violate the one-h1 page contract.
const libraryMarked = new Marked();
libraryMarked.use({
  renderer: {
    heading({ tokens, depth }: Tokens.Heading): string {
      const level = Math.min(6, depth + 1);
      return `<h${level}>${this.parser.parseInline(tokens)}</h${level}>\n`;
    },
  },
});

function MarkdownView({ text }: { text: string }) {
  const stripped = text.startsWith("---\n") ? text.slice(text.indexOf("\n---", 4) + 4).replace(/^\n+/, "") : text;
  const html = libraryMarked.parse(stripped, { async: false }) as string;
  // biome-ignore lint/security/noDangerouslySetInnerHtml: content comes from the static generated projection of committed docs (no user input, no write path)
  return <div className="library-doc-body" dangerouslySetInnerHTML={{ __html: html }} />;
}

function DocViewer({ docs, initialDocId }: { docs: DocSummary[]; initialDocId?: string | null }) {
  // initialDocId — /wiki 등 다른 화면의 딥링크(?doc=<id>)로 특정 문서를 연 채로
  // 시작하는 마운트 훅(2026-10-23 위키 인앱 뷰어 설계 D5 규칙 4). 이후 전환은
  // 기존대로 이 화면 안에서만 일어난다.
  const t = useTranslations("pages.library");
  const tc = useTranslations("common");
  const [selectedId, setSelectedId] = useState<string | null>(initialDocId ?? null);
  const [detail, setDetail] = useState<DocContent | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Keep the open document inside the current category/language list: when the
  // filter or category changes, clear a stale selection and show the first
  // document written in the selected language. Counterpart navigation sets
  // selectedId without changing `docs`, so it is not reset by this effect.
  useEffect(() => {
    if (docs.length === 0) {
      setSelectedId(null);
      setDetail(null);
      return;
    }
    setSelectedId((prev) => {
      if (!prev) return docs[0].id;
      if (docs.some((d) => d.id === prev)) return prev;
      // A deep link can arrive before its category/language tab is selected;
      // keep it until the tab effect updates the filter.
      if (prev === initialDocId) return prev;
      return docs[0].id;
    });
  }, [docs, initialDocId]);

  useEffect(() => {
    setDetail(null);
    setError(null);
    if (!selectedId) return;
    api
      .get<DocContent>(`/api/library/${selectedId}`)
      .then((r) => setDetail(r.data))
      .catch((err) => setError(err instanceof Error ? err.message : tc("errors.loadFailed")));
  }, [selectedId, tc]);

  return (
    <div className="library-layout">
      <div className="library-list-pane">
        <ul className="library-doc-list">
          {docs.map((d) => (
            <li key={d.id}>
              <button
                type="button"
                className={`library-doc-item ${selectedId === d.id ? "library-doc-item-active" : ""}`}
                onClick={() => setSelectedId(d.id)}
              >
                <span className="library-doc-title">{d.title}</span>
                <span className="library-doc-meta">
                  <span className="library-doc-lang">{d.lang.toUpperCase()}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="library-content-pane">
        {docs.length === 0 ? (
          <p className="text-[color:var(--muted-fg)] italic">{t("emptyDocs")}</p>
        ) : !selectedId ? (
          <p className="text-[color:var(--muted-fg)] italic">{t("selectPrompt")}</p>
        ) : error ? (
          <p role="alert" className="text-[color:var(--red-fg)]">
            {error}
          </p>
        ) : !detail ? (
          <p>{tc("loading")}</p>
        ) : (
          <>
            <div className="library-content-head">
              <h2 className="library-content-title">{detail.title}</h2>
              {detail.counterparts?.map((counterpart) => {
                const label = counterpartViewLabel(counterpart.lang);
                return (
                  <button
                    key={counterpart.id}
                    type="button"
                    className="library-tab"
                    onClick={() => setSelectedId(counterpart.id)}
                  >
                    {catalogLabel(t, label.key, label.fallback)}
                  </button>
                );
              })}
              <code className="library-doc-path">{detail.file}</code>
            </div>
            {detail.review_items && detail.review_items.length > 0 && (
              <ul
                className="flex flex-wrap gap-x-3 gap-y-1 mb-3 text-[length:var(--fs-caption)]"
                aria-label={t("reviewStatusAria")}
              >
                {detail.review_items.map((i) => (
                  <li key={i.id}>
                    <span className="tabular-nums">{i.id}</span>
                    <ReviewBadgeChip item={i} />
                  </li>
                ))}
              </ul>
            )}
            <MarkdownView text={detail.content} />
          </>
        )}
      </div>
    </div>
  );
}

// 탭 순서. lib/library.ts의 LibraryCategory와 1:1 대응 — 라벨은
// pages.library.cat* 키로 렌더 시점에 해석한다.
const CATEGORY_TABS: Array<{ category: Category; key: string }> = [
  { category: "policy", key: "catPolicy" },
  { category: "procedure", key: "catProcedure" },
  { category: "checklist", key: "catChecklist" },
  { category: "manual", key: "catManual" },
  { category: "runbook", key: "catRunbook" },
  { category: "guideline", key: "catGuideline" },
  { category: "reference", key: "catReference" },
  { category: "template", key: "catTemplate" },
  { category: "design", key: "catDesign" },
  { category: "dd", key: "catDd" },
];

// 언어 필터 — `all` + 레지스트리의 비-retired 로케일(ko/en/ja). 옵션과 라벨 키는
// i18n/locales.json 에서 파생되며, 새 로케일은 레지스트리와 카탈로그 키 추가만으로 붙는다.
const LANG_OPTIONS = libraryLocaleOptions();

// ── 페이지 ─────────────────────────────────────────────────────────────────
export function LibraryView() {
  const t = useTranslations("pages.library");
  const tc = useTranslations("common");
  const locale = useLocale();
  const localeFilter: LibraryLangFilter = LANG_OPTIONS.some((o) => o.value === locale)
    ? (locale as LibraryLangFilter)
    : "all";
  const [docs, setDocs] = useState<DocSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [docCategory, setDocCategory] = useState<Category>("policy");
  const [langFilter, setLangFilter] = useState<LibraryLangFilter>(localeFilter);
  // ?doc=<id> 딥링크 — 위키의 폴더 밖 매뉴얼 링크가 이 표면으로 온다(설계 D5-4/D7a).
  const deepLinkDocId = useSearchParams().get("doc");

  // Switching the UI language selects the matching document language.
  useEffect(() => {
    setLangFilter(localeFilter);
  }, [localeFilter]);

  useEffect(() => {
    api
      .get<DocSummary[]>("/api/library")
      .then((r) => setDocs(r.data))
      .catch((err) => setError(err instanceof Error ? err.message : tc("errors.loadFailed")));
  }, [tc]);

  // 딥링크 문서가 현재 카테고리/언어 탭에 안 보이면 해당 문서의 탭으로 옮겨 준다.
  useEffect(() => {
    const doc = (docs ?? []).find((d) => d.id === deepLinkDocId);
    if (doc) {
      setDocCategory(doc.category);
      setLangFilter(doc.lang);
    }
  }, [docs, deepLinkDocId]);

  const docList = useMemo(
    () =>
      (docs ?? []).filter(
        (d): d is DocSummary => d.category === docCategory && (langFilter === "all" || d.lang === langFilter),
      ),
    [docs, docCategory, langFilter],
  );

  const categoryKey = CATEGORY_TABS.find((tab) => tab.category === docCategory)?.key;

  return (
    <main>
      <h1>{t("heading")}</h1>
      <p className="mt-[0.15rem] mb-3 text-[color:var(--muted-fg)] text-[length:var(--fs-body)]">{t("intro")}</p>
      {error && (
        <p role="alert" className="text-[color:var(--red-fg)]">
          {error}
        </p>
      )}
      {docs === null ? (
        <p>{tc("loading")}</p>
      ) : (
        <>
          <div className="library-tabs" role="tablist" aria-label={t("tabsAria")}>
            {CATEGORY_TABS.map(({ category, key }) => (
              <button
                key={category}
                type="button"
                role="tab"
                aria-selected={docCategory === category}
                className={`library-tab ${docCategory === category ? "library-tab-active" : ""}`}
                onClick={() => setDocCategory(category)}
              >
                {t(key)}
              </button>
            ))}
          </div>
          <SectionToolbar
            title={categoryKey ? t(categoryKey) : docCategory}
            icon="📄"
            count={docList.length}
            filters={
              <label className="section-meta">
                {t("langLabel")}{" "}
                <select
                  value={langFilter}
                  onChange={(e) => setLangFilter(e.target.value as LibraryLangFilter)}
                  className="sizing-new-input sizing-new-input-sm"
                  aria-label={t("langFilterAria")}
                >
                  {LANG_OPTIONS.map(({ value, key, fallback }) => (
                    <option key={value} value={value}>
                      {catalogLabel(t, key, fallback)}
                    </option>
                  ))}
                </select>
              </label>
            }
          />
          <DocViewer docs={docList} initialDocId={deepLinkDocId} />
        </>
      )}
    </main>
  );
}

// useSearchParams는 정적 렌더 시 Suspense 경계를 요구한다(route-decision과 같은 규약).
export default function LibraryPage() {
  return (
    <Suspense fallback={null}>
      <LibraryView />
    </Suspense>
  );
}
