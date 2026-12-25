"use client";

// /admin/source-domains — S1 source-domain registry management (design
// 2026-12-15-s1-search-source-acquisition W3). The registry is a query-targeting,
// ranking and Playwright-fallback HINT list, never an exclusion filter.
// Self-contained data fetching in the ConnectedAppsSection pattern; the admin
// gate is inherited from app/admin/layout.tsx.
import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { pickLocalizedValue } from "../../i18n/config.ts";
import { api } from "../../lib/api.ts";
import { formatDateTime } from "../../lib/format.ts";
import {
  SOURCE_DOMAIN_CATEGORY_KEYS,
  SOURCE_DOMAIN_CATEGORY_ORDER,
  blankSourceDomainForm,
  buildSourceDomainPayload,
  candidateToSourceDomainForm,
  itemToSourceDomainForm,
  normalizeSourceDomainCategories,
  type SourceDomainAdminItem,
  type SourceDomainCandidate,
  type SourceDomainCategoryMeta,
  type SourceDomainFormValues,
  type SourceDomainListData,
} from "../../lib/admin-source-domains.ts";
import { ColGroup, PageState } from "../ui.tsx";
import { Pager } from "./console/admin-ui.tsx";
import { SourceDomainForm } from "./SourceDomainForm.tsx";

const PAGE_SIZE = 50;
// id / names / domains / category / markets / priority / active / source / updated / actions
const SOURCE_DOMAIN_COL_PCT = [9, 12, 18, 10, 6, 8, 8, 7, 8, 14] as const;
// domain / sample URL / source label / count / last seen / action
const CANDIDATE_COL_PCT = [20, 28, 16, 10, 16, 10] as const;

const small = "text-[length:var(--fs-caption)]";
const muted = "text-[color:var(--muted-fg)]";

type FormSource = "create" | "edit" | "candidate";

export function SourceDomainsSection() {
  const t = useTranslations("admin.sourceDomains");
  const ta = useTranslations("stages.s1.searchAssist");
  const tc = useTranslations("common");
  const locale = useLocale();

  const [hydrated, setHydrated] = useState(false);
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [category, setCategory] = useState("");
  const [market, setMarket] = useState<"all" | "domestic" | "global">("all");
  const [activeFilter, setActiveFilter] = useState<"all" | "true" | "false">("all");
  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);

  const [items, setItems] = useState<SourceDomainAdminItem[] | null>(null);
  const [total, setTotal] = useState(0);
  const [categories, setCategories] = useState<Record<string, SourceDomainCategoryMeta>>({});
  const [listError, setListError] = useState<string | null>(null);

  const [candidates, setCandidates] = useState<SourceDomainCandidate[] | null>(null);
  const [candidateError, setCandidateError] = useState<string | null>(null);
  const [candidatesReload, setCandidatesReload] = useState(0);

  const [form, setForm] = useState<SourceDomainFormValues | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formSource, setFormSource] = useState<FormSource>("create");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // Initial filter state from the URL (deep-link / refresh), then keep it in sync.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const initQ = params.get("q") ?? "";
    const initCategory = params.get("category") ?? "";
    const initMarket = params.get("market");
    const initActive = params.get("active");
    const initPage = Number(params.get("page") ?? "1");
    setQ(initQ);
    setDebouncedQ(initQ);
    setCategory((SOURCE_DOMAIN_CATEGORY_ORDER as readonly string[]).includes(initCategory) ? initCategory : "");
    setMarket(initMarket === "domestic" || initMarket === "global" ? initMarket : "all");
    setActiveFilter(initActive === "true" || initActive === "false" ? initActive : "all");
    setPage(Number.isInteger(initPage) && initPage > 0 ? initPage : 1);
    setHydrated(true);
  }, []);

  useEffect(() => {
    const id = setTimeout(() => setDebouncedQ(q), 250);
    return () => clearTimeout(id);
  }, [q]);

  useEffect(() => {
    if (!hydrated) return;
    const params = new URLSearchParams();
    if (q.trim()) params.set("q", q.trim());
    if (category) params.set("category", category);
    if (market !== "all") params.set("market", market);
    if (activeFilter !== "all") params.set("active", activeFilter);
    if (page > 1) params.set("page", String(page));
    const qs = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}`);
  }, [hydrated, q, category, market, activeFilter, page]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: reloadKey is an intentional refetch trigger (refresh button / post-save) and is not read in the body.
  useEffect(() => {
    if (!hydrated) return;
    let alive = true;
    const params = new URLSearchParams();
    if (debouncedQ.trim()) params.set("q", debouncedQ.trim());
    if (category) params.set("category", category);
    if (market !== "all") params.set("market", market);
    if (activeFilter !== "all") params.set("active", activeFilter);
    params.set("limit", String(PAGE_SIZE));
    params.set("offset", String((page - 1) * PAGE_SIZE));
    setItems(null);
    setListError(null);
    api
      .get<SourceDomainListData>(`/api/admin/source-domains?${params.toString()}`)
      .then((res) => {
        if (!alive) return;
        setItems(res.data.items);
        setTotal(res.data.total);
        setCategories(normalizeSourceDomainCategories(res.data));
      })
      .catch((err) => {
        if (!alive) return;
        setItems([]);
        setTotal(0);
        setListError(err instanceof Error ? err.message : t("loadFailed"));
      });
    return () => {
      alive = false;
    };
  }, [hydrated, debouncedQ, category, market, activeFilter, page, reloadKey, t]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: candidatesReload is an intentional refetch trigger after a new registration.
  useEffect(() => {
    let alive = true;
    setCandidates(null);
    setCandidateError(null);
    api
      .get<{ candidates: SourceDomainCandidate[] }>("/api/admin/source-domains/candidates")
      .then((res) => {
        if (alive) setCandidates(res.data.candidates);
      })
      .catch((err) => {
        if (!alive) return;
        setCandidates([]);
        setCandidateError(err instanceof Error ? err.message : t("candidatesLoadFailed"));
      });
    return () => {
      alive = false;
    };
  }, [candidatesReload, t]);

  const categoryCodes = [
    ...SOURCE_DOMAIN_CATEGORY_ORDER,
    ...Object.keys(categories).filter((code) => !(SOURCE_DOMAIN_CATEGORY_ORDER as readonly string[]).includes(code)),
  ];

  function labelCategory(code: string): string {
    const key = SOURCE_DOMAIN_CATEGORY_KEYS[code];
    if (key && ta.has(key as never)) return ta(key as never);
    const meta = categories[code];
    if (meta) return pickLocalizedValue(locale, { ko: meta.labelKo, en: meta.labelEn }) ?? meta.labelKo;
    return code;
  }

  function labelMarket(value: string): string {
    if (value === "domestic") return t("marketDomestic");
    if (value === "global") return t("marketGlobal");
    return value;
  }

  function labelSource(value: string): string {
    if (value === "seed") return t("sourceSeed");
    if (value === "admin") return t("sourceAdmin");
    if (value === "learned") return t("sourceLearned");
    return value;
  }

  function validationErrorText(errorKey: string, errorParam?: string): string {
    return errorParam ? t(errorKey as never, { domain: errorParam } as never) : t(errorKey as never);
  }

  function openCreate() {
    setFormError(null);
    setActionError(null);
    setStatusMessage(null);
    setEditingId(null);
    setFormSource("create");
    setForm(blankSourceDomainForm());
  }

  function openEdit(item: SourceDomainAdminItem) {
    setFormError(null);
    setActionError(null);
    setStatusMessage(null);
    setEditingId(item.id);
    setFormSource("edit");
    setForm(itemToSourceDomainForm(item));
  }

  function prefillFromCandidate(candidate: SourceDomainCandidate) {
    setFormError(null);
    setActionError(null);
    setEditingId(null);
    setFormSource("candidate");
    setForm(candidateToSourceDomainForm(candidate));
    setStatusMessage(t("candidatePrefillStatus", { domain: candidate.domain }));
  }

  function closeForm() {
    setForm(null);
    setEditingId(null);
    setFormSource("create");
    setFormError(null);
  }

  async function submitForm() {
    if (!form || saving) return;
    setFormError(null);
    setActionError(null);
    setStatusMessage(null);
    const checked = buildSourceDomainPayload(form, editingId);
    if (!checked.ok) {
      setFormError(validationErrorText(checked.errorKey, checked.errorParam));
      return;
    }
    setSaving(true);
    const label = checked.payload.name_ko;
    try {
      if (editingId) {
        await api.patch<{ item: SourceDomainAdminItem }>(
          `/api/admin/source-domains/${encodeURIComponent(editingId)}`,
          checked.payload,
        );
        setStatusMessage(t("updatedStatus", { name: label }));
      } else {
        await api.post<{ item: SourceDomainAdminItem }>("/api/admin/source-domains", checked.payload);
        setStatusMessage(t("createdStatus", { name: label }));
        setCandidatesReload((value) => value + 1);
      }
      setForm(null);
      setEditingId(null);
      setFormSource("create");
      setPage(1);
      setReloadKey((value) => value + 1);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : t("saveFailed"));
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(item: SourceDomainAdminItem) {
    if (togglingId) return;
    setActionError(null);
    setStatusMessage(null);
    setTogglingId(item.id);
    try {
      const res = await api.patch<{ item: SourceDomainAdminItem }>(
        `/api/admin/source-domains/${encodeURIComponent(item.id)}`,
        { active: !item.active },
      );
      const updated = res.data?.item;
      setItems((prev) =>
        prev ? prev.map((row) => (row.id === item.id ? (updated ?? { ...row, active: !row.active }) : row)) : prev,
      );
      setStatusMessage(t("toggleSuccess", { name: item.name_ko }));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t("toggleFailed"));
    } finally {
      setTogglingId(null);
    }
  }

  const hasFilters = q.trim() !== "" || category !== "" || market !== "all" || activeFilter !== "all";
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <>
      {statusMessage && (
        <p role="status" className="text-[color:var(--green-fg)]">
          {statusMessage}
        </p>
      )}
      {actionError && (
        <p role="alert" className="text-[color:var(--red-fg)]">
          {actionError}
        </p>
      )}

      {form && (
        <SourceDomainForm
          form={form}
          editingId={editingId}
          fromCandidate={formSource === "candidate"}
          categoryCodes={categoryCodes}
          labelCategory={labelCategory}
          saving={saving}
          error={formError}
          onChange={setForm}
          onSubmit={() => void submitForm()}
          onCancel={closeForm}
        />
      )}

      <section aria-labelledby="source-domains-registry-heading" className="mb-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <div>
            <h2 id="source-domains-registry-heading" className="m-0">
              {t("registryHeading")}
            </h2>
            <p className={`${small} ${muted} m-0`}>{t("registryHeadingHint")}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className={`${small} ${muted}`}>{t("totalCount", { count: total })}</span>
            {!form && (
              <button type="button" className="btn-primary btn-sm" onClick={openCreate}>
                {t("addButton")}
              </button>
            )}
          </div>
        </div>

        <search aria-label={t("filtersAria")} className="mb-3 flex flex-wrap items-end gap-3">
          <label className={small} htmlFor="sd-filter-q">
            <span className="block mb-1">{t("searchLabel")}</span>
            <input
              id="sd-filter-q"
              type="search"
              name="q"
              className="sizing-new-input sizing-new-input-sm"
              placeholder={t("searchPlaceholder")}
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
            />
          </label>
          <label className={small} htmlFor="sd-filter-category">
            <span className="block mb-1">{t("categoryFilterLabel")}</span>
            <select
              id="sd-filter-category"
              name="category"
              className="sizing-new-input sizing-new-input-sm"
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                setPage(1);
              }}
            >
              <option value="">{t("categoryAll")}</option>
              {categoryCodes.map((code) => (
                <option key={code} value={code}>
                  {labelCategory(code)}
                </option>
              ))}
            </select>
          </label>
          <label className={small} htmlFor="sd-filter-market">
            <span className="block mb-1">{t("marketFilterLabel")}</span>
            <select
              id="sd-filter-market"
              name="market"
              className="sizing-new-input sizing-new-input-sm"
              value={market}
              onChange={(e) => {
                setMarket(e.target.value as "all" | "domestic" | "global");
                setPage(1);
              }}
            >
              <option value="all">{t("marketAll")}</option>
              <option value="domestic">{t("marketDomestic")}</option>
              <option value="global">{t("marketGlobal")}</option>
            </select>
          </label>
          <label className={small} htmlFor="sd-filter-active">
            <span className="block mb-1">{t("activeFilterLabel")}</span>
            <select
              id="sd-filter-active"
              name="active"
              className="sizing-new-input sizing-new-input-sm"
              value={activeFilter}
              onChange={(e) => {
                setActiveFilter(e.target.value as "all" | "true" | "false");
                setPage(1);
              }}
            >
              <option value="all">{t("activeAll")}</option>
              <option value="true">{t("activeOnly")}</option>
              <option value="false">{t("inactiveOnly")}</option>
            </select>
          </label>
          <button type="button" className="btn-ghost btn-sm" onClick={() => setReloadKey((value) => value + 1)}>
            {t("refreshButton")}
          </button>
        </search>

        {listError ? (
          <PageState state="error" errorText={listError} onRetry={() => setReloadKey((value) => value + 1)} />
        ) : items === null ? (
          <PageState state="loading" rows={4} />
        ) : items.length === 0 ? (
          <PageState state="empty" emptyText={hasFilters ? t("noMatch") : t("empty")} />
        ) : (
          <>
            {/* biome-ignore lint/a11y/useSemanticElements: scrollable-region-focusable (axe) needs the focusable scroll region; a <section> landmark per table is not wanted here. */}
            {/* biome-ignore lint/a11y/noNoninteractiveTabindex: same axe rule — keyboard users must be able to scroll the table region. */}
            <div className="table-scroll" role="region" aria-label={tc("dataTableHorizontalScroll")} tabIndex={0}>
              <table className="data-table list-table list-wide table-fixed-pct tmin-56">
                <caption className="sr-only">{t("tableCaption")}</caption>
                <ColGroup widths={SOURCE_DOMAIN_COL_PCT} />
                <thead>
                  <tr>
                    <th scope="col">{t("colId")}</th>
                    <th scope="col">{t("colNames")}</th>
                    <th scope="col">{t("colDomains")}</th>
                    <th scope="col">{t("colCategory")}</th>
                    <th scope="col">{t("colMarkets")}</th>
                    <th scope="col" className="whitespace-nowrap text-center">
                      {t("colPriority")}
                    </th>
                    <th scope="col" className="text-center">
                      {t("colActive")}
                    </th>
                    <th scope="col">{t("colSource")}</th>
                    <th scope="col">{t("colUpdated")}</th>
                    <th scope="col">
                      <span className="sr-only">{tc("actions")}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <code className={`font-mono ${small} ${muted}`} title={item.id}>
                          {item.id.length > 10 ? `${item.id.slice(0, 8)}…` : item.id}
                        </code>
                      </td>
                      <td>
                        <div className="font-semibold">{item.name_ko}</div>
                        <div className={`${small} ${muted}`}>{item.name_en}</div>
                      </td>
                      <td className="min-w-0">
                        <div className="flex min-w-0 flex-wrap gap-1">
                          {item.domains.map((domain) => (
                            <code
                              key={domain}
                              className={`min-w-0 max-w-full break-all whitespace-normal font-mono ${small}`}
                            >
                              {domain}
                            </code>
                          ))}
                        </div>
                      </td>
                      <td>{labelCategory(item.category)}</td>
                      <td>{item.markets.map(labelMarket).join(" · ")}</td>
                      <td className="tabular-nums whitespace-nowrap text-center">{item.priority}</td>
                      <td className="text-center">
                        <span className={`status-chip ${item.active ? "status-green" : "status-amber"}`}>
                          <span aria-hidden="true">{item.active ? "●" : "○"}</span>{" "}
                          {item.active ? t("statusActive") : t("statusInactive")}
                        </span>
                      </td>
                      <td>{labelSource(item.source)}</td>
                      <td className="min-w-0">
                        <div className="min-w-0 break-words [overflow-wrap:anywhere]">
                          {formatDateTime(item.updated_at, locale)}
                        </div>
                        <div className={`${small} ${muted} min-w-0 break-all`}>{item.updated_by || "—"}</div>
                      </td>
                      <td className="sizing-actions-cell">
                        <span className="actions-row actions-nowrap">
                          <button
                            type="button"
                            className="btn-ghost btn-sm"
                            aria-label={t("editAria", { name: item.name_ko })}
                            onClick={() => openEdit(item)}
                          >
                            {t("editButton")}
                          </button>
                          <button
                            type="button"
                            className="btn-ghost btn-sm"
                            aria-label={
                              item.active
                                ? t("deactivateAria", { name: item.name_ko })
                                : t("activateAria", { name: item.name_ko })
                            }
                            disabled={togglingId === item.id}
                            onClick={() => void toggleActive(item)}
                          >
                            {item.active ? t("deactivateButton") : t("activateButton")}
                          </button>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={page} pages={pages} total={total} onPage={setPage} ariaLabel={t("pagerAria")} />
          </>
        )}
      </section>

      <section aria-labelledby="source-domains-candidates-heading">
        <h2 id="source-domains-candidates-heading" className="m-0">
          {t("candidatesTitle")}
        </h2>
        <p className={`${small} ${muted} mt-1 mb-2`}>{t("candidatesIntro")}</p>
        {candidateError ? (
          <PageState
            state="error"
            errorText={candidateError}
            onRetry={() => setCandidatesReload((value) => value + 1)}
          />
        ) : candidates === null ? (
          <PageState state="loading" rows={2} />
        ) : candidates.length === 0 ? (
          <PageState state="empty" emptyText={t("candidatesEmpty")} />
        ) : (
          // biome-ignore lint/a11y/useSemanticElements: scrollable-region-focusable (axe) needs the focusable scroll region; a <section> landmark per table is not wanted here.
          // biome-ignore lint/a11y/noNoninteractiveTabindex: same axe rule — keyboard users must be able to scroll the table region.
          <div className="table-scroll" role="region" aria-label={tc("dataTableHorizontalScroll")} tabIndex={0}>
            <table className="data-table list-table list-wide table-fixed-pct tmin-56">
              <caption className="sr-only">{t("candidatesCaption")}</caption>
              <ColGroup widths={CANDIDATE_COL_PCT} />
              <thead>
                <tr>
                  <th scope="col">{t("colCandidateDomain")}</th>
                  <th scope="col">{t("colCandidateSampleUrl")}</th>
                  <th scope="col">{t("colCandidateSourceLabel")}</th>
                  <th scope="col">{t("colCandidateCount")}</th>
                  <th scope="col">{t("colCandidateLastSeen")}</th>
                  <th scope="col">
                    <span className="sr-only">{tc("actions")}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {candidates.map((candidate) => (
                  <tr key={candidate.domain}>
                    <td>
                      <code className={`font-mono ${small}`}>{candidate.domain}</code>
                    </td>
                    <td className="cell-truncate" title={candidate.sample_url ?? undefined}>
                      {candidate.sample_url ?? "—"}
                    </td>
                    <td>{candidate.source_label ?? "—"}</td>
                    <td className="tabular-nums">{candidate.count}</td>
                    <td>{candidate.last_seen_at ? formatDateTime(candidate.last_seen_at, locale) : "—"}</td>
                    <td className="sizing-actions-cell">
                      <button
                        type="button"
                        className="btn-ghost btn-sm"
                        aria-label={t("candidateAddAria", { domain: candidate.domain })}
                        onClick={() => prefillFromCandidate(candidate)}
                      >
                        {t("candidateAddButton")}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
