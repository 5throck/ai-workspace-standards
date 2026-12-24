"use client";

// S1 pinning action views — human waiver form and correction unpin controls
// (design 2026-12-14-s1-single-source-pinning §10.3 / §8.3).
import { useState } from "react";
import { api, ApiError } from "../../../lib/api.ts";
import type { SourcePinningPayload } from "../../../lib/market-sizing.ts";
import { useTranslations } from "next-intl";

export function WaiverPanel({
  analysisId,
  pinning,
  canAct,
  now,
}: {
  analysisId: string | null;
  pinning: SourcePinningPayload | null | undefined;
  canAct: boolean;
  now?: number;
}) {
  const ts = useTranslations("market.sizing");
  const [reason, setReason] = useState("");
  const [decId, setDecId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  if (!pinning) return null;
  const waiver = pinning.waiver;
  const expired = Boolean(waiver?.expiresAt && Date.parse(waiver.expiresAt) < (now ?? Date.now()));
  const needsWaiver = pinning.state === "degraded";
  if (!waiver && !needsWaiver) return null;
  async function submit() {
    if (!analysisId) return;
    if (!reason.trim() || !decId.trim()) {
      setError(ts("waiver.required"));
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api.post(`/api/market-overview/analyses/${encodeURIComponent(analysisId)}/waivers`, {
        reason: reason.trim(),
        decId: decId.trim(),
        scope: "source_coherence",
        subjectKey: `analysis:${analysisId}`,
      });
      setNotice(ts("waiver.created"));
      setReason("");
      setDecId("");
    } catch (err) {
      setError(err instanceof Error ? err.message : ts("waiver.failed"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mt-2" data-testid="waiver-panel">
      {waiver && (
        <p className="mb-1 text-[length:var(--fs-caption)]" data-testid="waiver-record-line">
          <span className={`status-chip ${expired ? "status-not-started" : "status-info"}`}>
            {expired ? ts("waiver.expired") : ts("waiver.record")}
          </span>{" "}
          {waiver.reason} ({waiver.decId})
        </p>
      )}
      {needsWaiver && canAct && analysisId && (
        <div className="flex flex-wrap items-end gap-2" data-testid="waiver-form">
          <label className="flex flex-col gap-0.5 text-[length:var(--fs-caption)]">
            <span>{ts("waiver.reason")}</span>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={ts("waiver.reasonPlaceholder")}
              className="sizing-new-input sizing-new-input-sm"
            />
          </label>
          <label className="flex flex-col gap-0.5 text-[length:var(--fs-caption)]">
            <span>{ts("waiver.decId")}</span>
            <input
              value={decId}
              onChange={(e) => setDecId(e.target.value)}
              className="sizing-new-input sizing-new-input-sm"
            />
          </label>
          <button type="button" className="btn-ghost btn-sm" disabled={busy} onClick={() => void submit()}>
            {ts("waiver.create")}
          </button>
          {error && (
            <p role="alert" className="text-[length:var(--fs-caption)] text-[color:var(--red-fg)] m-0">
              {error}
            </p>
          )}
          {notice && (
            <p role="status" className="text-[length:var(--fs-caption)] text-[color:var(--green-fg)] m-0">
              {notice}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** Correction unpin UI (design §10.3, D-8, R-13/R-15): keep-pinning is the
 *  default and anchor changes are rejected with PIN_ANCHOR_MISMATCH; an
 *  explicit unpin requires confirm + a mandatory reason (400
 *  unpin_reason_required). The server is the final judge — this surfaces the
 *  422/400 code text as an alert. */
export function CorrectionUnpinControls({
  analysisId,
  baseVersionNo,
  canCurate,
}: {
  analysisId: string | null;
  baseVersionNo: number | null;
  canCurate: boolean;
}) {
  const ts = useTranslations("market.sizing");
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  if (!analysisId || baseVersionNo === null || !canCurate) return null;
  async function submit() {
    const at = baseVersionNo as number;
    if (!reason.trim()) {
      setError(ts("errors.unpinReasonRequired"));
      return;
    }
    if (!confirmed) {
      setError(ts("pinning.unpin.confirmRequired"));
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api.post(`/api/market-overview/analyses/${encodeURIComponent(analysisId as string)}/corrections`, {
        base_version_no: at,
        reason: reason.trim(),
        changes: [],
        mode: "unpin",
        confirm: true,
      });
      setNotice(ts("pinning.unpin.success"));
      setReason("");
      setConfirmed(false);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === "unpin_reason_required") setError(ts("errors.unpinReasonRequired"));
        else if (err.code === "matrix_inconsistent") setError(`${ts("errors.matrixInconsistent")} ${err.message}`);
        else setError(err.message);
      } else {
        setError(err instanceof Error ? err.message : ts("pinning.unpin.failed"));
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mt-3 sizing-grade-card" data-testid="correction-unpin">
      <h4 className="text-[length:var(--fs-body)] mb-1">{ts("pinning.unpin.title")}</h4>
      <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-2">
        {ts("errors.pinAnchorMismatch")}
      </p>
      <label className="block text-[length:var(--fs-caption)] mb-1">
        <span className="block mb-1">{ts("pinning.unpin.reason")}</span>
        <textarea
          rows={2}
          className="sizing-new-input w-full"
          value={reason}
          placeholder={ts("pinning.unpin.reasonPlaceholder")}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      <label className="flex items-center gap-1 text-[length:var(--fs-caption)] mb-2">
        <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
        {ts("pinning.unpin.confirm")}
      </label>
      {error && (
        <p role="alert" className="text-[color:var(--red-fg)] text-[length:var(--fs-caption)] mb-1">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="text-[color:var(--green-fg)] text-[length:var(--fs-caption)] mb-1">
          {notice}
        </p>
      )}
      <button type="button" className="btn-ghost btn-sm" disabled={busy} onClick={() => void submit()}>
        {ts("pinning.unpin.submit")}
      </button>
    </div>
  );
}
