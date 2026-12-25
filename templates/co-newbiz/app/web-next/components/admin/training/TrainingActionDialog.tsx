"use client";

// Remove / reset confirmation dialog for /admin/training. Both mutations are
// destructive and require the typed scenario id plus admin password re-auth.
// Remove keeps the dialog open to show the deleted/retained/revoked summary;
// reset hands the new run + one-time credentials to the parent credentials modal.
import { useTranslations } from "next-intl";
import { useId, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { api } from "../../../lib/api.ts";
import { useModalFocus } from "../../../lib/use-modal-focus.ts";
import { type TrainingScenarioAdmin, sortedCountEntries } from "../../../lib/training/admin-ui.ts";
import type { TrainingRemoveSummary, TrainingResetResult } from "../../../lib/training/types.ts";
import { useApiErrorText } from "./useApiErrorText.ts";

const small = "text-[length:var(--fs-caption)]";
const muted = "text-[color:var(--muted-fg)]";

export function TrainingActionDialog({
  mode,
  scenario,
  onClose,
  onRemoveSuccess,
  onResetSuccess,
}: {
  mode: "remove" | "reset";
  scenario: TrainingScenarioAdmin;
  onClose: () => void;
  onRemoveSuccess: (summary: TrainingRemoveSummary) => void;
  onResetSuccess: (result: TrainingResetResult) => void;
}) {
  const t = useTranslations("admin.training");
  const tc = useTranslations("common");
  const errorText = useApiErrorText();
  const uid = useId().replace(/:/g, "");

  const [confirmText, setConfirmText] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removeSummary, setRemoveSummary] = useState<TrainingRemoveSummary | null>(null);

  const close = () => {
    if (!busy) onClose();
  };
  const { panelRef, onKeyDown } = useModalFocus(close);

  const runSeq = scenario.active_run?.run_seq ?? scenario.latest_run?.run_seq ?? 0;
  const isRemove = mode === "remove";
  const confirmMismatch = confirmText.length > 0 && confirmText !== scenario.id;
  const canSubmit = !busy && confirmText === scenario.id && password.length > 0;
  const titleId = `${uid}-action-title`;
  const mismatchId = `${uid}-confirm-mismatch`;
  const passwordHintId = `${uid}-password-hint`;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      if (isRemove) {
        const res = await api.post<TrainingRemoveSummary>("/api/admin/training/remove", {
          scenarioId: scenario.id,
          password,
          confirm_scenario_id: confirmText,
        });
        setPassword("");
        setConfirmText("");
        setRemoveSummary(res.data);
        onRemoveSuccess(res.data);
      } else {
        const res = await api.post<TrainingResetResult>("/api/admin/training/reset", {
          scenarioId: scenario.id,
          password,
          confirm_scenario_id: confirmText,
        });
        setPassword("");
        setConfirmText("");
        onResetSuccess(res.data);
      }
    } catch (err) {
      setPassword("");
      setError(errorText(err, isRemove ? t("action.removeFailed") : t("action.resetFailed")));
    } finally {
      setBusy(false);
    }
  }

  const deletedRows = removeSummary ? sortedCountEntries(removeSummary.deleted) : [];
  const immutableRows = removeSummary ? sortedCountEntries(removeSummary.retained.immutable_retained) : [];
  const revokedRows = removeSummary ? sortedCountEntries(removeSummary.retained.revoked_retained) : [];

  return createPortal(
    // biome-ignore lint/a11y/noStaticElementInteractions: modal-backdrop pattern shared with crud.tsx (Esc/Tab handled by useModalFocus)
    <div className="modal-backdrop" onClick={close} role="presentation" onKeyDown={onKeyDown}>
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
            {isRemove ? t("action.removeTitle") : t("action.resetTitle")} · {scenario.id}
          </h2>
        </div>

        {removeSummary ? (
          <div className="grid gap-3 mt-2">
            <p role="status" className="m-0 text-[color:var(--green-fg)]">
              {t("action.removeDoneTitle")}
              {removeSummary.noop ? ` — ${t("action.removeNoop")}` : ""}
            </p>
            <section aria-labelledby={`${uid}-deleted-heading`} className="grid gap-1">
              <h3 id={`${uid}-deleted-heading`} className="m-0">
                {t("action.removeDeletedHeading")} —{" "}
                {t("action.removeDeletedTotal", { total: removeSummary.deleted_total })}
              </h3>
              {deletedRows.length > 0 && (
                <ul className={`${small} m-0 pl-5`}>
                  {deletedRows.map(([table, count]) => (
                    <li key={table}>
                      <code className="font-mono">{table}</code>: {count}
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section aria-labelledby={`${uid}-retained-heading`} className="grid gap-1">
              <h3 id={`${uid}-retained-heading`} className="m-0">
                {t("action.removeRetainedHeading")}
              </h3>
              <ul className={`${small} m-0 pl-5`}>
                <li>{t("action.removeRetainedImmutable", { count: removeSummary.retained.immutable_total })}</li>
                <li>{t("action.removeRetainedRevoked", { count: removeSummary.retained.revoked_total })}</li>
                <li>{t("action.removeAccountsDisabled", { count: removeSummary.accounts_disabled.length })}</li>
                <li>{t("action.removeGrantsRevoked", { count: removeSummary.grants_revoked })}</li>
                <li>{t("action.removeMembershipsRevoked", { count: removeSummary.memberships_revoked })}</li>
                <li>{t("action.removeFk", { count: removeSummary.fk_violations })}</li>
                {removeSummary.backup_ref && <li>{t("action.removeBackupRef", { ref: removeSummary.backup_ref })}</li>}
              </ul>
              {immutableRows.length > 0 && (
                <details className={`${small} ${muted}`}>
                  <summary>{t("action.removeImmutableBreakdown")}</summary>
                  <ul className="m-0 mt-1 pl-5">
                    {immutableRows.map(([table, count]) => (
                      <li key={table}>
                        <code className="font-mono">{table}</code>: {count}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {revokedRows.length > 0 && (
                <details className={`${small} ${muted}`}>
                  <summary>{t("action.removeRevokedBreakdown")}</summary>
                  <ul className="m-0 mt-1 pl-5">
                    {revokedRows.map(([table, count]) => (
                      <li key={table}>
                        <code className="font-mono">{table}</code>: {count}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {removeSummary.accounts_disabled.length > 0 && (
                <details className={`${small} ${muted}`}>
                  <summary>{t("action.removeAccountsList")}</summary>
                  <ul className="m-0 mt-1 pl-5">
                    {removeSummary.accounts_disabled.map((userId) => (
                      <li key={userId}>
                        <code className="font-mono">{userId}</code>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </section>
            <div className="flex justify-end mt-2">
              <button type="button" className="btn-ghost" onClick={close}>
                {tc("close")}
              </button>
            </div>
          </div>
        ) : (
          <form
            className="grid gap-3 mt-2"
            aria-label={isRemove ? t("action.removeTitle") : t("action.resetTitle")}
            noValidate
            onSubmit={(e) => {
              void submit(e);
            }}
          >
            <p className={`${small} ${muted} m-0`}>
              {isRemove ? t("action.removeIntro", { seq: runSeq }) : t("action.resetIntro", { seq: runSeq })}
            </p>
            {error && (
              <p role="alert" className="m-0 text-[length:var(--fs-body)] text-[color:var(--red-fg)]">
                {error}
              </p>
            )}
            <div className="stack-form-row">
              <label htmlFor={`${uid}-confirm`}>{t("confirm.scenarioLabel", { id: scenario.id })}</label>
              <input
                id={`${uid}-confirm`}
                name="confirm_scenario_id"
                className="sizing-new-input"
                autoComplete="off"
                spellCheck={false}
                value={confirmText}
                disabled={busy}
                aria-invalid={confirmMismatch}
                aria-describedby={confirmMismatch ? mismatchId : undefined}
                onChange={(e) => setConfirmText(e.target.value)}
              />
              {confirmMismatch && (
                <p id={mismatchId} className="m-0 text-[length:var(--fs-caption)] text-[color:var(--red-fg)]">
                  {t("confirm.mismatch")}
                </p>
              )}
            </div>
            <div className="stack-form-row">
              <label htmlFor={`${uid}-password`}>{t("confirm.passwordField")}</label>
              <input
                id={`${uid}-password`}
                name="password"
                type="password"
                className="sizing-new-input"
                autoComplete="current-password"
                value={password}
                disabled={busy}
                aria-describedby={passwordHintId}
                onChange={(e) => setPassword(e.target.value)}
              />
              <p id={passwordHintId} className={`${small} ${muted} m-0`}>
                {t("confirm.passwordHint")}
              </p>
            </div>
            <div className="flex flex-wrap justify-end gap-2 mt-2">
              <button type="button" className="btn-ghost" disabled={busy} onClick={close}>
                {tc("cancel")}
              </button>
              <button type="submit" className={isRemove ? "btn-danger" : "btn-primary"} disabled={!canSubmit}>
                {busy
                  ? isRemove
                    ? t("action.removing")
                    : t("action.resetting")
                  : isRemove
                    ? t("action.removeButton")
                    : t("action.resetButton")}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body,
  );
}
