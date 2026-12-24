"use client";

// EntryMarketFlow - the consolidated 진입시장 산정 card (ADR-0179), now the
// 2026-10-17 decider-feedback revision of the entry-market flow redesign:
// the PR 615 3-tab structure is REVERTED. The three steps render STACKED
// and always visible in one flow (section headers `1. S1 링크` /
// `2. 대상 범위` / `3. 진입시장 유도`, each carrying its status chip; step 1
// also the newer-version hint). Gating is unchanged: steps 2-3 editors
// disabled with a reason when unlinked; step 3 keeps the 범위 미설정
// warning when linked-but-scope-unset. This component owns ALL loading
// (target-scope GET, entry-market derivation GET, sizing-link versions GET
// - one fetch each). A single FlowState (pure derivation in
// lib/entry-market-flow-state.ts) drives the step headers, the persistent
// card-header status strip and the gating/warnings. Link-change
// reactions (design §5.3/OD-6): changing the linked S1 version with a
// derivation chain present shows a confirm-styled inline warning before the
// SAME human-only PUT (warn, never block); clearing the link with a chain
// present warns the chain becomes unreachable (GET 409 not_linked) and the
// anchor falls back to legacy.
import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { api } from "../lib/api.ts";
import {
  deriveFlowState,
  type LinkProvenance,
  type LegacyAnchor,
  marketBriefExample,
} from "../lib/entry-market-flow-state.ts";
import type { TargetScope } from "../lib/target-scope.ts";
import { TargetScopeEditor, type LinkedSizingReference } from "./TargetScopeEditor.tsx";
import { SegmentRemapDialog } from "./SegmentRemapDialog.tsx";
import { EntryMarketDerivationPanel } from "./EntryMarketDerivationPanel.tsx";
import { S1ReferenceBanner, type S1ReferenceData } from "./S1ReferenceBanner.tsx";
import { renderMarkers } from "../lib/markers.ts";
import { LocalizedContentStatus } from "./LocalizedContentStatus.tsx";

interface FlowStatusResponse {
  link: { analysis_id: string; version_id: string } | null;
  link_provenance: LinkProvenance;
  newer_version_available: boolean;
  derivation: { steps: Array<Record<string, unknown>>; set_by: string; set_at: string | null } | null;
  computed: {
    anchor_value_krw_m: number;
    factor_product: number;
    entry_market_krw_m: number;
    steps: Array<{ base: string; factor: number; input: number; result: number }>;
  } | null;
  reference: {
    version_no: number;
    confidence_grade: string | null;
    href: string;
    anchor_value_krw_m: number | null;
  } | null;
  scope_flag: { status: string; reason: string; note: string } | null;
  confidence: { lowering_count: number; note: string } | null;
  region_caveat: string | null;
  max_steps: number;
  scope_set: boolean;
  scope_unit_basis: string | null;
  legacy_anchor: LegacyAnchor | null;
  // ADR-0181 additive record inputs:
  market_brief: string | null;
  currency: string | null;
  growth_rate: number | null;
  fx: Array<{ currency: string; rate: number; volatility: number | null; set_by: string; set_at: string }>;
  /** Read-path localization metadata for the entry-market aggregate brief / steps. */
  _localization?: {
    requested?: string | null;
    served?: Record<string, string>;
    fallbacks?: string[];
    stale?: string[];
    provenance?: Record<string, string>;
  } | null;
  matrix_regions: Array<{ code: string; label: string; weight: number }>;
  matrix_segments: Array<{ code: string; label: string }>;
  region_trends: Array<{
    region: string;
    segments: Array<{ code: string; baseline: number | null; cagr: number | null }>;
  }>;
  segment_references?: {
    pinned_version_no: number | null;
    stale: string[];
    last_valid_version_no: number | null;
    last_remap?: {
      remap_id: string;
      from_version_no: number;
      to_version_no: number;
      applied_by: string;
      applied_at: string;
      affected_opportunities: number;
    } | null;
  } | null;
}

/** The anchor currency suggested from the scope's unit basis (ADR-0181 §4):
 *  usd_m_year → USD, eur_m_year → EUR, krw_m_year / units_year → null (no FX
 *  needed). Unknown <ccy>_m_year patterns yield the upper-cased prefix. */
export function suggestedAnchorCurrency(unitBasis: string | null | undefined): string | null {
  if (!unitBasis) return null;
  if (unitBasis === "krw_m_year" || unitBasis === "units_year") return null;
  const m = unitBasis.match(/^([a-z]{3})_[mb]_year$/);
  return m ? m[1].toUpperCase() : null;
}

interface SizingVersionOption {
  id: string;
  version_no: number;
  industry_name: string;
  scope: { regions: string[]; segments: string[]; unit_basis: string | null } | null;
  confidence_grade: string | null;
  completed_at: string | null;
}

function chipClass(tone: "info" | "warn" | "muted"): string {
  return tone === "info"
    ? "status-chip status-info"
    : tone === "warn"
      ? "status-chip status-warn"
      : "status-chip status-not-started";
}

export function EntryMarketFlow({ opportunityId, canAct }: { opportunityId: string; canAct: boolean }) {
  const tr = useTranslations("components.entryMarketFlow");
  const trRoot = useTranslations();
  const locale = useLocale();
  // One source of truth - owned here, fed to every tab as props.
  const [linked, setLinked] = useState<LinkedSizingReference | null>(null);
  const [scope, setScope] = useState<TargetScope | null>(null);
  const [scopeLoaded, setScopeLoaded] = useState(false);
  const [flow, setFlow] = useState<FlowStatusResponse | null>(null);
  const [s1Reference, setS1Reference] = useState<S1ReferenceData | null>(null);
  const [versionOptions, setVersionOptions] = useState<SizingVersionOption[]>([]);
  const [versionOptionsLoaded, setVersionOptionsLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Confirm-styled inline warnings (warn, never block - design §5.3/OD-6).
  const [pendingRepin, setPendingRepin] = useState<string | null>(null);
  // 세그먼트 축 사상 도구 (design §6.4, §6.8 지연 ⑥) — 낡은 코드를 보고 있는
  // 사람이 여는 화면. 부모가 여닫이를 소유하고 자식은 손잡이만 그린다.
  const [remapOpen, setRemapOpen] = useState(false);
  const [pendingUnlink, setPendingUnlink] = useState(false);

  const loadScope = useCallback(async () => {
    try {
      const r = await api.get<{ scope: TargetScope | null; linked_sizing: LinkedSizingReference | null }>(
        `/api/opportunities/${encodeURIComponent(opportunityId)}/target-scope`,
      );
      setScope(r.data.scope ?? null);
      setLinked(r.data.linked_sizing ?? null);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : tr("error.loadFailed"));
    } finally {
      setScopeLoaded(true);
    }
  }, [opportunityId, tr]);

  const loadFlow = useCallback(async () => {
    try {
      const r = await api.get<FlowStatusResponse>(
        `/api/opportunities/${encodeURIComponent(opportunityId)}/entry-market-derivation`,
      );
      setFlow(r.data);
      setError(null);
    } catch {
      // 409 not_linked - the honest unlinked state, never a blocking failure.
      setFlow(null);
    }
  }, [opportunityId]);

  const loadS1Reference = useCallback(async () => {
    try {
      const r = await api.get<S1ReferenceData>(`/api/opportunities/${encodeURIComponent(opportunityId)}/s1-reference`);
      setS1Reference(r.data);
    } catch {
      setS1Reference(null); // additive read: the link card keeps working without the banner
    }
  }, [opportunityId]);

  const loadVersions = useCallback(async () => {
    try {
      const r = await api.get<{ versions: SizingVersionOption[] }>(
        `/api/opportunities/${encodeURIComponent(opportunityId)}/sizing-link/versions`,
      );
      setVersionOptions(r.data.versions ?? []);
    } catch {
      setVersionOptions([]); // degrade to an empty dropdown, never a blocking failure
    } finally {
      setVersionOptionsLoaded(true);
    }
  }, [opportunityId]);

  useEffect(() => {
    void loadScope();
    void loadFlow();
    void loadVersions();
    void loadS1Reference();
  }, [loadScope, loadFlow, loadVersions, loadS1Reference]);

  const refetchAll = useCallback(async () => {
    await Promise.all([loadScope(), loadFlow(), loadS1Reference()]);
  }, [loadScope, loadFlow, loadS1Reference]);

  async function doPin(versionId: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api.put(`/api/opportunities/${encodeURIComponent(opportunityId)}/sizing-link`, { version_id: versionId });
      setPendingRepin(null);
      setNotice(tr("notice.linked"));
      await refetchAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : tr("error.linkFailed"));
    } finally {
      setBusy(false);
    }
  }

  // Selecting a dropdown option pins via the EXISTING human-only governed
  // PUT (/sizing-link {version_id}). With a derivation chain present the
  // person first sees the confirm-styled re-pin warning; proceeding runs
  // the SAME PUT (warn, never block - OD-6).
  async function selectVersion(versionId: string) {
    if (!versionId || versionId === (linked?.version_id ?? "")) return;
    if (flow?.derivation != null) {
      setPendingRepin(versionId);
      return;
    }
    await doPin(versionId);
  }

  async function doUnlink() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api.put(`/api/opportunities/${encodeURIComponent(opportunityId)}/sizing-link`, {
        analysis_id: null,
        version_id: null,
      });
      setPendingUnlink(false);
      setNotice(tr("notice.unlinked"));
      await refetchAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : tr("error.unlinkFailed"));
    } finally {
      setBusy(false);
    }
  }

  function unlinkVersion() {
    if (flow?.derivation != null) {
      setPendingUnlink(true);
      return;
    }
    void doUnlink();
  }

  const provenance: LinkProvenance = flow?.link_provenance ?? "none";
  const enabled = provenance !== "none";
  const scopeSet = scope != null;
  const derivationSet = flow?.derivation != null;

  // ── ADR-0181 slice 2/3: 진입 시장 정보 (market_brief) + 다통화 기준 환율 ──
  const [brief, setBrief] = useState<string>("");
  const [fxRows, setFxRows] = useState<Array<{ currency: string; rate: string; volatility: string }>>([]);
  const [metaBusy, setMetaBusy] = useState(false);
  useEffect(() => {
    setBrief(flow?.market_brief ?? "");
    setFxRows(
      (flow?.fx ?? []).map((r) => ({
        currency: r.currency,
        rate: String(r.rate),
        volatility: r.volatility != null ? String(r.volatility) : "",
      })),
    );
  }, [flow?.market_brief, flow?.fx]);
  const anchorCurrencySuggestion = suggestedAnchorCurrency(flow?.scope_unit_basis ?? null);
  async function saveMeta() {
    setMetaBusy(true);
    setError(null);
    setNotice(null);
    try {
      const body: Record<string, unknown> = {};
      if ((flow?.market_brief ?? "") !== brief) body.market_brief = brief.trim() === "" ? null : brief.trim();
      const parsedFx = fxRows
        .filter((r) => r.currency.trim() !== "" && r.rate.trim() !== "")
        .map((r) => ({
          currency: r.currency.trim().toUpperCase(),
          rate: Number(r.rate),
          volatility: r.volatility.trim() === "" ? null : Number(r.volatility),
        }));
      for (const r of parsedFx) {
        if (!/^[A-Z]{3}$/.test(r.currency) || r.currency === "KRW")
          throw new Error(tr("error.currencyCode", { currency: r.currency }));
        if (!Number.isFinite(r.rate) || r.rate <= 0)
          throw new Error(tr("error.ratePositive", { currency: r.currency }));
        if (r.volatility != null && (!Number.isFinite(r.volatility) || r.volatility < 0 || r.volatility > 0.5)) {
          throw new Error(tr("error.volatilityRange", { currency: r.currency }));
        }
      }
      if (
        JSON.stringify(parsedFx) !==
        JSON.stringify((flow?.fx ?? []).map((r) => ({ currency: r.currency, rate: r.rate, volatility: r.volatility })))
      ) {
        body.fx = parsedFx;
      }
      if (Object.keys(body).length === 0) {
        setNotice(tr("notice.noChanges"));
        return;
      }
      await api.put(`/api/opportunities/${encodeURIComponent(opportunityId)}/entry-market-derivation`, body);
      setNotice(tr("notice.metaSaved"));
      await refetchAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : tr("error.saveFailed"));
    } finally {
      setMetaBusy(false);
    }
  }

  const flowState = deriveFlowState(
    {
      linkProvenance: provenance,
      newerVersionAvailable: flow?.newer_version_available ?? false,
      scopeSet,
      derivationSet,
      computed: flow?.computed ?? null,
      legacyAnchor: flow?.legacy_anchor ?? null,
      s1: linked ? { version_no: linked.version_no, confidence_grade: linked.confidence_grade } : null,
      unitBasis: flow?.scope_unit_basis ?? null,
    },
    locale,
  );
  // 2026-10-17 decider decision: the PR 615 tab control is REVERTED — the
  // three steps render STACKED and always visible; the step labels stay as
  // section headers with their status chips; gating is unchanged.
  const newerHintOnStep1 = flowState.warnings.staleLine != null;

  const currentValue = linked?.version_id ?? "";

  return (
    <section aria-label={tr("section.aria")} className="market-section" data-testid="entry-flow">
      <h3 className="text-[length:var(--fs-body)] font-semibold mb-1">
        {tr("section.title")} <span className="status-chip status-info">ADR-0179</span>
      </h3>
      <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-2">{tr("section.body")}</p>

      {/* S1 baseline status (design 2026-12-15-s2-s1-version-linkage-design D-5/D-11):
          Phase 1 read-only chip/stale banner/impact diff. */}
      <S1ReferenceBanner data={s1Reference} className="mb-2" />
      <LocalizedContentStatus localization={flow?._localization ?? null} />

      {/* Persistent card-header status strip (design §5.1/§5.5) - the single
          place the anchor-in-force appears; visible in every tab. */}
      <div
        className="flex flex-wrap items-center gap-2 text-[length:var(--fs-caption)] mb-2"
        data-testid="entry-flow-header-strip"
      >
        <span className={chipClass(flowState.header.stateChipTone)} data-testid="entry-flow-header-state">
          {flowState.header.stateChipLabel}
        </span>
        {flowState.header.s1Line && <span data-testid="entry-flow-header-s1">{flowState.header.s1Line}</span>}
        <span data-testid="entry-flow-header-anchor">{flowState.header.anchorLine}</span>
        {flowState.warnings.staleLine && (
          <span className="text-[color:var(--muted-fg)]" data-testid="entry-flow-header-stale">
            {flowState.warnings.staleLine}
          </span>
        )}
      </div>

      {/* Stacked steps (2026-10-17 decider decision: the PR 615 tab control
          is REVERTED) - every step header and body always visible in one
          flow. Step 1 body - S1 link dropdown (completed versions of the
          opportunity's industry, newest first), auto provenance chip and
          연결 해제. With a derivation chain present, changing the version or
          unlinking first shows the confirm-styled inline warnings below
          (proceed = the SAME human-only PUT). */}
      <div data-testid="entry-flow-steps">
        <section aria-label={tr("tab1Label")} data-testid="entry-flow-step-section-link">
          <h4 className="text-[length:var(--fs-body)] font-semibold mt-2 mb-1 flex items-center gap-1 flex-wrap">
            {tr("tab1Label")}
            <span className={chipClass(flowState.chips.step1.tone)} data-testid="entry-flow-step-link">
              {flowState.chips.step1.label}
            </span>
            {newerHintOnStep1 && !s1Reference && (
              <span
                className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]"
                data-testid="entry-flow-newer-hint"
              >
                {tr("newerHint")}
              </span>
            )}
          </h4>
          <div className="border-b border-[color:var(--border)] pb-2 mb-2" data-testid="entry-flow-link-step">
            <div className="text-[length:var(--fs-caption)] mb-1">
              {provenance === "auto" && (
                <span className="status-chip status-info" data-testid="entry-market-link-auto">
                  {tr("link.auto")}
                </span>
              )}
              {provenance === "manual" && <span data-testid="entry-market-link-manual">{tr("link.manual")}</span>}
              {provenance === "none" && scopeLoaded && (
                <span className="text-[color:var(--muted-fg)]" data-testid="entry-market-not-linked">
                  {tr("link.notLinked")}
                </span>
              )}
            </div>
            {canAct && (
              <div className="flex flex-wrap items-center gap-2" data-testid="target-scope-link-management">
                <select
                  aria-label={tr("link.versionAria")}
                  className="sizing-new-input sizing-new-input-sm"
                  style={{ flex: "1 1 16rem" }}
                  disabled={busy}
                  value={currentValue}
                  onChange={(e) => void selectVersion(e.target.value)}
                  data-testid="entry-flow-version-select"
                >
                  <option value="" disabled>
                    {tr("versionPlaceholder")}
                  </option>
                  {versionOptions.map((v) => (
                    <option key={v.id} value={v.id}>
                      {`v${v.version_no} · ${v.industry_name} · ${v.confidence_grade ?? "-"} · ${(v.completed_at ?? "").slice(0, 10)}`}
                    </option>
                  ))}
                </select>
                {linked && (
                  <button type="button" className="btn-ghost btn-sm" disabled={busy} onClick={unlinkVersion}>
                    {tr("link.unlink")}
                  </button>
                )}
              </div>
            )}
            {/* Confirm-styled inline warnings - warn, never block (OD-6). */}
            {pendingRepin && (
              <div
                className="mt-1 mb-1 text-[length:var(--fs-caption)]"
                data-testid="entry-flow-repin-warning"
                role="alert"
              >
                <span className="status-chip status-warn">{tr("repin.chip")}</span> {tr("repinWarning")}
                <span className="flex flex-wrap items-center gap-2 mt-1">
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    disabled={busy}
                    onClick={() => void doPin(pendingRepin)}
                    data-testid="entry-flow-repin-confirm"
                  >
                    {tr("confirm.proceed")}
                  </button>
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    disabled={busy}
                    onClick={() => setPendingRepin(null)}
                  >
                    {tr("confirm.cancel")}
                  </button>
                </span>
              </div>
            )}
            {pendingUnlink && (
              <div
                className="mt-1 mb-1 text-[length:var(--fs-caption)]"
                data-testid="entry-flow-unlink-warning"
                role="alert"
              >
                <span className="status-chip status-warn">{tr("unlink.chip")}</span> {tr("unlinkChainWarning")}
                <span className="flex flex-wrap items-center gap-2 mt-1">
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    disabled={busy}
                    onClick={() => void doUnlink()}
                    data-testid="entry-flow-unlink-confirm"
                  >
                    {tr("confirm.proceed")}
                  </button>
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    disabled={busy}
                    onClick={() => setPendingUnlink(false)}
                  >
                    {tr("confirm.cancel")}
                  </button>
                </span>
              </div>
            )}
            {canAct && versionOptionsLoaded && versionOptions.length === 0 && (
              <p
                className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-1"
                data-testid="entry-flow-no-versions"
              >
                {tr("noCompletedVersions")}
              </p>
            )}
            {error && (
              <p role="alert" className="text-[color:var(--red-fg)] text-[length:var(--fs-caption)] mb-1">
                {renderMarkers(error, trRoot)}
              </p>
            )}
            {notice && (
              <p role="status" className="text-[color:var(--green-fg)] text-[length:var(--fs-caption)] mb-1">
                {renderMarkers(notice, trRoot)}
              </p>
            )}
          </div>
        </section>

        {/* Steps 2-3 - stacked, always visible (PR 615 tab control REVERTED).
          Their editors stay gated (disabled with reason when unlinked); with
          a link but no scope, step 3 keeps the 범위 미설정 warning. Props-fed:
          the parent owns ALL loading, children only edit + save through the
          same PUTs. ADR-0181: step 2 feeds the editor the S1 matrix's own
          regions/segments (S1 frozen — read-only), and the integrated flow
          gains the market-brief input and the per-currency FX editor between
          steps 2 and 3. */}
        <section aria-label={tr("tab2Label")} data-testid="entry-flow-step-section-scope">
          <h4 className="text-[length:var(--fs-body)] font-semibold mt-2 mb-1 flex items-center gap-1 flex-wrap">
            {tr("tab2Label")}
            <span className={chipClass(flowState.chips.step2.tone)} data-testid="entry-flow-step-scope">
              {flowState.chips.step2.label}
            </span>
          </h4>
          <div data-testid="entry-flow-scope-step" className="mb-2">
            <TargetScopeEditor
              opportunityId={opportunityId}
              canAct={canAct && enabled}
              linked={linked}
              scope={scope}
              matrixRegions={flow?.matrix_regions ?? []}
              matrixSegments={flow?.matrix_segments ?? []}
              lastValidVersionNo={flow?.segment_references?.last_valid_version_no ?? null}
              disabledReason={flowState.warnings.disableReason}
              onOpenSegmentRemap={() => setRemapOpen(true)}
              onSaved={async (saved) => {
                setScope(saved);
                await refetchAll();
              }}
            />
          </div>
        </section>

        {/* ADR-0181 slices 2+3 — 진입 시장 정보 (market_brief, the person's
          market context for the AI draft) and the PER-CURRENCY reference FX
          rates (개산 + Monte Carlo volatility source). One audited human PUT. */}
        <section
          aria-label={tr("meta.sectionAria")}
          data-testid="entry-flow-step-section-meta"
          className="market-section"
        >
          <h4 className="text-[length:var(--fs-body)] font-semibold mt-2 mb-1 flex items-center gap-1 flex-wrap">
            {tr("meta.heading")}
            <span className={chipClass(enabled ? "info" : "muted")}>
              {enabled ? tr("meta.editable") : tr("meta.needsLink")}
            </span>
          </h4>
          {enabled ? (
            <div className="mb-2">
              <label className="text-[length:var(--fs-caption)] block mb-1">
                {tr("meta.briefLabel")}
                <textarea
                  className="sizing-new-input sizing-new-input-sm w-full"
                  rows={2}
                  maxLength={2000}
                  value={brief}
                  disabled={metaBusy}
                  placeholder={marketBriefExample(
                    {
                      industryName: versionOptions.find((v) => v.id === flow?.link?.version_id)?.industry_name ?? null,
                      regionLabels: (flow?.matrix_regions ?? []).map((r) => r.label),
                      segmentLabels: (flow?.matrix_segments ?? []).map((x) => x.label),
                    },
                    locale,
                  )}
                  onChange={(e) => setBrief(e.target.value)}
                  data-testid="entry-flow-market-brief"
                />
              </label>
              <div className="text-[length:var(--fs-caption)] mb-1">
                {tr("meta.fxNote")}
                {anchorCurrencySuggestion && (
                  <span className="ml-1 text-[color:var(--muted-fg)]">
                    {tr("meta.anchorCurrencySuggestion", { currency: anchorCurrencySuggestion })}
                  </span>
                )}
              </div>
              {fxRows.map((r, i) => (
                /* biome-ignore lint/suspicious/noArrayIndexKey: per-currency rows are editable and keyed by position */
                <div key={i} className="flex flex-wrap items-center gap-2 mb-1" data-testid={`entry-flow-fx-row-${i}`}>
                  <input
                    aria-label={tr("meta.currencyCodeAria")}
                    className="sizing-new-input sizing-new-input-sm"
                    style={{ width: "5rem" }}
                    value={r.currency}
                    disabled={metaBusy}
                    onChange={(e) =>
                      setFxRows((cur) =>
                        cur.map((x, j) => (j === i ? { ...x, currency: e.target.value.toUpperCase() } : x)),
                      )
                    }
                  />
                  <input
                    aria-label={tr("meta.rateAria")}
                    className="sizing-new-input sizing-new-input-sm"
                    style={{ width: "8rem" }}
                    placeholder={tr("meta.ratePlaceholder")}
                    value={r.rate}
                    disabled={metaBusy}
                    onChange={(e) =>
                      setFxRows((cur) => cur.map((x, j) => (j === i ? { ...x, rate: e.target.value } : x)))
                    }
                  />
                  <input
                    aria-label={tr("meta.volatilityAria")}
                    className="sizing-new-input sizing-new-input-sm"
                    style={{ width: "8rem" }}
                    placeholder={tr("meta.volatilityPlaceholder")}
                    value={r.volatility}
                    disabled={metaBusy}
                    onChange={(e) =>
                      setFxRows((cur) => cur.map((x, j) => (j === i ? { ...x, volatility: e.target.value } : x)))
                    }
                  />
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    disabled={metaBusy}
                    onClick={() => setFxRows((cur) => cur.filter((_, j) => j !== i))}
                  >
                    {tr("meta.delete")}
                  </button>
                </div>
              ))}
              {canAct && (
                <div className="flex flex-wrap items-center gap-2 mt-1">
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    disabled={metaBusy}
                    onClick={() =>
                      setFxRows((cur) => [
                        ...cur,
                        { currency: anchorCurrencySuggestion ?? "", rate: "", volatility: "0.1" },
                      ])
                    }
                    data-testid="entry-flow-fx-add"
                  >
                    {tr("meta.addCurrency")}
                  </button>
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    disabled={metaBusy}
                    onClick={() => void saveMeta()}
                    data-testid="entry-flow-meta-save"
                  >
                    {tr("meta.save")}
                  </button>
                  {flow?.currency && (
                    <span className="text-[color:var(--muted-fg)]">
                      {tr("meta.anchorCurrency", { currency: flow.currency })}
                      {(flow?.fx ?? []).some((r) => r.currency === flow.currency) ? "" : tr("meta.noFxRate")}
                    </span>
                  )}
                </div>
              )}
              {canAct &&
                anchorCurrencySuggestion &&
                !(flow?.fx ?? []).some((r) => r.currency === anchorCurrencySuggestion) &&
                fxRows.length === 0 && (
                  <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mt-1">
                    {tr("meta.anchorSuggestionNote", { currency: anchorCurrencySuggestion })}
                  </p>
                )}
            </div>
          ) : (
            <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-2">{tr("meta.locked")}</p>
          )}
        </section>
        <section aria-label={tr("tab3Label")} data-testid="entry-flow-step-section-derivation">
          <h4 className="text-[length:var(--fs-body)] font-semibold mt-2 mb-1 flex items-center gap-1 flex-wrap">
            {tr("tab3Label")}
            <span className={chipClass(flowState.chips.step3.tone)} data-testid="entry-flow-step-derivation">
              {flowState.chips.step3.label}
            </span>
          </h4>
          <div data-testid="entry-flow-derivation-step">
            <EntryMarketDerivationPanel
              opportunityId={opportunityId}
              canAct={canAct && enabled}
              scopeSet={scopeSet}
              disabledReason={flowState.warnings.disableReason}
              scopeWarning={flowState.warnings.scopeWarning}
              data={
                flow
                  ? {
                      reference: flow.reference ?? null,
                      newer_version_available: flow.newer_version_available,
                      derivation: flow.derivation,
                      computed: flow.computed,
                      scope_flag: flow.scope_flag,
                      confidence: flow.confidence,
                      region_caveat: flow.region_caveat,
                      max_steps: flow.max_steps,
                      growth_rate: flow.growth_rate,
                      currency: flow.currency,
                      region_trends: flow.region_trends,
                      scope_unit_basis: flow.scope_unit_basis,
                      segment_references: flow.segment_references ?? null,
                    }
                  : null
              }
              onDataChanged={refetchAll}
              onOpenSegmentRemap={() => setRemapOpen(true)}
            />
          </div>
        </section>
        {/* 세그먼트 축 사상 도구 (design §6.4 "세그먼트 변경의 종류별 대응",
            §6.8 지연 ⑥) — 두 낡은-참조 안내(② 대상 범위 편집기, ③ 진입시장 패널)의
            손잡이가 여기를 연다. 한 인스턴스만 그린다: 분석 하나에 대한 적용이므로
            화면 두 곳에서 서로 다른 사상을 열 수 있으면 안 된다. */}
        {remapOpen && flow?.link && flow.reference?.version_no != null && (
          <SegmentRemapDialog
            analysisId={flow.link.analysis_id}
            suggestedFromVersionNo={flow.segment_references?.last_valid_version_no ?? null}
            versionOptions={versionOptions.map((v) => ({ version_no: v.version_no }))}
            toVersionNo={flow.reference.version_no}
            staleCodes={flow.segment_references?.stale ?? []}
            toAxis={flow.matrix_segments}
            onClose={() => setRemapOpen(false)}
            onApplied={async () => {
              setRemapOpen(false);
              await refetchAll();
            }}
          />
        )}
      </div>
    </section>
  );
}
