// @version 1.1.0 (2026-10-28: goalJudgedCase D4, uncertainty_scope D7)
// business-case — read/model helpers for the S8 surface (ADR-0098 §3/§4).
// Both write paths (automatic generation via lib/business-case-generator.ts
// and manual CRUD via the API) land in the same tables, so every read here is
// write-path-agnostic — the S8 completion check cannot tell the difference
// and does not need to.
// ADR-0143: brownfield cases carry a target axis (business_case_model
// .target_id); target selection is a human process_run record
// (s8_target_select) and brownfield adoption is constrained to the selected
// target's cases.
import { getDb } from "../../../db/client.ts";
import { ulid } from "../../../db/lib/ulid.ts";
import { appendAudit } from "../../../db/lib/access-control.ts";
import { uncertaintyScopeForCase, type UncertaintyScope } from "./uncertainty-scope.ts";
import { hideHistoricalForGreenfield } from "./business-case-legacy.ts";
import {
  SCENARIOS,
  recommendedFromDb,
  recommendTargetsFromDb,
  enginesMixedAcrossTargets,
  methodsMixedAcrossTargets,
  resolveConfirmedEvBand,
  evRevenueBandPayload,
  type EvRevenueBandPayload,
  type Scenario,
  type TargetComparisonRow,
} from "./business-case-generator.ts";
import { listShortlistSubjects } from "./business-case-generator.ts";
import { evaluateTargets, resolveProjectTargets } from "./business-targets.ts";
import { resolveOrCreateCompany } from "./brownfield-targets.ts";
import { SPEC_VERSION } from "./spec-activities.generated.ts";
import { applyDdReselection, selectedTargetId } from "./dd-target.ts";
import { resolveTrack } from "./project-track.ts";

/** Typed not-found error (D5): routes map this to HTTP 404 via instanceof
 *  instead of matching on message prefixes, so rewording a lib message can
 *  never silently change the status mapping. */
export class NotFoundError extends Error {}

export interface SimulationRow {
  id: string;
  model_id: string;
  scenario: string;
  percentile: string;
  npv_krw_m: number;
  irr: number | null;
  note: string | null;
}

export interface LineRow {
  id: string;
  category: "labor" | "opex" | "capex" | "revenue";
  name: string;
  annual_amount_krw_m: number;
  /** 단위 계약(migration 0134) — 금액 행마다 명시. 기본 'KRW_M'(백만 원). */
  unit: string | null;
  start_year: number;
  /** ADR-0174 slice 2 — spending-window end year; NULL = runs through the horizon. */
  end_year: number | null;
  growth_rate: number;
  note: string | null;
}

export interface BusinessCaseView {
  id: string;
  kind: string;
  name: string;
  horizon_years: number;
  scenario: Scenario | null;
  /** ADR-0117 dual-perspective valuation — market_forward (진행 1차) or
   *  historical (비교 근거). Legacy rows default to market_forward. */
  variant: "market_forward" | "historical";
  /** ADR-0143 target axis — the brownfield shortlist subject this case
   *  analyzes. NULL for greenfield/project-level cases. */
  target_id: string | null;
  target_name: string | null;
  /** Only set for `includeExcludedTargets` callers (history views): true when the case's
   *  target is no longer on the Short List. Absent on the default (filtered) read. */
  target_excluded?: boolean;
  source: "generated" | "manual";
  recommended: boolean;
  adopted: boolean;
  created_by: string;
  inputs_json?: string | null;
  /** D7: which drivers the NPV band reflects / holds constant, read from the run snapshot (null when none). */
  uncertainty_scope?: UncertaintyScope | null;
  created_at: string;
  /** ADR-0158 — set when a human archived this pre-ADR-0143 model instead of
   *  deleting it (it is referenced by an adoption / gate record). */
  archived_at: string | null;
  archived_by: string | null;
  lines: LineRow[];
  simulations: SimulationRow[];
}

/** The adoption marker: a human-only process_run row (stage s8_case_adopt) —
 * generation never writes this stage, and the adopt API is its only writer. */
export interface AdoptionRecord {
  modelId: string;
  adoptedBy: string;
  adoptedAt: string;
  /** ADR-0206: why the adoption no longer matches the Short List / selection (null = current).
   *  Filled by `listBusinessCases`; the human record itself is never altered. */
  stale?: StaleReason | null;
}

/** The human target-selection record (ADR-0143): a process_run row
 * (stage s8_target_select) — the selection API is its only writer. */
export interface TargetSelectionRecord {
  targetId: string;
  rationale: string;
  selectedBy: string;
  selectedAt: string;
}

export function latestAdoption(projectId: string): AdoptionRecord | null {
  const row = getDb()
    .query(
      `SELECT meta_json, started_by, started_at FROM process_run
       WHERE entity_type = 'project' AND entity_id = ? AND stage = 's8_case_adopt' AND status = 'done'
       ORDER BY started_at DESC, id DESC LIMIT 1`,
    )
    .get(projectId) as { meta_json: string | null; started_by: string; started_at: string } | undefined;
  if (!row?.meta_json) return null;
  try {
    const meta = JSON.parse(row.meta_json) as { model_id?: string };
    if (!meta.model_id) return null;
    return { modelId: meta.model_id, adoptedBy: row.started_by, adoptedAt: row.started_at };
  } catch {
    return null;
  }
}

export function latestTargetSelection(projectId: string): TargetSelectionRecord | null {
  const row = getDb()
    .query(
      `SELECT meta_json, started_by, started_at FROM process_run
       WHERE entity_type = 'project' AND entity_id = ? AND stage = 's8_target_select' AND status = 'done'
       ORDER BY started_at DESC, id DESC LIMIT 1`,
    )
    .get(projectId) as { meta_json: string | null; started_by: string; started_at: string } | undefined;
  if (!row?.meta_json) return null;
  try {
    const meta = JSON.parse(row.meta_json) as { target_id?: string; rationale?: string };
    if (!meta.target_id) return null;
    return {
      targetId: meta.target_id,
      rationale: meta.rationale ?? "",
      selectedBy: row.started_by,
      selectedAt: row.started_at,
    };
  } catch {
    return null;
  }
}

/** Human-only target selection (ADR-0143, boundary #2): records WHICH
 * shortlisted target the project proceeds with and finalizes
 * md_project.company_id (the rank-1 binding at promotion was provisional).
 * Re-selection is allowed — the latest record wins and the audit trail keeps
 * every earlier one. */
export function selectTarget(
  projectId: string,
  targetId: string,
  rationale: string,
  selectedBy: string,
): TargetSelectionRecord {
  const db = getDb();
  const project = db.query("SELECT id, track, source_opportunity_id FROM md_project WHERE id = ?").get(projectId) as
    | { id: string; track: "greenfield" | "brownfield" | null; source_opportunity_id: string | null }
    | undefined;
  if (!project) throw new NotFoundError(`project '${projectId}' not found`);
  // T-20261022-036: same single live resolver as the engine predicates — the
  // promotion-time md_project.track snapshot must not decide selection.
  if (resolveTrack(projectId, db).track !== "brownfield")
    throw new Error("target selection applies to brownfield projects only");
  const target = db
    .query("SELECT id, company_name, dart_corp_code, status FROM brownfield_target WHERE id = ? AND opportunity_id = ?")
    .get(targetId, project.source_opportunity_id ?? "") as
    | { id: string; company_name: string; dart_corp_code: string | null; status: string }
    | undefined;
  if (target?.status !== "shortlisted") throw new Error(`target '${targetId}' is not on this project's Short List`);
  if (!rationale?.trim()) throw new Error("rationale is mandatory for a target selection record (ADR-0053)");
  if (rationale.length > 4000) throw new Error("Target selection rationale must be at most 4,000 characters.");
  const now = new Date().toISOString();
  const previousTargetId = selectedTargetId(projectId, db);
  db.transaction(() => {
    db.run(
      `INSERT INTO process_run (id, entity_type, entity_id, project_id, spec_version, stage, status, source, started_by, started_at, finished_at, meta_json)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        ulid(),
        "project",
        projectId,
        projectId,
        SPEC_VERSION,
        "s8_target_select",
        "done",
        "web",
        selectedBy,
        now,
        now,
        JSON.stringify({ target_id: targetId, rationale: rationale.trim() }),
      ],
    );
    const companyId = resolveOrCreateCompany(db, target.company_name, target.dart_corp_code);
    db.run("UPDATE md_project SET company_id = ? WHERE id = ?", [companyId, projectId]);
    // ADR-0157: re-selection A to B keeps every per-target DD row, re-points the
    // gate scope to B and marks an existing dd gate decision stale — same transaction.
    applyDdReselection(db, projectId, previousTargetId, targetId, selectedBy, now);
  })();
  appendAudit(db, { actor: selectedBy, action: "s8_target_selected", target: `${projectId}:${targetId}`, now });
  return { targetId, rationale: rationale.trim(), selectedBy, selectedAt: now };
}

/** ADR-0206 — `includeExcludedTargets: true` keeps cases of targets that left the Short List in the
 *  result (each flagged `target_excluded`). Default `false`. Only history callers may pass it
 *  (audit / archive / export views and `adoptBusinessCase`'s own lookup); every call site comments why. */
export interface ListBusinessCasesOptions {
  includeExcludedTargets?: boolean;
}

/** ADR-0206 — why the latest human selection / adoption no longer matches the live Short List.
 *  DEC-20261128-01 adds the round dimension: `adopted_superseded` when the latest adoption's
 *  model row is archived (regardless of which archive path stamped it). This AMENDS ADR-0206's
 *  "target-less adoption is never stale" rule for the round dimension only — it now also covers
 *  greenfield; the target dimension rules are unchanged. */
export type StaleReason =
  | "selected_target_excluded"
  | "adopted_target_excluded"
  | "adopted_target_mismatch"
  | "adopted_superseded";

/** Pure stale-state rule (no DB access). Records are never altered; only reported.
 *  - selection is stale when its target is no longer on the Short List;
 *  - adoption is stale when the adopted case's row is archived (round superseded —
 *    DEC-20261128-01; checked first, it subsumes any target-state staleness of a
 *    no-longer-active row), when the adopted case's target left the Short List, or (both
 *    records present) when the adopted case belongs to a different target than the current
 *    selection;
 *  - a target-less adoption (greenfield, legacy) is never stale ON THE TARGET DIMENSION —
 *    with `adoptedArchived` it is stale on the round dimension (ADR-0206 amendment, DEC-20261128-01). */
export function staleS8Records(input: {
  selection: { target_id: string } | null;
  adoptedCase: { target_id: string | null } | null;
  shortlistedIds: ReadonlySet<string>;
  adoptedArchived?: boolean;
}): { selection: StaleReason | null; adoption: StaleReason | null; any: boolean } {
  const { selection, adoptedCase, shortlistedIds, adoptedArchived } = input;
  const selectionStale: StaleReason | null =
    selection && !shortlistedIds.has(selection.target_id) ? "selected_target_excluded" : null;
  let adoptionStale: StaleReason | null = null;
  const adoptedTarget = adoptedCase?.target_id ?? null;
  if (adoptedArchived) {
    adoptionStale = "adopted_superseded";
  } else if (adoptedTarget !== null) {
    if (!shortlistedIds.has(adoptedTarget)) adoptionStale = "adopted_target_excluded";
    else if (selection && selection.target_id !== adoptedTarget) adoptionStale = "adopted_target_mismatch";
  }
  return { selection: selectionStale, adoption: adoptionStale, any: selectionStale !== null || adoptionStale !== null };
}

/** The stale state plus what the UI/gate need to name it. `selected_target` / `adopted_target` are
 *  present whenever the record exists (also when current), `target_ids` lists the ids behind stale records. */
export interface S8Staleness {
  selection: StaleReason | null;
  adoption: StaleReason | null;
  any: boolean;
  selected_target: { id: string; name: string | null } | null;
  adopted_target: { id: string; name: string | null } | null;
  target_ids: string[];
}

function buildS8Staleness(
  db: ReturnType<typeof getDb>,
  selection: TargetSelectionRecord | null,
  adoptedCase: { target_id: string | null; archived_at?: string | null } | null,
  shortlistedIds: ReadonlySet<string>,
): S8Staleness {
  const r = staleS8Records({
    selection: selection ? { target_id: selection.targetId } : null,
    adoptedCase,
    shortlistedIds,
    // DEC-20261128-01: an archived adopted-case row (any archive path) reads as superseded.
    adoptedArchived: adoptedCase?.archived_at != null,
  });
  const nameOf = (id: string): string | null =>
    (
      db.query("SELECT company_name FROM brownfield_target WHERE id = ?").get(id) as
        | { company_name: string }
        | undefined
    )?.company_name ?? null;
  const adoptedTargetId = adoptedCase?.target_id ?? null;
  const ids: string[] = [];
  if (r.selection && selection) ids.push(selection.targetId);
  if (r.adoption && adoptedTargetId && !ids.includes(adoptedTargetId)) ids.push(adoptedTargetId);
  return {
    ...r,
    selected_target: selection ? { id: selection.targetId, name: nameOf(selection.targetId) } : null,
    adopted_target: adoptedTargetId ? { id: adoptedTargetId, name: nameOf(adoptedTargetId) } : null,
    target_ids: ids,
  };
}

/** DB wrapper of `staleS8Records` for server consumers that do not need the case list: loads the latest
 *  selection, the latest adoption, the adopted case behind it (UNFILTERED - it may be excluded or
 *  archived — DEC-20261128-01) and the live Short List. Older rows are history and are not evaluated. */
export function resolveS8Staleness(projectId: string): S8Staleness {
  const db = getDb();
  const latest = latestAdoption(projectId);
  const adoptedCase = latest
    ? ((db
        .query("SELECT target_id, archived_at FROM business_case_model WHERE id = ? AND project_id = ?")
        .get(latest.modelId, projectId) as { target_id: string | null; archived_at: string | null } | undefined) ??
      null)
    : null;
  return buildS8Staleness(db, latestTargetSelection(projectId), adoptedCase, shortlistedTargetIds(projectId));
}

/** Full S8 read model: every case for the project with lines, simulations,
 * the engine's RECOMMENDED flag, the human adoption marker, and — for
 * brownfield — the target comparison rows and the selection record. */
export function listBusinessCases(
  projectId: string,
  opts: ListBusinessCasesOptions = {},
): {
  cases: BusinessCaseView[];
  /** ADR-0158: archived legacy models — excluded from `cases` (list, comparison,
   *  predicates) but kept resolvable for the adoption / IC-package history views. */
  archived: BusinessCaseView[];
  recommendedScenario: Scenario | null;
  adoption: AdoptionRecord | null;
  targetSelection: TargetSelectionRecord | null;
  targets: TargetComparisonRow[];
  /** D2: true when compared targets' cases come from different engines. */
  enginesMixed: boolean;
  /** True when compared targets' cases use different valuation bases
   *  (company-revenue anchor vs market-capture fallback) — the p05 ranking
   *  comparison is then apples-to-oranges and the UI warns. */
  methodsMixed: boolean;
  /** Project EV/Revenue band: human-confirmed (or null) beside the unsourced global reference. */
  evRevenueBand: EvRevenueBandPayload;
  /** ADR-0206: stale selection/adoption state against the live Short List (see `staleS8Records`). */
  staleness: S8Staleness;
} {
  const db = getDb();
  const models = db
    .query(
      `SELECT m.id, m.kind, m.name, m.horizon_years, m.created_by, m.created_at,
              COALESCE(m.variant, 'market_forward') AS variant, m.inputs_json, m.target_id,
              m.archived_at, m.archived_by, bt.company_name AS target_name
       FROM business_case_model m LEFT JOIN brownfield_target bt ON bt.id = m.target_id
       WHERE m.project_id = ? ORDER BY m.created_at, m.id`,
    )
    .all(projectId) as Array<{
    id: string;
    kind: string;
    name: string;
    horizon_years: number;
    created_by: string;
    created_at: string;
    variant: "market_forward" | "historical";
    inputs_json: string | null;
    target_id: string | null;
    archived_at: string | null;
    archived_by: string | null;
    target_name: string | null;
  }>;
  const lines = db
    .query(
      `SELECT id, model_id, category, name, annual_amount_krw_m, unit, sales_volume, unit_price_krw, start_year, end_year, growth_rate, note
       FROM business_case_line
       WHERE model_id IN (SELECT id FROM business_case_model WHERE project_id = ?)
       ORDER BY category, start_year, id`,
    )
    .all(projectId) as unknown as Array<LineRow & { model_id: string }>;
  const sims = db
    .query(
      "SELECT id, model_id, scenario, percentile, npv_krw_m, irr, note FROM valuation_simulation WHERE project_id = ? ORDER BY scenario, percentile",
    )
    .all(projectId) as unknown as SimulationRow[];
  const recommended = recommendedFromDb(projectId);
  const latest = latestAdoption(projectId);
  const targetSelection = latestTargetSelection(projectId);
  const targets = recommendTargetsFromDb(projectId);
  const shortlisted = shortlistedTargetIds(projectId);
  // Unfiltered lookup: the adopted case may belong to an excluded target (it is filtered out of `cases` below).
  const adoptedModel = latest ? (models.find((m) => m.id === latest.modelId) ?? null) : null;
  const staleness = buildS8Staleness(db, targetSelection, adoptedModel, shortlisted);
  const adoption: AdoptionRecord | null = latest ? { ...latest, stale: staleness.adoption } : null;
  const cases: BusinessCaseView[] = models.map((m) => {
    const modelSims = sims.filter((s) => s.model_id === m.id);
    const scenario = SCENARIOS.find((s) => modelSims.some((sim) => sim.scenario === s)) ?? null;
    return {
      id: m.id,
      kind: m.kind,
      name: m.name,
      horizon_years: m.horizon_years,
      scenario,
      variant: m.variant,
      target_id: m.target_id,
      target_name: m.target_name,
      source: m.created_by === "business-case-generator" || scenario !== null ? "generated" : "manual",
      // ADR-0117: the RECOMMENDED badge belongs to the gate-primary variant only.
      recommended:
        scenario !== null && scenario === recommended && m.variant === "market_forward" && m.target_id === null,
      adopted: adoption?.modelId === m.id,
      created_by: m.created_by,
      created_at: m.created_at,
      archived_at: m.archived_at,
      archived_by: m.archived_by,
      inputs_json: m.inputs_json ?? null,
      uncertainty_scope: uncertaintyScopeForCase(m.inputs_json, modelSims.length),
      lines: lines.filter((l) => l.model_id === m.id).map(({ model_id: _m, ...rest }) => rest),
      simulations: modelSims,
    };
  });
  const isGreenfield =
    (db.query("SELECT track FROM md_project WHERE id = ?").get(projectId) as { track: string | null } | undefined)
      ?.track === "greenfield";
  const historyFiltered = hideHistoricalForGreenfield(cases, isGreenfield);
  // ADR-0206: cases of targets that left the Short List are hidden by default; history callers opt out.
  const visible = opts.includeExcludedTargets
    ? historyFiltered.map((c) => ({
        ...c,
        target_excluded: c.target_id !== null && !shortlisted.has(c.target_id),
      }))
    : activeTargetCases(historyFiltered, shortlisted);
  return {
    cases: visible.filter((c) => c.archived_at === null),
    archived: visible.filter((c) => c.archived_at !== null),
    recommendedScenario: recommended,
    adoption,
    targetSelection,
    targets,
    enginesMixed: enginesMixedAcrossTargets(targets),
    methodsMixed: methodsMixedAcrossTargets(targets),
    evRevenueBand: evRevenueBandPayload(resolveConfirmedEvBand(db, projectId)),
    staleness,
  };
}

/** D4 (2026-10-28): the case the project's GOALS are judged on - the case the person adopted;
 * before any adoption, the base-scenario market_forward case (of the selected target when a
 * brownfield selection exists; with several targets and no selection there is nothing to judge).
 * Never the engine-recommended scenario. The S8 lens summary judges the adopted case the same way. */
export function goalJudgedCase(list: {
  cases: BusinessCaseView[];
  archived: BusinessCaseView[];
  targetSelection?: TargetSelectionRecord | null;
}): { caseView: BusinessCaseView | null; basis: "adopted" | "base_fallback" } {
  const adopted = findAdoptedCase(list);
  if (adopted) return { caseView: adopted, basis: "adopted" };
  const bases = list.cases.filter((c) => c.scenario === "base" && c.variant === "market_forward");
  const selected = list.targetSelection?.targetId ?? null;
  const pick = selected
    ? bases.find((c) => c.target_id === selected)
    : bases.every((c) => c.target_id === null)
      ? bases[0]
      : undefined;
  return { caseView: pick ?? null, basis: "base_fallback" };
}

/** The adopted case for history views (adoption / IC package / report): looks in
 * the active set first, then in the archived one (ADR-0158 — an archived legacy
 * model that a human adopted must still resolve). */
export function findAdoptedCase(list: {
  cases: BusinessCaseView[];
  archived: BusinessCaseView[];
}): BusinessCaseView | null {
  return list.cases.find((c) => c.adopted) ?? list.archived.find((c) => c.adopted) ?? null;
}

/** Ids of the targets currently on the project's Short List — the same rule the
 * target comparison uses (recommendTargetsFromDb → listShortlistSubjects:
 * brownfield_target.status = 'shortlisted' under the project's source
 * opportunity). A project with no source opportunity has no Short List. */
export function shortlistedTargetIds(projectId: string): Set<string> {
  const db = getDb();
  const row = db.query("SELECT source_opportunity_id FROM md_project WHERE id = ?").get(projectId) as
    | { source_opportunity_id: string | null }
    | undefined;
  if (!row?.source_opportunity_id) return new Set();
  return new Set(listShortlistSubjects(db, row.source_opportunity_id).map((t) => t.id));
}

/** Decision-support input filter: drop cases that belong to a target no longer
 * on the Short List (excluded / dropped after generation). Target-less cases
 * (greenfield, legacy) always stay. Pure — pass `shortlistedTargetIds(projectId)`. */
export function activeTargetCases<T extends { target_id: string | null }>(
  cases: readonly T[],
  shortlistedIds: ReadonlySet<string>,
): T[] {
  return cases.filter((c) => c.target_id === null || c.target_id === undefined || shortlistedIds.has(c.target_id));
}

/** Human-only adoption (boundary #2): record WHICH case feeds the fs gate.
 * The engine may recommend; only this write — reached through the analyst's
 * explicit click — marks adoption. ADR-0143: a brownfield case (target_id
 * set) can only be adopted after the human target selection, and only when it
 * belongs to the selected target. DEC-20261128-02: market_forward rows only —
 * the historical variant is comparison evidence (ADR-0117). */
/** Thrown when no goals apply (project, affiliate and group all empty) and the
 * adopter did not acknowledge it (ADR-0159). A confirmation requirement, not a gate block. */
export class GoalsAckRequiredError extends Error {
  constructor(reason: "no_goals" | "no_evaluable_goals" = "no_goals") {
    super(
      reason === "no_goals"
        ? "적용되는 사업 목표가 없습니다 — 목표 비교 없이 채택하려면 확인(goals_ack)이 필요합니다."
        : "적용되는 목표가 모두 판정 불가 또는 수동 확인뿐입니다 — 자동 비교 없이 채택하려면 확인(goals_ack)이 필요합니다.",
    );
  }
}

/** The acknowledgement was given without the mandatory non-empty note. */
export class GoalsAckNoteRequiredError extends Error {
  constructor() {
    super("goals_ack 확인에는 사유(note)가 필요합니다 — 목표 비교 없이 채택하는 이유를 적어 주세요.");
  }
}

export interface GoalsAckInput {
  acknowledged: boolean;
  note?: string;
}

/** DEC-20261128-02 (ADR-0117): adoption is restricted to the market_forward
 *  variant — the historical variant is comparison evidence and can never back
 *  the fs gate. A new attempt only; a hypothetical pre-existing historical
 *  adoption is neither migrated nor repaired. */
export class HistoricalNotAdoptableError extends Error {
  constructor() {
    super("과거 실적(historical) 케이스는 채택할 수 없습니다 — 비교 근거로만 사용됩니다 (DEC-20261128-02 / ADR-0117)");
  }
}

export function adoptBusinessCase(
  projectId: string,
  modelId: string,
  adoptedBy: string,
  opts: { goalsAck?: GoalsAckInput } = {},
): AdoptionRecord {
  const db = getDb();
  const model = db
    .query(
      "SELECT id, target_id, archived_at, COALESCE(variant, 'market_forward') AS variant FROM business_case_model WHERE id = ? AND project_id = ?",
    )
    .get(modelId, projectId) as
    | { id: string; target_id: string | null; archived_at: string | null; variant: "market_forward" | "historical" }
    | undefined;
  if (!model) throw new NotFoundError(`business case '${modelId}' not found for project '${projectId}'`);
  if (model.archived_at) throw new Error("Archived models cannot be adopted (ADR-0158).");
  if (model.variant !== "market_forward") throw new HistoricalNotAdoptableError();
  const project = db.query("SELECT track, source_opportunity_id FROM md_project WHERE id = ?").get(projectId) as
    | { track: "greenfield" | "brownfield" | null; source_opportunity_id: string | null }
    | undefined;
  if (project?.track === "brownfield") {
    if (!model.target_id) {
      throw new Error(
        "A legacy case not tied to a target cannot be adopted — regenerate the per-target analysis (ADR-0143).",
      );
    }
    const selection = latestTargetSelection(projectId);
    if (!selection)
      throw new Error("Target selection is required first — select an analysis target after comparison (ADR-0143).");
    if (selection.targetId !== model.target_id)
      throw new Error("Only a case for the selected target can be adopted (ADR-0143).");
    const sel = db
      .query("SELECT status FROM brownfield_target WHERE id = ? AND opportunity_id = ?")
      .get(model.target_id, project.source_opportunity_id ?? "") as { status: string } | undefined;
    if (sel?.status !== "shortlisted") {
      throw new Error("The selected target was removed from the Short List — select the target again (ADR-0143).");
    }
  }
  const now = new Date().toISOString();
  // ADR-0159: no schema change — the goal context rides in meta_json.
  const { scope, resolved } = resolveProjectTargets(projectId);
  const meta: Record<string, unknown> = { model_id: modelId };
  const ackNote = opts.goalsAck?.acknowledged === true ? (opts.goalsAck.note?.trim() ?? "") : null;
  const recordAck = (goalCount: number, reason: "no_goals" | "no_evaluable_goals") => {
    if (ackNote === null) throw new GoalsAckRequiredError(reason);
    if (!ackNote) throw new GoalsAckNoteRequiredError();
    meta.goals_ack = { acknowledged: true, note: ackNote, goal_count: goalCount, at: now };
  };
  if (resolved.length === 0) {
    recordAck(0, "no_goals");
  } else {
    // D4: judge on the case being adopted (its own scenario), not the engine-recommended one.
    // History opt-out (ADR-0206): the case being adopted must be found even if its target left the
    // Short List, so the write-time rejection above stays the precise answer, never a silent miss.
    const { cases } = listBusinessCases(projectId, { includeExcludedTargets: true });
    const view = cases.find((c) => c.id === modelId);
    const counts = { met: 0, missed: 0, indeterminate: 0, manual: 0 };
    for (const e of evaluateTargets(resolved, scope, view ?? null, "adopted")) counts[e.status] += 1;
    meta.goal_count = resolved.length;
    meta.attainment = counts;
    // Goals exist but none could be judged automatically: same human acknowledgement as "no goals".
    if (counts.met + counts.missed === 0) recordAck(resolved.length, "no_evaluable_goals");
  }
  db.run(
    `INSERT INTO process_run (id, entity_type, entity_id, project_id, spec_version, stage, status, source, started_by, started_at, finished_at, meta_json)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      ulid(),
      "project",
      projectId,
      projectId,
      SPEC_VERSION,
      "s8_case_adopt",
      "done",
      "web",
      adoptedBy,
      now,
      now,
      JSON.stringify(meta),
    ],
  );
  appendAudit(db, { actor: adoptedBy, action: "business_case_adopted", target: `${projectId}:${modelId}`, now });
  return { modelId, adoptedBy, adoptedAt: now };
}
