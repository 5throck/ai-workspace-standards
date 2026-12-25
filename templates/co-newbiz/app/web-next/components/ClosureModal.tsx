"use client";

// Closure modal (ADR-0152 §3.5, Wave F PR F-1). One modal for projects and
// opportunities: pick a closure type, see each type's blocking preconditions
// as text + icon (never color alone), supply the reason and learning capture,
// confirm. Closing is a HUMAN decision — the primary button says "close",
// never "approve", and the server rejects agent identities. Unmet
// preconditions keep submit disabled with the reason stated in text, and link
// to the place where the missing record is created.
import { useTranslations } from "next-intl";
import { CLOSURE_TYPE_KEY, TRANSITION_DECISION_KEY, closureRecordKeyOf } from "../lib/label-keys.ts";
import { localizeMessage } from "../lib/labels.ts";
import { useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { api } from "../lib/api.ts";
import { useModalFocus } from "../lib/use-modal-focus.ts";

export type ClosureEntity = "project" | "opportunity";
type ClosureType =
  "killed_at_gate" | "withdrawn" | "graduated_to_core" | "divested" | "killed_with_learning" | "dropped";

interface MissingRecord {
  record: string;
  message: string;
}
interface TypePreconditions {
  satisfied: boolean;
  missing: MissingRecord[];
  requires_learning_capture: boolean;
  min_reason_length: number;
}

// i18n (T3-6): the type name resolves through common.closureType.* and the hint through
// common.closureType.hint* at render; hints that quote a transition term take it as {transition}.
const TYPE_HINT_KEY: Record<ClosureType, string> = {
  killed_at_gate: "common.closureType.hintKilledAtGate",
  withdrawn: "common.closureType.hintWithdrawn",
  graduated_to_core: "common.closureType.hintGraduatedToCore",
  divested: "common.closureType.hintDivested",
  killed_with_learning: "common.closureType.hintKilledWithLearning",
  dropped: "common.closureType.hintDropped",
};

function recordLink(
  entity: ClosureEntity,
  id: string,
  record: string,
  tr: (key: string) => string,
): { href: string; label: string } | null {
  if (record.startsWith("gate_decision")) {
    return entity === "project"
      ? { href: `/projects/${id}/process`, label: tr("components.closureModal.link.gateDecision.project") }
      : { href: `/opportunities/${id}`, label: tr("components.closureModal.link.gateDecision.opportunity") };
  }
  if (record.startsWith("venture_transition_decision"))
    return { href: `/projects/${id}/portfolio`, label: tr("components.closureModal.link.portfolio") };
  return null;
}

export function ClosureModal({
  entity,
  entityId,
  entityName,
  onClose,
  onDone,
}: {
  entity: ClosureEntity;
  entityId: string;
  entityName: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const tr = useTranslations();
  const uid = useId();
  const base =
    entity === "project"
      ? `/api/projects/${encodeURIComponent(entityId)}/close`
      : `/api/opportunities/${encodeURIComponent(entityId)}/close`;
  const preUrl = entity === "project" ? `${base}/preconditions` : base;
  const noun = tr(
    entity === "project" ? "components.closureModal.noun.project" : "components.closureModal.noun.opportunity",
  );

  const [pre, setPre] = useState<Record<string, TypePreconditions> | null>(null);
  const [type, setType] = useState<ClosureType | null>(null);
  const [reason, setReason] = useState("");
  const [learning, setLearning] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const { panelRef, onKeyDown } = useModalFocus(onClose);

  useEffect(() => {
    let alive = true;
    api
      .get<Record<string, TypePreconditions>>(preUrl)
      .then((r) => alive && setPre(r.data))
      .catch(
        (err) =>
          alive && setLoadError(err instanceof Error ? err.message : tr("components.closureModal.error.loadFailed")),
      );
    return () => {
      alive = false;
    };
  }, [preUrl, tr]);

  const types = pre ? (Object.keys(pre) as ClosureType[]) : [];
  const sel = type && pre ? pre[type] : null;
  const reasonShort = !!sel && reason.trim().length < sel.min_reason_length;
  const learningMissing = !!sel && sel.requires_learning_capture && !learning.trim();
  const blockers: string[] = [];
  if (!type) blockers.push(tr("components.closureModal.blocker.chooseType"));
  if (sel && !sel.satisfied)
    blockers.push(
      tr("components.closureModal.blocker.preconditionsMissing", {
        items: sel.missing
          .map((m) => {
            const k = closureRecordKeyOf(m.record);
            return k ? tr(k.label) : m.record;
          })
          .join(", "),
      }),
    );
  if (sel && reasonShort)
    blockers.push(
      sel.min_reason_length > 1
        ? tr("components.closureModal.blocker.reasonMin", { min: sel.min_reason_length })
        : tr("components.closureModal.blocker.reasonRequired"),
    );
  if (learningMissing) blockers.push(tr("components.closureModal.blocker.learningRequired"));
  const canSubmit = !!type && blockers.length === 0 && !busy;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit || !type) return;
    setBusy(true);
    setError(null);
    try {
      await api.post(base, {
        closureType: type,
        closureReason: reason.trim(),
        learningCapture: learning.trim() || undefined,
      });
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : tr("components.closureModal.error.closeFailed", { noun }));
    } finally {
      setBusy(false);
    }
  }

  const titleId = `${uid}-title`;
  const blockId = `${uid}-blockers`;
  const errId = `${uid}-error`;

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
        style={{ maxWidth: "34rem", width: "100%" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <h2 id={titleId} style={{ fontSize: "0.95rem" }}>
            {tr("components.closureModal.title", { noun, name: entityName })}
          </h2>
        </div>
        <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mt-1 mb-2">
          {tr("components.closureModal.intro")}
        </p>
        {loadError && (
          <p role="alert" className="text-[color:var(--red-fg)] text-[length:var(--fs-caption)]">
            {loadError}
          </p>
        )}
        {!pre && !loadError && <p aria-live="polite">{tr("components.closureModal.loading")}</p>}
        {pre && (
          <form onSubmit={submit} aria-label={tr("components.closureModal.formAria", { noun })}>
            <fieldset className="mb-2" style={{ border: 0, padding: 0, margin: 0 }}>
              <legend className="text-[length:var(--fs-caption)] font-semibold mb-1">
                {tr("components.closureModal.type.legend")}
              </legend>
              <div role="radiogroup" className="flex flex-col gap-2">
                {types.map((t) => {
                  const p = pre[t];
                  const descId = `${uid}-${t}-desc`;
                  return (
                    <div key={t} className="text-[length:var(--fs-caption)]">
                      <label className="flex items-start gap-2" style={{ minHeight: "2.75rem" }}>
                        <input
                          type="radio"
                          name={`${uid}-type`}
                          value={t}
                          checked={type === t}
                          onChange={() => setType(t)}
                          aria-describedby={descId}
                          style={{ marginTop: "0.2rem" }}
                        />
                        <span>
                          <span className="font-semibold">{tr(CLOSURE_TYPE_KEY[t])}</span>{" "}
                          <span className={`status-chip ${p.satisfied ? "status-green" : "status-amber"}`}>
                            <span aria-hidden="true">{p.satisfied ? "✓" : "!"}</span>{" "}
                            {p.satisfied
                              ? tr("components.closureModal.precondition.met")
                              : tr("components.closureModal.precondition.unmet")}
                          </span>
                        </span>
                      </label>
                      <div id={descId} className="ml-6 text-[color:var(--muted-fg)]">
                        <span>
                          {tr(TYPE_HINT_KEY[t], {
                            transition: tr(
                              TRANSITION_DECISION_KEY[
                                t === "graduated_to_core"
                                  ? "graduate_to_core"
                                  : t === "divested"
                                    ? "reduce_or_divest"
                                    : "kill_with_learning_captured"
                              ],
                            ),
                          })}
                        </span>
                        {!p.satisfied && (
                          <ul className="mt-1 mb-0 pl-4">
                            {p.missing.map((m) => {
                              const link = recordLink(entity, entityId, m.record, tr);
                              return (
                                <li key={m.record}>
                                  <span className="font-semibold">
                                    {tr("components.closureModal.missing.prefix")} {(() => {
                                      const k = closureRecordKeyOf(m.record);
                                      return k ? tr(k.label) : m.record;
                                    })()}
                                  </span>{" "}
                                  — {(() => {
                                    const k = closureRecordKeyOf(m.record);
                                    return k ? tr(k.message) : localizeMessage(m.message);
                                  })()} {link && (
                                    <Link href={link.href} className="text-[color:var(--accent)] underline">
                                      {link.label}
                                    </Link>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </fieldset>

            <label className="block text-[length:var(--fs-caption)] mb-2">
              <span className="block mb-1">
                {tr("components.closureModal.reason.label")}
                {sel && sel.min_reason_length > 1
                  ? tr("components.closureModal.reason.minSuffix", { min: sel.min_reason_length })
                  : ""}
              </span>
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={2}
                required
                aria-invalid={!!type && reasonShort && reason.length > 0}
                aria-describedby={blockId}
                className="sizing-new-input w-full"
              />
            </label>
            <label className="block text-[length:var(--fs-caption)] mb-2">
              <span className="block mb-1">
                {tr("components.closureModal.learning.label")}
                {sel?.requires_learning_capture
                  ? tr("components.closureModal.learning.required")
                  : tr("components.closureModal.learning.optional")}
              </span>
              <textarea
                value={learning}
                onChange={(e) => setLearning(e.target.value)}
                rows={3}
                required={!!sel?.requires_learning_capture}
                aria-invalid={learningMissing && learning.length === 0 && !!type}
                aria-describedby={blockId}
                className="sizing-new-input w-full"
                placeholder={tr("components.closureModal.learning.placeholder")}
              />
            </label>

            <p
              id={blockId}
              className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-2"
              aria-live="polite"
            >
              {blockers.length > 0
                ? tr("components.closureModal.blockers.cannotSubmit", { blockers: blockers.join(" / ") })
                : tr("components.closureModal.blockers.allMet")}
            </p>
            {error && (
              <p id={errId} role="alert" className="text-[color:var(--red-fg)] text-[length:var(--fs-caption)] mb-2">
                {tr("components.closureModal.error.label", { error })}
              </p>
            )}
            <div className="flex gap-2 justify-end flex-wrap">
              <button type="button" className="btn-ghost btn-sm" onClick={onClose} style={{ minHeight: "2.75rem" }}>
                {tr("components.closureModal.action.cancel")}
              </button>
              <button
                type="submit"
                className="btn-premium btn-sm"
                disabled={!canSubmit}
                style={{ minHeight: "2.75rem" }}
              >
                {entity === "project"
                  ? tr("components.closureModal.action.closeProject")
                  : tr("components.closureModal.action.closeOpportunity")}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body,
  );
}
