"use client";

// Accessible alert dialog for retiring a legacy incomplete external reference
// (design 2026-12-15-s1-reference-horizon-legacy-retirement §4, D-7).
// Explicit human action only: no auto-supersede, Escape/cancel writes nothing.
import { useEffect, useId, useRef } from "react";
import { useTranslations } from "next-intl";
import { useModalFocus } from "../../../lib/use-modal-focus.ts";
import type { LegacyReferenceField } from "./legacy-reference.ts";
import { joinLegacyMissingFields } from "./legacy-reference.ts";

export function LegacyReferenceAlertDialog({
  open,
  referenceLabel,
  missingFields,
  busy,
  error,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  referenceLabel: string;
  missingFields: LegacyReferenceField[];
  busy: boolean;
  error: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations("stages.s1.useMarketLinking");
  const tc = useTranslations("common");
  const uid = useId();
  const titleId = `${uid}-legacy-reference-title`;
  const descriptionId = `${uid}-legacy-reference-description`;
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const requestCancel = () => {
    if (busy) return;
    onCancel();
  };
  const { panelRef, onKeyDown } = useModalFocus<HTMLDivElement>(requestCancel, open);

  // Initial focus goes to the dialog title, not the destructive action button
  // (design §4.1) — the person must read the alert before explicitly clicking.
  useEffect(() => {
    if (!open) return;
    titleRef.current?.focus({ preventScroll: true });
  }, [open]);

  if (!open) return null;
  const missingLabel = joinLegacyMissingFields(missingFields, t);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: shared modal-backdrop pattern; Escape/Tab are handled by useModalFocus
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={() => {
        if (!busy) onCancel();
      }}
      onKeyDown={onKeyDown}
    >
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: click only stops propagation to the backdrop */}
      <div
        ref={panelRef}
        className="modal-panel"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        data-testid="legacy-reference-alert-dialog"
        style={{ maxWidth: "min(90vw, 36rem)", width: "100%" }}
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id={titleId} ref={titleRef} tabIndex={-1} className="mb-2">
          {t("legacyReferenceAlertTitle")}
        </h2>
        <p id={descriptionId} className="text-[length:var(--fs-body)] text-[color:var(--fg)] mb-2">
          {t("legacyReferenceAlertBody", { reference: referenceLabel, missing: missingLabel })}
        </p>
        {error && (
          <p role="alert" className="text-[length:var(--fs-caption)] text-[color:var(--red-fg)] mb-2">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2 mt-3">
          <button type="button" className="btn-ghost btn-sm" disabled={busy} onClick={requestCancel}>
            {tc("cancel")}
          </button>
          <button
            type="button"
            className="btn-danger btn-sm"
            disabled={busy}
            aria-busy={busy || undefined}
            onClick={() => onConfirm()}
          >
            {busy ? t("legacyReferenceRetiring") : t("legacyReferenceRetireAndRerun")}
          </button>
        </div>
      </div>
    </div>
  );
}
