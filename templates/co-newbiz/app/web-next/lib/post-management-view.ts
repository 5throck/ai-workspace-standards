// post-management-view — pure view helpers for the S12 post-management panel, the PMI page
// guard and the policy-migration panel (ADR-0161 Row 3). Client-safe: no server or db
// imports. The server stays the authority; these shapes mirror GET /post-management and
// GET /policy-migration.
// i18n (design 2026-10-23-i18n-ui-adoption, T3-6): render strings that used to come from
// lib/labels.ts maps are emitted as I18nText ({key, params} catalog keys or raw passthrough);
// consumers resolve with the ROOT translator via resolveI18n(). Form-validation and
// server-error surfaces stay Korean for now (INTERIM, baseline).
import type { BaselineVarianceView } from "./baseline-variance.ts";
import { PCT_EMPTY, formatBp, formatPct } from "./format.ts";
import { kt, rt, type I18nText } from "./execution-baseline-view.ts";
import { catalogText } from "./localization/prose.ts";

function pmv(locale: string | null | undefined, suffix: string, params: Record<string, string | number> = {}): string {
  return catalogText(locale ?? "ko", `components.postManagementView.${suffix}`, params);
}

export type { BaselineVarianceView };

export interface PostManagementApplicability {
  route: {
    track: string | null;
    sub_track: string | null;
    origin: string | null;
    case_type: string | null;
    basis: string;
  };
  portfolio_venture_monitoring: boolean;
  integration_monitoring: boolean;
  partnership_monitoring: boolean;
  pmi_applies: boolean;
  blocking: false;
}

export interface RampUpMeasure {
  section: string;
  measure_key: string;
  venture_class: string;
  target_value: string | null;
  actual_value: string | null;
  status: string;
}
export interface RampUpGoal {
  goal_id: string;
  metric_key: string;
  label: string | null;
  direction: string;
  target_value: number;
  judgement: string;
  reference_only: true;
}
export interface VentureClassOverrideEntry {
  review_cycle: string;
  before: string;
  after: string;
  note: string | null;
  by: string;
  at: string;
}
export interface EffectiveVentureClassView {
  default: string | null;
  effective: string | null;
  overridden: boolean;
  override: VentureClassOverrideEntry | null;
}
export interface GreenfieldRampUp {
  review_cycle: string | null;
  default_venture_class: string | null;
  venture_class?: EffectiveVentureClassView;
  measure_keys?: { financial: readonly string[]; strategic: readonly string[] };
  measures: RampUpMeasure[];
  goals: RampUpGoal[];
  gate_blocking: false;
}
export interface IntegrationMonitoring {
  synergy: {
    certifications: number;
    latest: { id: string; run_rate_bp: number; sustained_quarters: number; signed_at: string } | null;
  };
  key_talent: {
    total: number;
    active: number;
    departed_regretted: number;
    departed_planned: number;
    retention_pct: number | null;
  };
  recommended: true;
}
export interface PartnershipMonitoring {
  jv_terms: number;
  review_cycle: string | null;
  measures: Array<{ section: string; measure_key: string; status: string }>;
  recommended: true;
}
export interface PostManagementView {
  applicability: PostManagementApplicability;
  _localization?: {
    requested?: string | null;
    served?: Record<string, string>;
    fallbacks?: string[];
    stale?: string[];
    provenance?: Record<string, string>;
  };
  greenfield_ramp_up: GreenfieldRampUp | null;
  /** 2026-10-21 — S12 "실행 기준선 대비 차이" (greenfield; reference only, never gating). */
  baseline_variance?: BaselineVarianceView | null;
  integration_monitoring: IntegrationMonitoring | null;
  partnership_monitoring: PartnershipMonitoring | null;
}

export interface ApplicableItem {
  key: "portfolio_venture_monitoring" | "integration_monitoring" | "partnership_monitoring";
  label: I18nText;
  applies: boolean;
  /** Text that carries the meaning next to the chip (never colour only). */
  chip: I18nText;
  cls: "status-amber" | "status-not-started";
}

/** i18n: ADR-0161 S12 item id -> `common.pmItem.*` catalog key. */
export const PM_ITEM_KEY: Record<string, string> = {
  portfolio_venture_monitoring: "common.pmItem.portfolioVentureMonitoring",
  integration_monitoring: "common.pmItem.integrationMonitoring",
  partnership_monitoring: "common.pmItem.partnershipMonitoring",
};

/** The three ADR-0161 S12 items. Every applicable one is "recommended"; S12 has no gate, so none blocks.
 *  `ventureRecorder` — the venture-scorecard FORM is greenfield-only (T-20261022-001); for a
 *  brownfield internal/hybrid/joint project the recommendation is procedural
 *  (portfolio-venture-monitoring run outside the in-app form, ADR-0161 addendum 2026-10-22 b),
 *  and the chip says so instead of implying a recorder this screen does not offer (T-20261022-044). */
export function applicableItems(
  a: PostManagementApplicability,
  opts: { ventureRecorder?: "in_app" | "procedure_only" } = {},
): ApplicableItem[] {
  const keys = ["portfolio_venture_monitoring", "integration_monitoring", "partnership_monitoring"] as const;
  return keys.map((key) => ({
    key,
    label: kt(PM_ITEM_KEY[key]),
    applies: a[key],
    chip: !a[key]
      ? kt("common.pmChip.notApplicable")
      : key === "portfolio_venture_monitoring" && opts.ventureRecorder === "procedure_only"
        ? kt("common.pmChip.recommendedProcedureOnly")
        : kt("common.pmChip.recommended"),
    cls: a[key] ? "status-amber" : "status-not-started",
  }));
}

export const isGreenfieldRampUp = (
  v: PostManagementView | null,
): v is PostManagementView & { greenfield_ramp_up: GreenfieldRampUp } => !!v && v.greenfield_ramp_up !== null;

/** i18n: venture class -> `common.ventureClass.*` (unknown ids pass through raw). */
export const ventureClassI18n = (cls: string | null): I18nText =>
  cls ? kt(VENTURE_CLASS_I18N_KEY[cls] ?? cls) : rt("—");
export const VENTURE_CLASS_I18N_KEY: Record<string, string> = {
  driving: "common.ventureClass.driving",
  enabling: "common.ventureClass.enabling",
  emergent: "common.ventureClass.emergent",
};

/** i18n: S8 goal judgement -> `common.goalJudgement.*`; an unjudged goal never reads as met. */
export const GOAL_JUDGEMENT_I18N_KEY: Record<string, string> = {
  not_judged: "common.goalJudgement.not_judged",
  on_target: "common.goalJudgement.on_target",
  deviation: "common.goalJudgement.deviation",
  insufficient_evidence: "common.goalJudgement.insufficient_evidence",
};
export const goalJudgementI18n = (judgement: string): I18nText =>
  kt(GOAL_JUDGEMENT_I18N_KEY[judgement] ?? GOAL_JUDGEMENT_I18N_KEY.not_judged);

export const goalJudgementMeta = (judgement: string): { icon: string; cls: string } => {
  if (judgement === "on_target") return { icon: "●", cls: "status-green" };
  if (judgement === "deviation") return { icon: "◐", cls: "status-amber" };
  return { icon: "○", cls: "status-not-started" };
};

export const GOAL_DIRECTION_LABEL: Record<string, string> = {
  gte: pmv("ko", "goalDirection.gte"),
  lte: pmv("ko", "goalDirection.lte"),
}; // INTERIM-WORDING

export const goalDirectionText = (d: string, locale = "ko"): string =>
  d === "gte" || d === "lte" ? pmv(locale, `goalDirection.${d}`) : d;

/** run_rate_bp (basis points) as a percentage string — the ONE basis-point display. */
export const bpToPercent = (bp: number) => formatBp(bp);

/** Retention rate, already stored in percentage points — `unit: "percent"`, not a ratio. */
export const retentionText = (pct: number | null) => (pct === null ? PCT_EMPTY : formatPct(pct, { unit: "percent" }));

/** Message for a PMI write that the server refused as not applicable to this track. */
export function pmiErrorI18n(code: string | undefined, message: string | undefined, fallback: string): I18nText {
  if (code === "not_applicable_track") return kt("common.pmError.notApplicableTrack");
  return rt(message || fallback);
}

export const PMI_HIDDEN_NOTE = pmv("ko", "pmiHiddenNote"); // INTERIM-WORDING
export const pmiHiddenNote = (locale = "ko"): string => pmv(locale, "pmiHiddenNote");

// ── Policy migration (ADR-0161 retroactive application) ──────────────────

export interface PolicyMigrationApplies {
  track: string | null;
  sub_track: string | null;
  greenfield_execution_baseline: "applies" | "not_applicable" | "needs_classification";
  portfolio_venture_monitoring: boolean;
  integration_monitoring: boolean;
  partnership_monitoring: boolean;
  pmi_tab: boolean;
}
/** migration_note is a <=120 char summary; the full text lives in the append-only record, identified by migration_note_hash. */
export interface PolicyMigrationEntry {
  actor: string;
  at: string;
  completed_stages: string[];
  migration_note: string;
  migration_note_hash?: string | null;
}
export interface PolicyMigrationView {
  applies: PolicyMigrationApplies;
  completed_stages: string[];
  entry: PolicyMigrationEntry | null;
}

export interface MigrationPreviewRow {
  /** stable row id (the label is an I18nText now). */ id: string;
  label: I18nText;
  applies: boolean;
  text: I18nText;
}

/** What ADR-0161 applies to this project — render strings as I18nText. */
export function migrationPreview(a: PolicyMigrationApplies, completedStages: string[]): MigrationPreviewRow[] {
  const done = (s: string) => completedStages.includes(s);
  const baselineApplies = a.greenfield_execution_baseline === "applies";
  const baselineText = baselineApplies
    ? done("S11")
      ? kt("common.pmMigration.baselineDone")
      : kt("common.pmMigration.baselineBlocking")
    : a.greenfield_execution_baseline === "needs_classification"
      ? kt("common.pmMigration.needsClassification")
      : kt("common.pmMigration.notApplicable");
  const item = (id: string, key: string, applies: boolean) => ({
    id,
    label: kt(PM_ITEM_KEY[key]),
    applies,
    text: applies ? kt("common.pmMigration.s12RecommendedNoGate") : kt("common.pmMigration.notApplied"),
  });
  return [
    { id: "baseline", label: kt("common.pmMigration.baselineLabel"), applies: baselineApplies, text: baselineText },
    item("portfolio", "portfolio_venture_monitoring", a.portfolio_venture_monitoring),
    item("integration", "integration_monitoring", a.integration_monitoring),
    item("partnership", "partnership_monitoring", a.partnership_monitoring),
    {
      id: "pmi",
      label: kt("common.pmMigration.pmiScreenLabel"),
      applies: a.pmi_tab,
      text: a.pmi_tab ? kt("common.pmMigration.pmiKept") : kt("common.pmMigration.pmiHidden"),
    },
  ];
}

export function validateMigrationNote(raw: string, max = 2000, locale = "ko"): string | null {
  const t = raw.trim();
  if (!t) return pmv(locale, "migration.noteRequired");
  if (t.length > max) return pmv(locale, "migration.noteMax", { max });
  return null;
}

/** Whether to offer the migration form: lead, no earlier entry. */
export function migrationFormState(
  isLead: boolean,
  entry: PolicyMigrationEntry | null,
): "hidden" | "recorded" | "form" {
  if (!isLead) return "hidden";
  return entry ? "recorded" : "form";
}

// ── S12 greenfield scorecard cycle form (human-only POST post-management/scorecard) ──
// Client-side mirror of recordGreenfieldScorecardFromRequest; the server stays the authority.

export const SCORECARD_FORM_LIMITS = { measures: 20, note: 2000, evidence_ref: 500, measure_key: 120 } as const;
export const VENTURE_CLASS_VALUES = ["driving", "enabling", "emergent"] as const;
export const MEASURE_STATUS_VALUES = ["on_target", "deviation", "insufficient_evidence"] as const;
export const CUSTOM_GOAL_OPTION = "__custom_goal__";
export const EVIDENCE_REF_HINT = pmv("ko", "evidenceRefHint"); // INTERIM-WORDING
export const evidenceRefHint = (locale = "ko"): string => pmv(locale, "evidenceRefHint");

const CYCLE_RE = /^\d{4}-Q[1-4]$/;
const GOAL_KEY_RE = /^goal:[a-z0-9_]{1,100}$/;

export interface MeasureDraft {
  /** Stable React key; never sent. */
  uid: string;
  /** A documented key, or CUSTOM_GOAL_OPTION to use `custom_goal`. */
  measure_key: string;
  /** Metric part of a custom goal:<metric_key> (without the prefix). */
  custom_goal: string;
  value: string;
  target_value: string;
  status: string;
  evidence_ref: string;
  observed_at: string;
}

export interface ScorecardFormState {
  review_cycle: string;
  venture_class: string;
  note: string;
  measures: MeasureDraft[];
}

export const emptyMeasureDraft = (uid: string): MeasureDraft => ({
  uid,
  measure_key: "",
  custom_goal: "",
  value: "",
  target_value: "",
  status: "on_target",
  evidence_ref: "",
  observed_at: "",
});

/** Whether the chosen class differs from the sub-track default (then a note is required and the override is audited). */
export const isVentureOverride = (selected: string, def: string | null) => !!def && !!selected && selected !== def;

export const resolvedMeasureKey = (m: MeasureDraft) =>
  m.measure_key === CUSTOM_GOAL_OPTION ? `goal:${m.custom_goal.trim()}` : m.measure_key;

/** "" -> null; otherwise a finite number or NaN (invalid). */
function parseNum(raw: string): number | null {
  const t = raw.trim();
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : Number.NaN;
}

export interface ScorecardPayload {
  review_cycle: string;
  venture_class?: string;
  note?: string;
  measures: Array<{
    measure_key: string;
    value: number | null;
    target_value: number | null;
    status: string;
    evidence_ref: string;
    observed_at?: string;
  }>;
}

/** Validate the form (mirrors server rules) and build the request body. Errors are Korean strings. */
export function buildScorecardPayload(
  f: ScorecardFormState,
  def: string | null,
  locale = "ko",
): { ok: true; payload: ScorecardPayload } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const cycle = f.review_cycle.trim();
  if (!CYCLE_RE.test(cycle)) errors.push(pmv(locale, "scorecard.cycleFormat")); // INTERIM-WORDING
  const override = isVentureOverride(f.venture_class, def);
  const note = f.note.trim();
  if (override && !note) errors.push(pmv(locale, "scorecard.noteRequired")); // INTERIM-WORDING
  if (note.length > SCORECARD_FORM_LIMITS.note)
    errors.push(pmv(locale, "scorecard.noteMax", { max: SCORECARD_FORM_LIMITS.note }));
  if (f.measures.length === 0) errors.push(pmv(locale, "scorecard.atLeastOneMeasure"));
  if (f.measures.length > SCORECARD_FORM_LIMITS.measures * 2)
    errors.push(pmv(locale, "scorecard.tooManyMeasures", { max: SCORECARD_FORM_LIMITS.measures * 2 }));
  const seen = new Set<string>();
  const measures: ScorecardPayload["measures"] = [];
  f.measures.forEach((m, i) => {
    const at = pmv(locale, "scorecard.itemLabel", { index: i + 1 });
    const key = resolvedMeasureKey(m);
    if (!m.measure_key) errors.push(pmv(locale, "scorecard.selectMeasureKey", { at }));
    else if (m.measure_key === CUSTOM_GOAL_OPTION && !GOAL_KEY_RE.test(key))
      errors.push(pmv(locale, "scorecard.goalKeyFormat", { at }));
    else if (seen.has(key)) errors.push(pmv(locale, "scorecard.duplicateKey", { at, key }));
    if (key) seen.add(key);
    const value = parseNum(m.value);
    const target = parseNum(m.target_value);
    if (Number.isNaN(value)) errors.push(pmv(locale, "scorecard.valueNumber", { at }));
    if (Number.isNaN(target)) errors.push(pmv(locale, "scorecard.targetNumber", { at }));
    if (!(MEASURE_STATUS_VALUES as readonly string[]).includes(m.status))
      errors.push(pmv(locale, "scorecard.selectStatus", { at }));
    else if (m.status !== "insufficient_evidence" && (value === null || target === null))
      errors.push(pmv(locale, "scorecard.insufficientStatus", { at }));
    const ev = m.evidence_ref.trim();
    if (!ev || ev.length > SCORECARD_FORM_LIMITS.evidence_ref || !isValidEvidenceRefText(ev))
      errors.push(pmv(locale, "scorecard.evidenceRefFormat", { at, hint: evidenceRefHint(locale) }));
    const obs = m.observed_at.trim();
    if (obs && !/^\d{4}-\d{2}-\d{2}$/.test(obs)) errors.push(pmv(locale, "scorecard.observedAtFormat", { at }));
    measures.push({
      measure_key: key,
      value: Number.isNaN(value) ? null : value,
      target_value: Number.isNaN(target) ? null : target,
      status: m.status,
      evidence_ref: ev,
      ...(obs ? { observed_at: obs } : {}),
    });
  });
  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    payload: {
      review_cycle: cycle,
      ...(f.venture_class ? { venture_class: f.venture_class } : {}),
      ...(note ? { note } : {}),
      measures,
    },
  };
}

/** Mirror of db/lib/evidence-ref.ts isValidEvidenceRef (client-safe copy). */
export function isValidEvidenceRefText(ref: string): boolean {
  const t = ref.trim();
  if (t.length === 0 || /\s/.test(t)) return false;
  if (t.startsWith("doc:")) return t.length > 4;
  if (t.startsWith("src:")) return t.length > 4;
  if (t.startsWith("https://")) return t.length > 8;
  return false;
}

/** Localized message for a scorecard POST failure. The specific server detail is appended for
 * invalid_request only (it names the offending field) so a generic code never hides it. */
export function scorecardErrorText(
  code: string | undefined,
  status: number | undefined,
  message: string | undefined,
  locale = "ko",
): string {
  const key = code ?? (status === 404 ? "not_found" : undefined);
  const base = key ? catalogText(locale, `errors.codes.${key}`) : undefined;
  const resolvedBase = base && base !== `errors.codes.${key}` ? base : undefined;
  if (key === "invalid_request" && message) return resolvedBase ? `${resolvedBase} (${message})` : message;
  return resolvedBase ?? message ?? catalogText(locale, "components.postManagementView.scorecardDefault");
}

/** Plain line for the effective venture class: "기본값" or "변경됨 (who, when, note)".
 *  `resolveClass` renders a class id for display (the caller resolves the class catalog key). */
export function effectiveClassText(
  v: EffectiveVentureClassView | undefined,
  fallbackDefault: string | null,
  resolveClass: (cls: string | null) => string,
  locale = "ko",
): string {
  if (!v)
    return catalogText(locale, "components.postManagementView.class.default", { cls: resolveClass(fallbackDefault) });
  if (!v.overridden)
    return catalogText(locale, "components.postManagementView.class.default", { cls: resolveClass(v.effective) });
  const o = v.override;
  if (!o)
    return catalogText(locale, "components.postManagementView.class.overriddenDefault", {
      cls: resolveClass(v.effective),
      default: resolveClass(v.default),
    });
  const when = o.at ? o.at.slice(0, 10) : "—";
  return catalogText(locale, "components.postManagementView.class.overridden", {
    cls: resolveClass(v.effective),
    by: o.by,
    when,
    note: o.note ? catalogText(locale, "components.postManagementView.class.noteSuffix", { note: o.note }) : "",
  });
}
