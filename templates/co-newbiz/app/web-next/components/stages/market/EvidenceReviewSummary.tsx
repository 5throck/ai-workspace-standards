"use client";

import { useTranslations } from "next-intl";

import type { EvidenceAcquisitionMetadata } from "../../../lib/s1-evidence-acquisition.ts";
import type { EvidenceReviewView } from "../../../lib/s1-evidence-review-store.ts";
import { renderMarkers } from "../../../lib/markers.ts";

export function EvidenceReviewSummary({
  evidenceReview,
  evidenceAcquisition,
  canReview,
  industryId,
  busy,
  onAcceptCandidate,
  acceptedCandidates,
}: {
  evidenceReview?: EvidenceReviewView | null;
  evidenceAcquisition?: EvidenceAcquisitionMetadata | null;
  canReview: boolean;
  industryId?: string;
  busy: boolean;
  onAcceptCandidate: (candidateIndex: number) => Promise<void> | void;
  acceptedCandidates: Record<string, string>;
}) {
  const t = useTranslations("stages.s1.publisherSeries");
  const tr = useTranslations();
  const reasonText = (code: string) => (t.has(`reasons.${code}` as never) ? t(`reasons.${code}` as never) : code);
  const missingActionText = (code: string) => t(`missingActions.${code}` as never);
  const pendingReview = evidenceReview?.state === "pending";
  const reviewCoverage = evidenceReview?.coverage_summary ?? evidenceAcquisition?.coverage_summary ?? null;
  const reviewComparability = evidenceReview?.comparability ?? evidenceAcquisition?.comparability ?? null;
  const reviewReasons = evidenceReview?.reasons ?? evidenceAcquisition?.reasons ?? [];
  const reviewMissingActions = evidenceReview?.missing_actions ?? [];
  const candidates = evidenceReview?.supporting_candidates ?? [];

  return (
    <>
      {pendingReview && (
        <section className="mb-3" data-testid="evidence-review-pending" aria-live="polite">
          <p role="status" className="font-semibold">
            {t("evidence.pendingReview")}
          </p>
          {reviewMissingActions.length > 0 && (
            <div>
              <h5 className="font-semibold">{t("evidence.missingActionsTitle")}</h5>
              <ul className="sizing-note-list">
                {reviewMissingActions.map((action) => (
                  <li key={action}>{missingActionText(action)}</li>
                ))}
              </ul>
            </div>
          )}
          {reviewReasons.length > 0 && (
            <div>
              <h5 className="font-semibold">{t("evidence.reasonsTitle")}</h5>
              <ul className="sizing-note-list">
                {reviewReasons.map((reason) => (
                  <li key={reason}>{reasonText(reason)}</li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
      {reviewCoverage && (
        <section className="mb-3" data-testid="evidence-coverage-summary">
          <h5 className="font-semibold">{t("evidence.coverageTitle")}</h5>
          <p>
            {t("evidence.coverageSummary", {
              publisher: reviewCoverage.publisher ?? "—",
              edition: reviewCoverage.edition ?? "—",
              pages: reviewCoverage.page_count,
              conflicts: reviewCoverage.conflict_count,
            })}
          </p>
          <ul className="flex flex-wrap gap-3">
            {Object.entries(reviewCoverage.by_status).map(([status, count]) => (
              <li key={status}>
                {t(`status.${status}` as never)} · {count}
              </li>
            ))}
          </ul>
        </section>
      )}
      {reviewComparability && (
        <section className="mb-3" data-testid="evidence-comparability">
          <h5 className="font-semibold">{t("evidence.comparabilityTitle")}</h5>
          <p role="status">
            {t(`evidence.comparabilityStatus.${reviewComparability.status}` as never)}
            {reviewComparability.gaps.size_gap_pct !== undefined &&
              ` · ${t("evidence.sizeGap", { gap: reviewComparability.gaps.size_gap_pct })}`}
            {reviewComparability.gaps.cagr_gap_pct_points !== undefined &&
              ` · ${t("evidence.cagrGap", { gap: reviewComparability.gaps.cagr_gap_pct_points })}`}
          </p>
          <ul className="sizing-note-list">
            {reviewComparability.checks.map((check) => (
              <li key={check.key}>
                {t(`evidence.comparabilityCheck.${check.key}` as never)}:{" "}
                {t(
                  `evidence.comparabilityCheckState.${
                    check.comparable === true ? "yes" : check.comparable === false ? "no" : "unknown"
                  }` as never,
                )}
                {check.internal || check.external ? ` (${check.internal ?? "—"} / ${check.external ?? "—"})` : ""}
                {check.reason ? ` · ${reasonText(check.reason)}` : ""}
              </li>
            ))}
          </ul>
          {reviewComparability.conflicts.length > 0 && (
            <ul className="sizing-note-list">
              {reviewComparability.conflicts.map((conflict) => (
                <li key={`${conflict.kind}:${conflict.detail_key}`} role="note">
                  {t(`evidence.conflict.${conflict.detail_key}` as never, { gap: conflict.value } as never)}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      {candidates.length > 0 && (
        <section className="mb-3" data-testid="supporting-candidates">
          <h5 className="font-semibold">{t("evidence.candidatesTitle")}</h5>
          <ul className="sizing-note-list">
            {candidates.map((candidate, index) => (
              <li key={candidate.candidate_key}>
                <a href={candidate.candidate.source_url} target="_blank" rel="noreferrer" className="underline">
                  {candidate.candidate.source_label}
                </a>{" "}
                · {candidate.candidate.geography} · {candidate.candidate.reference_year} ·{" "}
                {t(`evidence.candidateOrigin.${candidate.origin}` as never)}
                <span className="block text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                  {renderMarkers(candidate.rationale, tr)}
                </span>
                {canReview && industryId && !acceptedCandidates[candidate.candidate_key] && (
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    disabled={busy}
                    onClick={() => void onAcceptCandidate(index)}
                  >
                    {t("evidence.acceptCandidate")}
                  </button>
                )}
                {acceptedCandidates[candidate.candidate_key] && (
                  <span className="status-chip status-green" role="status">
                    {t("evidence.acceptedCandidate")}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
