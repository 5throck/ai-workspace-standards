"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { api } from "../../../lib/api.ts";
import { EvidenceReviewSummary } from "./EvidenceReviewSummary.tsx";
import { proseT } from "../../../lib/localization/prose.ts";
import { renderProseMarkers } from "../../../lib/localization/prose-ui.ts";
import { renderMarkers } from "../../../lib/markers.ts";
import type { EvidenceAcquisitionMetadata, EvidenceTier } from "../../../lib/s1-evidence-acquisition.ts";
import type { EvidenceReviewView } from "../../../lib/s1-evidence-review-store.ts";
import type { PublisherSeriesEvidence } from "../../../lib/s1-publisher-series.ts";
import type {
  getPublisherEvidenceRun,
  listPublisherEvidenceDrafts,
  listPublisherEvidenceRuns,
} from "../../../lib/s1-publisher-evidence-store.ts";

type EvidenceRun = NonNullable<ReturnType<typeof getPublisherEvidenceRun>>;
type EvidenceDraft = ReturnType<typeof listPublisherEvidenceDrafts>[number];
type RunList = ReturnType<typeof listPublisherEvidenceRuns>;

export function PublisherSeriesReview({
  analysisId,
  industryId,
  canReview,
  reviewedRunId,
  evidenceReview,
  evidenceTier,
  evidenceAcquisition,
  onRequestRerun,
  onPublished,
}: {
  analysisId: string;
  industryId?: string;
  canReview: boolean;
  reviewedRunId?: string;
  evidenceReview?: EvidenceReviewView | null;
  evidenceTier?: EvidenceTier;
  evidenceAcquisition?: EvidenceAcquisitionMetadata | null;
  onRequestRerun?: () => void;
  onPublished?: () => void;
}) {
  const t = useTranslations("stages.s1.publisherSeries");
  const tp = useTranslations("stages.s1.sizingMarketTabs");
  const tRoot = useTranslations();
  const [url, setUrl] = useState("");
  const [run, setRun] = useState<EvidenceRun | null>(null);
  const [runs, setRuns] = useState<RunList>([]);
  const [drafts, setDrafts] = useState<EvidenceDraft[]>([]);
  const [draftText, setDraftText] = useState("");
  const [reviewReason, setReviewReason] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [published, setPublished] = useState<number | null>(null);
  const [acceptedCandidates, setAcceptedCandidates] = useState<Record<string, string>>({});
  const endpoint = `/api/market-overview/analyses/${encodeURIComponent(analysisId)}/search-assist/publisher-series`;
  const tier: EvidenceTier = evidenceTier ?? evidenceAcquisition?.tier ?? "legacy_unknown";
  const pendingReview = evidenceReview?.state === "pending";

  async function perform(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : t("failed"));
    } finally {
      setBusy(false);
    }
  }

  function selectRun(value: EvidenceRun, items: EvidenceDraft[]) {
    setRun(value);
    setDrafts(items);
    setDraftText("");
    setReviewReason("");
    setAcknowledged(false);
    setPublished(null);
  }

  async function inspect() {
    if (!url.trim()) return;
    await perform(async () => {
      const response = await api.post<{ run: EvidenceRun }>(endpoint, { url: url.trim() });
      await openRun(response.data.run.id);
    });
  }

  async function openRun(id: string) {
    const response = await api.get<{ run: EvidenceRun; drafts: EvidenceDraft[] }>(
      `${endpoint}?run_id=${encodeURIComponent(id)}`,
    );
    selectRun(response.data.run, response.data.drafts);
  }

  function updateDraft(next: EvidenceDraft) {
    setDrafts((current) => [next, ...current.filter((entry) => entry.id !== next.id)]);
  }

  async function stageDraft() {
    if (!run || !draftText.trim()) return;
    await perform(async () => {
      let model: unknown;
      try {
        model = JSON.parse(draftText);
      } catch {
        setError(t("invalidModel"));
        return;
      }
      const result = await api.post<{ draft: EvidenceDraft }>(`${endpoint}/${run.id}/review`, {
        sourced_regional_model: model,
      });
      updateDraft(result.data.draft);
    });
  }

  async function decide(draft: EvidenceDraft, decision: "approved" | "rejected") {
    if (!run || !reviewReason.trim()) return;
    await perform(async () => {
      const result = await api.patch<{ draft: EvidenceDraft }>(`${endpoint}/${run.id}/review`, {
        draft_id: draft.id,
        model_digest: draft.model_digest,
        decision,
        reason: reviewReason.trim(),
        acknowledge_evidence_limits: acknowledged,
      });
      updateDraft(result.data.draft);
      setReviewReason("");
      setAcknowledged(false);
    });
  }

  async function publish(draft: EvidenceDraft) {
    await perform(async () => {
      const result = await api.post<{ version_no: number }>(
        `/api/market-overview/analyses/${encodeURIComponent(analysisId)}/seed`,
        { sourced_regional_model: draft.model },
      );
      setPublished(result.data.version_no);
      onPublished?.();
    });
  }

  async function acceptCandidate(candidateIndex: number) {
    const candidate = evidenceReview?.supporting_candidates?.[candidateIndex];
    if (!candidate || !industryId) return;
    await perform(async () => {
      const result = await api.post<{ source: { id: string } }>(
        `/api/market-overview/industry/${encodeURIComponent(industryId)}/supporting-sources`,
        candidate.candidate,
      );
      setAcceptedCandidates((current) => ({
        ...current,
        [candidate.candidate_key]: result.data.source.id,
      }));
    });
  }

  return (
    <details className="market-section" data-testid="publisher-series-review" open={pendingReview || undefined}>
      <summary className="font-medium">{t("title")}</summary>
      <div className="my-2 flex flex-wrap items-center gap-2" data-testid="evidence-tier-badge">
        <span
          className={`status-chip ${
            tier === "standard" ? "status-green" : tier === "limited" ? "status-amber" : "status-not-started"
          }`}
        >
          {t(`tier.${tier}`)}
        </span>
        {tier === "legacy_unknown" && (
          <span className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
            {t("evidence.legacyNotice")}
          </span>
        )}
        {tier === "limited" && (
          <span className="text-[length:var(--fs-caption)] text-[color:var(--amber-fg)]" role="status">
            {t("evidence.limitedNotice")}
          </span>
        )}
        {canReview && onRequestRerun && (tier === "legacy_unknown" || tier === "limited") && (
          <button type="button" className="btn-ghost btn-sm" onClick={onRequestRerun}>
            {t("evidence.standardRerun")}
          </button>
        )}
      </div>
      <EvidenceReviewSummary
        evidenceReview={evidenceReview}
        evidenceAcquisition={evidenceAcquisition}
        canReview={canReview}
        industryId={industryId}
        busy={busy}
        onAcceptCandidate={acceptCandidate}
        acceptedCandidates={acceptedCandidates}
      />
      <p className="my-2">{t("pilot")}</p>
      {canReview && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void inspect();
          }}
        >
          <label className="flex flex-col gap-1">
            {t("url")}
            <input
              type="url"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              className="sizing-new-input"
              required
            />
          </label>
          <button type="submit" className="btn-ghost btn-sm" disabled={busy || !url.trim()}>
            {t(busy ? "running" : "inspect")}
          </button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      <button
        type="button"
        className="btn-ghost btn-sm"
        disabled={busy}
        onClick={() =>
          void perform(async () => {
            const response = await api.get<{ runs: RunList }>(endpoint);
            setRuns(response.data.runs);
          })
        }
      >
        {t("loadRuns")}
      </button>
      {reviewedRunId && (
        <button
          type="button"
          className="btn-ghost btn-sm"
          disabled={busy}
          onClick={() => void perform(() => openRun(reviewedRunId))}
        >
          {t("openReviewedEvidence")}
        </button>
      )}
      <ul className="sizing-note-list">
        {runs.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              className="underline"
              disabled={busy}
              onClick={() => void perform(() => openRun(item.id))}
            >
              {t("storedRun", { base: item.base_version_no, created: item.created_at })}
            </button>
          </li>
        ))}
      </ul>
      {run && (
        <>
          <PublisherSeriesResults result={run.evidence} />
          {canReview && (
            <>
              <label className="mt-2 block">
                {t("modelPayload")}
                <textarea
                  value={draftText}
                  onChange={(event) => setDraftText(event.target.value)}
                  rows={4}
                  className="block w-full"
                />
              </label>
              <button
                type="button"
                className="btn-ghost btn-sm"
                disabled={busy || !draftText.trim()}
                onClick={() => void stageDraft()}
              >
                {t("stageDraft")}
              </button>
            </>
          )}
          {canReview && drafts.some((draft) => !draft.decision) && (
            <div className="mt-2">
              <label className="block">
                {t("decisionReason")}
                <textarea
                  value={reviewReason}
                  onChange={(event) => setReviewReason(event.target.value)}
                  className="block w-full"
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={acknowledged}
                  onChange={(event) => setAcknowledged(event.target.checked)}
                />{" "}
                {t("acknowledge")}
              </label>
            </div>
          )}
          <ul className="sizing-note-list">
            {drafts.map((draft) => (
              <li key={draft.id}>
                <strong>
                  {draft.preview.industry} · {t(draft.decision ?? "pending")}
                </strong>
                <p>
                  {t("previewTotal", {
                    base: draft.preview.baseline_usd_b.toFixed(4),
                    year: draft.preview.projection_year,
                    target: draft.preview.projected_usd_b.toFixed(4),
                  })}
                </p>
                {draft.preview.reconciliation && (
                  <div className="text-[length:var(--fs-caption)]" data-testid="publisher-reconciliation">
                    <p>
                      <strong>{t("reconciliationTitle")}</strong>{" "}
                      {t("reconciliationSummary", {
                        year: draft.preview.reconciliation.normalization_year,
                        worldBase: draft.preview.reconciliation.world.base_usd_b.toFixed(2),
                        worldForecast: draft.preview.reconciliation.world.forecast_usd_b.toFixed(2),
                        regionForecast: draft.preview.reconciliation.regions.forecast_sum_usd_b.toFixed(2),
                        segmentForecast: draft.preview.reconciliation.segments.forecast_sum_usd_b.toFixed(2),
                      })}
                    </p>
                    {draft.preview.reconciliation.regions.entries.map((entry) => (
                      <p key={entry.code}>
                        {entry.label}: {tp(`provenanceKind.${entry.base_provenance.kind}`)} /{" "}
                        {tp(`provenanceKind.${entry.growth_provenance.kind}`)}
                      </p>
                    ))}
                    {draft.preview.reconciliation.adjustments.length > 0 && (
                      <ul className="sizing-note-list">
                        {draft.preview.reconciliation.adjustments.map((adjustment) => (
                          <li key={`${adjustment.kind}-${adjustment.detail}`}>{adjustment.detail}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
                <details>
                  <summary>{t("draftDetails")}</summary>
                  <ul>
                    {draft.preview.regions.map((region) => (
                      <li key={region.code}>
                        {region.label} · {region.baseline_usd_b.toFixed(4)} → {region.projected_usd_b.toFixed(4)} USD B
                      </li>
                    ))}
                    {draft.preview.limitations.map((limit) => (
                      <li key={typeof limit === "string" ? limit : `${limit.code}:${JSON.stringify(limit.params)}`}>
                        {renderProseMarkers(limit, proseT(tRoot), tRoot)}
                      </li>
                    ))}
                  </ul>
                  <pre className="overflow-auto">{JSON.stringify(draft.model, null, 2)}</pre>
                </details>
                {draft.decision_reason && <p>{renderMarkers(draft.decision_reason, tRoot)}</p>}
                {canReview && !draft.decision && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className="btn-ghost btn-sm"
                      disabled={busy || !reviewReason.trim() || !acknowledged}
                      onClick={() => void decide(draft, "approved")}
                    >
                      {t("approve")}
                    </button>
                    <button
                      type="button"
                      className="btn-ghost btn-sm"
                      disabled={busy || !reviewReason.trim()}
                      onClick={() => void decide(draft, "rejected")}
                    >
                      {t("reject")}
                    </button>
                  </div>
                )}
                {canReview && draft.decision === "approved" && (
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    disabled={busy || published !== null}
                    onClick={() => void publish(draft)}
                  >
                    {t("publish")}
                  </button>
                )}
              </li>
            ))}
          </ul>
          {published !== null && <p role="status">{t("published", { version: published })}</p>}
        </>
      )}
    </details>
  );
}

export function PublisherSeriesResults({ result }: { result: PublisherSeriesEvidence }) {
  const t = useTranslations("stages.s1.publisherSeries");
  const counts = result.pages.reduce<Record<string, number>>((output, page) => {
    output[page.status] = (output[page.status] ?? 0) + 1;
    return output;
  }, {});

  return (
    <section data-testid="publisher-series-results" className="mt-3">
      <h4>
        {result.publisher} · {result.edition}
      </h4>
      <p role="status">{t(result.status === "partial" ? "partial" : "reviewRequired")}</p>
      <p>{t("pilotScope", { count: result.pages.length, budget: result.page_budget })}</p>
      {result.limits_hit.map((limit) => (
        <p key={limit}>{t(`limits.${limit}`)}</p>
      ))}
      <ul className="flex flex-wrap gap-3">
        {Object.entries(counts).map(([status, count]) => (
          <li key={status}>
            {t(`status.${status}`)} · {count}
          </li>
        ))}
      </ul>
      <ul className="sizing-note-list mt-2">
        {result.pages.map((page) => (
          <li key={page.url}>
            <details>
              <summary>
                {page.geography} · {t(`level.${page.level}`)} · {t(`status.${page.status}`)}
              </summary>
              <a href={page.url} target="_blank" rel="noreferrer" className="underline">
                {page.title ?? page.url}
              </a>
              {page.reason && <span className="block">{page.reason}</span>}
              {page.possible_conflicts?.map((conflict) => (
                <div key={conflict.table} className="mt-2">
                  <strong>{t(conflict.basis === "same_unit" ? "conflict" : "possibleConflict")}</strong>
                  <p>{conflict.overview}</p>
                  <p>{conflict.table}</p>
                </div>
              ))}
              {page.overview_excerpts.map((excerpt) => (
                <blockquote key={excerpt} className="mt-1">
                  {excerpt}
                </blockquote>
              ))}
              {page.listed_tables.map((line) => (
                <p key={line}>{line}</p>
              ))}
              {page.tables.map((table) => (
                <section key={table.locator} className="mt-2 overflow-x-auto">
                  <h5>
                    {t("rawTable")} · {table.locator}
                  </h5>
                  <pre>{[table.header, ...table.rows].join("\n")}</pre>
                  {table.truncated && <p>{t("truncated")}</p>}
                </section>
              ))}
            </details>
          </li>
        ))}
      </ul>
    </section>
  );
}
