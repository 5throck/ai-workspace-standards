// business-targets — group/affiliate business-target standards (md_business_target,
// migration 0082 / ADR-0114) plus the fs-gate evidence read model that compares
// them against the adopted business case. Standards are business content managed
// per group on /our-company (ADR-0191 amends ADR-0114 ownership); per the boundary in ADR-0114 they surface at the fs gate as
// reference evidence only — a miss never blocks a gate by itself.
import { getDb } from "../../../db/client.ts";
import { ulid } from "../../../db/lib/ulid.ts";
import { appendAudit } from "../../../db/lib/access-control.ts";
import type { BusinessCaseView } from "./business-case.ts";
import { listProjectGoals, type ProjectGoalRow } from "./project-goals.ts";
import {
  CUSTOM_METRIC_KEY,
  METRIC_PRESETS,
  formatDirectionLabel,
  formatTargetValue,
  metricPresetLabel,
  parseDirection,
  parseTargetValue,
  presetFor,
} from "./business-targets-format.ts";
import type { MetricPreset, TargetDirection, TargetUnit } from "./business-targets-format.ts";
import { catalogText } from "./localization/prose.ts";
import { storedTextLocalization } from "./localization/stored-text.ts";
import type { LocalizationMetadata } from "./localization/read.ts";

export {
  CUSTOM_METRIC_KEY,
  METRIC_PRESETS,
  formatDirectionLabel,
  formatTargetValue,
  parseDirection,
  parseTargetValue,
  presetFor,
};
export type { MetricPreset, TargetDirection, TargetUnit };

export interface BusinessTargetRow {
  id: string;
  group_id: string;
  member_id: string | null;
  metric_key: string;
  label: string | null;
  direction: TargetDirection;
  target_value: number;
  created_at: string;
  updated_at: string | null;
  group_name: string;
  member_name: string | null;
}

export function listBusinessTargets(groupId?: string): BusinessTargetRow[] {
  return getDb()
    .query(
      `SELECT t.id, t.group_id, t.member_id, t.metric_key, t.label, t.direction, t.target_value,
              t.created_at, t.updated_at,
              g.name AS group_name, m.company_name AS member_name
       FROM md_business_target t
       JOIN company_group g ON g.id = t.group_id
       LEFT JOIN company_group_member m ON m.id = t.member_id
       WHERE t.deleted_at IS NULL${groupId ? " AND t.group_id = ?" : ""}
       ORDER BY g.name, m.company_name, t.metric_key, t.label`,
    )
    .all(...(groupId ? [groupId] : [])) as unknown as BusinessTargetRow[];
}

/** The fields evaluation needs. Standards rows and project goals both satisfy it. */
export type TargetRowCore = Pick<
  BusinessTargetRow,
  "id" | "metric_key" | "label" | "direction" | "target_value" | "created_at"
> & { updated_at?: string | null; content_locale?: string | null };

export type StandardSource = "affiliate" | "group";
export type TargetSource = "project" | StandardSource;

export interface ShadowedTarget {
  source: StandardSource;
  row: BusinessTargetRow;
}

export interface ResolvedTarget {
  row: TargetRowCore;
  source: TargetSource;
  /** Lower-precedence rows this one shadows (project > affiliate > group). */
  shadowed: ShadowedTarget[];
  /** Legacy alias (kept one release, ADR-0159): group-common row shadowed by an
   * affiliate-specific standard. Always null for project goals. */
  overridden: BusinessTargetRow | null;
  /** Display name of the source (project / affiliate / group). Filled by
   * resolveProjectTargets; evaluateTargets falls back to the scope. */
  source_name?: string;
  /** Project goals only. */
  rationale?: string | null;
  set_by?: string | null;
}

/** Per-metric resolution: an affiliate-specific row wins over the group-common
 * row for the same metric (custom metrics are distinct rows via label). */
export function resolveBusinessTargets(groupId: string, memberId: string | null): ResolvedTarget[] {
  const rows = getDb()
    .query(
      `SELECT t.id, t.group_id, t.member_id, t.metric_key, t.label, t.direction, t.target_value,
              t.created_at, t.updated_at,
              g.name AS group_name, m.company_name AS member_name
       FROM md_business_target t
       JOIN company_group g ON g.id = t.group_id
       LEFT JOIN company_group_member m ON m.id = t.member_id
       WHERE t.deleted_at IS NULL AND t.group_id = ? AND (t.member_id IS NULL OR t.member_id = ?)
       ORDER BY t.metric_key, t.label`,
    )
    .all(groupId, memberId) as unknown as BusinessTargetRow[];
  const byKey = new Map<string, { affiliate?: BusinessTargetRow; group?: BusinessTargetRow }>();
  for (const r of rows) {
    const key = `${r.metric_key}\u0000${r.label ?? ""}`;
    const slot = byKey.get(key) ?? {};
    if (r.member_id) slot.affiliate = r;
    else slot.group = r;
    byKey.set(key, slot);
  }
  const resolved: ResolvedTarget[] = [];
  for (const [, slot] of byKey) {
    if (slot.affiliate) {
      const shadowed: ShadowedTarget[] = slot.group ? [{ source: "group", row: slot.group }] : [];
      resolved.push({
        row: slot.affiliate,
        source: "affiliate",
        shadowed,
        overridden: slot.group ?? null,
        source_name: slot.affiliate.member_name ?? undefined,
      });
    } else if (slot.group) {
      resolved.push({
        row: slot.group,
        source: "group",
        shadowed: [],
        overridden: null,
        source_name: slot.group.group_name,
      });
    }
  }
  return resolved;
}

export interface ProjectTargetScope {
  groupId: string;
  groupName: string;
  memberId: string | null;
  memberName: string | null;
}

/** Resolve the standards scope of a project. `md_project.company_id` (0047)
 * references md_company — for brownfield it can be the acquisition target, not
 * an affiliate — so it is matched against the self-registry the way promotion
 * links companies (dart_corp_code first, then name; project.repository
 * precedent). When nothing matches and the deployment has exactly ONE active
 * group, that group's common standards apply (the typical single-group
 * workspace); otherwise the scope is unresolved and every surface says so. */
export function projectTargetScope(projectId: string): ProjectTargetScope | null {
  const db = getDb();
  const linked = db
    .query(
      `SELECT m.id AS member_id, m.company_name AS member_name,
              g.id AS group_id, g.name AS group_name
       FROM md_project p
       JOIN md_company c ON c.id = p.company_id
       JOIN company_group_member m
         ON (m.dart_corp_code IS NOT NULL AND m.dart_corp_code = c.dart_corp_code)
            OR m.company_name = c.name_ko
       JOIN company_group g ON g.id = m.group_id
       WHERE p.id = ? AND m.deleted_at IS NULL
       ORDER BY (m.dart_corp_code IS NOT NULL AND m.dart_corp_code = c.dart_corp_code) DESC
       LIMIT 1`,
    )
    .get(projectId) as { member_id: string; member_name: string; group_id: string; group_name: string } | undefined;
  if (linked) {
    return {
      groupId: linked.group_id,
      groupName: linked.group_name,
      memberId: linked.member_id,
      memberName: linked.member_name,
    };
  }
  // Single-group deployment: group-common standards apply without a company link.
  const groups = db.query("SELECT id, name FROM company_group WHERE deleted_at IS NULL").all() as Array<{
    id: string;
    name: string;
  }>;
  if (groups.length === 1)
    return { groupId: groups[0].id, groupName: groups[0].name, memberId: null, memberName: null };
  return null;
}

/** Project goals > affiliate standard > group standard, per metric (ADR-0159).
 * Project goals apply even when the standards scope is unresolved (scope null);
 * the standards merge in only when `projectTargetScope` resolves. */
export function resolveProjectTargets(projectId: string): {
  scope: ProjectTargetScope | null;
  resolved: ResolvedTarget[];
} {
  const scope = projectTargetScope(projectId);
  const standards = scope ? resolveBusinessTargets(scope.groupId, scope.memberId) : [];
  const goals = listProjectGoals(projectId);
  if (goals.length === 0) return { scope, resolved: standards };

  const proj = getDb()
    .query("SELECT COALESCE(project_name, project_no) AS name FROM md_project WHERE id = ?")
    .get(projectId) as { name: string } | null;
  const keyOf = (r: { metric_key: string; label: string | null }) => `${r.metric_key}\u0000${r.label ?? ""}`;
  const standardByKey = new Map(standards.map((t) => [keyOf(t.row), t]));
  const goalKeys = new Set<string>();
  const resolved: ResolvedTarget[] = [];
  for (const g of goals as ProjectGoalRow[]) {
    const key = keyOf(g);
    goalKeys.add(key);
    const std = standardByKey.get(key);
    // Shadowed list mirrors precedence: the winning standard first (affiliate
    // before group), then whatever that standard itself shadowed.
    const shadowed: ShadowedTarget[] = std
      ? [{ source: std.source as StandardSource, row: std.row as BusinessTargetRow }, ...std.shadowed]
      : [];
    resolved.push({
      row: g,
      source: "project",
      shadowed,
      overridden: null,
      source_name: proj?.name ?? projectId,
      rationale: g.rationale,
      set_by: g.created_by,
    });
  }
  for (const t of standards) if (!goalKeys.has(keyOf(t.row))) resolved.push(t);
  return { scope, resolved };
}

// ── fs evidence: standards vs adopted case ─────────────────────────────────

export type TargetCheckStatus = "met" | "missed" | "indeterminate" | "manual";

export interface TargetCheckEntry {
  metric_key: string;
  label: string;
  direction: TargetDirection;
  target_value: number;
  unit: TargetUnit;
  custom: boolean;
  source: TargetSource;
  source_name: string;
  /** Structured lower-precedence values this entry shadows (ADR-0159). */
  shadowed: Array<{ source: StandardSource; target_value: number }>;
  /** Human-readable form of `shadowed`; null when nothing is shadowed. */
  shadowed_note: string | null;
  /** Legacy alias of `shadowed_note` (kept one release). */
  overridden_note: string | null;
  /** Project goals only: why the goal was set, and by whom. */
  rationale: string | null;
  set_by: string | null;
  as_of: string; // standard's updated_at ?? created_at
  actual: number | null;
  actual_basis: string;
  actual_basis_code?: "contract_cash_flow_irr";
  /** Human-entered goal rationale metadata (class-3 stored text). */
  _localization?: LocalizationMetadata;
  status: TargetCheckStatus;
}

export interface TargetCheckResult {
  /** Standards (group/affiliate) scope; null when unresolved. Project goals apply regardless. */
  scope: ProjectTargetScope | null;
  goal_count_by_source: Record<TargetSource, number>;
  entries: TargetCheckEntry[];
}

export function countGoalsBySource(entries: Array<{ source: TargetSource }>): Record<TargetSource, number> {
  const out: Record<TargetSource, number> = { project: 0, affiliate: 0, group: 0 };
  for (const e of entries) out[e.source] += 1;
  return out;
}

/** Final-year amount of a business-case line: `annual_amount_krw_m` is the
 * amount AT the line's start year and compounds at `growth_rate`, matching the
 * S8 page rendering ("y{start_year}, 성장 {growth_rate}%"). Lines starting
 * beyond the horizon contribute nothing. A line whose `end_year` has passed
 * before the final year contributes 0 (its spending window has expired). */
export function finalYearLineAmount(
  line: { annual_amount_krw_m: number; start_year: number; growth_rate: number; end_year?: number | null },
  horizonYears: number,
): number {
  if (line.start_year > horizonYears) return 0;
  if (line.end_year != null && line.end_year < horizonYears) return 0;
  const exponent = Math.max(0, horizonYears - line.start_year);
  return line.annual_amount_krw_m * (1 + line.growth_rate) ** exponent;
}

/** Operating margin uses labor+opex as operating costs; capex is investment and
 * stays out of the margin numerator (documented in ADR-0114). `gov_rnd`
 * (government R&D grants) falls through the same way — it isn't core
 * commercial revenue either (ADR-0138). */
export function finalYearCaseFigures(adopted: BusinessCaseView): {
  revenueKrwM: number | null;
  operatingMargin: number | null;
} {
  let revenue = 0;
  let operatingCost = 0;
  for (const line of adopted.lines) {
    const amount = finalYearLineAmount(line, adopted.horizon_years);
    if (line.category === "revenue") revenue += amount;
    else if (line.category === "labor" || line.category === "opex") operatingCost += amount;
  }
  if (revenue <= 0) return { revenueKrwM: null, operatingMargin: null };
  return { revenueKrwM: revenue, operatingMargin: (revenue - operatingCost) / revenue };
}

/** p50 NPV/IRR of the requested scenario only. No fallback to another scenario's p50: when the
 * requested scenario's p50 is missing the result is indeterminate with `missing` set. Since
 * 2026-10-28 (D4) callers pass the JUDGED case's own scenario (the adopted case, or base
 * before adoption) - never the engine-recommended one, which is usually the upside. */
function baseCaseSim(
  adopted: BusinessCaseView,
  recommendedScenario: string | null,
): { npv_krw_m: number | null; irr: number | null; missing: boolean } {
  const base = adopted.simulations.find(
    (s) => s.percentile === "p50" && recommendedScenario != null && s.scenario === recommendedScenario,
  );
  if (!base) return { npv_krw_m: null, irr: null, missing: true };
  return { npv_krw_m: base.npv_krw_m, irr: base.irr, missing: false };
}

function directionMet(direction: TargetDirection, actual: number, target: number): boolean {
  return direction === "gte" ? actual >= target : actual <= target;
}

function shadowLabel(source: StandardSource, locale: string): string {
  return catalogText(locale, `components.businessTargets.shadowLabel.${source}`);
}

interface EvalContext {
  /** Prefix for the NPV/IRR basis text, e.g. "채택 Case". */
  simBasis: string;
  contractIrr?: { value: number | null };
  caseCase: BusinessCaseView | null;
  sim: { npv_krw_m: number | null; irr: number | null; missing?: boolean };
  locale: string;
}

function evaluateResolved(
  resolved: ResolvedTarget[],
  scope: ProjectTargetScope | null,
  ctx: EvalContext,
): TargetCheckEntry[] {
  const { caseCase: adoptedCase, sim } = ctx;
  const figures = adoptedCase ? finalYearCaseFigures(adoptedCase) : { revenueKrwM: null, operatingMargin: null };

  return resolved.map(({ row, source, shadowed, source_name, rationale, set_by }) => {
    const preset = presetFor(row.metric_key);
    const unit: TargetUnit = preset?.unit ?? "none";
    const custom = !preset;
    const label = preset ? metricPresetLabel(preset.key, ctx.locale) : (row.label ?? row.metric_key);
    const locale = ctx.locale;
    const shadowed_note =
      shadowed.length > 0
        ? catalogText(locale, "components.businessTargets.basis.shadowedNote", {
            shadowed: shadowed
              .map((x) => `${shadowLabel(x.source, locale)} ${formatTargetValue(x.row.target_value, unit, locale)}`)
              .join(" · "),
          })
        : null;
    const as_of = row.updated_at ?? row.created_at;

    let actual: number | null = null;
    let actual_basis = "";
    let status: TargetCheckStatus;
    if (custom || !preset?.computable) {
      status = "manual";
      actual_basis = catalogText(locale, "components.businessTargets.basis.customManual");
    } else if (!adoptedCase) {
      status = "indeterminate";
      actual_basis = catalogText(locale, "components.businessTargets.basis.noCase");
    } else if (row.metric_key === "revenue") {
      actual = figures.revenueKrwM;
      actual_basis = catalogText(locale, "components.businessTargets.basis.revenue");
      status =
        actual == null ? "indeterminate" : directionMet(row.direction, actual, row.target_value) ? "met" : "missed";
    } else if (row.metric_key === "operating_margin") {
      actual = figures.operatingMargin;
      actual_basis = catalogText(locale, "components.businessTargets.basis.operatingMargin");
      status =
        actual == null ? "indeterminate" : directionMet(row.direction, actual, row.target_value) ? "met" : "missed";
    } else if (row.metric_key === "period") {
      actual = adoptedCase.horizon_years;
      actual_basis = catalogText(locale, "components.businessTargets.basis.period");
      status = directionMet(row.direction, actual, row.target_value) ? "met" : "missed";
    } else if (row.metric_key === "npv") {
      actual = sim.npv_krw_m;
      actual_basis = sim.missing
        ? catalogText(locale, "components.businessTargets.basis.npvMissing")
        : catalogText(locale, "components.businessTargets.basis.npv", {
            simBasis: ctx.simBasis,
            scenario:
              adoptedCase.scenario ?? catalogText(locale, "components.businessTargets.basis.scenarioUnspecified"),
          });
      status =
        actual == null ? "indeterminate" : directionMet(row.direction, actual, row.target_value) ? "met" : "missed";
    } else if (row.metric_key === "irr") {
      actual = ctx.contractIrr ? ctx.contractIrr.value : sim.irr;
      actual_basis = ctx.contractIrr
        ? catalogText(locale, "stages.s8.goalAttainment.contractCashFlowIrr")
        : sim.missing
          ? catalogText(locale, "components.businessTargets.basis.npvMissing")
          : catalogText(locale, "components.businessTargets.basis.irr", {
              simBasis: ctx.simBasis,
              scenario:
                adoptedCase.scenario ?? catalogText(locale, "components.businessTargets.basis.scenarioUnspecified"),
            });
      status =
        actual == null ? "indeterminate" : directionMet(row.direction, actual, row.target_value) ? "met" : "missed";
    } else {
      status = "manual";
      actual_basis = catalogText(locale, "components.businessTargets.basis.customManual");
    }

    return {
      metric_key: row.metric_key,
      label,
      direction: row.direction,
      target_value: row.target_value,
      unit,
      custom,
      source,
      source_name: source_name ?? (source === "affiliate" ? (scope?.memberName ?? "") : (scope?.groupName ?? "")),
      shadowed: shadowed.map((x) => ({ source: x.source, target_value: x.row.target_value })),
      shadowed_note,
      overridden_note: shadowed_note,
      rationale: rationale ?? null,
      set_by: set_by ?? null,
      as_of,
      actual,
      actual_basis,
      ...(rationale
        ? {
            _localization: storedTextLocalization(locale, row.content_locale ?? "ko", ["/rationale"], "human_edited"),
          }
        : {}),
      ...(row.metric_key === "irr" && ctx.contractIrr ? { actual_basis_code: "contract_cash_flow_irr" as const } : {}),
      status,
    };
  });
}

/** Which case the goals were judged on (D4, 2026-10-28): the case the person ADOPTED, or - before any
 * adoption - the base-scenario case. NEVER the engine-recommended scenario (max p05, usually upside). */
export type GoalJudgedBasis = "adopted" | "base_fallback";

/** Build the fs-gate evidence entries on `caseView`'s OWN scenario p50 (so /target-check and the
 * S8 lens summary agree). `caseView === null` (nothing adoptable) yields "indeterminate" for
 * computable metrics - a missing case is a fact, not a judgement. Custom metrics are always "manual". */
export function evaluateTargets(
  resolved: ResolvedTarget[],
  scope: ProjectTargetScope | null,
  caseView: BusinessCaseView | null,
  basis: GoalJudgedBasis = "adopted",
  locale = "ko",
): TargetCheckEntry[] {
  const sim = caseView ? baseCaseSim(caseView, caseView.scenario) : { npv_krw_m: null, irr: null, missing: false };
  return evaluateResolved(resolved, scope, {
    simBasis: catalogText(
      locale,
      `components.businessTargets.simBasis.${basis === "adopted" ? "adopted" : "preAdoption"}`,
    ),
    caseCase: caseView,
    sim,
    locale,
  });
}

/** Same status logic as evaluateTargets, for ANY scenario case so the scenario
 * comparison can show goal attainment per case (ADR-0159). `scenario` selects
 * which of the case's p50 simulations feeds NPV/IRR (default: the case's own
 * scenario). A missing simulation yields "indeterminate", never "missed". */
export function evaluateTargetsForCase(
  resolved: ResolvedTarget[],
  caseView: BusinessCaseView,
  scenario: string | null = caseView.scenario,
  contractIrr?: { value: number | null },
  locale = "ko",
): TargetCheckEntry[] {
  const sim = baseCaseSim(caseView, scenario);
  return evaluateResolved(resolved, null, {
    simBasis: catalogText(locale, "components.businessTargets.basis.extraCase"),
    caseCase: caseView,
    sim,
    contractIrr,
    locale,
  });
}

// ── group-scoped CRUD (soft delete per the 0081 tombstone convention) ──────────────

export interface CreateTargetInput {
  groupId: string;
  memberId: string | null;
  metricKey: string;
  label: string | null;
  direction: TargetDirection;
  targetValue: number;
  actor: string;
}

function validateRefs(db: ReturnType<typeof getDb>, input: CreateTargetInput): string | null {
  const group = db.query("SELECT id FROM company_group WHERE id = ? AND deleted_at IS NULL").get(input.groupId);
  if (!group) return "unknown_group";
  if (input.memberId != null) {
    const member = db
      .query("SELECT id FROM company_group_member WHERE id = ? AND group_id = ? AND deleted_at IS NULL")
      .get(input.memberId, input.groupId);
    if (!member) return "unknown_member";
  }
  return null;
}

export function createBusinessTarget(input: CreateTargetInput): { ok: true; id: string } | { ok: false; code: string } {
  const db = getDb();
  const refError = validateRefs(db, input);
  if (refError) return { ok: false, code: refError };
  if (!Number.isFinite(input.targetValue)) return { ok: false, code: "invalid_value" };
  if (input.metricKey === CUSTOM_METRIC_KEY && !(input.label ?? "").trim())
    return { ok: false, code: "custom_label_required" };
  const now = new Date().toISOString();
  const id = ulid();
  try {
    db.run(
      `INSERT INTO md_business_target (id, group_id, member_id, metric_key, label, direction, target_value, created_by, created_at)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [
        id,
        input.groupId,
        input.memberId,
        input.metricKey,
        input.label,
        input.direction,
        input.targetValue,
        input.actor,
        now,
      ],
    );
  } catch (err) {
    // idx_bt_scope_metric_active — duplicate scope+metric for the same scope
    return {
      ok: false,
      code: err instanceof Error && err.message.includes("UNIQUE") ? "duplicate_target" : "insert_failed",
    };
  }
  appendAudit(db, { actor: input.actor, action: "business_target_add", target: `md_business_target:${id}`, now });
  return { ok: true, id };
}

export interface UpdateTargetInput {
  id: string;
  direction?: TargetDirection;
  targetValue?: number;
  actor: string;
  /** When set, the row must belong to this group (route-scope guard). */
  groupId?: string;
}

/** Standards are edited in place (value/direction); scope and metric are
 * immutable after create — change them by delete + re-create. */
export function updateBusinessTarget(input: UpdateTargetInput): { ok: true } | { ok: false; code: string } {
  const db = getDb();
  const row = db
    .query(
      `SELECT id FROM md_business_target WHERE id = ? AND deleted_at IS NULL${input.groupId ? " AND group_id = ?" : ""}`,
    )
    .get(...(input.groupId ? [input.id, input.groupId] : [input.id]));
  if (!row) return { ok: false, code: "not_found" };
  if (input.targetValue !== undefined && !Number.isFinite(input.targetValue))
    return { ok: false, code: "invalid_value" };
  const sets: string[] = [];
  const vals: Array<string | number> = [];
  if (input.direction !== undefined) {
    sets.push("direction = ?");
    vals.push(input.direction);
  }
  if (input.targetValue !== undefined) {
    sets.push("target_value = ?");
    vals.push(input.targetValue);
  }
  if (sets.length === 0) return { ok: false, code: "no_fields" };
  sets.push("updated_at = ?");
  vals.push(new Date().toISOString());
  vals.push(input.id);
  db.run(`UPDATE md_business_target SET ${sets.join(", ")} WHERE id = ?`, vals);
  appendAudit(db, {
    actor: input.actor,
    action: "business_target_update",
    target: `md_business_target:${input.id}`,
    now: new Date().toISOString(),
  });
  return { ok: true };
}

export function deleteBusinessTarget(
  id: string,
  actor: string,
  reason: string,
  groupId?: string,
): { ok: true } | { ok: false; code: string } {
  const db = getDb();
  const res = db.run(
    `UPDATE md_business_target SET deleted_at = ?, deleted_by = ?, delete_reason = ?
     WHERE id = ? AND deleted_at IS NULL${groupId ? " AND group_id = ?" : ""}`,
    [new Date().toISOString(), actor, reason || "사용자 삭제", id, ...(groupId ? [groupId] : [])],
  );
  if (res.changes === 0) return { ok: false, code: "not_found" };
  appendAudit(db, {
    actor,
    action: "business_target_delete",
    target: `md_business_target:${id}`,
    now: new Date().toISOString(),
  });
  return { ok: true };
}
