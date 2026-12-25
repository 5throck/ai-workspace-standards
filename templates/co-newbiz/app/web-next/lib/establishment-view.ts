// establishment-view — pure view helpers for the S11 establishment execution 5-step table (ADR-0165).
// Client-safe: no server or db imports. The server stays the authority for every rule;
// these helpers only let the form refuse early and map server error codes to display text.
//
// Display strings live in the locale catalog under components.establishmentView.*
// (ADR-0230 §8); helpers take an optional locale (default ko = Korean master), keeping
// existing callers and tests on the Korean wording while the UI can render English.
import { catalogText } from "./localization/prose.ts";

function ev(locale: string | null | undefined, suffix: string, params: Record<string, string | number> = {}): string {
  return catalogText(locale ?? "ko", `components.establishmentView.${suffix}`, params);
}

export type StepStatus = "pending" | "in_progress" | "done" | "halted" | "escalated";
export const CHANGEABLE_STATUSES = ["in_progress", "done", "halted", "escalated"] as const;
export type ChangeableStatus = (typeof CHANGEABLE_STATUSES)[number];

export const REOPEN_REASON_MIN = 10;
export const REOPEN_REASON_MAX = 2000;

export interface StepRowView {
  step_no: number;
  status: string;
  evidence_url: string | null;
  note: string | null;
  last_recorded_by?: string;
  owner?: string;
  assignee_user_id?: string | null;
  assignee_name?: string | null;
  assignee_active?: boolean;
  reopen_count?: number;
  updated_at: string;
}

export interface MemberView {
  user_id: string;
  name: string;
  project_role: string;
}

export interface EventView {
  id: string;
  step_no: number;
  kind: "status_change" | "assign" | "reopen";
  from_status: string | null;
  to_status: string | null;
  from_assignee: string | null;
  to_assignee: string | null;
  reason: string | null;
  evidence_url: string | null;
  actor_name: string | null;
  actor_user_id: string;
  /** How the mutation arrived (ADR-0165 addendum); absent on older payloads. */
  via?: "ui" | "api" | "mcp" | "unknown";
  created_at: string;
}

const STATUS_CODE: Record<string, string> = {
  pending: "pending",
  in_progress: "in_progress",
  done: "done",
  halted: "halted",
  escalated: "escalated",
};

export const STATUS_LABEL: Record<string, string> = {
  pending: ev("ko", "status.pending"),
  in_progress: ev("ko", "status.in_progress"),
  done: ev("ko", "status.done"),
  halted: ev("ko", "status.halted"),
  escalated: ev("ko", "status.escalated"),
};

/** Localized status label (unknown statuses fall through to the raw value). */
export function statusLabel(status: string | null | undefined, locale = "ko"): string {
  const code = STATUS_CODE[status ?? ""];
  return code ? ev(locale, `status.${code}`) : (status ?? "");
}

/** Origins to which the 5-step ledger applies (ADR-0047). */
export function establishmentApplies(origin: string | null | undefined): boolean {
  return origin === "internal" || origin === "joint";
}

const ORIGIN_CODE: Record<string, string> = {
  internal: "internal",
  joint: "joint",
  acquisition: "acquisition",
  equity_investment: "equity_investment",
};

export function originLabel(origin: string | null | undefined, locale = "ko"): string {
  const code = origin ? ORIGIN_CODE[origin] : undefined;
  return code ? ev(locale, `origin.${code}`) : origin || ev(locale, "origin.unclassified");
}

/** Info note replacing the empty table for brownfield / unclassified projects. */
export function notApplicableNote(origin: string | null | undefined, locale = "ko"): string {
  return ev(locale, "notApplicableNote", { origin: originLabel(origin, locale) });
}

export const ESTABLISHMENT_CAPTION = ev("ko", "caption");

/** Localized establishment caption. */
export function establishmentCaption(locale = "ko"): string {
  return ev(locale, "caption");
}

/** Status select default: the current status, or in_progress when pending / unknown. */
export function defaultFormStatus(current: string | undefined): ChangeableStatus {
  return (CHANGEABLE_STATUSES as readonly string[]).includes(current ?? "")
    ? (current as ChangeableStatus)
    : "in_progress";
}

export function evidenceRequired(status: string): boolean {
  return status === "done";
}

/** Early client check; the server re-validates. Returns a message or null. */
export function validateStatusForm(
  f: { status: string; evidence_url: string; note: string },
  locale = "ko",
): string | null {
  if (!(CHANGEABLE_STATUSES as readonly string[]).includes(f.status)) return ev(locale, "validate.selectStatus");
  if (evidenceRequired(f.status) && !f.evidence_url.trim() && !f.note.trim()) {
    return ev(locale, "validate.evidenceRequired");
  }
  return null;
}

/** Request body of PUT /establishment (origin is the project's, never a free choice). */
export function buildStatusBody(
  stepNo: number,
  f: { status: string; evidence_url: string; note: string },
  origin: string,
) {
  return {
    step_no: stepNo,
    status: f.status,
    origin,
    evidence_url: f.evidence_url.trim() || undefined,
    note: f.note.trim() || undefined,
  };
}

export function validateReopenReason(reason: string, locale = "ko"): string | null {
  const n = reason.trim().length;
  if (n < REOPEN_REASON_MIN) return ev(locale, "validate.reopenMin", { min: REOPEN_REASON_MIN });
  if (n > REOPEN_REASON_MAX) return ev(locale, "validate.reopenMax", { max: REOPEN_REASON_MAX });
  return null;
}

const ERROR_KEY: Record<string, string> = {
  evidence_required: "error.evidence_required",
  reopen_required: "error.reopen_required",
  assignee_not_member: "error.assignee_not_member",
  not_applicable: "error.not_applicable",
};

/** Map a server error code to localized text; unknown codes keep the server message. */
export function establishmentErrorText(code: string | undefined, fallback: string, locale = "ko"): string {
  const key = code ? ERROR_KEY[code] : undefined;
  return key ? ev(locale, key) : fallback;
}

export const CASCADE_CONFIRM_TITLE = ev("ko", "cascadeConfirmTitle");

/** Localized cascade-reopen confirmation title. */
export function cascadeConfirmTitle(locale = "ko"): string {
  return ev(locale, "cascadeConfirmTitle");
}

/** The assignee cell: name, or unassigned; a revoked member keeps the name with a text marker. */
export function assigneeView(
  row: Pick<StepRowView, "assignee_user_id" | "assignee_name" | "assignee_active"> | undefined,
  locale = "ko",
): { name: string; inactive: boolean } {
  if (!row?.assignee_user_id) return { name: ev(locale, "assignee.unassigned"), inactive: false };
  return { name: row.assignee_name?.trim() || row.assignee_user_id, inactive: row.assignee_active === false };
}

/** Evidence link only for http(s); anything else renders as plain text. */
export function safeEvidenceHref(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

/** Timestamps arrive as ISO ("...T...Z") or SQLite ("YYYY-MM-DD HH:MM:SS", UTC). */
export function toMs(ts: string): number {
  const t = ts.includes("T") ? ts : ts.replace(" ", "T");
  return Date.parse(/(Z|[+-]\d\d:?\d\d)$/.test(t) ? t : `${t}Z`);
}

export const VIA_LABEL: Record<string, string> = {
  ui: ev("ko", "via.ui"),
  api: ev("ko", "via.api"),
  mcp: ev("ko", "via.mcp"),
};

/** Localized call-path label; empty for old rows (unknown) so no noise is added. */
export function viaSuffix(via: string | undefined, locale = "ko"): string {
  return via && VIA_LABEL[via] ? ` · ${ev(locale, `via.${via}`)}` : "";
}

export function eventSummary(e: EventView, locale = "ko"): string {
  const base =
    e.kind === "reopen"
      ? ev(locale, "event.reopen")
      : e.kind === "assign"
        ? ev(locale, "event.assign")
        : e.to_status
          ? ev(locale, "event.statusChangeTo", { status: statusLabel(e.to_status, locale) })
          : ev(locale, "event.statusChange");
  return `${base}${viaSuffix(e.via, locale)}`;
}

export interface ReopenWarning {
  steps: number[];
  count: number;
  since: string;
}

/** Server-derived post-approval reopen flag (ADR-0165 addendum): GET /establishment and the IC package carry it. */
export interface ReopenedAfterGateSrc {
  reopened_after_gate?: boolean;
  reopened_after_gate_detail?: { steps: number[]; count: number; since: string } | null;
}

/** The warning is computed on the server (lib/establishment.ts reopenedAfterGate); the UI only renders it. */
export function reopenWarning(src: ReopenedAfterGateSrc | null | undefined): ReopenWarning | null {
  if (!src?.reopened_after_gate) return null;
  const d = src.reopened_after_gate_detail;
  return { steps: d?.steps ?? [], count: d?.count ?? 0, since: d?.since ?? "" };
}

export function reopenWarningText(w: ReopenWarning, locale = "ko"): string {
  return ev(locale, "reopenWarning", { steps: w.steps.join("·"), count: w.count });
}
