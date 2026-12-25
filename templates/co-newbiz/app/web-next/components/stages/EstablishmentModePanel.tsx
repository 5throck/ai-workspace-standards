"use client";

// S10 설립 방식 (ADR-0167): 신규 법인 설립 / 신규 사업부 추진. 사람만 확정하고 에이전트는 제안만 한다 (경계 #2).
// 규칙의 권위는 서버이고, 이 화면은 일찍 거절하고 오류 코드를 쉬운 한국어로 옮길 뿐이다.

import { useEffect, useState } from "react";
import { api, ApiError } from "../../lib/api.ts";
import { useToast } from "../ui.tsx";
import { useConfirm } from "../crud.tsx";
import { useLocale, useTranslations } from "next-intl";
import {
  buildModeBody,
  isModeValue,
  modeChangeWarning,
  modeChangedAfterGateText,
  modeEventSummary,
  modeErrorText,
  modeLabel,
  modeOptions,
  suggestionText,
  validateModeChange,
  businessUnitNoIsolationNote,
  type EstablishmentModeValue,
  type ModeState,
} from "../../lib/establishment-mode-view.ts";

export function EstablishmentModePanel({
  projectId,
  canAct,
  onState,
}: {
  projectId: string;
  canAct: boolean;
  /** Lets the structure form follow the stored mode. */
  onState?: (state: ModeState | null) => void;
}) {
  const t = useTranslations("stages.s10.establishmentMode");
  const tc = useTranslations("common");
  const locale = useLocale();
  const { confirm, confirmDialog } = useConfirm();
  const { toast } = useToast();
  const [state, setState] = useState<ModeState | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [choice, setChoice] = useState<EstablishmentModeValue | null>(null);
  const [changing, setChanging] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const url = `/api/projects/${encodeURIComponent(projectId)}/establishment-mode`;

  async function reload() {
    try {
      const r = await api.get<ModeState>(url);
      setState(r.data);
      onState?.(r.data);
    } catch {
      setState(null);
      onState?.(null);
    } finally {
      setLoaded(true);
    }
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  // biome-ignore lint/correctness/useExhaustiveDependencies: reload is a plain helper recreated per render; projectId is the intentional reset trigger for a different project
  useEffect(() => {
    void reload();
  }, [projectId]);

  if (!loaded || !state?.applicable) {
    return loaded && state && !state.applicable ? (
      <section className="market-section sizing-step mb-3" aria-label={tc("establishmentType")}>
        <h3 className="sizing-step-title text-[length:var(--fs-body)]">{tc("establishmentType")}</h3>
        <p role="note" className="status-chip status-not-started" style={{ whiteSpace: "normal" }}>
          {t("establishmentTypeSelectionDoesNot")}
        </p>
      </section>
    ) : null;
  }

  const current = state.mode;
  const options = modeOptions(state, null, locale);
  const suggestion = suggestionText(state.suggested, locale);
  const selecting = current === null || changing;

  function save() {
    const next = choice;
    const problem = validateModeChange(current, next, reason, locale);
    if (problem || !next) {
      setError(problem);
      return;
    }
    confirm(
      current ? t("changeEstablishmentType") : tc("confirmEstablishmentType"),
      () => {
        void (async () => {
          setBusy(true);
          setError(null);
          try {
            await api.put(url, buildModeBody(current, next, reason));
            toast(
              t("theEstablishmentTypeWasP1", {
                mode: modeLabel(next, locale),
                result: current ? t("change") : tc("confirmed"),
              }),
            );
            setChanging(false);
            setChoice(null);
            setReason("");
            await reload();
          } catch (e) {
            setError(
              e instanceof ApiError
                ? modeErrorText(e.code, e.message, locale)
                : e instanceof Error
                  ? e.message
                  : t("failedToSaveTheEstablishment"),
            );
          } finally {
            setBusy(false);
          }
        })();
      },
      {
        body: current
          ? t("p1P2P3ThisChange", {
              from: modeLabel(current, locale),
              to: modeLabel(next, locale),
              warning: modeChangeWarning(locale),
            })
          : t("confirmsAsP1TheEstablishment", { mode: modeLabel(next, locale) }),
        confirmLabel: current ? t("change2") : tc("confirmed"),
        tone: "neutral",
      },
    );
  }

  return (
    <section className="market-section sizing-step mb-3" aria-label={tc("establishmentType")}>
      <h3 className="sizing-step-title text-[length:var(--fs-body)]">{tc("establishmentType")}</h3>
      <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-2">
        {t("decidesWhetherToEstablishA")}
      </p>
      {suggestion && (
        <p role="note" className="text-[length:var(--fs-caption)] mb-2">
          ⓘ {suggestion}
        </p>
      )}
      {error && (
        <p role="alert" className="text-[color:var(--red-fg)] text-[length:var(--fs-caption)] mb-2">
          ✕ {error}
        </p>
      )}
      {state.changed_after_gate && (
        <p role="alert" className="text-[length:var(--fs-caption)] text-[color:var(--amber-fg,var(--accent))] mb-2">
          ⚠ {modeChangedAfterGateText(locale)}
        </p>
      )}

      {current && !changing && (
        <div className="flex flex-wrap items-center gap-2 mb-2">
          <span className="status-chip status-green">● {modeLabel(current, locale)}</span>
          {state.steps_started && (
            <span className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
              {t("s11EstablishmentExecutionHasAlready")}
            </span>
          )}
          {canAct && (
            <button
              type="button"
              className="btn-ghost btn-sm"
              disabled={busy}
              onClick={() => {
                setChanging(true);
                setChoice(null);
                setReason("");
                setError(null);
              }}
            >
              {t("changeMethod")}
            </button>
          )}
        </div>
      )}

      {selecting && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
          aria-label={current ? t("changeEstablishmentType2") : tc("confirmEstablishmentType")}
        >
          <fieldset className="mb-2" disabled={!canAct || busy}>
            <legend className="text-[length:var(--fs-caption)] mb-1">
              {current
                ? t("currentP1ChooseTheMode", { mode: modeLabel(current, locale) })
                : t("chooseTheEstablishmentTypeNo")}
            </legend>
            <div className="flex flex-wrap gap-2">
              {options.map((o) => {
                const disabled = o.disabled || o.value === current;
                const checked = choice === o.value;
                const descId = `est-mode-${o.value}-desc`;
                return (
                  <label
                    key={o.value}
                    className={`sizing-grade-card flex-1 min-w-[16rem] ${disabled ? "opacity-70" : "cursor-pointer"}`}
                  >
                    <span className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="establishment-mode"
                        value={o.value}
                        checked={checked}
                        disabled={disabled}
                        aria-describedby={descId}
                        onChange={() => {
                          setChoice(o.value);
                          setError(null);
                        }}
                      />
                      <span className="font-semibold">{o.label}</span>
                      {o.value === current && <span className="status-chip status-not-started">{t("current")}</span>}
                    </span>
                    <span
                      id={descId}
                      className="block text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mt-1"
                    >
                      {o.description}
                      {o.disabled && o.disabledReason && <span className="block mt-1">ⓘ {o.disabledReason}</span>}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
          {choice === "business_unit" && (
            <p role="note" className="text-[length:var(--fs-caption)] text-[color:var(--amber-fg,var(--accent))] mb-2">
              ⚠ {businessUnitNoIsolationNote(locale)}
            </p>
          )}
          {current && (
            <>
              <label className="block text-[length:var(--fs-caption)] mb-1">
                <span className="block mb-1">{t("changeReasonRequired10Chars")}</span>
                <textarea
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="sizing-new-input w-full"
                  rows={2}
                  aria-required="true"
                  disabled={!canAct || busy}
                />
              </label>
              <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mb-2">
                {modeChangeWarning(locale)}
              </p>
            </>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" className="btn-ghost btn-sm" disabled={!canAct || busy || !choice}>
              {busy ? tc("saving") : current ? t("confirmMethodChange") : tc("confirmEstablishmentType")}
            </button>
            {changing && (
              <button
                type="button"
                className="btn-ghost btn-sm"
                disabled={busy}
                onClick={() => {
                  setChanging(false);
                  setChoice(null);
                  setReason("");
                  setError(null);
                }}
              >
                {tc("cancel")}
              </button>
            )}
            {!canAct && (
              <span className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
                {t("confirmingTheEstablishmentTypeRequires")}
              </span>
            )}
          </div>
        </form>
      )}

      {state.history.length > 0 && (
        <details className="mt-2">
          <summary className="cursor-pointer text-[length:var(--fs-caption)] text-[color:var(--accent)]">
            {t("establishmentTypeHistory")}
            {state.history.length}
            {tc("countSuffixParen")}
          </summary>
          <ul className="sizing-note-list" aria-label={t("establishmentTypeHistory2")}>
            {state.history.map((h) => (
              <li key={h.id} className="text-[length:var(--fs-caption)]">
                <span className="tabular-nums">{h.created_at.slice(0, 16).replace("T", " ")}</span> ·{" "}
                {h.actor_name ?? h.actor_user_id} · {isModeValue(h.to_mode) ? modeEventSummary(h, locale) : h.kind}
                {h.reason && (
                  <span className="block text-[color:var(--muted-fg)]">
                    {tc("reasonColon")} {h.reason}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
      {confirmDialog}
    </section>
  );
}
