"use client";

// One-time credentials dialog for /admin/training. The credentials live only in
// this component's props/state while the modal is open — the parent clears its
// state on close, and nothing is written to persistent browser storage or logs.
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { createPortal } from "react-dom";
import { useModalFocus } from "../../../lib/use-modal-focus.ts";
import { buildCredentialsCsv, credentialsCsvFilename } from "../../../lib/training/admin-ui.ts";
import type { TrainingCredential } from "../../../lib/training/types.ts";
import { ColGroup } from "../../ui.tsx";
import { useTrainingLabels } from "./useTrainingLabels.ts";

const small = "text-[length:var(--fs-caption)]";
const muted = "text-[color:var(--muted-fg)]";
const CREDENTIAL_COL_PCT = [16, 27, 12, 10, 35] as const;

export interface TrainingCredentialsData {
  mode: "apply" | "reset";
  scenarioId: string;
  runSeq: number;
  credentials: TrainingCredential[];
  backupRef: string | null;
}

export function TrainingCredentialsDialog({ data, onClose }: { data: TrainingCredentialsData; onClose: () => void }) {
  const t = useTranslations("admin.training");
  const tc = useTranslations("common");
  const labels = useTrainingLabels();
  const uid = useId().replace(/:/g, "");
  const { panelRef, onKeyDown } = useModalFocus(onClose);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const titleId = `${uid}-credentials-title`;

  const headers = {
    persona: t("credentials.colPersona"),
    userId: t("credentials.colUserId"),
    role: t("credentials.colRole"),
    learnerNo: t("credentials.colLearnerNo"),
    password: t("credentials.colPassword"),
  };
  const csv = buildCredentialsCsv(data.credentials, headers);
  const adminRotated = data.credentials.some((cred) => cred.account_kind === "admin" || cred.persona_key === "admin");

  async function copyAll() {
    setCopyFailed(false);
    try {
      await navigator.clipboard.writeText(csv);
      setCopied(true);
    } catch {
      setCopied(false);
      setCopyFailed(true);
    }
  }

  function downloadCsv() {
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = credentialsCsvFilename(data.scenarioId, data.runSeq);
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  return createPortal(
    // biome-ignore lint/a11y/noStaticElementInteractions: modal-backdrop pattern shared with crud.tsx (Esc/Tab handled by useModalFocus)
    <div className="modal-backdrop" onClick={onClose} role="presentation" onKeyDown={onKeyDown}>
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: click only stops propagation to the backdrop; keyboard handled on the backdrop */}
      <div
        ref={panelRef}
        className="modal-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <h2 id={titleId} className="m-0">
            {t("credentials.title")}
          </h2>
        </div>

        <p role="status" className="mt-2 mb-2 text-[length:var(--fs-body)] font-semibold">
          {data.mode === "apply"
            ? t("credentials.applySummary", { scenario: data.scenarioId, seq: data.runSeq })
            : t("credentials.resetSummary", { scenario: data.scenarioId, seq: data.runSeq })}
        </p>

        <div
          role="note"
          className="rounded-lg border border-[color:var(--amber-border)] bg-[color:var(--amber-bg)] px-3 py-2 text-[length:var(--fs-caption)] text-[color:var(--amber-fg)]"
        >
          <p className="m-0 font-semibold">{t("credentials.warning")}</p>
          {adminRotated && <p className="m-0 mt-1">{t("credentials.adminRotated")}</p>}
          <p className="m-0 mt-1">{t("credentials.noStoreNote")}</p>
        </div>

        {/* biome-ignore lint/a11y/useSemanticElements: scrollable-region-focusable (axe) needs the focusable scroll region; a <section> landmark per table is not wanted here. */}
        {/* biome-ignore lint/a11y/noNoninteractiveTabindex: same axe rule — keyboard users must be able to scroll the table region. */}
        <div className="table-scroll mt-3" role="region" aria-label={t("credentials.title")} tabIndex={0}>
          <table className="data-table list-table table-fixed-pct tmin-56">
            <caption className="sr-only">{t("credentials.title")}</caption>
            <ColGroup widths={CREDENTIAL_COL_PCT} />
            <thead>
              <tr>
                <th scope="col">{t("credentials.colPersona")}</th>
                <th scope="col">{t("credentials.colUserId")}</th>
                <th scope="col">{t("credentials.colRole")}</th>
                <th scope="col" className="text-right">
                  {t("credentials.colLearnerNo")}
                </th>
                <th scope="col">{t("credentials.colPassword")}</th>
              </tr>
            </thead>
            <tbody>
              {data.credentials.map((cred) => (
                <tr key={cred.user_id}>
                  <td>{labels.persona(cred.persona_key)}</td>
                  <td>
                    <code className={`font-mono ${small} break-all`}>{cred.user_id}</code>
                  </td>
                  <td>{labels.role(cred.role)}</td>
                  <td className="text-right tabular-nums">{cred.learner_no ?? "—"}</td>
                  <td>
                    <code className={`font-mono ${small} break-all`}>{cred.temporary_password}</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center gap-2 mt-3">
          <button type="button" className="btn-ghost btn-sm" onClick={() => void copyAll()}>
            {t("credentials.copyAll")}
          </button>
          <button type="button" className="btn-ghost btn-sm" onClick={downloadCsv}>
            {t("credentials.downloadCsv")}
          </button>
          {copied && (
            <span role="status" className={`${small} ${muted}`}>
              {t("credentials.copied")}
            </span>
          )}
          {copyFailed && (
            <span role="alert" className={`${small} text-[color:var(--red-fg)]`}>
              {t("credentials.copyFailed")}
            </span>
          )}
          {data.backupRef && (
            <span className={`${small} ${muted} min-w-0 break-all`}>
              {t("credentials.backupRef", { ref: data.backupRef })}
            </span>
          )}
        </div>

        <div className="flex justify-end mt-3">
          <button type="button" className="btn-primary" onClick={onClose}>
            {tc("close")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
