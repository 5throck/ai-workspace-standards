"use client";

// Split from components/admin/AdminConsole.tsx (Wave U-3 decomposition); behavior unchanged.
import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import type { AdminConsoleState } from "./useAdminActions.ts";
import { ListSearch, Pager, matchesQuery, useAdminLabel, usePaged } from "./admin-ui.tsx";
import { ColGroup } from "../../ui.tsx";

const GLOSSARY_LIST_COL_PCT = [28, 26, 30, 16] as const;
const GLOSSARY_LINT_COL_PCT = [28, 44, 12, 16] as const;
const MONO_CAPTION = "font-mono text-[length:var(--fs-caption)] break-words";
const GLOSSARY_PAGE_SIZE = 25;

export function GlossaryListPanel({ ctx }: { ctx: AdminConsoleState }) {
  const t = useTranslations("admin.glossarySection");
  const tc = useTranslations("common");
  const tl = useTranslations("admin.list");
  const label = useAdminLabel();
  const { section, glossary } = ctx;
  const [query, setQuery] = useState("");
  const filtered = useMemo(
    () => (glossary ?? []).filter((g) => matchesQuery(query, g.key, g.ko, g.en, label("glossaryCategory", g.category))),
    [glossary, query, label],
  );
  const paged = usePaged(filtered, GLOSSARY_PAGE_SIZE);
  return (
    <>
      {section === "glossary" &&
        (glossary === null ? (
          <p>{tc("loading")}</p>
        ) : glossary.length === 0 ? (
          <p className="text-[color:var(--muted-fg)] italic">{t("emptyTerms")}</p>
        ) : (
          <>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <ListSearch
                value={query}
                onChange={setQuery}
                ariaLabel={t("searchAria")}
                placeholder={t("searchPlaceholder")}
              />
              <span className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">{t("readOnlyNote")}</span>
            </div>
            {filtered.length === 0 ? (
              <p className="text-[color:var(--muted-fg)] italic">{tl("noMatch")}</p>
            ) : (
              <>
                {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a horizontally scrollable region must be keyboard-focusable */}
                {/* biome-ignore lint/a11y/useSemanticElements: the div is the styled keyboard-scroll container every table-scroll region uses (ADR-0088) */}
                <div className="table-scroll" role="region" aria-label={tc("dataTableHorizontalScroll")} tabIndex={0}>
                  <table className="data-table table-fixed-pct tmin-48">
                    <caption className="sr-only">{t("listCaption")}</caption>
                    <ColGroup widths={GLOSSARY_LIST_COL_PCT} />
                    <thead>
                      <tr>
                        <th scope="col">{t("colKey")}</th>
                        <th scope="col">{t("colKo")}</th>
                        <th scope="col">{t("colEn")}</th>
                        <th scope="col">{t("colCategory")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {paged.slice.map((term) => (
                        <tr key={term.key}>
                          <td className={MONO_CAPTION}>{term.key}</td>
                          <td>{term.ko}</td>
                          <td>{term.en}</td>
                          <td>{label("glossaryCategory", term.category)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Pager page={paged.page} pages={paged.pages} total={paged.total} onPage={paged.setPage} />
              </>
            )}
          </>
        ))}
    </>
  );
}

export function GlossaryLintPanel({ ctx }: { ctx: AdminConsoleState }) {
  const t = useTranslations("admin.glossarySection");
  const tc = useTranslations("common");
  const { section, lintQueue } = ctx;
  return (
    <>
      {section === "glossary" && (
        <div className="mt-6">
          <h3>{t("lintHeading")}</h3>
          {lintQueue === null ? (
            <p>{t("scanning")}</p>
          ) : lintQueue.undefined.length === 0 ? (
            <p className="text-[color:var(--muted-fg)] italic">
              {t("lintEmpty", { files: lintQueue.scanned_files, terms: lintQueue.known_count })}
            </p>
          ) : (
            <>
              <p>
                {t("lintSummary", {
                  files: lintQueue.scanned_files,
                  terms: lintQueue.known_count,
                  candidates: lintQueue.undefined.length,
                })}
              </p>
              {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a horizontally scrollable region must be keyboard-focusable */}
              {/* biome-ignore lint/a11y/useSemanticElements: the div is the styled keyboard-scroll container every table-scroll region uses (ADR-0088) */}
              <div className="table-scroll" role="region" aria-label={tc("dataTableHorizontalScroll")} tabIndex={0}>
                <table className="data-table table-fixed-pct tmin-48">
                  <caption className="sr-only">{t("lintCaption")}</caption>
                  <ColGroup widths={GLOSSARY_LINT_COL_PCT} />
                  <thead>
                    <tr>
                      <th scope="col">{t("colToken")}</th>
                      <th scope="col">{t("colFile")}</th>
                      <th scope="col">{t("colLine")}</th>
                      <th scope="col">{t("colCount")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lintQueue.undefined.map((u) => (
                      <tr key={`${u.token}-${u.file}-${u.line}`}>
                        <td className={MONO_CAPTION}>{u.token}</td>
                        <td className={MONO_CAPTION}>{u.file}</td>
                        <td>{u.line}</td>
                        <td>{u.count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
}

export { GlossaryFormPanel } from "./GlossaryFormPanel.tsx";
