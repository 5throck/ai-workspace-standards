// Business-case CRUD for one project — the S8 surface (ADR-0098 §3).
// Manual CRUD coexists with automatic generation (POST
// .../business-case/generate); both write paths land in the same
// business_case_model / business_case_line / valuation_simulation tables, so
// the S8 completion check cannot tell the difference and does not need to.
// Visibility is deny-by-default: getProjectIfVisible via visibleProject —
// non-members get 404 (existence itself is protected, FR-SEC-01); admins are
// excluded by role separation. Writes are analyst+.
import { withRouteRefusalAudit } from "../../../../../lib/auth-refusal-audit.ts";
import { waccStatusView } from "../../../../../lib/wacc-status.ts";
import { getDb } from "../../../../../../../db/client.ts";
import { appendAudit } from "../../../../../../../db/lib/access-control.ts";
import { ulid } from "../../../../../../../db/lib/ulid.ts";
import { authenticate } from "../../../../../lib/auth.ts";
import { visibleProject } from "../../../../../lib/project-visibility.ts";
import { listLegacyModels } from "../../../../../lib/business-case-cleanup.ts";
import { listBusinessCases } from "../../../../../lib/business-case.ts";
import {
  caseInputsForProject,
  deterministicCaseYearTable,
  type Scenario,
} from "../../../../../lib/business-case-generator.ts";
import { resolveProjectTargets, evaluateTargetsForCase } from "../../../../../lib/business-targets.ts";
import { pinnedPlanCapexTotal } from "../../../../../lib/s5-plan-capex.ts";
import { loadInvestmentVectorsInput } from "../../../../../lib/investment-simulation-input.ts";
import { planS5Import } from "../../../../../../../db/repositories/s5-cost-import.ts";
import { resolveAnchorScopeFlag } from "../../../../../lib/anchor-scope.ts";
import { resolveRatioGuardFlag } from "../../../../../lib/share-guard.ts";
import { resolveRequestLocale } from "../../../../../lib/request-locale.ts";
import { resolveOutputLocale } from "../../../../../lib/stage-prose.ts";
import { overlayBusinessCaseViews } from "../../../../../lib/localization/s8-overlays.ts";
import { replaceLocalizedSourceRows } from "../../../../../lib/localization/source-writes.ts";
import { enqueueEagerLocalizationJobs } from "../../../../../lib/localization/enqueue.ts";

import { badRequest, fail, forbidden, notFound, ok } from "../../../../../lib/envelope.ts";

const KINDS = new Set(["greenfield_cost", "revenue", "valuation", "investment_return"]);
const CATEGORIES = new Set(["labor", "opex", "capex", "revenue", "gov_rnd"]);

interface LineInput {
  category?: string;
  name?: string;
  annual_amount_krw_m?: number;
  sales_volume?: number;
  unit_price_krw?: number;
  start_year?: number;
  growth_rate?: number;
  note?: string;
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const { id } = await params;
  if (!visibleProject(auth.auth, id, { includeClosed: true, includeDeleted: true })) return notFound();
  const {
    cases,
    archived,
    recommendedScenario,
    adoption,
    targetSelection,
    targets,
    enginesMixed,
    methodsMixed,
    staleness,
  } = listBusinessCases(id);
  const db = getDb();
  const locale = await resolveRequestLocale(request, auth.auth, { db });
  const outputLocale = resolveOutputLocale(locale);
  // 에스컬레이션 조정 CAGR 필드는 제거되었다 (design 2026-11-13-calibration-
  // loop-convergence §3.2) — 결정론 스케일링 에스컬레이션 자체가 삭제되어
  // escalated_cagr_pct는 더 이상 산출되지 않는다. 성장률은 각 케이스의
  // bottom-up 값을 그대로 사용한다.
  // ADR-0159: per-case goal attainment so the scenario comparison can show it for
  // EVERY case (lib functions only; reference evidence, never a gate block).
  // A failed goals lookup must never take the S8 page down (additive field only).
  let goalsResolved: ReturnType<typeof resolveProjectTargets>["resolved"] = [];
  try {
    goalsResolved = resolveProjectTargets(id).resolved;
  } catch {
    /* goals unavailable: attainment omitted */
  }
  const goalAttainment: Record<string, ReturnType<typeof evaluateTargetsForCase>> = {};
  // 2026-10-16 (ADR-0178 follow-up): does the plan S8 actually uses (the active pin) carry
  // any capex? Additive display-only flag — drives the IRR no-flow chip in the scenario
  // comparison; never recomputes a case or blocks a gate.
  const trackRow = db.query("SELECT track, source_opportunity_id FROM md_project WHERE id = ?").get(id) as
    | { track: string | null; source_opportunity_id: string | null }
    | undefined;
  if (goalsResolved.length > 0) {
    const contractIrrs = new Map<Scenario, { value: number | null }>();
    if (trackRow?.track === "greenfield" && goalsResolved.some(({ row }) => row.metric_key === "irr")) {
      const inputs = caseInputsForProject(id);
      const schedule = inputs.bcParams?.contractSchedule;
      if (schedule) {
        for (const scenario of ["base", "downside", "upside"] as const) {
          const table = deterministicCaseYearTable(inputs, scenario, "market_forward", schedule);
          contractIrrs.set(scenario, { value: table.irrValue });
        }
      }
    }
    for (const businessCase of cases) {
      const { scenario, variant } = businessCase;
      const contractIrr = variant === "market_forward" && scenario ? contractIrrs.get(scenario) : undefined;
      goalAttainment[businessCase.id] = evaluateTargetsForCase(
        goalsResolved,
        businessCase,
        scenario,
        contractIrr,
        locale,
      );
    }
  }
  const s5PlanCapexZero = trackRow?.track === "greenfield" && pinnedPlanCapexTotal(getDb(), id) === 0;
  // ADR-0179 slice 2: anchor scope-compatibility flag — additive display
  // field (live truth; the generator note records what a run used). Never
  // blocks generation, a gate or a grade.
  let anchorScope = null;
  try {
    anchorScope = resolveAnchorScopeFlag(getDb(), id, outputLocale);
  } catch {
    /* omit on read failure */
  }
  // ADR-0179 slice 3: Y1 revenue vs plan-investment ratio guard — additive
  // display field recomputed live from the latest valuation model's stored
  // snapshot. Display/evidence only; never blocks generation, a gate or a
  // grade.
  let plausibility: ReturnType<typeof resolveRatioGuardFlag> = null;
  try {
    plausibility = resolveRatioGuardFlag(getDb(), id, undefined, outputLocale);
  } catch {
    /* omit on read failure */
  }
  const overlaidVisible = overlayBusinessCaseViews(db, cases, locale);
  const overlaidArchived = overlayBusinessCaseViews(db, archived, locale);
  return ok(
    {
      cases: overlaidVisible,
      archived: overlaidArchived,
      goal_attainment: goalAttainment,
      goal_count: goalsResolved.length,
      legacy_models: listLegacyModels(id),
      recommended_scenario: recommendedScenario,
      adoption,
      target_selection: targetSelection,
      // ADR-0206: stale selection/adoption against the live Short List (the S8 banner and the FS GO reason read this).
      staleness,
      targets,
      engines_mixed: enginesMixed,
      methods_mixed: methodsMixed,
      s5_plan_capex_zero: s5PlanCapexZero,
      source_opportunity_id: trackRow?.source_opportunity_id ?? null,
      anchor_scope: anchorScope,
      plausibility,
      wacc_status: waccStatusView(id, db),
    },
    200,
    { count: overlaidVisible.length },
  );
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const ctx = auth.auth;
  if (ctx.role === "viewer")
    return withRouteRefusalAudit(auth.auth, { code: "role_required", detail: "analyst_role_required" }, () =>
      forbidden("role_required", "Registering a Business Case requires the analyst role or higher."),
    );
  const { id } = await params;
  if (!visibleProject(ctx, id)) return notFound();
  const body = (await request.json().catch(() => null)) as {
    name?: string;
    kind?: string;
    horizon_years?: number;
    target_id?: string;
    lines?: LineInput[];
    locale?: unknown;
  } | null;
  if (!body?.name?.trim()) return badRequest("invalid_request", "name is required.");
  const name = body.name.trim();
  const kind = body.kind ?? "valuation";
  if (!KINDS.has(kind)) return badRequest("invalid_request", `kind must be one of: ${[...KINDS].join(" | ")}.`);
  const db = getDb();
  const locale = await resolveRequestLocale(request, ctx, { db, explicit: body.locale });
  const lineError = validateLines(body.lines ?? []);
  if (lineError) return badRequest("invalid_request", lineError);
  // ADR-0143: a manual case may be attributed to one shortlisted target of
  // the project's source opportunity (validated, never taken on faith).
  let targetId: string | null = null;
  if (body.target_id) {
    const t = db
      .query(
        `SELECT bt.id FROM brownfield_target bt JOIN md_project p ON p.source_opportunity_id = bt.opportunity_id
         WHERE p.id = ? AND bt.id = ? AND bt.status = 'shortlisted'`,
      )
      .get(id, body.target_id) as { id: string } | undefined;
    if (!t) return badRequest("invalid_request", "target_id must be a target on this project's Short List.");
    targetId = t.id;
  }
  const modelId = ulid();
  const now = new Date().toISOString();
  // All-or-nothing: model + lines land in ONE transaction (mirror of
  // reviewDdCustomItem) so a failure leaves no orphan/partial rows.
  db.transaction(() => {
    db.run(
      "INSERT INTO business_case_model (id, project_id, kind, name, horizon_years, created_by, created_at, target_id) VALUES (?,?,?,?,?,?,?,?)",
      [
        modelId,
        id,
        kind,
        name,
        body.horizon_years && body.horizon_years > 0 ? Math.floor(body.horizon_years) : 5,
        ctx.userId,
        now,
        targetId,
      ],
    );
    insertLines(db, modelId, body.lines ?? [], ctx.userId, now);
    writeCaseSourceRows(db, modelId, locale, ctx.userId, now);
  })();
  enqueueCaseLocalization(db, modelId, locale, ctx.userId);
  return ok({ id: modelId }, 201);
}

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const ctx = auth.auth;
  if (ctx.role === "viewer")
    return withRouteRefusalAudit(auth.auth, { code: "role_required", detail: "analyst_role_required" }, () =>
      forbidden("role_required", "Updating a Business Case requires the analyst role or higher."),
    );
  const { id } = await params;
  if (!visibleProject(ctx, id)) return notFound();
  const body = (await request.json().catch(() => null)) as {
    model_id?: string;
    name?: string;
    horizon_years?: number;
    target_id?: string | null;
    // Full line replacement — the manual editor sends the whole set.
    lines?: LineInput[];
    locale?: unknown;
  } | null;
  if (!body?.model_id) return badRequest("invalid_request", "model_id is required.");
  const db = getDb();
  const locale = await resolveRequestLocale(request, ctx, { db, explicit: body.locale });
  const model = db.query("SELECT id FROM business_case_model WHERE id = ? AND project_id = ?").get(body.model_id, id) as
    | { id: string }
    | undefined;
  if (!model) return notFound();
  // ADR-0178 (decider decision 2026-10-16): Green Field line edits are refused —
  // S5 is the single source of the investment plan; S8 edits would diverge from
  // it (dead-end on the pinned path, drift on the copy path). The carve-out is
  // the SAME importability rule ensureDefaultS5Link / previewS5Connect apply:
  // when the source opportunity has NO importable S5 plan (no confirmed-unit
  // KRW lines and no loadable S5 input), generation can never auto-link and the
  // manual editor keeps working for fully manual legacy projects. Brown Field
  // is untouched. The start_year<1 coercion below stays for this carve-out only;
  // S5 owns pre-launch (year-0) lines.
  if (Array.isArray(body.lines)) {
    const proj = db.query("SELECT track, source_opportunity_id FROM md_project WHERE id = ?").get(id) as
      | { track: string | null; source_opportunity_id: string | null }
      | undefined;
    if (proj?.track === "greenfield") {
      const oppId = proj.source_opportunity_id;
      const importable = !!oppId && planS5Import(db, oppId).importable > 0 && !!loadInvestmentVectorsInput(db, oppId);
      if (importable) {
        return fail(
          409,
          "greenfield_lines_readonly",
          "Green Field case capex lines have S5 as the single source — manage capex items in the S5 capex tab, then in the S8 S5-link block run `refresh from latest S5` and re-run `auto-generate`.",
        );
      }
    }
  }
  if (body.target_id !== undefined) {
    if (body.target_id === null) {
      db.run("UPDATE business_case_model SET target_id = NULL WHERE id = ?", [body.model_id]);
    } else {
      const t = db
        .query(
          `SELECT bt.id FROM brownfield_target bt JOIN md_project p ON p.source_opportunity_id = bt.opportunity_id
           WHERE p.id = ? AND bt.id = ? AND bt.status = 'shortlisted'`,
        )
        .get(id, body.target_id) as { id: string } | undefined;
      if (!t) return badRequest("invalid_request", "target_id must be a target on this project's Short List.");
      db.run("UPDATE business_case_model SET target_id = ? WHERE id = ?", [body.target_id, body.model_id]);
    }
  }
  const now = new Date().toISOString();
  const nameValue = typeof body.name === "string" && body.name.trim() !== "" ? body.name.trim() : null;
  const nameChanged = nameValue !== null;
  if (nameValue !== null) {
    db.run("UPDATE business_case_model SET name = ? WHERE id = ?", [nameValue, body.model_id]);
  }
  if (typeof body.horizon_years === "number" && body.horizon_years > 0) {
    db.run("UPDATE business_case_model SET horizon_years = ? WHERE id = ?", [
      Math.floor(body.horizon_years),
      body.model_id,
    ]);
  }
  if (Array.isArray(body.lines)) {
    const lineError = validateLines(body.lines);
    if (lineError) return badRequest("invalid_request", lineError);
    const modelId = body.model_id;
    const lines = body.lines;
    // Full-line replacement is all-or-nothing: delete + reinsert inside ONE
    // transaction, so a failed insert never leaves the case without lines.
    db.transaction(() => {
      db.run("DELETE FROM business_case_line WHERE model_id = ?", [modelId]);
      insertLines(db, modelId, lines, ctx.userId, now);
      writeCaseSourceRows(db, modelId, locale, ctx.userId, now);
    })();
    enqueueCaseLocalization(db, modelId, locale, ctx.userId);
  } else if (nameChanged) {
    const modelRow = db.query("SELECT id, name FROM business_case_model WHERE id = ?").get(body.model_id) as {
      id: string;
      name: string;
    };
    try {
      replaceLocalizedSourceRows(db, {
        entityType: "business_case_model",
        entityId: body.model_id,
        payload: modelRow,
        locale,
        createdBy: ctx.userId,
        createdAt: now,
      });
      enqueueEagerLocalizationJobs(db, {
        entityType: "business_case_model",
        entityId: body.model_id,
        sourceLocale: locale,
        createdBy: ctx.userId,
      });
    } catch {
      /* Honest degradation: the manual edit stays committed; on-demand localization remains available. */
    }
  }
  return ok({ id: body.model_id }, 200);
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const ctx = auth.auth;
  if (ctx.role === "viewer")
    return withRouteRefusalAudit(auth.auth, { code: "role_required", detail: "analyst_role_required" }, () =>
      forbidden("role_required", "Deleting a Business Case requires the analyst role or higher."),
    );
  const { id } = await params;
  if (!visibleProject(ctx, id)) return notFound();
  const modelId = new URL(request.url).searchParams.get("model_id");
  if (!modelId) return badRequest("invalid_request", "The model_id query parameter is required.");
  const db = getDb();
  const model = db.query("SELECT id FROM business_case_model WHERE id = ? AND project_id = ?").get(modelId, id) as
    | { id: string }
    | undefined;
  if (!model) return notFound();
  // valuation_simulation has no ON DELETE CASCADE — remove its rows first.
  db.run("DELETE FROM valuation_simulation WHERE model_id = ?", [modelId]);
  db.run("DELETE FROM business_case_line WHERE model_id = ?", [modelId]);
  db.run("DELETE FROM business_case_model WHERE id = ?", [modelId]);
  appendAudit(db, {
    actor: auth.auth.userId,
    action: "business_case.delete",
    target: `${id}:${modelId}`,
    now: new Date().toISOString(),
  });
  return ok({ id: modelId }, 200);
}

/** Validate every line BEFORE any insert (the transaction must not fail midway). Returns an error message for the 400 envelope, or null. */
function validateLines(lines: LineInput[]): string | null {
  for (const line of lines) {
    if (!line.category || !CATEGORIES.has(line.category)) {
      return `line category는 ${[...CATEGORIES].join(" | ")} 중 하나입니다.`;
    }
    if (typeof line.annual_amount_krw_m !== "number" || Number.isNaN(line.annual_amount_krw_m)) {
      return "line annual_amount_krw_m은 숫자여야 합니다.";
    }
    // Sales-plan decomposition (design REQ-W1-1) — both nullable, but if one
    // is given the other must be too (revenue = volume x price needs both).
    const hasVolume = line.sales_volume !== undefined && line.sales_volume !== null;
    const hasPrice = line.unit_price_krw !== undefined && line.unit_price_krw !== null;
    if (hasVolume !== hasPrice) {
      return "sales_volume과 unit_price_krw는 함께 입력해야 합니다.";
    }
    for (const [key, value] of [
      ["sales_volume", line.sales_volume],
      ["unit_price_krw", line.unit_price_krw],
    ] as const) {
      if (value !== undefined && value !== null && (typeof value !== "number" || Number.isNaN(value) || value < 0)) {
        return `line ${key}는 0 이상의 숫자여야 합니다.`;
      }
    }
  }
  return null;
}

/** Insert pre-validated lines. Call inside a transaction. */
function insertLines(
  db: ReturnType<typeof getDb>,
  modelId: string,
  lines: LineInput[],
  userId: string,
  now: string,
): void {
  for (const line of lines) {
    db.run(
      `INSERT INTO business_case_line (id, model_id, category, name, annual_amount_krw_m, unit, sales_volume, unit_price_krw, start_year, growth_rate, note, created_by, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        ulid(),
        modelId,
        line.category,
        line.name?.trim() || line.category,
        line.annual_amount_krw_m,
        "KRW_M",
        typeof line.sales_volume === "number" ? line.sales_volume : null,
        typeof line.unit_price_krw === "number" ? line.unit_price_krw : null,
        typeof line.start_year === "number" && line.start_year >= 1 ? Math.floor(line.start_year) : 1,
        typeof line.growth_rate === "number" ? line.growth_rate : 0,
        line.note?.trim() || null,
        userId,
        now,
      ],
    );
  }
}

/** Write manifest source rows for a manual/edited business case: the model
 * name plus each line's name and note, in the writer's captured locale. */
function writeCaseSourceRows(
  db: ReturnType<typeof getDb>,
  modelId: string,
  locale: string,
  actor: string,
  now: string,
): void {
  const model = db.query("SELECT id, name FROM business_case_model WHERE id = ?").get(modelId) as
    | { id: string; name: string }
    | undefined;
  if (!model) return;
  replaceLocalizedSourceRows(db, {
    entityType: "business_case_model",
    entityId: modelId,
    payload: model,
    locale,
    createdBy: actor,
    createdAt: now,
  });
  const lines = db
    .query("SELECT id, name, note FROM business_case_line WHERE model_id = ? ORDER BY id")
    .all(modelId) as Array<{ id: string; name: string; note: string | null }>;
  for (const line of lines) {
    replaceLocalizedSourceRows(db, {
      entityType: "business_case_line",
      entityId: line.id,
      payload: line,
      locale,
      createdBy: actor,
      createdAt: now,
    });
  }
}

function enqueueCaseLocalization(db: ReturnType<typeof getDb>, modelId: string, locale: string, actor: string): void {
  try {
    enqueueEagerLocalizationJobs(db, {
      entityType: "business_case_model",
      entityId: modelId,
      sourceLocale: locale,
      createdBy: actor,
    });
    const lineIds = db.query("SELECT id FROM business_case_line WHERE model_id = ?").all(modelId) as Array<{
      id: string;
    }>;
    for (const line of lineIds) {
      enqueueEagerLocalizationJobs(db, {
        entityType: "business_case_line",
        entityId: line.id,
        sourceLocale: locale,
        createdBy: actor,
      });
    }
  } catch {
    /* Honest degradation: on-demand localization remains available. */
  }
}
