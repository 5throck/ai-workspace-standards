"use client";

// /opportunities/[id] — S2 기회 상세 (ADR-0127). 목록 행 펼침 패널을 화면으로
// 승격시킨 것: 기회/위험 요인, 매력도 평가, 비즈니스 모델 검토(버전 이력 포함),
// 승격 패널. S3 시너지·전략적 적합성은 인라인 실행 대신 S3 화면(/synergy)으로
// 이동하는 링크를 제공한다 — 시너지 분석의 원래 장소는 S3 담당 화면이므로.
import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { renderMarkers } from "../../../lib/markers.ts";
import { api } from "../../../lib/api.ts";
import { useAuth } from "../../../lib/auth-client.tsx";
import { canWriteBusiness } from "../../../lib/project-write-access.ts";
import { useConfirm } from "../../../components/crud.tsx";
import { PageHeader, SectionToolbar } from "../../../components/layout.tsx";
import { DealBreadcrumb } from "../../../components/DealBreadcrumb.tsx";
import { StageHandoff, StageRail } from "../../../components/StageFrame.tsx";
import { ScenarioPremises, SketchCanvas } from "../../../components/SketchCanvas.tsx";
import { LocalizedContentStatus } from "../../../components/LocalizedContentStatus.tsx";
import { ClosureModal } from "../../../components/ClosureModal.tsx";
import { PromotionPanel } from "../../../components/PromotionPanel.tsx";
import { KnownTargetGuide } from "../../../components/KnownTargetGuide.tsx";
import { EntryMarketFlow } from "../../../components/EntryMarketFlow.tsx";
import { AttractivenessReEvaluate } from "../../../components/AttractivenessReEvaluate.tsx";
import { DriverLinksPanel, type AcceptedDriverOption } from "../../../components/DriverLinksPanel.tsx";
import type { DriverLinkRecord } from "../../../lib/opportunity-driver-links.ts";

interface OpportunityRow {
  id: string;
  project_id: string | null;
  name: string;
  market_scope: string | null;
  /** S1 산업 연결 (migration 0126) — 드라이버 연결의 범위 판정에 쓴다. */
  industry_id: string | null;
  value_chain_node: string | null;
  market_size_krw_m: number | null;
  growth_rate: number | null;
  attractiveness_score: number | null;
  synergy_score: number | null;
  synergy_rationale: string | null;
  synergy_score_confirmed_at: string | null;
  /** S4 진출방식 결정 확정(현재 final 결정, API route_confirmed). */
  route_confirmed?: number | boolean | null;
  status: "identified" | "assessed" | "selected" | "dropped";
  rationale: string | null;
  _localization?: {
    requested?: string | null;
    served?: Record<string, string>;
    fallbacks?: string[];
    stale?: string[];
    provenance?: Record<string, string>;
  } | null;
  created_by: string;
  created_at: string;
  /** ADR-0197 — the client-request intake linked at the creation seam (null when none). */
  intake?: {
    id: string;
    source: string;
    requested_by: string | null;
    note: string | null;
    created_by: string;
    created_at: string;
  } | null;
}
interface OppFactors {
  opportunity: string[];
  risk: string[];
}
interface Sketch {
  customer?: string;
  valueProposition?: string;
  revenueModel?: string;
  requiredCapabilities?: string[];
  keyRisks?: string[];
  scenarios?: Array<{ name?: string; assumption?: string }>;
  _localization?: {
    requested?: string | null;
    served?: Record<string, string>;
    fallbacks?: string[];
    stale?: string[];
    provenance?: Record<string, string>;
  } | null;
}
interface SketchVersion {
  version_no: number;
  source: string | null;
  created_at: string;
}
interface SketchView {
  sketch: Sketch | null;
  source: string | null;
  created_at: string | null;
  versions: SketchVersion[];
  legacyProse?: { legacy?: boolean; fields?: string[]; language?: string | null } | null;
}

// 퍼널 상태 라벨 — 카탈로그 키로 해석 (ko 마스터: 발굴/평가/선별/제외)
const STATUS_KEY: Record<OpportunityRow["status"], string> = {
  identified: "statusIdentified",
  assessed: "statusAssessed",
  selected: "statusSelected",
  dropped: "statusDropped",
};

// ADR-0197 origin line — intake source labels resolve through the catalog
// (pages.opportunityDetail.intakeOrigin.*; no raw literals, i18n sweep rule).
const INTAKE_SOURCE_KEY: Record<string, string> = {
  board_new_deal: "intakeOrigin.sourceBoardNewDeal",
  board_known_target: "intakeOrigin.sourceBoardKnownTarget",
};

export function OpportunityDetail() {
  const t = useTranslations("pages.opportunityDetail");
  const tt = useTranslations("pages.titles");
  const tc = useTranslations("common");
  const trRoot = useTranslations();
  const { id } = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const { me } = useAuth();
  const canAct = canWriteBusiness(me?.role);
  const [closing, setClosing] = useState(false);
  const [opp, setOpp] = useState<OpportunityRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [factors, setFactors] = useState<OppFactors | null>(null);
  const [factorBusy, setFactorBusy] = useState(false);
  const [factorDraft, setFactorDraft] = useState<{ type: "opportunity" | "risk"; text: string }>({
    type: "opportunity",
    text: "",
  });
  const [sketchView, setSketchView] = useState<SketchView | null>(null);
  // S1 검증 성장 드라이버 (spec 2026-11-13-s2-driver-linkage) — 연결 기록은
  // driver-links GET, 연결 후보는 insights의 calibration.accepted_drivers.
  // row_status(수용/변경/소실)는 GET이 노출하지만 v1에서 배너 UI는 보류
  // (design: deferred) — 화면에는 연결 기록만 렌더한다.
  const [driverLinks, setDriverLinks] = useState<DriverLinkRecord[]>([]);
  const [driverBusy, setDriverBusy] = useState(false);
  const [insightsDrivers, setInsightsDrivers] = useState<
    Array<{ industry_id: string; accepted_drivers: AcceptedDriverOption[] }>
  >([]);
  const sketchVersions = sketchView?.versions ?? [];
  const [sketchBusy, setSketchBusy] = useState(false);
  const [viewingVersion, setViewingVersion] = useState<number | null>(null);
  const [versionSketch, setVersionSketch] = useState<Sketch | null>(null);
  const { confirm, confirmDialog } = useConfirm();
  const initialTab = searchParams.get("tab");
  const [tab, setTab] = useState<"factors" | "sketch" | "entry">(
    initialTab === "sketch" || initialTab === "entry" ? initialTab : "factors",
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: tc is read only in the error fallback; listing it would recreate load (and refetch) on translator identity churn
  const load = useCallback(() => {
    api
      .get<OpportunityRow>(`/api/opportunities/${encodeURIComponent(id)}`)
      .then((r) => setOpp(r.data))
      .catch((e) => setError(e instanceof Error ? e.message : tc("errors.loadFailed")));
  }, [id]);
  useEffect(() => {
    load();
  }, [load]);
  // R2-A item 7: the S2 row action "매력도 평가" lands with the score field focused.
  const wantsScoreFocus = searchParams.get("focus") === "score";
  const scoreReady = !!opp && opp.status === "identified" && canAct;
  useEffect(() => {
    if (!wantsScoreFocus || !scoreReady) return;
    const el = document.getElementById("opp-score-input");
    el?.scrollIntoView({ block: "center" });
    el?.focus();
  }, [wantsScoreFocus, scoreReady]);
  useEffect(() => {
    api
      .get<{ factors: OppFactors }>(`/api/opportunities/${encodeURIComponent(id)}/factors`)
      .then((r) => setFactors(r.data.factors))
      .catch(() => setFactors({ opportunity: [], risk: [] }));
    api
      .get<SketchView>(`/api/opportunities/${encodeURIComponent(id)}/sketch`)
      .then((r) => setSketchView(r.data))
      .catch(() => setSketchView(null));
    api
      .get<{ links: DriverLinkRecord[]; row_status: Record<string, string> }>(
        `/api/opportunities/${encodeURIComponent(id)}/driver-links`,
      )
      .then((r) => setDriverLinks(r.data.links))
      .catch(() => setDriverLinks([]));
    api
      .get<{
        insights: Array<{ industry_id: string; calibration: { accepted_drivers?: AcceptedDriverOption[] } | null }>;
      }>("/api/market-overview/insights")
      .then((r) =>
        setInsightsDrivers(
          r.data.insights.map((s) => ({
            industry_id: s.industry_id,
            accepted_drivers: s.calibration?.accepted_drivers ?? [],
          })),
        ),
      )
      .catch(() => setInsightsDrivers([]));
  }, [id]);

  async function autoDeriveFactors() {
    setFactorBusy(true);
    setError(null);
    try {
      const res = await api.post<{ factors: OppFactors; failed?: boolean; error?: string }>(
        `/api/opportunities/${encodeURIComponent(id)}/factors`,
        {},
      );
      setFactors(res.data.factors);
      if (res.data.failed) setError(res.data.error ?? t("aiFailKeepFactors"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("factorsDeriveFailed"));
    } finally {
      setFactorBusy(false);
    }
  }
  async function addFactor(type: "opportunity" | "risk") {
    const text = factorDraft.text.trim();
    if (!text || factorDraft.type !== type) {
      setError(t("errFactorTextRequired"));
      return;
    }
    setError(null);
    try {
      const res = await api.put<{ factors: OppFactors }>(`/api/opportunities/${encodeURIComponent(id)}/factors`, {
        type,
        text,
      });
      setFactors(res.data.factors);
      setFactorDraft({ type, text: "" });
    } catch (err) {
      setError(err instanceof Error ? err.message : t("factorAddFailed"));
    }
  }
  function removeFactor(type: "opportunity" | "risk", index: number, text: string) {
    confirm(
      t("factorDeleteConfirmTitle"),
      async () => {
        setError(null);
        try {
          const res = await api.delete<{ factors: OppFactors }>(
            `/api/opportunities/${encodeURIComponent(id)}/factors`,
            { type, index },
          );
          setFactors(res.data.factors);
        } catch (err) {
          setError(err instanceof Error ? err.message : t("factorDeleteFailed"));
        }
      },
      { body: text.length > 60 ? `${text.slice(0, 60)}…` : text },
    );
  }

  // S1 검증 성장 드라이버 연결/해제 (spec 2026-11-13-s2-driver-linkage) —
  // 사람의 승격 행위일 뿐이고 점수·상태·요인을 바꾸지 않는다(경계 D-E).
  async function attachDriver(driverRowId: string) {
    setDriverBusy(true);
    setError(null);
    try {
      const res = await api.put<{ links: DriverLinkRecord[]; row_status: Record<string, string> }>(
        `/api/opportunities/${encodeURIComponent(id)}/driver-links`,
        { driver_row_id: driverRowId },
      );
      setDriverLinks(res.data.links);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("driverAttachFailed"));
    } finally {
      setDriverBusy(false);
    }
  }
  function removeDriverLink(driverRowId: string, driverText: string) {
    confirm(
      t("driverRemoveConfirmTitle"),
      async () => {
        setDriverBusy(true);
        setError(null);
        try {
          const res = await api.delete<{ links: DriverLinkRecord[]; row_status: Record<string, string> }>(
            `/api/opportunities/${encodeURIComponent(id)}/driver-links`,
            { driver_row_id: driverRowId },
          );
          setDriverLinks(res.data.links);
        } catch (err) {
          setError(err instanceof Error ? err.message : t("driverRemoveFailed"));
        } finally {
          setDriverBusy(false);
        }
      },
      { body: driverText.length > 60 ? `${driverText.slice(0, 60)}…` : driverText },
    );
  }

  async function createSketch(force: boolean) {
    setSketchBusy(true);
    setError(null);
    try {
      const res = await api.post<SketchView & { version_no?: number; failed?: boolean; error?: string }>(
        `/api/opportunities/${encodeURIComponent(id)}/sketch`,
        force ? { force: true } : {},
      );
      setSketchView({
        sketch: res.data.sketch,
        source: res.data.source,
        created_at: res.data.created_at,
        versions: [],
        legacyProse: res.data.legacyProse ?? null,
      });
      if (res.data.failed) setError(res.data.error ?? t("aiFailKeepSketch"));
      // 버전 목록 재조회 — 새 버전이 이력에 반영되도록
      const r = await api.get<SketchView>(`/api/opportunities/${encodeURIComponent(id)}/sketch`);
      setSketchView(r.data);
      setViewingVersion(null);
      setVersionSketch(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("sketchCreateFailed"));
    } finally {
      setSketchBusy(false);
    }
  }

  // 시나리오 전제만 재생성 — 캔버스/시장진입/핵심리스크는 건드리지 않는다
  // (사용자 결정: 재생성 행위를 서로 분리해 조용한 덮어쓰기를 막는다).
  const [scenarioBusy, setScenarioBusy] = useState(false);
  const [scenarioNotice, setScenarioNotice] = useState<string | null>(null);
  async function regenerateScenarios() {
    setScenarioBusy(true);
    setError(null);
    setScenarioNotice(null);
    try {
      await api.post(`/api/opportunities/${encodeURIComponent(id)}/sketch`, { force: true, regenerateScenarios: true });
      const r = await api.get<SketchView>(`/api/opportunities/${encodeURIComponent(id)}/sketch`);
      setSketchView(r.data);
      setScenarioNotice(t("scenarioRegeneratedNotice"));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("scenarioRegenFailed"));
    } finally {
      setScenarioBusy(false);
    }
  }
  async function openVersion(n: number) {
    setError(null);
    try {
      const r = await api.get<{ sketch: Sketch }>(`/api/opportunities/${encodeURIComponent(id)}/sketch?version=${n}`);
      setViewingVersion(n);
      setVersionSketch(r.data.sketch);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("versionOpenFailed"));
    }
  }

  if (error && !opp)
    return (
      <main>
        <p role="alert" className="text-[color:var(--red-fg)]">
          {error}
        </p>
      </main>
    );
  if (!opp)
    return (
      <main>
        <p>{tc("loading")}</p>
      </main>
    );

  const s3Ready = opp.synergy_score !== null && opp.attractiveness_score !== null;

  return (
    <main>
      {confirmDialog}
      <DealBreadcrumb dealId={id} stageId="S2" tail={[{ label: tt("opportunityDetail") }]} />
      <PageHeader title={opp.name} />
      <StageHandoff stageId="S2" />
      <StageRail current={["S2"]} />
      <SectionToolbar
        title={tt("opportunityDetail")}
        summary={
          <span className="flex items-center gap-1 flex-wrap">
            <span className="section-meta">
              {tt("opportunities")} · {t(STATUS_KEY[opp.status])}
            </span>
            {opp.market_scope && <span className="status-chip status-amber">{opp.market_scope}</span>}
            {opp.value_chain_node && <span className="status-chip status-not-started">{opp.value_chain_node}</span>}
          </span>
        }
        actions={
          <span className="flex items-center gap-1 flex-wrap">
            {canAct && opp.status !== "dropped" && !opp.project_id && (
              <button type="button" className="btn-ghost btn-sm" onClick={() => setClosing(true)}>
                {t("closeAction")}
              </button>
            )}
            <Link href={`/deals/${encodeURIComponent(id)}/s2`} className="btn-ghost btn-sm">
              {t("backToS2")}
            </Link>
          </span>
        }
      />
      {closing && (
        <ClosureModal
          entity="opportunity"
          entityId={id}
          entityName={opp.name}
          onClose={() => setClosing(false)}
          onDone={() => {
            setClosing(false);
            window.location.reload();
          }}
        />
      )}
      {error && (
        <p role="alert" className="text-[color:var(--red-fg)]">
          {error}
        </p>
      )}
      {/* ADR-0197 — 검토 기원(origin) 표시: 링크된 딜 인테이크가 있을 때만 렌더링한다.
          히스토리 검토는 아무것도 만들어내지 않는다(없는 사실을 표시하지 않는다). */}
      {opp.intake && (
        <p
          className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-2"
          data-testid="deal-intake-origin"
        >
          {t("intakeOrigin.caption", {
            source: INTAKE_SOURCE_KEY[opp.intake.source] ? t(INTAKE_SOURCE_KEY[opp.intake.source]) : opp.intake.source,
            requester: opp.intake.requested_by || "—",
            date: opp.intake.created_at.slice(0, 10),
            by: opp.intake.created_by,
          })}
        </p>
      )}
      <KnownTargetGuide opportunityId={id} />

      {/* 기회 개요 + 매력도 평가 */}
      <section aria-label={t("overviewSectionAria")} className="market-section">
        <div className="flex flex-wrap items-center gap-2 mb-2">
          <span className="text-[length:var(--fs-body)]">
            {t("attractiveness")} <strong className="mono-num">{opp.attractiveness_score ?? "—"}</strong> / 100
          </span>
          {opp.synergy_score !== null && (
            <span
              className="text-[length:var(--fs-body)]"
              title={opp.synergy_score_confirmed_at ? t("synergyConfirmedTitle") : t("synergyRecommendedTitle")}
            >
              {t("synergy")} <strong className="mono-num">{opp.synergy_score}</strong>
              <span className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] ml-1">
                {opp.synergy_score_confirmed_at ? t("confirmedLabel") : t("recommendedLabel")}
              </span>
            </span>
          )}
        </div>
        {opp.rationale && (
          <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-2">
            {renderMarkers(opp.rationale, trRoot)}
          </p>
        )}
        <LocalizedContentStatus localization={opp._localization ?? null} />
        {/* 매력도 평가·재평가 컨트롤 — S2 퍼널 행과 공용 (AttractivenessReEvaluate) */}
        <AttractivenessReEvaluate
          opportunityId={id}
          status={opp.status}
          canAct={canAct}
          s4Confirmed={!!opp.route_confirmed}
          hasProject={!!opp.project_id}
          onSaved={load}
        />
        {/* S3 — 판정 결과와 S3 화면 이동 링크 (인라인 실행 없음, ADR-0127) */}
        {opp.status !== "identified" && (
          <div className="mt-2 p-2 border border-[color:var(--border)] rounded text-[length:var(--fs-caption)]">
            <span className="font-semibold">{t("s3Heading")}</span>{" "}
            {s3Ready ? (
              (() => {
                const attractiveness = opp.attractiveness_score ?? 0;
                const synergy = opp.synergy_score ?? 0;
                const rec =
                  synergy >= 60 && attractiveness >= 60 ? "Go" : synergy < 40 || attractiveness < 60 ? "Kill" : "Hold";
                return (
                  <span
                    className={`status-chip ${rec === "Go" ? "status-green" : rec === "Kill" ? "status-red" : "status-amber"}`}
                  >
                    {t("screeningRecommendation", { recommendation: rec })}
                  </span>
                );
              })()
            ) : (
              <span className="status-chip status-not-started">{t("notRun")}</span>
            )}
            {opp.synergy_score !== null && (
              <span className="block mt-1 text-[length:var(--fs-caption)]">
                <strong>{t("synergyScorePoint", { score: opp.synergy_score })}</strong>
                <span className={opp.synergy_score_confirmed_at ? "" : "text-[color:var(--muted-fg)]"}>
                  {" "}
                  {opp.synergy_score_confirmed_at ? t("confirmedSuffix") : t("recommendedSuffix")}
                </span>
                {" — "}
                {opp.synergy_rationale ? renderMarkers(opp.synergy_rationale, trRoot) : t("rationaleMissing")}
              </span>
            )}
            <div className="mt-2">
              <Link
                href={`/deals/${encodeURIComponent(id)}/s3`}
                className="btn-ghost btn-sm"
                title={t("goToS3TabTitle")}
              >
                {t("goToS3Tab")}
              </Link>
              <span className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] ml-2">
                {t("s3CapabilityNote")}
              </span>
            </div>
          </div>
        )}
      </section>

      {/* 기회·위험 요인 / 비즈니스 모델 검토 / 진입시장 산정 — 탭으로 분리 (한 화면에
          모든 섹션이 펼쳐져 있으면 스크롤이 길어져 각 섹션을 찾기 어렵다는 피드백).
          진입시장 산정은 ADR-0180에서 기회·위험 요인·비즈니스 모델 검토와 동일한
          수준의 S2 정규 산출물로 승격되어 세 번째 탭이 되었다 (카드 내부의
          스택형 3단계 표시는 2026-10-17 결정대로 유지). */}
      <div className="library-tabs" role="tablist" aria-label={t("tabsAria")}>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "factors"}
          className={`library-tab ${tab === "factors" ? "library-tab-active" : ""}`}
          onClick={() => setTab("factors")}
        >
          {t("tabFactors")}
          <span className="library-tab-count">{(factors?.opportunity.length ?? 0) + (factors?.risk.length ?? 0)}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "sketch"}
          className={`library-tab ${tab === "sketch" ? "library-tab-active" : ""}`}
          onClick={() => setTab("sketch")}
        >
          {t("tabSketch")}
          {sketchVersions.length > 0 && <span className="library-tab-count">{sketchVersions.length}</span>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "entry"}
          className={`library-tab ${tab === "entry" ? "library-tab-active" : ""}`}
          onClick={() => setTab("entry")}
        >
          {t("tabEntry")}
        </button>
      </div>

      {tab === "factors" && (
        <section aria-label={t("tabFactors")} className="market-section">
          {/* icon-vocabulary.yaml glyph-edit — 등록된 section-toolbar 글리프만 쓴다 (빈 문자열 금지). */}
          <SectionToolbar
            title={t("tabFactors")}
            icon="✍️"
            count={(factors?.opportunity.length ?? 0) + (factors?.risk.length ?? 0)}
          />
          <div className="chart-pair">
            <div className="chart-half sizing-grade-card">
              <h4 className="text-[length:var(--fs-body)] mb-1">{t("opportunityFactorHeading")}</h4>
              <ul className="sizing-note-list">
                {(factors?.opportunity ?? []).map((f, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: factors are free-text strings that may repeat; removal is index-addressed (removeFactor) and the list is never reordered
                  <li key={i}>
                    {renderMarkers(f, trRoot)}
                    {canAct && (
                      <button
                        type="button"
                        className="btn-danger btn-sm ml-1"
                        onClick={() => removeFactor("opportunity", i, f)}
                      >
                        {tc("delete")}
                      </button>
                    )}
                  </li>
                ))}
                {(factors?.opportunity.length ?? 0) === 0 && (
                  <li className="text-[color:var(--muted-fg)]">
                    {canAct ? t("factorsEmptyWritable") : t("factorsEmpty")}
                  </li>
                )}
              </ul>
            </div>
            <div className="chart-half sizing-grade-card">
              <h4 className="text-[length:var(--fs-body)] mb-1">{t("riskFactorHeading")}</h4>
              <ul className="sizing-note-list">
                {(factors?.risk ?? []).map((f, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: factors are free-text strings that may repeat; removal is index-addressed (removeFactor) and the list is never reordered
                  <li key={i}>
                    {renderMarkers(f, trRoot)}
                    {canAct && (
                      <button
                        type="button"
                        className="btn-danger btn-sm ml-1"
                        onClick={() => removeFactor("risk", i, f)}
                      >
                        {tc("delete")}
                      </button>
                    )}
                  </li>
                ))}
                {(factors?.risk.length ?? 0) === 0 && (
                  <li className="text-[color:var(--muted-fg)]">
                    {canAct ? t("factorsEmptyWritable") : t("factorsEmpty")}
                  </li>
                )}
              </ul>
            </div>
          </div>
          {canAct && (
            <div className="flex flex-wrap items-center gap-1 mt-2">
              <button
                type="button"
                className="btn-ghost btn-sm"
                disabled={factorBusy}
                onClick={() => void autoDeriveFactors()}
              >
                {factorBusy ? t("deriving") : t("deriveButton")}
              </button>
              <select
                aria-label={t("factorTypeAria")}
                value={factorDraft.type}
                onChange={(e) => setFactorDraft({ ...factorDraft, type: e.target.value as "opportunity" | "risk" })}
                className="sizing-new-input sizing-new-input-sm"
              >
                <option value="opportunity">{t("factorTypeOpportunity")}</option>
                <option value="risk">{t("factorTypeRisk")}</option>
              </select>
              <input
                aria-label={t("factorTextAria")}
                placeholder={t("factorTextPlaceholder")}
                value={factorDraft.text}
                onChange={(e) => setFactorDraft({ ...factorDraft, text: e.target.value })}
                className="sizing-new-input sizing-new-input-sm"
                style={{ flex: "1 1 12rem" }}
              />
              <button type="button" className="btn-ghost btn-sm" onClick={() => void addFactor(factorDraft.type)}>
                {tc("add")}
              </button>
            </div>
          )}
          {/* S1 검증 성장 드라이버 — 연결 기록(증거) 블록. 연결 후보는 이 기회에
            연결된 S1 산업의 수용 드라이버만(산업 경계, 400으로 서버도 강제). */}
          <DriverLinksPanel
            opportunityName={opp?.name ?? ""}
            industryId={opp?.industry_id ?? null}
            acceptedDrivers={
              opp?.industry_id
                ? (insightsDrivers.find((s) => s.industry_id === opp.industry_id)?.accepted_drivers ?? [])
                : []
            }
            links={driverLinks}
            canAct={canAct}
            busy={driverBusy}
            onAttach={(driverRowId) => void attachDriver(driverRowId)}
            onRemove={(driverRowId) => {
              const link = driverLinks.find((l) => l.driver_row_id === driverRowId);
              removeDriverLink(driverRowId, link?.driver ?? "");
            }}
          />
          {/* 시나리오 전제(낙관/기본/비관) — 비즈니스 모델 검토(sketch)에서 산출되는
            데이터지만, 요인과 함께 보는 편이 자연스러워 이 탭에 배치한다.
            위 요인 등록 폼과 바로 붙어 보여 여백을 둔다. 재생성은 비즈니스 모델
            캔버스 재생성과 분리된 별도 버튼이다(서로 조용히 덮어쓰지 않음). */}
          {(sketchView?.sketch as { scenarios?: unknown[] } | null)?.scenarios != null && (
            <div className="mt-4">
              {scenarioNotice && (
                <p role="status" className="text-[length:var(--fs-caption)] text-[color:var(--green-fg)] mb-1">
                  {scenarioNotice}
                </p>
              )}
              <ScenarioPremises
                sketch={sketchView?.sketch as unknown as Record<string, unknown> | null}
                actions={
                  canAct ? (
                    <button
                      type="button"
                      className="btn-ghost btn-sm"
                      disabled={scenarioBusy}
                      onClick={() => void regenerateScenarios()}
                    >
                      {scenarioBusy ? t("regenerating") : t("regenerateScenariosButton")}
                    </button>
                  ) : undefined
                }
              />
            </div>
          )}
        </section>
      )}

      {/* 비즈니스 모델 검토 (구: 비즈니스 모델 스케치) + 버전 이력 */}
      {tab === "sketch" && (
        <section aria-label={t("tabSketch")} className="market-section">
          <SectionToolbar
            title={t("tabSketch")}
            icon=""
            actions={
              canAct ? (
                <button
                  type="button"
                  className="btn-ghost btn-sm"
                  disabled={sketchBusy}
                  onClick={() => void createSketch(sketchView?.sketch != null)}
                >
                  {sketchBusy ? t("creating") : sketchView?.sketch ? t("regenerateNewVersion") : t("createReview")}
                </button>
              ) : undefined
            }
          />
          {sketchView === null ? (
            <p className="text-[color:var(--muted-fg)] italic text-[length:var(--fs-body)]">{t("sketchEmpty")}</p>
          ) : sketchView.sketch ? (
            <>
              {viewingVersion !== null && (
                <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-1">
                  {t("viewingPastVersion", { version: viewingVersion })}{" "}
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    onClick={() => {
                      setViewingVersion(null);
                      setVersionSketch(null);
                    }}
                  >
                    {t("backToCurrentVersion")}
                  </button>
                </p>
              )}
              <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-1">
                {viewingVersion === null &&
                  t("currentVersionMeta", {
                    source: sketchView.source === "llm" ? t("sourceAi") : t("sourceSynthesis"),
                    date: sketchView.created_at?.slice(0, 10) ?? "",
                  })}
              </p>
              {viewingVersion === null && (
                <LocalizedContentStatus
                  localization={sketchView.sketch._localization ?? null}
                  legacyProse={sketchView.legacyProse ?? null}
                  onRerun={canAct ? () => void createSketch(true) : undefined}
                />
              )}
              <SketchCanvas
                sketch={
                  (viewingVersion !== null ? versionSketch : sketchView.sketch) as unknown as Record<string, unknown>
                }
              />
            </>
          ) : (
            <p className="text-[color:var(--muted-fg)] italic text-[length:var(--fs-body)]">{t("sketchEmpty")}</p>
          )}
          {sketchVersions.length > 0 && (
            <details className="mt-2">
              <summary className="cursor-pointer text-[length:var(--fs-caption)] text-[color:var(--accent)]">
                {t("historySummary", { count: sketchVersions.length })}
              </summary>
              {/* biome-ignore lint/a11y/useSemanticElements: keyboard-scroll affordance shared by every table-scroll region */}
              {/* biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable region must be keyboard-focusable */}
              <div className="table-scroll" role="region" aria-label={tc("dataTableHorizontalScroll")} tabIndex={0}>
                <table className="data-table mt-2" aria-label={t("historyTableAria")}>
                  <caption className="sr-only">{t("historyTableCaption")}</caption>
                  <thead>
                    <tr>
                      <th scope="col">{t("colVersion")}</th>
                      <th scope="col">{t("colSource")}</th>
                      <th scope="col">{t("colDate")}</th>
                      <th scope="col"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {sketchVersions.map((v) => (
                      <tr key={v.version_no}>
                        <td className="tabular-nums">v{v.version_no}</td>
                        <td>{v.source === "llm" ? t("sourceAi") : t("sourceSynthesis")}</td>
                        <td className="tabular-nums">{v.created_at.slice(0, 10)}</td>
                        <td>
                          <button
                            type="button"
                            className="btn-ghost btn-sm"
                            onClick={() => void openVersion(v.version_no)}
                          >
                            {t("openButton")}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}
        </section>
      )}

      {/* ADR-0179 consolidation / ADR-0180 promotion — the 진입시장 산정
          3-step flow is the THIRD TAB, a peer of the other two reviews. The
          card's internal stacked steps are unchanged (2026-10-17 decision). */}
      {tab === "entry" && <EntryMarketFlow opportunityId={id} canAct={canAct} />}

      {/* 승격 — 선별 상태이며 미승격일 때 (ADR-0095). 헤딩의 핸드오프 단계는
          패널이 트랙(S4 route 결정)에서 파생한다 — greenfield S5→S8,
          brownfield S7→S8. */}
      {opp.status === "selected" && !opp.project_id && <PromotionPanel opportunityId={opp.id} headingName={opp.name} />}
    </main>
  );
}

export default function OpportunityDetailPage() {
  return (
    <Suspense fallback={null}>
      <OpportunityDetail />
    </Suspense>
  );
}
