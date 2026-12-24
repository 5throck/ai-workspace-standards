// Pure, client-safe view helpers for the S8 business-goals UI (ADR-0159).
// No DB / server imports — the components and unit tests share these.
import type { TargetDirection, TargetUnit } from "./business-targets-format.ts";
import { catalogText } from "./localization/prose.ts";

function bg(locale: string | null | undefined, suffix: string, params: Record<string, string | number> = {}): string {
  return catalogText(locale ?? "ko", `components.businessGoalsView.${suffix}`, params);
}

export type GoalSource = "project" | "affiliate" | "group";
export type AttainmentStatus = "met" | "missed" | "indeterminate" | "manual";

export interface GoalCountBySource {
  project: number;
  affiliate: number;
  group: number;
}

export interface CaseAttainmentEntry {
  metric_key: string;
  label: string;
  direction: TargetDirection;
  target_value: number;
  unit: TargetUnit;
  source: GoalSource;
  status: AttainmentStatus;
  actual: number | null;
  actual_basis: string;
  actual_basis_code?: "contract_cash_flow_irr";
  _localization?: {
    requested?: string | null;
    served?: Record<string, string>;
    fallbacks?: string[];
    stale?: string[];
    provenance?: Record<string, string>;
  } | null;
}

// ── S8 tab model ─────────────────────────────────────────────────────────

/** Tab keys that live inside the business-case page (?tab=). `technical` and `financial`
 * are the two lens tabs (ADR-0169); the former five analysis tabs are financial sub-tabs. */
export const S8_TAB_KEYS = ["technical", "financial", "goals", "scenarios", "targets", "wacc", "financial-analysis", "bep", "financial-model", "params", "target-costing", "decision"] as const;
export type S8TabKey = (typeof S8_TAB_KEYS)[number];

/** Stage-level tab order (INTERIM-WORDING labels live in lib/stage-tabs.ts). */
export const S8_PRIMARY_TAB_ORDER: readonly S8TabKey[] = ["goals", "technical", "financial", "targets", "decision"];

/** Sub-tabs inside the financial part (goals and targets are primary tabs; the more-menu holds only 요약 and the risk heatmap). */
export const S8_FINANCIAL_SUBTABS: readonly S8TabKey[] = ["financial-model", "scenarios", "wacc", "financial-analysis", "bep", "params", "target-costing"];

/** Alias ?tab= values that land on an existing tab key. */
export const S8_TAB_ALIASES: Readonly<Record<string, S8TabKey>> = {
  capability: "technical", // 역량 달성 가능성 lives in the technical lens
  financial: "financial-model", // umbrella lens link lands on its default sub-tab
};

/** The three major parts of the S8 screen: what to achieve, can it be realised, does it pay. */
export type S8Part = "goals" | "technical" | "financial";
export type S8Lens = Exclude<S8Part, "goals">;

/** One-line purpose shown under each part heading (INTERIM-WORDING). */
export const S8_PART_VIEW: Record<S8Part, { title: string; purpose: string }> = {
  goals: { title: bg("ko", "part.goals.title"), purpose: bg("ko", "part.goals.purpose") },
  technical: { title: bg("ko", "part.technical.title"), purpose: bg("ko", "part.technical.purpose") },
  financial: { title: bg("ko", "part.financial.title"), purpose: bg("ko", "part.financial.purpose") },
};

/** Localized part heading (title + purpose) in the requested locale. */
export function s8PartView(part: S8Part, locale = "ko"): { title: string; purpose: string } {
  return {
    title: bg(locale, `part.${part}.title`),
    purpose: bg(locale, `part.${part}.purpose`),
  };
}

export function isGreenfieldTrack(track: string | null | undefined): boolean {
  return track === "greenfield";
}

/** Greenfield has no target axis: the target compare/select tab is hidden. */
export function primaryTabKeys(greenfield: boolean): S8TabKey[] {
  return S8_PRIMARY_TAB_ORDER.filter((k) => !(greenfield && k === "targets"));
}

/** Which of the three parts a tab key belongs to (null = target comparison and decision). */
export function partOfS8Tab(key: S8TabKey): S8Part | null {
  if (key === "goals" || key === "technical") return key;
  if (S8_FINANCIAL_SUBTABS.includes(key)) return "financial";
  return null;
}

/** The primary tab that is highlighted for a tab key (null = not a primary tab). */
export function primaryKeyOfS8Tab(key: S8TabKey): S8TabKey | null {
  if (key === "goals" || key === "technical" || key === "targets" || key === "decision") return key;
  if (partOfS8Tab(key) === "financial") return "financial";
  return null;
}

/** Resolve the ?tab= value to a tab key. Old keys keep working (goals stays goals; scenarios/wacc/
 * financial-analysis resolve into the financial part with the right sub-tab; params/
 * target-costing/decision are unchanged), aliases map to their lens
 * (`capability` -> technical, `financial` -> financial-model, the financial default sub-tab), a `#item` suffix is ignored, old
 * greenfield deep links to the hidden targets tab land on financial-model, and unknown values
 * fall back to financial-model (the financial lens default). The sub-tab key was renamed from
 * `overview` to `financial-model` (2026-11-24, user decision): the old key no longer names that
 * sub-tab (`overview` is the 개요 page, /projects/{id}), so it is an unknown value here and the
 * page-mode route redirects it before the stage renders (see s8BareTabRedirect). */
export function resolveS8Tab(tabParam: string | null | undefined, opts: { greenfield: boolean }): S8TabKey {
  const raw = (tabParam ?? "").split("#")[0];
  const aliased = S8_TAB_ALIASES[raw];
  if (aliased) return aliased;
  const known = (S8_TAB_KEYS as readonly string[]).includes(raw) ? (raw as S8TabKey) : "financial-model";
  if (known === "financial") return "financial-model";
  if (known === "targets" && opts.greenfield) return "financial-model";
  return known;
}

/** Defect remediation 2026-11-23 (design 2026-11-21-s8-overview-tab § Defect Remediation):
 * the ABSENT `?tab=` on the page-mode route redirects to the 개요 tab's canonical URL — the
 * project page itself. Keyed on the raw param (absent), never on the resolved value. Since the
 * 2026-11-24 sub-tab key rename (`overview` -> `financial-model`), the legacy
 * `business-case?tab=overview` also redirects there: `overview` names the 개요 tab, no longer
 * the financial sub-tab. Every other explicit `?tab=` resolves exactly as before and returns
 * null here. Embedded mode never reaches this (the caller guards with urlSync). */
export function s8BareTabRedirect(projectId: string, tabParam: string | null): string | null {
  return tabParam === null || tabParam === "overview" ? `/projects/${projectId}` : null;
}

/** True when the URL's tab must be rewritten (greenfield + ?tab=targets). */
export function shouldRedirectTargetsTab(tabParam: string | null | undefined, greenfield: boolean): boolean {
  return greenfield && tabParam === "targets";
}

// ── State banner ─────────────────────────────────────────────────────────

export type BannerState =
  | { kind: "none"; standardsApply: boolean }
  | { kind: "applied"; total: number; counts: GoalCountBySource; standardsApply: boolean };

export function goalsBannerState(counts: GoalCountBySource | null | undefined, standardsResolvable: boolean): BannerState {
  const c = counts ?? { project: 0, affiliate: 0, group: 0 };
  const total = c.project + c.affiliate + c.group;
  return total === 0 ? { kind: "none", standardsApply: standardsResolvable } : { kind: "applied", total, counts: c, standardsApply: standardsResolvable };
}

// INTERIM-WORDING: all Korean strings below are provisional pending glossary review.
export function bannerText(
  state: BannerState,
  locale = "ko",
): { message: string; standardsNote: string; actionLabel: string } {
  const standardsNote = state.standardsApply
    ? bg(locale, "banner.standardsYes")
    : bg(locale, "banner.standardsNo");
  if (state.kind === "none") {
    return {
      message: bg(locale, "banner.none.message"),
      standardsNote,
      actionLabel: bg(locale, "banner.none.actionLabel"),
    };
  }
  const parts: string[] = [];
  if (state.counts.project > 0) parts.push(bg(locale, "banner.count.project", { count: state.counts.project }));
  if (state.counts.affiliate > 0)
    parts.push(bg(locale, "banner.count.affiliate", { count: state.counts.affiliate }));
  if (state.counts.group > 0) parts.push(bg(locale, "banner.count.group", { count: state.counts.group }));
  return {
    message: bg(locale, "banner.applied.message", { total: state.total, parts: parts.join(" · ") }),
    standardsNote,
    actionLabel: bg(locale, "banner.applied.actionLabel"),
  };
}

// ── Source + attainment presentation (icon + text, never colour alone) ───

export const SOURCE_VIEW: Record<GoalSource, { icon: string; label: string; cls: string }> = {
  project: { icon: "◆", label: bg("ko", "source.project"), cls: "status-green" },
  affiliate: { icon: "▲", label: bg("ko", "source.affiliate"), cls: "status-in-progress" },
  group: { icon: "●", label: bg("ko", "source.group"), cls: "status-not-started" },
};

export function sourceView(
  source: GoalSource,
  locale = "ko",
): { icon: string; label: string; cls: string } {
  const base = SOURCE_VIEW[source] ?? SOURCE_VIEW.project;
  return { ...base, label: bg(locale, `source.${source}`) };
}

export const ATTAINMENT_VIEW: Record<AttainmentStatus | "not_set", { icon: string; label: string; cls: string }> = {
  met: { icon: "✓", label: bg("ko", "attainment.met"), cls: "status-green" },
  missed: { icon: "✕", label: bg("ko", "attainment.missed"), cls: "status-red" },
  indeterminate: { icon: "?", label: bg("ko", "attainment.indeterminate"), cls: "status-amber" },
  manual: { icon: "✎", label: bg("ko", "attainment.manual"), cls: "status-not-started" },
  not_set: { icon: "–", label: bg("ko", "attainment.not_set"), cls: "status-not-started" },
};

export function attainmentView(
  status: AttainmentStatus | null | undefined,
  locale = "ko",
): { icon: string; label: string; cls: string } {
  const key = status ?? "not_set";
  const base = ATTAINMENT_VIEW[key] ?? ATTAINMENT_VIEW.not_set;
  return { ...base, label: bg(locale, `attainment.${key in ATTAINMENT_VIEW ? key : "not_set"}`) };
}

/** Count statuses for a case's attainment entries (empty = no goals). */
export function summarizeAttainment(entries: CaseAttainmentEntry[] | null | undefined): Record<AttainmentStatus, number> {
  const out: Record<AttainmentStatus, number> = { met: 0, missed: 0, indeterminate: 0, manual: 0 };
  for (const e of entries ?? []) out[e.status] += 1;
  return out;
}

// ── Starter suggestions (METRIC_PRESETS keys only) ───────────────────────

/** Greenfield starter chips: NPV p50, IRR p50, final-year revenue, final-year
 * operating margin, plan period — all existing presets, nothing new. */
export const STARTER_METRIC_KEYS = ["npv", "irr", "revenue", "operating_margin", "period"] as const;

// ── Adoption ack ─────────────────────────────────────────────────────────

export const GOALS_ACK_REQUIRED_CODE = "goals_ack_required";
/** 400: the acknowledgement was sent without the mandatory non-empty note. */
export const GOALS_ACK_NOTE_REQUIRED_CODE = "goals_ack_note_required";
/** 503: the schema migration for goals has not been applied to the running server yet. */
export const MIGRATION_PENDING_CODE = "migration_pending";

/** Readable Korean text for a failed goals / target-check load; migration_pending gets a specific instruction. */
export function goalsLoadErrorText(err: unknown, fallback: string, locale = "ko"): string {
  const code = (err as { code?: string } | null)?.code;
  if (code === MIGRATION_PENDING_CODE) return bg(locale, "error.migrationPending");
  return err instanceof Error && err.message ? err.message : fallback;
}

/** Text for a failed adoption acknowledgement (the note is mandatory). */
export function goalsAckErrorText(err: unknown, locale = "ko"): string | null {
  const code = (err as { code?: string } | null)?.code;
  if (code === GOALS_ACK_NOTE_REQUIRED_CODE) return bg(locale, "error.ackNoteRequired");
  return null;
}
