// establishment-mode-view — pure view helpers for the Green Field establishment mode
// (ADR-0167): the S10 choice panel and the S11 mode-aware table. Client-safe: no server
// or db imports. The server is the authority for every rule; these helpers only let the
// form refuse early and map server error codes to plain text.
//
// Display strings live in the locale catalog under components.establishmentModeView.*
// (ADR-0230 §8); every helper takes an optional locale (default ko = Korean master),
// so existing callers and tests keep the Korean wording while the UI can render English.
import { catalogText } from "./localization/prose.ts";
import { escapeRegExp } from "./text-sanitize.ts";

function emv(locale: string | null | undefined, suffix: string, params: Record<string, string | number> = {}): string {
  return catalogText(locale ?? "ko", `components.establishmentModeView.${suffix}`, params);
}

export type EstablishmentModeValue = "new_entity" | "business_unit";
export const ESTABLISHMENT_MODE_VALUES: readonly EstablishmentModeValue[] = ["new_entity", "business_unit"];

export const MODE_REASON_MIN = 10;
export const MODE_REASON_MAX = 2000;

export const MODE_LABEL: Record<EstablishmentModeValue, string> = {
  new_entity: emv("ko", "mode.new_entity"),
  business_unit: emv("ko", "mode.business_unit"),
};

export const MODE_DESCRIPTION: Record<EstablishmentModeValue, string> = {
  new_entity: emv("ko", "description.new_entity"),
  business_unit: emv("ko", "description.business_unit"),
};

export const MODE_TITLE_S11: Record<EstablishmentModeValue, string> = {
  new_entity: emv("ko", "titleS11.new_entity"),
  business_unit: emv("ko", "titleS11.business_unit"),
};

/** Shown on S11 while a Green Field project has not chosen a mode yet. */
export const MODE_NOT_CHOSEN_NOTICE = emv("ko", "notChosenNotice");

export const BUSINESS_UNIT_NO_ISOLATION_NOTE = emv("ko", "noIsolationNote");

/** Localized variant of MODE_NOT_CHOSEN_NOTICE. */
export function modeNotChosenNotice(locale = "ko"): string {
  return emv(locale, "notChosenNotice");
}

/** Localized variant of BUSINESS_UNIT_NO_ISOLATION_NOTE. */
export function businessUnitNoIsolationNote(locale = "ko"): string {
  return emv(locale, "noIsolationNote");
}

/** A standing risk line the IC package always shows for a mode (ADR-0167, D8). Informational — never gates. */
export interface IcStandingRisk {
  key: string;
  text: string;
}

/**
 * Standing risks the IC package carries for the project's establishment mode. business_unit
 * adds "no liability isolation" (D8); the RAG input is NOT lowered by it. new_entity, an
 * unchosen mode and any other value add nothing, so existing packages are unchanged.
 */
export function icStandingRisks(mode: string | null | undefined, locale = "ko"): IcStandingRisk[] {
  if (mode === "business_unit") return [{ key: "no_liability_isolation", text: emv(locale, "noIsolationNote") }];
  return [];
}

export const MODE_CHANGE_WARNING = emv("ko", "changeWarning");

/** Localized variant of MODE_CHANGE_WARNING. */
export function modeChangeWarning(locale = "ko"): string {
  return emv(locale, "changeWarning");
}

export function isModeValue(v: unknown): v is EstablishmentModeValue {
  return v === "new_entity" || v === "business_unit";
}

export function modeLabel(mode: string | null | undefined, locale = "ko"): string {
  return isModeValue(mode) ? emv(locale, `mode.${mode}`) : emv(locale, "undecided");
}

export function s11Title(mode: string | null | undefined, locale = "ko"): string {
  return isModeValue(mode) ? emv(locale, `titleS11.${mode}`) : emv(locale, "titleS11.fallback");
}

/** Short badge text for the IC materials chip. */
export function modeBadgeText(mode: string | null | undefined, locale = "ko"): string {
  return isModeValue(mode)
    ? emv(locale, "badge.withMode", { label: modeLabel(mode, locale) })
    : emv(locale, "badge.undecided");
}

// ── State from GET /api/projects/:id/establishment-mode ─────────────────────

export interface ModeHistoryEvent {
  id: string;
  kind: "set" | "change";
  from_mode: EstablishmentModeValue | null;
  to_mode: EstablishmentModeValue;
  reason: string | null;
  actor_user_id: string;
  actor_name: string | null;
  via?: string;
  created_at: string;
}

export interface ModeState {
  mode: EstablishmentModeValue | null;
  active_mode: EstablishmentModeValue | null;
  mode_label: string | null;
  suggested: EstablishmentModeValue | null;
  allowed_modes: EstablishmentModeValue[];
  applicable: boolean;
  steps_started: boolean;
  changed_after_gate: boolean;
  history: ModeHistoryEvent[];
}

export interface ModeOptionView {
  value: EstablishmentModeValue;
  label: string;
  description: string;
  disabled: boolean;
  /** Plain-text reason why the option cannot be chosen (null when selectable). */
  disabledReason: string | null;
}

/** Radio cards. business_unit is disabled with a reason unless the server lists it as allowed (origin internal). */
export function modeOptions(
  state: Pick<ModeState, "allowed_modes"> | null,
  origin: string | null | undefined,
  locale = "ko",
): ModeOptionView[] {
  const allowed = state?.allowed_modes ?? [];
  return ESTABLISHMENT_MODE_VALUES.map((value) => {
    const ok = allowed.includes(value);
    let disabledReason: string | null = null;
    if (!ok) {
      disabledReason =
        value === "business_unit"
          ? origin && origin !== "internal"
            ? emv(locale, "option.originNotInternal")
            : emv(locale, "option.businessUnitNotAllowed")
          : emv(locale, "option.notAllowed");
    }
    return {
      value,
      label: emv(locale, `mode.${value}`),
      description: emv(locale, `description.${value}`),
      disabled: !ok,
      disabledReason,
    };
  });
}

export function suggestionText(suggested: EstablishmentModeValue | null | undefined, locale = "ko"): string | null {
  return suggested ? emv(locale, "suggestion", { mode: modeLabel(suggested, locale) }) : null;
}

/** Early client check for a change; the first choice needs no reason. */
export function validateModeChange(
  current: EstablishmentModeValue | null,
  next: EstablishmentModeValue | null,
  reason: string,
  locale = "ko",
): string | null {
  if (!next) return emv(locale, "validate.selectMode");
  if (current === next) return emv(locale, "validate.sameMode");
  if (current) {
    const n = reason.trim().length;
    if (n < MODE_REASON_MIN) return emv(locale, "validate.reasonMin", { min: MODE_REASON_MIN });
    if (n > MODE_REASON_MAX) return emv(locale, "validate.reasonMax", { max: MODE_REASON_MAX });
  }
  return null;
}

/** PUT body: reason is sent only when changing a stored mode. */
export function buildModeBody(
  current: EstablishmentModeValue | null,
  next: EstablishmentModeValue,
  reason: string,
): { mode: EstablishmentModeValue; reason?: string } {
  return current ? { mode: next, reason: reason.trim() } : { mode: next };
}

// ── Error text ──────────────────────────────────────────────────────────────

const ERROR_KEY: Record<string, string> = {
  not_applicable: "error.not_applicable",
  mode_not_allowed: "error.mode_not_allowed",
  reason_required: "error.reason_required",
  human_only: "error.human_only",
  role_required: "error.role_required",
  invalid_request: "error.invalid_request",
  mode_not_chosen: "notChosenNotice",
  mode_mismatch: "error.mode_mismatch",
};

/** Map a server error code to plain text; unknown codes keep the server message. */
export function modeErrorText(code: string | undefined, fallback: string, locale = "ko"): string {
  const key = code ? ERROR_KEY[code] : undefined;
  return key ? emv(locale, key) : fallback;
}

// ── History ─────────────────────────────────────────────────────────────────

export function modeEventSummary(e: Pick<ModeHistoryEvent, "kind" | "from_mode" | "to_mode">, locale = "ko"): string {
  return e.kind === "set" || !e.from_mode
    ? emv(locale, "history.set", { mode: modeLabel(e.to_mode, locale) })
    : emv(locale, "history.change", {
        from: modeLabel(e.from_mode, locale),
        to: modeLabel(e.to_mode, locale),
      });
}

export const MODE_CHANGED_AFTER_GATE_TEXT = emv("ko", "changedAfterGate");

/** Localized variant of MODE_CHANGED_AFTER_GATE_TEXT. */
export function modeChangedAfterGateText(locale = "ko"): string {
  return emv(locale, "changedAfterGate");
}

// ── Business-unit structure form (S10) ─────────────────────────────────────
// No DB field exists for the business-unit form; the choice is recorded as a labelled prefix in the
// existing free-text liability-isolation note of the structure hypothesis (generic text field).
// The stored prefix and labels stay the Korean master wording (legacy stored notes must still parse).

export const BUSINESS_UNIT_FORMS = ["independent_unit", "team_in_unit", "cic"] as const;
export type BusinessUnitForm = (typeof BUSINESS_UNIT_FORMS)[number];

export const BUSINESS_UNIT_FORM_LABEL: Record<BusinessUnitForm, string> = {
  independent_unit: emv("ko", "form.independent_unit"),
  team_in_unit: emv("ko", "form.team_in_unit"),
  cic: emv("ko", "form.cic"),
};

export const BUSINESS_UNIT_FORM_PREFIX = emv("ko", "form.prefix");

/** Display label for the business-unit form in the requested locale. */
export function businessUnitFormLabel(form: BusinessUnitForm, locale = "ko"): string {
  return emv(locale, `form.${form}`);
}

/** Prepend (or replace) the form label at the start of the note. Empty form leaves the note unchanged. */
export function withBusinessUnitForm(note: string, form: BusinessUnitForm | ""): string {
  const stripped = stripBusinessUnitForm(note);
  if (!form) return stripped;
  const label = BUSINESS_UNIT_FORM_LABEL[form];
  return stripped ? `${BUSINESS_UNIT_FORM_PREFIX}${label} / ${stripped}` : `${BUSINESS_UNIT_FORM_PREFIX}${label}`;
}

export function stripBusinessUnitForm(note: string): string {
  const labels = Object.values(BUSINESS_UNIT_FORM_LABEL).map(escapeRegExp).join("|");
  return note.replace(new RegExp(`^${BUSINESS_UNIT_FORM_PREFIX}(?:${labels})(?: / )?`), "");
}

// ── S11 table (mode-aware) ──────────────────────────────────────────────────

export const S11_INTRO: Record<EstablishmentModeValue, string> = {
  new_entity: emv("ko", "s11Intro.new_entity"),
  business_unit: emv("ko", "s11Intro.business_unit"),
};

/** Localized S11 intro for a mode (falls back to the new_entity wording? no — empty when unknown). */
export function s11Intro(mode: string | null | undefined, locale = "ko"): string {
  return isModeValue(mode) ? emv(locale, `s11Intro.${mode}`) : "";
}

export interface HistoryStepView {
  id: string;
  mode: EstablishmentModeValue;
  step_no: number;
  status: string;
  evidence_url: string | null;
  note: string | null;
  last_recorded_by?: string;
  updated_at: string;
}

/** Previous-mode rows worth showing: pending rows carry no history. Ordered by mode, then step. */
export function visibleHistorySteps<T extends { mode: string; step_no: number; status: string }>(
  rows: readonly T[] | null | undefined,
): T[] {
  return (rows ?? [])
    .filter((r) => r.status !== "pending")
    .slice()
    .sort((a, b) => a.mode.localeCompare(b.mode) || a.step_no - b.step_no);
}

/** Step title for a mode, from the API's all_step_titles with a safe fallback. */
export function titleFor(
  titles: Record<string, Record<string, string>> | null | undefined,
  mode: string,
  stepNo: number,
  locale = "ko",
): string {
  return titles?.[mode]?.[String(stepNo)] ?? emv(locale, "stepTitle", { n: stepNo });
}
