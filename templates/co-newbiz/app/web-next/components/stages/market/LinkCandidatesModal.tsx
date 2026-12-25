"use client";

// Split from components/stages/MarketAnalysisStage.tsx (Wave U-3 decomposition).
// 2026-12-15 revision: every rerun opens at step 1 (geography, stored value
// preselected; stored-value changes require a reason); step 2 renders
// linked-industry checkboxes in both new-analysis and rerun modes.
import { useEffect, useRef } from "react";
import type { MarketAnalysisStageState } from "./useMarketList.ts";
import { useTranslations } from "next-intl";
import { useModalFocus } from "../../../lib/use-modal-focus.ts";
import { renderMarkers } from "../../../lib/markers.ts";
import {
  MAX_QUEUE_SELECTIONS,
  canProceedFromRerunGeographyStep,
  isQueueableRelation,
  isRerunGeographyChange,
  queueableLinkedNames,
  type LinkModalStep,
} from "../../../lib/link-analysis-queue.ts";

export function LinkCandidatesModal({ ctx }: { ctx: MarketAnalysisStageState }) {
  const t = useTranslations("stages.s1.linkCandidatesModal");
  const ts = useTranslations("market.sizing");
  const tc = useTranslations("common");
  const tr = useTranslations();
  const {
    linkModal,
    setLinkModal,
    toggleCandidate,
    rerunProxyAnalysis,
    runWithSelections,
    canCurate,
    closeLinkModal,
    setGeographyReason,
    nextFromGeographyStep,
    backToGeographyStep,
  } = ctx;

  const requestClose = () => {
    if (linkModal.running) return;
    if (closeLinkModal) closeLinkModal();
    else setLinkModal((prev) => ({ ...prev, open: false }));
  };
  const { panelRef, onKeyDown } = useModalFocus<HTMLDivElement>(requestClose, linkModal.open);
  const stepTitleRef = useRef<HTMLHeadingElement | null>(null);
  const geoSelectRef = useRef<HTMLSelectElement | null>(null);
  const prevStepRef = useRef<LinkModalStep | null>(null);

  // Step transitions: 1→2 focuses the step-2 heading, 2→1 focuses the select.
  useEffect(() => {
    if (!linkModal.open) {
      prevStepRef.current = null;
      return;
    }
    const prev = prevStepRef.current;
    prevStepRef.current = linkModal.step;
    if (prev === "geography" && linkModal.step === "candidates") stepTitleRef.current?.focus();
    else if (prev === "candidates" && linkModal.step === "geography") geoSelectRef.current?.focus();
  }, [linkModal.open, linkModal.step]);

  if (!linkModal.open) return null;

  const isGeographyStep = linkModal.step === "geography";
  const canGoBack = linkModal.rerunAnalysisId !== null;
  const queueableCount = queueableLinkedNames(linkModal.selected, linkModal.candidates, linkModal.primaryName).length;
  const lockedCount = linkModal.candidates.filter((c) => c.locked).length;
  const geographyLabel = (value: "" | "domestic" | "global") =>
    value === "domestic" ? ts("geography.domestic") : value === "global" ? ts("geography.global") : "";
  const confirmedGeographyLabel = geographyLabel(linkModal.marketGeography);
  const storedGeographyLabel = geographyLabel(linkModal.storedGeography ?? "");
  const isScopeChange = isRerunGeographyChange(linkModal.marketGeography, linkModal.storedGeography);
  const reasonRequired = isScopeChange && linkModal.geographyReason.trim() === "";
  const evidenceReasonRequired =
    linkModal.rerunAnalysisId !== null &&
    linkModal.evidenceMode === "lightweight" &&
    linkModal.evidenceModeReason.trim() === "";
  const canProceedGeography = canProceedFromRerunGeographyStep(
    linkModal.marketGeography,
    linkModal.storedGeography,
    linkModal.geographyReason,
  );
  const geographyHint =
    linkModal.marketGeography === "domestic"
      ? ts("geography.domesticHint")
      : linkModal.marketGeography === "global"
        ? ts("geography.globalHint")
        : ts("geography.required");

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: modal-backdrop pattern shared with crud.tsx
    <div
      className="modal-backdrop"
      onKeyDown={onKeyDown}
      onClick={() => {
        if (!linkModal.running) requestClose();
      }}
    >
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: click only stops propagation to the backdrop; keyboard handled by the dialog */}
      <div
        ref={panelRef}
        className="modal-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="link-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="link-modal-title" ref={stepTitleRef} tabIndex={-1} className=" mb-1">
          {isGeographyStep
            ? t("geographyStepTitle")
            : linkModal.rerunAnalysisId
              ? t("selectLinkedIndustriesValueChain2")
              : t("selectLinkedIndustriesValueChain")}{" "}
          — <span className="font-semibold">{linkModal.primaryName}</span>
        </h2>
        {ctx.error && (
          <p role="alert" className="text-[color:var(--red-fg)] text-[length:var(--fs-caption)] mb-2">
            {ctx.error}
          </p>
        )}

        {isGeographyStep ? (
          <>
            <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-2">
              <span className="status-chip status-not-started mr-1">{t("geographyStepIndicator")}</span>
              {linkModal.storedGeography !== null
                ? t("storedRerunGeographyNote", { geography: storedGeographyLabel })
                : t("legacyRerunGeographyNote")}
            </p>
            <label
              className="flex flex-col gap-0.5 text-[length:var(--fs-caption)] mb-2"
              data-testid="rerun-geography-selector"
            >
              <span className="font-semibold">{ts("geography.label")} *</span>
              <select
                ref={geoSelectRef}
                aria-label={ts("geography.label")}
                aria-required="true"
                aria-describedby={isScopeChange ? "geo-hint-link-modal geo-change-warning" : "geo-hint-link-modal"}
                value={linkModal.marketGeography}
                disabled={linkModal.running}
                onChange={(e) =>
                  setLinkModal((prev) => ({
                    ...prev,
                    marketGeography: e.target.value as "" | "domestic" | "global",
                  }))
                }
                className="sizing-new-input sizing-new-input-sm"
                required
              >
                <option value="">{ts("geography.required")}</option>
                <option value="domestic">{ts("geography.domestic")}</option>
                <option value="global">{ts("geography.global")}</option>
              </select>
              <span id="geo-hint-link-modal" className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                {geographyHint}
              </span>
            </label>
            {isScopeChange && (
              <div className="mb-2 flex w-full flex-col gap-2">
                <p
                  id="geo-change-warning"
                  data-testid="scope-change-warning"
                  className="text-[length:var(--fs-caption)] text-[color:var(--amber-fg)]"
                >
                  {t("scopeChangeWarning", { stored: storedGeographyLabel, next: confirmedGeographyLabel })}
                </p>
                <label
                  htmlFor="rerun-geography-reason"
                  className="flex w-full flex-col gap-0.5 text-[length:var(--fs-caption)]"
                >
                  <span className="font-semibold">{t("scopeChangeReasonLabel")} *</span>
                  <textarea
                    id="rerun-geography-reason"
                    data-testid="rerun-geography-reason"
                    rows={2}
                    maxLength={500}
                    value={linkModal.geographyReason}
                    disabled={linkModal.running}
                    required
                    aria-required="true"
                    aria-invalid={reasonRequired ? "true" : undefined}
                    aria-describedby={reasonRequired ? "scope-change-reason-hint" : undefined}
                    placeholder={t("scopeChangeReasonPlaceholder")}
                    onChange={(e) => setGeographyReason(e.target.value)}
                    className="sizing-new-input sizing-new-input-sm w-full"
                  />
                  {reasonRequired && (
                    <span
                      id="scope-change-reason-hint"
                      className="text-[length:var(--fs-caption)] text-[color:var(--red-fg)]"
                    >
                      {t("scopeChangeReasonRequired")}
                    </span>
                  )}
                </label>
              </div>
            )}
            {linkModal.rerunAnalysisId !== null && (
              <fieldset className="mb-2 flex w-full flex-col gap-1" data-testid="rerun-evidence-mode-selector">
                <legend className="text-[length:var(--fs-caption)] font-semibold">{t("evidenceMode.legend")}</legend>
                <label className="flex items-start gap-2 text-[length:var(--fs-caption)]">
                  <input
                    type="radio"
                    name="rerun-evidence-mode"
                    value="standard"
                    checked={linkModal.evidenceMode === "standard"}
                    disabled={linkModal.running}
                    onChange={() =>
                      setLinkModal((prev) => ({ ...prev, evidenceMode: "standard", evidenceModeReason: "" }))
                    }
                  />
                  <span>
                    <span className="font-semibold">{t("evidenceMode.standard")}</span>{" "}
                    <span className="text-[color:var(--muted-fg)]">{t("evidenceMode.standardHint")}</span>
                  </span>
                </label>
                <label className="flex items-start gap-2 text-[length:var(--fs-caption)]">
                  <input
                    type="radio"
                    name="rerun-evidence-mode"
                    value="lightweight"
                    checked={linkModal.evidenceMode === "lightweight"}
                    disabled={linkModal.running}
                    onChange={() => setLinkModal((prev) => ({ ...prev, evidenceMode: "lightweight" }))}
                  />
                  <span>
                    <span className="font-semibold">{t("evidenceMode.lightweight")}</span>{" "}
                    <span className="text-[color:var(--muted-fg)]">{t("evidenceMode.lightweightHint")}</span>
                  </span>
                </label>
                {linkModal.evidenceMode === "lightweight" && (
                  <label className="flex w-full flex-col gap-0.5 text-[length:var(--fs-caption)]">
                    <span className="font-semibold">{t("evidenceMode.reasonLabel")} *</span>
                    <textarea
                      data-testid="rerun-evidence-mode-reason"
                      rows={2}
                      maxLength={500}
                      required
                      aria-required="true"
                      aria-invalid={evidenceReasonRequired ? "true" : undefined}
                      value={linkModal.evidenceModeReason}
                      disabled={linkModal.running}
                      placeholder={t("evidenceMode.reasonPlaceholder")}
                      onChange={(e) => setLinkModal((prev) => ({ ...prev, evidenceModeReason: e.target.value }))}
                      className="sizing-new-input sizing-new-input-sm w-full"
                    />
                    {evidenceReasonRequired && (
                      <span className="text-[length:var(--fs-caption)] text-[color:var(--red-fg)]">
                        {t("evidenceMode.reasonRequired")}
                      </span>
                    )}
                  </label>
                )}
              </fieldset>
            )}
          </>
        ) : (
          <>
            <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-1">
              {t("confirmedGeography", { geography: confirmedGeographyLabel })}{" "}
              <span className="status-chip status-not-started">{t("selectLinkedStepIndicator")}</span>
            </p>
            {isScopeChange && (
              <p
                data-testid="scope-change-notice"
                className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-1"
              >
                {t("scopeChangeNotice", { geography: confirmedGeographyLabel })}
              </p>
            )}
            <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-2">
              {linkModal.rerunAnalysisId
                ? t("candidatesRelatedToTheIndustry")
                : t("linkedIndustrySelectDescription", { primary: linkModal.primaryName })}
            </p>
            {linkModal.loading ? (
              <p className="text-[length:var(--fs-body)]" role="status">
                {t("derivingLinkedIndustryCandidatesTakes")}
              </p>
            ) : linkModal.candidates.length === 0 && linkModal.substitutes.length === 0 ? (
              <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                {t("failedToDeriveRelatedIndustry")}
              </p>
            ) : (
              <>
                <ul className="sizing-note-list mb-2" aria-label={t("relatedIndustryCandidates")}>
                  {linkModal.candidates.map((c) => {
                    const relationQueueable = isQueueableRelation(c.relation);
                    const selectable = !c.locked && c.name_ko !== linkModal.primaryName && relationQueueable;
                    return (
                      <li key={c.name_ko}>
                        <label
                          className={`flex items-start gap-2 text-[length:var(--fs-caption)] ${selectable ? "cursor-pointer" : ""}`}
                        >
                          <input
                            type="checkbox"
                            checked={c.locked || linkModal.selected.has(c.name_ko)}
                            disabled={!selectable}
                            title={relationQueueable ? undefined : t("relationNotQueueable", { relation: c.relation })}
                            onChange={() => toggleCandidate(c.name_ko, c.locked)}
                            className="mt-1"
                          />
                          <span>
                            <span className="font-semibold">{c.relation}</span> · {c.name_ko}{" "}
                            <span className={`status-chip ${c.industry_id ? "status-green" : "status-amber"}`}>
                              {c.industry_id ? t("analyzable") : t("unregistered")}
                            </span>
                            {c.locked && (
                              <span
                                className="control-chip status-green"
                                title={t("alreadyRegisteredLinkedIndustryReflected")}
                              >
                                {t("registeredPinned")}
                              </span>
                            )}
                            {c.source === "proxy" && (
                              <span
                                className="status-chip status-not-started"
                                title={t("aiRecommendationHypothesisNotYet")}
                              >
                                {t("proposal")}
                              </span>
                            )}
                            {c.source === "link" && (
                              <span className="status-chip status-green">{t("linkageEvidence")}</span>
                            )}
                            {c.source === "analysis" && (
                              <span className="status-chip status-not-started">{t("pastAnalysis")}</span>
                            )}
                            {c.note && (
                              <span className="block text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                                {renderMarkers(c.note, tr)}
                              </span>
                            )}
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
                {linkModal.substitutes.length > 0 && (
                  <div className="mb-2">
                    <p className="text-[length:var(--fs-caption)] font-semibold">
                      {t("substituteThreatsReviewNeededLinkage")}
                    </p>
                    <ul className="sizing-note-list" aria-label={t("substituteThreatCandidates")}>
                      {linkModal.substitutes.map((sub) => (
                        <li key={sub.name_ko} className="text-[length:var(--fs-caption)]">
                          {sub.name_ko}
                          {sub.note && (
                            <span className="block text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                              {renderMarkers(sub.note, tr)}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {lockedCount >= 1 && (
                  <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-2">
                    {t("alreadyRegisteredLinkedIndustriesAre")}
                  </p>
                )}
                {queueableCount >= MAX_QUEUE_SELECTIONS && (
                  <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-2" role="status">
                    {t("upTo5ItemsCan")}
                  </p>
                )}
                {canCurate && (
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    disabled={linkModal.loading || linkModal.running}
                    onClick={() => void rerunProxyAnalysis()}
                  >
                    {t("candidates")}
                  </button>
                )}
              </>
            )}
          </>
        )}

        <div className="flex justify-end gap-2 mt-3">
          <button type="button" className="btn-ghost" disabled={linkModal.running} onClick={requestClose}>
            {tc("cancel")}
          </button>
          {isGeographyStep ? (
            <button
              type="button"
              className="btn-primary"
              disabled={!canProceedGeography || evidenceReasonRequired || linkModal.loading || linkModal.running}
              onClick={nextFromGeographyStep}
            >
              {t("next")}
            </button>
          ) : (
            <>
              {canGoBack && (
                <button type="button" className="btn-ghost" disabled={linkModal.running} onClick={backToGeographyStep}>
                  {tc("back")}
                </button>
              )}
              <button
                type="button"
                className="btn-primary"
                disabled={linkModal.running}
                onClick={() => void runWithSelections()}
              >
                {linkModal.running
                  ? tc("analysisStarting")
                  : linkModal.rerunAnalysisId
                    ? queueableCount > 0
                      ? t("startP1LinkedIndustriesStart", { count: queueableCount })
                      : t("start")
                    : queueableCount > 0
                      ? t("startWithP1LinkedQueued", { count: queueableCount })
                      : t("analyzeThisIndustryOnly")}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
