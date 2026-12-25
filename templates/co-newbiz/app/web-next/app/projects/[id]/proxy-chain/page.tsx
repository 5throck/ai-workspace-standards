"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { StageTabs } from "../../../../components/StageTabs.tsx";
import { useTranslations } from "next-intl";
import { StageFrame } from "../../../../components/StageFrame.tsx";
import { api } from "../../../../lib/api.ts";
import { renderTextMarkers } from "../../../../lib/localization/prose-ui.ts";
import { useAuth } from "../../../../lib/auth-client.tsx";
import { canWriteProject } from "../../../../lib/project-write-access.ts";
import { Button, ColGroup } from "../../../../components/ui.tsx";
import { runExclusive } from "../../../../lib/submit-guard.ts";
import {
  buildRetirePayload,
  buildRevisionPayload,
  formFromLink,
  formFromTyped,
  groupHistory,
  isRevisionChanged,
  resolveIndustryName,
  type HistoryLink,
  type ReviseFormValues,
  type VersionField,
  type VersionState,
} from "../../../../lib/link-supersede.ts";
import {
  IDEMPOTENCY_HEADER,
  createIdempotencySlot,
  describeLinkFailure,
  outcomeOfSuccess,
  shouldSettleAfterFailure,
} from "../../../../lib/idempotency-key.ts";

// 가치사슬 링크 7열 / 보정 proxy link 6열 — 숫자·근거 참조가 좁아지지 않도록
// .table-scroll 안에서 고정 비율 유지(tmin-64)한다.
const LINK_COL_PCT = [10, 20, 10, 14, 12, 12, 22] as const;
const LINK_COL_PCT_MANAGE = [8, 17, 8, 12, 10, 10, 15, 20] as const;
const PROXY_LINK_COL_PCT = [24, 12, 12, 10, 16, 26] as const;

// 가치사슬 연계 탭 — 링크와 보정 근거 (구칭: 프록시 체인) (ADR-0116 Phase 5; approved
// mockup docs/designs/mockups/2026-09-11-proxy-chain-ui-mockup_ko.html).
// 역할 분리: 링크·바인딩 = 분석가 판정(근거 필수) / β·R² 등 통계 수치 =
// calibrate 회귀 산출(수동 입력 불가) / 체인 등급 = 자동 산출.

interface LinkRow {
  id: string;
  direction: string;
  from_industry_ko: string;
  to_industry_ko: string;
  from_industry_id: string;
  to_industry_id: string;
  elasticity: number | null;
  lag_months: number | null;
  correlation: number | null;
  r2: number | null;
  pass_through_rate: number | null;
  pass_through_lag_months: number | null;
  concentration_hhi: number | null;
  switching_cost_grade: string | null;
  substitution_threat: string | null;
  evidence_ref: string | null;
}
interface ProxyRow {
  id: string;
  from_industry_ko: string;
  to_industry_ko: string;
  hop_type: string;
  coefficient: number | null;
  beta: number | null;
  r2: number | null;
  ci_low: number | null;
  ci_high: number | null;
  evidence_ref: string;
}
interface ChainRow {
  id: string;
  reliability_grade: string;
  grade_rationale: string;
  calibrated_at: string;
}
interface BindingRow {
  id: string;
  industry_id: string;
  industry_name: string | null;
  bound_by: string;
  bound_at: string;
  rationale: string;
}
interface View {
  links: LinkRow[];
  proxyLinks: ProxyRow[];
  chains: ChainRow[];
}
interface IndustryRow {
  id: string;
  name_ko: string;
  ksic_code: string;
}

interface LinkFailureState {
  code: unknown;
  details: Record<string, unknown>;
  message: string | null;
  typedFrom: string;
  typedTo: string;
}

interface ManageState {
  mode: "revise" | "retire";
  link: LinkRow;
  form: ReviseFormValues;
  reason: string;
  opener: string;
}
interface ManageFeedback {
  kind: "error" | "success";
  text: string;
  failure?: LinkFailureState;
  seq: number;
}

const FIELD_KEY: Record<VersionField, string> = {
  direction: "fieldDirection",
  elasticity: "fieldElasticity",
  lag_months: "fieldLagMonths",
  correlation: "fieldCorrelation",
  r2: "fieldR2",
  pass_through_rate: "fieldPassThroughRate",
  pass_through_lag_months: "fieldPassThroughLag",
  concentration_hhi: "fieldConcentrationHhi",
  switching_cost_grade: "fieldSwitchingCost",
  substitution_threat: "fieldSubstitution",
  evidence_ref: "fieldEvidence",
};
const STATE_KEY: Record<VersionState, string> = {
  live: "stateLive",
  superseded: "stateSuperseded",
  retired: "stateRetired",
};
const STATE_GLYPH: Record<VersionState, string> = { live: "●", superseded: "↻", retired: "✕" };
const STATE_CHIP: Record<VersionState, string> = {
  live: "status-green",
  superseded: "status-not-started",
  retired: "status-red",
};

const GRADE_KEY: Record<string, string> = {
  negligible: "gradeNegligible",
  low: "gradeLow",
  moderate: "gradeModerate",
  high: "gradeHigh",
  very_high: "gradeVeryHigh",
};
const GRADE_CHIP: Record<string, string> = { A: "status-green", B: "status-amber", C: "status-red" };
const fmt = (v: number | null) => (typeof v === "number" ? v.toFixed(2) : "—");

export default function ProxyChainPage() {
  const t = useTranslations("pages.projects.proxyChain");
  const tc = useTranslations("common");
  const tr = useTranslations();
  const { id: projectId } = useParams<{ id: string }>();
  const { me } = useAuth();
  const canAct = canWriteProject(me?.role);
  const [view, setView] = useState<View | null>(null);
  const [bindings, setBindings] = useState<BindingRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [calibrating, setCalibrating] = useState(false);

  const [industryQuery, setIndustryQuery] = useState("");
  const [industryResults, setIndustryResults] = useState<IndustryRow[] | null>(null);
  const [bindRationale, setBindRationale] = useState("");
  const [linkFormOpen, setLinkFormOpen] = useState(false);
  const [linkPending, setLinkPending] = useState(false);
  const [linkFeedback, setLinkFeedback] = useState<{
    kind: "error" | "success" | "info";
    text: string;
    seq: number;
    failure?: LinkFailureState;
  } | null>(null);
  const [highlightLinkId, setHighlightLinkId] = useState<string | null>(null);
  const linkKeyRef = useRef(createIdempotencySlot());
  const linkSubmittingRef = useRef(false);
  const linkSeqRef = useRef(0);
  const linkWasPendingRef = useRef(false);
  const [manage, setManage] = useState<ManageState | null>(null);
  const [managePending, setManagePending] = useState(false);
  const [manageFeedback, setManageFeedback] = useState<ManageFeedback | null>(null);
  const [actionStatus, setActionStatus] = useState<{ text: string; seq: number } | null>(null);
  const manageKeyRef = useRef(createIdempotencySlot());
  const manageSubmittingRef = useRef(false);
  const manageSeqRef = useRef(0);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [historyRows, setHistoryRows] = useState<HistoryLink[] | null>(null);
  const [historyError, setHistoryError] = useState(false);
  const [form, setForm] = useState({
    direction: "downstream",
    from_industry_id: "",
    to_industry_id: "",
    elasticity: "",
    lag_months: "",
    switching_cost_grade: "",
    substitution_threat: "",
    evidence_ref: "",
  });

  // biome-ignore lint/correctness/useExhaustiveDependencies: load is keyed on projectId; t only feeds the error text — adding the translator would recreate load and refetch on translator identity churn
  const load = useCallback(() => {
    api
      .get<{ bindings: BindingRow[] }>(`/api/projects/${encodeURIComponent(projectId)}/industries`)
      .then((r) => setBindings(r.data.bindings))
      .catch(() => setBindings([]));
    api
      .get<{ links: LinkRow[]; proxyLinks: ProxyRow[]; chains: ChainRow[] }>(
        `/api/projects/${encodeURIComponent(projectId)}/proxy-chain`,
      )
      .then((r) => setView(r.data))
      .catch((e) => setError(e instanceof Error ? e.message : t("loadFailed")));
  }, [projectId]);
  useEffect(() => {
    load();
  }, [load]);

  const loadHistory = useCallback(() => {
    setHistoryError(false);
    api
      .get<{ links: HistoryLink[] }>(`/api/projects/${encodeURIComponent(projectId)}/value-chain-links?history=1`)
      .then((r) => setHistoryRows(r.data.links))
      .catch(() => {
        setHistoryRows(null);
        setHistoryError(true);
      });
  }, [projectId]);
  useEffect(() => {
    if (showHistory) loadHistory();
  }, [showHistory, loadHistory]);

  // Focus management: the manage panel heading on open, the opener (or the successor row's button) on close.
  // biome-ignore lint/correctness/useExhaustiveDependencies: view and manage are intentional re-focus triggers; the effect reads only the DOM and focusId
  useEffect(() => {
    if (!focusId) return;
    const el = document.getElementById(focusId);
    if (el) {
      el.focus({ preventScroll: false });
      setFocusId(null);
    }
  }, [focusId, view, manage]);

  // Some browsers drop focus to <body> when a focused button becomes disabled; restore it once the request settles.
  useEffect(() => {
    if (linkPending) {
      linkWasPendingRef.current = true;
      return;
    }
    if (!linkWasPendingRef.current) return;
    linkWasPendingRef.current = false;
    if (document.activeElement === document.body) {
      document.getElementById("proxy-link-create")?.focus({ preventScroll: true });
    }
  }, [linkPending]);

  function reportLink(kind: "error" | "success" | "info", text: string, failure?: LinkFailureState) {
    linkSeqRef.current += 1;
    setHighlightLinkId(null);
    setLinkFeedback({ kind, text, seq: linkSeqRef.current, failure });
  }

  // Failure text is derived at render time so the duplicate message can name the edge from the reloaded list.
  const linkFailure = linkFeedback?.failure
    ? describeLinkFailure(linkFeedback.failure, { links: view?.links ?? [], bindings })
    : null;
  const linkFailureText =
    linkFeedback?.failure && linkFailure
      ? linkFailure.useErrorMessage && linkFeedback.failure.message
        ? linkFeedback.failure.message
        : t(linkFailure.textKey, linkFailure.params)
      : (linkFeedback?.text ?? "");

  const manageFailure = manageFeedback?.failure
    ? describeLinkFailure(manageFeedback.failure, { links: view?.links ?? [], bindings })
    : null;
  const manageText =
    manageFeedback?.failure && manageFailure
      ? manageFailure.useErrorMessage && manageFeedback.failure.message
        ? manageFeedback.failure.message
        : t(manageFailure.textKey, manageFailure.params)
      : (manageFeedback?.text ?? "");
  const nameOfIndustry = (industryId: string) =>
    resolveIndustryName(
      industryId,
      view?.links ?? [],
      historyRows,
      bindings.find((b) => b.industry_id === industryId)?.industry_name,
    );
  const edgeParams = (l: { from_industry_ko: string; to_industry_ko: string }) => ({
    from: l.from_industry_ko,
    to: l.to_industry_ko,
  });
  const gradeText = (v: string | null) => (v ? (GRADE_KEY[v] ? t(GRADE_KEY[v]) : v) : "—");

  function showExistingLink(linkId: string) {
    const row = document.getElementById(`proxy-link-row-${linkId}`);
    if (!row) return;
    setHighlightLinkId(linkId);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    row.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "nearest" });
    row.focus({ preventScroll: true });
  }

  async function searchIndustries() {
    try {
      const r = await api.get<{ industries: IndustryRow[] }>(
        `/api/industries?q=${encodeURIComponent(industryQuery.trim())}`,
      );
      setIndustryResults(r.data.industries);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : t("searchFailed"));
    }
  }

  async function bind(industryId: string) {
    if (!bindRationale.trim()) {
      setMessage(t("errRationaleRequired"));
      return;
    }
    try {
      await api.post(`/api/projects/${encodeURIComponent(projectId)}/industries`, {
        industry_id: industryId,
        rationale: bindRationale.trim(),
      });
      setIndustryResults(null);
      setMessage(null);
      load();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : t("bindFailed"));
    }
  }

  async function retire(industryId: string) {
    const rationale = window.prompt(t("retirePrompt"));
    if (!rationale?.trim()) return;
    try {
      await api.delete(
        `/api/projects/${encodeURIComponent(projectId)}/industries?industry_id=${encodeURIComponent(industryId)}&rationale=${encodeURIComponent(rationale)}`,
      );
      load();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : t("retireFailed"));
    }
  }

  function failureOf(e: unknown): LinkFailureState {
    const o = (typeof e === "object" && e !== null ? e : {}) as { code?: unknown; details?: Record<string, unknown> };
    return {
      code: o.code,
      details: o.details ?? {},
      message: e instanceof Error ? e.message : null,
      typedFrom: form.from_industry_id,
      typedTo: form.to_industry_id,
    };
  }

  async function createLink() {
    if (linkSubmittingRef.current) return;
    setMessage(null);
    if (!form.from_industry_id || !form.to_industry_id) {
      reportLink("error", t("errLinkIdsRequired"));
      return;
    }
    setLinkPending(true);
    try {
      await runExclusive(linkSubmittingRef, async () => {
        const payload = {
          direction: form.direction,
          from_industry_id: form.from_industry_id,
          to_industry_id: form.to_industry_id,
          elasticity: form.elasticity ? Number(form.elasticity) : null,
          lag_months: form.lag_months ? Number(form.lag_months) : null,
          switching_cost_grade: form.switching_cost_grade || null,
          substitution_threat: form.substitution_threat || null,
          evidence_ref: form.evidence_ref || null,
        };
        try {
          const res = await api.post(`/api/projects/${encodeURIComponent(projectId)}/value-chain-links`, payload, {
            headers: { [IDEMPOTENCY_HEADER]: linkKeyRef.current.keyFor(payload) },
          });
          linkKeyRef.current.settle();
          reportLink("success", outcomeOfSuccess(res.meta) === "replayed" ? t("linkReplayed") : t("linkCreated"));
          setForm({
            ...form,
            from_industry_id: "",
            to_industry_id: "",
            elasticity: "",
            lag_months: "",
            switching_cost_grade: "",
            substitution_threat: "",
            evidence_ref: "",
          });
          load();
        } catch (e) {
          if (shouldSettleAfterFailure(e)) linkKeyRef.current.settle();
          const failure = failureOf(e);
          const d = describeLinkFailure(failure, { links: view?.links ?? [], bindings });
          if (d.kind === "info") {
            // Duplicate edge: informational, typed values stay so the person sees what was not stored.
            reportLink("info", "", failure);
            load();
            return;
          }
          throw e;
        }
      });
    } catch (e) {
      reportLink("error", "", failureOf(e));
    } finally {
      setLinkPending(false);
    }
  }

  function openManage(mode: "revise" | "retire", link: LinkRow, opener: string, typed?: ReviseFormValues) {
    manageKeyRef.current.settle();
    setManageFeedback(null);
    setActionStatus(null);
    setManage({ mode, link, form: typed ?? formFromLink(link), reason: "", opener });
    setFocusId(typed ? "proxy-manage-reason" : "proxy-manage-title");
  }

  function closeManage(opener: string | null) {
    setManage(null);
    setManageFeedback(null);
    if (opener) setFocusId(opener);
  }

  function reportManage(kind: "error" | "success", text: string, failure?: LinkFailureState) {
    manageSeqRef.current += 1;
    setManageFeedback({ kind, text, failure, seq: manageSeqRef.current });
  }

  function reviseExisting(linkId: string) {
    const row = view?.links.find((l) => l.id === linkId);
    if (!row) return;
    openManage("revise", row, "proxy-link-create", formFromTyped(form));
  }

  async function submitManage() {
    if (!manage || manageSubmittingRef.current) return;
    if (!manage.reason.trim()) {
      reportManage("error", t("errReasonRequired"));
      setFocusId("proxy-manage-reason");
      return;
    }
    if (manage.mode === "revise" && !isRevisionChanged(manage.link, manage.form)) {
      reportManage("error", t("linkRevisionUnchanged"));
      return;
    }
    setManagePending(true);
    const current = manage;
    try {
      await runExclusive(manageSubmittingRef, async () => {
        const base = `/api/projects/${encodeURIComponent(projectId)}/value-chain-links/${encodeURIComponent(current.link.id)}`;
        const payload =
          current.mode === "revise"
            ? buildRevisionPayload(current.link, current.form, current.reason)
            : buildRetirePayload(current.reason);
        try {
          const res = await api.post<{ link: { id: string } }>(
            `${base}/${current.mode === "revise" ? "revisions" : "retire"}`,
            payload,
            {
              headers: {
                [IDEMPOTENCY_HEADER]: manageKeyRef.current.keyFor({
                  op: current.mode,
                  linkId: current.link.id,
                  ...payload,
                }),
              },
            },
          );
          manageKeyRef.current.settle();
          const replayed = outcomeOfSuccess(res.meta) === "replayed";
          manageSeqRef.current += 1;
          setActionStatus({
            seq: manageSeqRef.current,
            text: replayed
              ? t("linkManageReplayed")
              : current.mode === "revise"
                ? `${t("linkRevised")} ${t("linkRevisedRerunNote")}`
                : t("linkRetired"),
          });
          setManage(null);
          setManageFeedback(null);
          load();
          if (showHistory) loadHistory();
          setFocusId(current.mode === "revise" ? `proxy-link-revise-${res.data.link.id}` : "proxy-link-form-toggle");
        } catch (e) {
          if (shouldSettleAfterFailure(e)) manageKeyRef.current.settle();
          throw e;
        }
      });
    } catch (e) {
      const failure = failureOf(e);
      const d = describeLinkFailure(failure, { links: view?.links ?? [], bindings });
      reportManage("error", "", failure);
      if (d.textKey === "linkSupersededReload") await recoverSuperseded(current, d.currentLinkId);
    } finally {
      setManagePending(false);
    }
  }

  // Someone else changed the link: reload, then re-open on the current version keeping the typed values for comparison.
  async function recoverSuperseded(prev: ManageState, currentLinkId: string | null) {
    try {
      const r = await api.get<{ links: LinkRow[]; proxyLinks: ProxyRow[]; chains: ChainRow[] }>(
        `/api/projects/${encodeURIComponent(projectId)}/proxy-chain`,
      );
      setView(r.data);
      if (showHistory) loadHistory();
      const next = currentLinkId ? r.data.links.find((l) => l.id === currentLinkId) : undefined;
      if (prev.mode === "revise" && next) {
        setManage({ ...prev, link: next, opener: `proxy-link-revise-${next.id}` });
      } else {
        setManage(null);
        setFocusId("proxy-link-form-toggle");
      }
    } catch {
      load();
    }
  }

  async function runCalibrate() {
    setCalibrating(true);
    setMessage(null);
    try {
      await api.post(`/api/projects/${encodeURIComponent(projectId)}/proxy-chain/calibrate`, {});
      setMessage(t("calibrateDone"));
      load();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : t("calibrateFailed"));
    } finally {
      setCalibrating(false);
    }
  }

  return (
    <main>
      <StageTabs projectId={projectId} />
      <StageFrame stageId="S9" subtitle={t("heading")}>
        <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-3">{t("intro")}</p>

        {error && (
          <p role="alert" className="text-[color:var(--red-fg)] text-[length:var(--fs-caption)] mb-2">
            ✕ {error}
          </p>
        )}
        {message && <p className="text-[length:var(--fs-caption)] text-[color:var(--accent)] mb-2">{message}</p>}

        {/* ① 산업 바인딩 */}
        <section className="market-section sizing-step">
          <h3 className="sizing-step-title">
            {t("bindingTitle")} <span className="status-chip status-amber">{t("bindingChip")}</span>
          </h3>
          {bindings.length === 0 ? (
            <p className="text-[length:var(--fs-body)] text-[color:var(--muted-fg)]">{t("noBindings")}</p>
          ) : (
            // biome-ignore lint/a11y/useSemanticElements: keyboard-scroll affordance shared by every table-scroll region
            // biome-ignore lint/a11y/noNoninteractiveTabindex: a horizontally scrollable region must be keyboard-focusable
            <div className="table-scroll" role="region" aria-label={tc("dataTableHorizontalScroll")} tabIndex={0}>
              <table className="data-table">
                <caption className="sr-only">{t("bindingTableCaption")}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t("colIndustry")}</th>
                    <th scope="col">{t("colBindRationale")}</th>
                    <th scope="col">{t("colBinder")}</th>
                    <th scope="col">{tc("status")}</th>
                    <th scope="col"></th>
                  </tr>
                </thead>
                <tbody>
                  {bindings.map((b) => (
                    <tr key={b.id}>
                      <td>
                        <b>{b.industry_name ?? b.industry_id}</b>
                      </td>
                      <td className="text-[color:var(--muted-fg)] text-[length:var(--fs-caption)]">
                        {renderTextMarkers(b.rationale, tr)}
                      </td>
                      <td className="text-[color:var(--muted-fg)] text-[length:var(--fs-caption)]">
                        {b.bound_by} · {b.bound_at.slice(0, 10)}
                      </td>
                      <td>
                        <span className="status-chip status-green">{t("liveBindingChip")}</span>
                      </td>
                      <td>
                        {canAct && (
                          <button type="button" className="btn-ghost btn-sm" onClick={() => void retire(b.industry_id)}>
                            {t("retireCta")}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {canAct && (
            <>
              <div className="mt-2">
                <span className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">{t("searchHint")}</span>
                <div className="grid gap-2 md:grid-cols-[1fr_auto] mt-1">
                  <input
                    className="sizing-new-input"
                    value={industryQuery}
                    onChange={(e) => setIndustryQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void searchIndustries();
                      }
                    }}
                    placeholder={t("searchPlaceholder")}
                    aria-label={t("searchAria")}
                  />
                  <button type="button" className="btn-ghost btn-sm" onClick={() => void searchIndustries()}>
                    {t("searchCta")}
                  </button>
                </div>
              </div>
              {industryResults !== null &&
                (industryResults.length === 0 ? (
                  <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mt-1">
                    {t("noSearchResults")}
                  </p>
                ) : (
                  <div className="border border-[color:var(--border)] rounded-lg mt-2">
                    {industryResults.map((ind) => (
                      <div
                        key={ind.id}
                        className="flex items-center gap-2 px-2 py-1.5 border-b border-[color:var(--border-subtle)] last:border-b-0 text-[length:var(--fs-caption)]"
                      >
                        <b>{ind.name_ko}</b>
                        <span className="font-mono text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                          KSIC {ind.ksic_code}
                        </span>
                        <button type="button" className="btn-ghost btn-sm ml-auto" onClick={() => void bind(ind.id)}>
                          {t("bindCta")}
                        </button>
                      </div>
                    ))}
                  </div>
                ))}
              <label className="grid gap-1 mt-2 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                {t("rationaleLabel")}
                <input
                  className="sizing-new-input"
                  value={bindRationale}
                  onChange={(e) => setBindRationale(e.target.value)}
                  placeholder={t("rationalePlaceholder")}
                />
              </label>
            </>
          )}
          <p className="mt-2 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">{t("auditNote")}</p>
        </section>

        {/* ② 가치사슬 링크 */}
        <section className="market-section sizing-step mt-3">
          <h3 className="sizing-step-title">
            {t("linksTitle")}{" "}
            <span className="text-[color:var(--muted-fg)] font-normal text-[length:var(--fs-caption)]">
              {t("linksSubtitle")}
            </span>
          </h3>
          {!view || view.links.length === 0 ? (
            <p className="text-[length:var(--fs-body)] text-[color:var(--muted-fg)]">{t("noLinks")}</p>
          ) : (
            // biome-ignore lint/a11y/noNoninteractiveTabindex: a horizontally scrollable region must be keyboard-focusable
            // biome-ignore lint/a11y/useSemanticElements: the div is the styled keyboard-scroll container every table-scroll region uses (ADR-0088)
            <div className="table-scroll" role="region" aria-label={tc("dataTableHorizontalScroll")} tabIndex={0}>
              <table className="data-table table-fixed-pct tmin-64">
                <ColGroup widths={canAct ? LINK_COL_PCT_MANAGE : LINK_COL_PCT} />
                <caption className="sr-only">{t("linksTableCaption")}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t("colDirection")}</th>
                    <th scope="col">from → to</th>
                    <th scope="col" className="col-num">
                      {t("colElasticity")}
                    </th>
                    <th scope="col" className="col-num">
                      {t("colR2")}
                    </th>
                    <th scope="col">{t("colSwitchingCost")}</th>
                    <th scope="col">{t("colSubstitution")}</th>
                    <th scope="col">{t("colEvidence")}</th>
                    {canAct && <th scope="col">{t("colManage")}</th>}
                  </tr>
                </thead>
                <tbody>
                  {view.links.map((l) => (
                    <tr
                      key={l.id}
                      id={`proxy-link-row-${l.id}`}
                      tabIndex={-1}
                      onBlur={() => setHighlightLinkId((cur) => (cur === l.id ? null : cur))}
                      className={
                        highlightLinkId === l.id
                          ? "outline outline-2 -outline-offset-2 outline-[color:var(--accent)]"
                          : undefined
                      }
                    >
                      <td>
                        {highlightLinkId === l.id && <span className="sr-only">{t("linkExistingRowSr")}: </span>}
                        <span className="status-chip status-not-started">
                          {l.direction === "downstream"
                            ? t("directionDownstream")
                            : l.direction === "upstream"
                              ? t("directionUpstream")
                              : l.direction}
                        </span>
                      </td>
                      <td>
                        {l.from_industry_ko} → {l.to_industry_ko}
                      </td>
                      <td className="col-num mono-num">{fmt(l.elasticity)}</td>
                      <td className="col-num mono-num">
                        {l.r2 != null
                          ? t("r2WithCorrelation", { r2: fmt(l.r2), correlation: fmt(l.correlation) })
                          : "—"}
                      </td>
                      <td>
                        {l.switching_cost_grade
                          ? GRADE_KEY[l.switching_cost_grade]
                            ? t(GRADE_KEY[l.switching_cost_grade])
                            : l.switching_cost_grade
                          : "—"}
                      </td>
                      <td>
                        {l.substitution_threat
                          ? GRADE_KEY[l.substitution_threat]
                            ? t(GRADE_KEY[l.substitution_threat])
                            : l.substitution_threat
                          : "—"}
                      </td>
                      <td className="font-mono text-[length:var(--fs-caption)]">{l.evidence_ref ?? "—"}</td>
                      {canAct && (
                        <td>
                          <div className="flex gap-1 flex-wrap">
                            <button
                              type="button"
                              id={`proxy-link-revise-${l.id}`}
                              className="btn-ghost btn-sm"
                              aria-label={t("reviseAria", edgeParams(l))}
                              disabled={managePending}
                              onClick={() => openManage("revise", l, `proxy-link-revise-${l.id}`)}
                            >
                              {t("reviseCta")}
                            </button>
                            <button
                              type="button"
                              id={`proxy-link-retire-${l.id}`}
                              className="btn-ghost btn-sm"
                              aria-label={t("retireLinkAria", edgeParams(l))}
                              disabled={managePending}
                              onClick={() => openManage("retire", l, `proxy-link-retire-${l.id}`)}
                            >
                              {t("retireLinkCta")}
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div role="status" aria-live="polite" aria-atomic="true">
            {actionStatus && (
              <p key={actionStatus.seq} className="mt-2 text-[color:var(--green-fg)] text-[length:var(--fs-caption)]">
                ✓ {actionStatus.text}
              </p>
            )}
          </div>
          {!manage && manageFeedback?.kind === "error" && (
            <p
              key={manageFeedback.seq}
              role="alert"
              className="mt-2 text-[color:var(--red-fg)] text-[length:var(--fs-caption)]"
            >
              ✕ {manageText}
            </p>
          )}

          {canAct && manage && (
            <section className="sizing-new-form grid gap-2 mt-2" aria-labelledby="proxy-manage-title">
              <h4 id="proxy-manage-title" tabIndex={-1} className="font-semibold text-[length:var(--fs-body)]">
                {manage.mode === "revise"
                  ? t("reviseTitle", edgeParams(manage.link))
                  : t("retireTitle", edgeParams(manage.link))}
              </h4>
              {manage.mode === "revise" ? (
                <>
                  <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                    {t("reviseEdgeReadonly", edgeParams(manage.link))}
                  </p>
                  <div>
                    <span className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                      {t("lblDirection")}
                    </span>
                    <div className="flex gap-3 text-[length:var(--fs-caption)]">
                      <label>
                        <input
                          type="radio"
                          name="manage-direction"
                          checked={manage.form.direction === "downstream"}
                          onChange={() => setManage({ ...manage, form: { ...manage.form, direction: "downstream" } })}
                        />{" "}
                        {t("directionDownstream")}
                      </label>
                      <label>
                        <input
                          type="radio"
                          name="manage-direction"
                          checked={manage.form.direction === "upstream"}
                          onChange={() => setManage({ ...manage, form: { ...manage.form, direction: "upstream" } })}
                        />{" "}
                        {t("directionUpstream")}
                      </label>
                    </div>
                  </div>
                  <div className="grid gap-2 md:grid-cols-4">
                    <label className="grid gap-1 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                      {t("colElasticity")}
                      <input
                        className="sizing-new-input"
                        value={manage.form.elasticity}
                        onChange={(e) => setManage({ ...manage, form: { ...manage.form, elasticity: e.target.value } })}
                      />
                    </label>
                    <label className="grid gap-1 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                      {t("lblLagMonths")}
                      <input
                        className="sizing-new-input"
                        value={manage.form.lag_months}
                        onChange={(e) => setManage({ ...manage, form: { ...manage.form, lag_months: e.target.value } })}
                      />
                    </label>
                    <label className="grid gap-1 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                      {t("lblSwitchingCost")}
                      <input
                        className="sizing-new-input"
                        value={manage.form.switching_cost_grade}
                        onChange={(e) =>
                          setManage({ ...manage, form: { ...manage.form, switching_cost_grade: e.target.value } })
                        }
                      />
                    </label>
                    <label className="grid gap-1 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                      {t("lblSubstitution")}
                      <input
                        className="sizing-new-input"
                        value={manage.form.substitution_threat}
                        onChange={(e) =>
                          setManage({ ...manage, form: { ...manage.form, substitution_threat: e.target.value } })
                        }
                      />
                    </label>
                  </div>
                  <label className="grid gap-1 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                    {t("lblEvidenceRef")}
                    <input
                      className="sizing-new-input"
                      value={manage.form.evidence_ref}
                      onChange={(e) => setManage({ ...manage, form: { ...manage.form, evidence_ref: e.target.value } })}
                    />
                  </label>
                </>
              ) : (
                <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                  {t("retireWarning", edgeParams(manage.link))}
                </p>
              )}
              <label className="grid gap-1 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                {manage.mode === "revise" ? t("lblReviseReason") : t("lblRetireReason")}
                <input
                  id="proxy-manage-reason"
                  className="sizing-new-input"
                  required
                  aria-required="true"
                  value={manage.reason}
                  onChange={(e) => setManage({ ...manage, reason: e.target.value })}
                  placeholder={t("phReason")}
                  aria-describedby="proxy-manage-feedback"
                />
              </label>
              <div className="flex gap-2 items-center flex-wrap">
                <Button
                  id="proxy-manage-submit"
                  type="button"
                  variant="primary"
                  disabled={managePending}
                  aria-describedby="proxy-manage-feedback"
                  onClick={() => void submitManage()}
                >
                  {managePending
                    ? tc("registering")
                    : manage.mode === "revise"
                      ? t("reviseSaveCta")
                      : t("retireConfirmCta")}
                </Button>
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  disabled={managePending}
                  onClick={() => closeManage(manage.opener)}
                >
                  {t("manageCancel")}
                </button>
              </div>
              <div id="proxy-manage-feedback">
                {manageFeedback?.kind === "error" && (
                  <p
                    key={manageFeedback.seq}
                    role="alert"
                    className="text-[color:var(--red-fg)] text-[length:var(--fs-caption)]"
                  >
                    ✕ {manageText}
                  </p>
                )}
              </div>
            </section>
          )}

          {canAct && (
            <div className="mt-2">
              <button
                type="button"
                id="proxy-link-form-toggle"
                className="btn-ghost btn-sm"
                onClick={() => {
                  setLinkFeedback(null);
                  setLinkFormOpen((v) => !v);
                }}
              >
                {linkFormOpen ? t("linkFormClose") : t("linkFormOpen")}
              </button>
              {linkFormOpen && (
                <div className="sizing-new-form grid gap-2 mt-2">
                  <div>
                    <span className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                      {t("lblDirection")}
                    </span>
                    <div className="flex gap-3 text-[length:var(--fs-caption)]">
                      <label>
                        <input
                          type="radio"
                          checked={form.direction === "downstream"}
                          onChange={() => setForm({ ...form, direction: "downstream" })}
                        />{" "}
                        {t("directionDownstream")}
                      </label>
                      <label>
                        <input
                          type="radio"
                          checked={form.direction === "upstream"}
                          onChange={() => setForm({ ...form, direction: "upstream" })}
                        />{" "}
                        {t("directionUpstream")}
                      </label>
                    </div>
                  </div>
                  <div className="grid gap-2 md:grid-cols-2">
                    <label className="grid gap-1 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                      {t("lblFromIndustry")}
                      <input
                        className="sizing-new-input"
                        value={form.from_industry_id}
                        onChange={(e) => setForm({ ...form, from_industry_id: e.target.value })}
                        placeholder={t("phIndustryId")}
                      />
                    </label>
                    <label className="grid gap-1 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                      {t("lblToIndustry")}
                      <input
                        className="sizing-new-input"
                        value={form.to_industry_id}
                        onChange={(e) => setForm({ ...form, to_industry_id: e.target.value })}
                        placeholder={t("phIndustryId")}
                      />
                    </label>
                  </div>
                  <div className="grid gap-2 md:grid-cols-4">
                    <label className="grid gap-1 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                      {t("colElasticity")}
                      <input
                        className="sizing-new-input"
                        value={form.elasticity}
                        onChange={(e) => setForm({ ...form, elasticity: e.target.value })}
                        placeholder="0.62"
                      />
                    </label>
                    <label className="grid gap-1 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                      {t("lblLagMonths")}
                      <input
                        className="sizing-new-input"
                        value={form.lag_months}
                        onChange={(e) => setForm({ ...form, lag_months: e.target.value })}
                        placeholder="3"
                      />
                    </label>
                    <label className="grid gap-1 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                      {t("lblSwitchingCost")}
                      <input
                        className="sizing-new-input"
                        value={form.switching_cost_grade}
                        onChange={(e) => setForm({ ...form, switching_cost_grade: e.target.value })}
                        placeholder="low|moderate|high"
                      />
                    </label>
                    <label className="grid gap-1 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                      {t("lblSubstitution")}
                      <input
                        className="sizing-new-input"
                        value={form.substitution_threat}
                        onChange={(e) => setForm({ ...form, substitution_threat: e.target.value })}
                        placeholder="negligible|low|moderate…"
                      />
                    </label>
                  </div>
                  <label className="grid gap-1 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                    {t("lblEvidenceRef")}
                    <input
                      className="sizing-new-input"
                      value={form.evidence_ref}
                      onChange={(e) => setForm({ ...form, evidence_ref: e.target.value })}
                      placeholder="https://…"
                    />
                  </label>
                  <div className="grid gap-1 justify-items-start">
                    <Button
                      id="proxy-link-create"
                      type="button"
                      variant="primary"
                      disabled={linkPending}
                      aria-describedby="proxy-link-create-feedback"
                      onClick={() => void createLink()}
                    >
                      {linkPending ? tc("registering") : t("createLinkCta")}
                    </Button>
                    <div id="proxy-link-create-feedback" role="status" aria-live="polite" aria-atomic="true">
                      {linkPending && <span className="sr-only">{tc("registering")}</span>}
                      {!linkPending && linkFeedback?.kind === "success" && (
                        <p
                          key={linkFeedback.seq}
                          className="text-[color:var(--green-fg)] text-[length:var(--fs-caption)]"
                        >
                          ✓ {linkFeedback.text}
                        </p>
                      )}
                      {!linkPending && linkFeedback?.kind === "info" && (
                        <div key={linkFeedback.seq} className="grid gap-1 justify-items-start">
                          <p className="text-[color:var(--fg)] text-[length:var(--fs-caption)]">ℹ {linkFailureText}</p>
                          {linkFailure?.existingLinkId && (
                            <button
                              type="button"
                              className="btn-ghost btn-sm"
                              onClick={() => showExistingLink(linkFailure.existingLinkId as string)}
                            >
                              {t("linkDuplicateShowExisting")}
                            </button>
                          )}
                          {linkFailure?.existingLinkId && (
                            <button
                              type="button"
                              className="btn-ghost btn-sm"
                              onClick={() => reviseExisting(linkFailure.existingLinkId as string)}
                            >
                              {t("linkDuplicateReviseExisting")}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                    {!linkPending && linkFeedback?.kind === "error" && (
                      <p
                        key={linkFeedback.seq}
                        role="alert"
                        className="text-[color:var(--red-fg)] text-[length:var(--fs-caption)]"
                      >
                        ✕ {linkFailureText}
                      </p>
                    )}
                  </div>
                  <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">{t("statsNote")}</p>
                </div>
              )}
            </div>
          )}

          <div className="mt-3">
            <button
              type="button"
              className="btn-ghost btn-sm"
              aria-expanded={showHistory}
              aria-controls="proxy-link-history"
              onClick={() => setShowHistory((v) => !v)}
            >
              {showHistory ? t("historyHide") : t("historyShow")}
            </button>
            <section id="proxy-link-history" aria-label={t("historyRegion")}>
              {showHistory && historyError && (
                <p role="alert" className="mt-2 text-[color:var(--red-fg)] text-[length:var(--fs-caption)]">
                  ✕ {t("historyFailed")}
                </p>
              )}
              {showHistory && !historyError && historyRows === null && (
                <p className="mt-2 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                  {t("historyLoading")}
                </p>
              )}
              {showHistory &&
                historyRows !== null &&
                (historyRows.length === 0 ? (
                  <p className="mt-2 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                    {t("historyEmpty")}
                  </p>
                ) : (
                  groupHistory(historyRows).map((edge) => {
                    const edgeNames = {
                      from: nameOfIndustry(edge.from_industry_id),
                      to: nameOfIndustry(edge.to_industry_id),
                    };
                    return (
                      <div key={edge.key} className="mt-3">
                        <h4 className="font-semibold text-[length:var(--fs-body)] break-words [overflow-wrap:anywhere]">
                          {t("historyEdgeHeading", edgeNames)}{" "}
                          <span className="text-[color:var(--muted-fg)] font-normal text-[length:var(--fs-caption)]">
                            ({edge.versions.length})
                          </span>
                        </h4>
                        {/* biome-ignore lint/a11y/useSemanticElements: keyboard-scroll affordance shared by every table-scroll region */}
                        <div
                          className="table-scroll"
                          role="region"
                          aria-label={tc("dataTableHorizontalScroll")}
                          // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable region must be keyboard-focusable
                          tabIndex={0}
                        >
                          <table className="data-table tmin-64">
                            <caption className="sr-only">{t("historyTableCaption", edgeNames)}</caption>
                            <thead>
                              <tr>
                                <th scope="col">{t("histColVersion")}</th>
                                <th scope="col">{t("histColRecorded")}</th>
                                <th scope="col">{t("histColChange")}</th>
                                <th scope="col">{t("histColReason")}</th>
                              </tr>
                            </thead>
                            <tbody>
                              {edge.versions.map(({ row, state, changes }) => (
                                <tr key={row.id}>
                                  <td>
                                    <span className={`status-chip ${STATE_CHIP[state]}`}>
                                      <span aria-hidden="true">{STATE_GLYPH[state]}</span> {t(STATE_KEY[state])}
                                    </span>
                                  </td>
                                  <td className="text-[length:var(--fs-caption)]">
                                    {t("recordedBy", { by: row.assessed_by ?? "—", at: row.assessed_at.slice(0, 10) })}
                                  </td>
                                  <td className="text-[length:var(--fs-caption)]">
                                    {changes.length === 0 ? (
                                      <>
                                        {t("historyInitial")}: {t("fieldElasticity")} {row.elasticity ?? "—"} ·{" "}
                                        {t("fieldLagMonths")} {row.lag_months ?? "—"} · {t("fieldSwitchingCost")}{" "}
                                        {gradeText(row.switching_cost_grade)} · {t("fieldSubstitution")}{" "}
                                        {gradeText(row.substitution_threat)}
                                      </>
                                    ) : (
                                      <ul className="sizing-note-list">
                                        {changes.map((c) => (
                                          <li key={c.field}>
                                            {t("historyChanged")}: {t(FIELD_KEY[c.field])} {c.before} → {c.after}
                                          </li>
                                        ))}
                                      </ul>
                                    )}
                                  </td>
                                  <td className="text-[length:var(--fs-caption)]">
                                    {state === "live" ? (
                                      "—"
                                    ) : (
                                      <>
                                        {t("supersededBy", {
                                          by: row.superseded_actor ?? "—",
                                          at: (row.superseded_at ?? "").slice(0, 10),
                                        })}
                                        {row.supersede_reason ? `: ${row.supersede_reason}` : ""}
                                      </>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    );
                  })
                ))}
            </section>
          </div>
        </section>

        {/* ③ 보정된 proxy link */}
        <section className="market-section sizing-step mt-3">
          <h3 className="sizing-step-title">
            {t("calibratedTitle")} <span className="status-chip status-amber">{t("calibratedChip")}</span>
          </h3>
          {!view || view.proxyLinks.length === 0 ? (
            <div>
              <p className="text-[length:var(--fs-body)] text-[color:var(--muted-fg)]">
                {t("noCalibratedPre")}
                <b>{t("calibrateRunName")}</b>
                {t("noCalibratedPost")}
              </p>
              <div className="mt-2 p-2 rounded-[var(--radius-sm)] text-[length:var(--fs-caption)] bg-[color:var(--amber-bg)] text-[color:var(--amber-fg)] border border-[color:var(--amber-border)]">
                <b>{t("dataDependencyTitle")}</b>
                {t("dataDependencyPre")}
                <b>{t("observedSeries")}</b>
                {t("dataDependencyPost")}
              </div>
            </div>
          ) : (
            // biome-ignore lint/a11y/noNoninteractiveTabindex: a horizontally scrollable region must be keyboard-focusable
            // biome-ignore lint/a11y/useSemanticElements: the div is the styled keyboard-scroll container every table-scroll region uses (ADR-0088)
            <div className="table-scroll" role="region" aria-label={tc("dataTableHorizontalScroll")} tabIndex={0}>
              <table className="data-table table-fixed-pct tmin-56">
                <ColGroup widths={PROXY_LINK_COL_PCT} />
                <caption className="sr-only">{t("hopTableCaption")}</caption>
                <thead>
                  <tr>
                    <th scope="col">Hop</th>
                    <th scope="col">{t("colType")}</th>
                    <th scope="col" className="col-num">
                      {t("colBeta")}
                    </th>
                    <th scope="col" className="col-num">
                      R²
                    </th>
                    <th scope="col" className="col-num">
                      95% CI
                    </th>
                    <th scope="col">{t("colEvidence")}</th>
                  </tr>
                </thead>
                <tbody>
                  {view.proxyLinks.map((p) => (
                    <tr key={p.id}>
                      <td>
                        {p.from_industry_ko} → {p.to_industry_ko}
                      </td>
                      <td>
                        <span className="status-chip status-info">{p.hop_type}</span>
                      </td>
                      <td className="col-num mono-num">{fmt(p.hop_type === "statistical" ? p.beta : p.coefficient)}</td>
                      <td className="col-num mono-num">{fmt(p.r2)}</td>
                      <td className="col-num mono-num">
                        {p.ci_low != null && p.ci_high != null ? `${fmt(p.ci_low)} – ${fmt(p.ci_high)}` : "—"}
                      </td>
                      <td className="font-mono text-[length:var(--fs-caption)]">{p.evidence_ref}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {canAct && (
            <div className="flex gap-2 items-center flex-wrap mt-2">
              <Button type="button" variant="primary" disabled={calibrating} onClick={() => void runCalibrate()}>
                {calibrating ? t("calibrating") : t("calibrateCta")}
              </Button>
              <span className="text-[color:var(--muted-fg)] text-[length:var(--fs-caption)]">{t("calibrateHint")}</span>
            </div>
          )}
        </section>

        {/* ④ 체인 등급 */}
        <section className="market-section sizing-step mt-3">
          <h3 className="sizing-step-title">
            Proxy chain grade{" "}
            <span className="text-[color:var(--muted-fg)] font-normal text-[length:var(--fs-caption)]">
              {t("gradeSubtitle")}
            </span>
          </h3>
          {!view || view.chains.length === 0 ? (
            <p className="text-[length:var(--fs-body)] text-[color:var(--muted-fg)]">{t("noGrade")}</p>
          ) : (
            <ul className="sizing-note-list">
              {view.chains.map((c) => (
                <li key={c.id}>
                  <span className={`status-chip ${GRADE_CHIP[c.reliability_grade] ?? "status-not-started"}`}>
                    Grade {c.reliability_grade}
                  </span>{" "}
                  {c.grade_rationale}{" "}
                  <span className="text-[color:var(--muted-fg)]">({c.calibrated_at.slice(0, 10)})</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </StageFrame>
    </main>
  );
}
