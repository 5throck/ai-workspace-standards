import { withRouteRefusalAudit } from "../../../../../../lib/auth-refusal-audit.ts";
import { contractScheduleSchema } from "../../../../../../lib/s8-contract-schedule.ts";
// Business-case parameter session (design 2026-09-18-s8-business-case-
// evaluation REQ-W6-1..3) — GET resolves the live bc.* parameter set with
// provenance; POST records a user batch on a fresh run (analyst+, rationale
// mandatory). Resolution order: user assumption > derived > default, and
// generation reads exactly this chain — saving then regenerating changes the
// persisted snapshot deterministically.
import { getDb } from "../../../../../../../../db/client.ts";
import { authenticate } from "../../../../../../lib/auth.ts";
import { visibleProject } from "../../../../../../lib/project-visibility.ts";
import { badRequest, forbidden, notFound, ok } from "../../../../../../lib/envelope.ts";
import {
  INVESTMENT_BASIS_CODES,
  investmentBasisOfCode,
  recordBusinessCaseParams,
  resolveBusinessCaseParams,
  resolveS5InvestmentPlan,
  type InvestmentBasis,
} from "../../../../../../lib/business-case-generator.ts";
import { s5SimStatusForProject } from "../../../../../../lib/investment-simulation-s8.ts";
import { getCurrentS5PlanPin, s5PinStatusForProject } from "../../../../../../lib/s5-plan-pin-s8.ts";
import { s5ConnectViewForProject } from "../../../../../../lib/s5-connect-status.ts";
import { resolveAnchorScopeFlag } from "../../../../../../lib/anchor-scope.ts";
import { pinnedPlanCapexTotal } from "../../../../../../lib/s5-plan-capex.ts";
import { currentPrincipal } from "../../../../../../lib/mcp/principal-context.ts";
import { resolveRequestLocale } from "../../../../../../lib/request-locale.ts";
import { resolveOutputLocale } from "../../../../../../lib/stage-prose.ts";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const { id } = await params;
  if (!visibleProject(auth.auth, id, { includeClosed: true, includeDeleted: true })) return notFound();
  const outputLocale = resolveOutputLocale(await resolveRequestLocale(request, auth.auth, { db: getDb() }));
  const resolved = resolveBusinessCaseParams(getDb(), id, outputLocale);
  // ADR-0176 slice 3: S5 investment-simulation consumption / staleness of the latest s5_plan case.
  // Informational only - never blocks generation, a gate or a grade.
  let s5Sim = null;
  try {
    s5Sim = s5SimStatusForProject(getDb(), id, outputLocale);
  } catch {
    /* migration pending: omit */
  }
  const track =
    (getDb().query("SELECT track FROM md_project WHERE id = ?").get(id) as { track: string | null } | undefined)
      ?.track ?? null;
  // ADR-0178 slice 0: S5 pin state (copy path vs pinned reference, stale rules). Green Field only;
  // informational - never blocks generation, a gate or a grade.
  let s5Pin = null;
  if (track === "greenfield") {
    try {
      s5Pin = s5PinStatusForProject(getDb(), id, outputLocale);
    } catch {
      /* migration pending: omit */
    }
  }
  // S8 `S5 연결` block: S5 simulation run state + the run S8 draws from (Green Field only, informational).
  let s5Connect = null;
  if (track === "greenfield") {
    try {
      s5Connect = s5ConnectViewForProject(getDb(), id, outputLocale);
    } catch {
      /* migration pending: omit */
    }
  }
  // ADR-0179 slice 2: anchor scope-compatibility flag — the read model's live
  // truth next to the anchor (generator notes hold what a run used; the two
  // can legitimately disagree right after a scope fix, design §5.2). Additive
  // display field; never blocks generation, a gate or a grade.
  let anchorScope = null;
  try {
    anchorScope = resolveAnchorScopeFlag(getDb(), id, outputLocale);
  } catch {
    /* omit on read failure */
  }
  return ok(
    {
      params: resolved,
      s5_sim: s5Sim,
      s5_pin: s5Pin,
      s5_connect: s5Connect,
      track,
      s5_pin_capex_total_krw_m: track === "greenfield" ? pinnedPlanCapexTotal(getDb(), id) : null,
      anchor_scope: anchorScope,
    },
    200,
  );
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  if (auth.auth.role === "viewer")
    return withRouteRefusalAudit(auth.auth, { code: "role_required", detail: "analyst_role_required" }, () =>
      forbidden("role_required", "Confirming parameters requires the analyst role or higher."),
    );
  const { id } = await params;
  if (!visibleProject(auth.auth, id)) return notFound();
  const body = (await request.json().catch(() => null)) as {
    params?: Record<string, unknown>;
    rationale?: string;
    /** ADR-0018 opt-in: the reference class a growth parameter is compared against. */
    reference_class_key?: string;
  } | null;
  const rationale = typeof body?.rationale === "string" ? body.rationale.trim() : "";
  if (!rationale) return badRequest("invalid_request", "Confirming parameters requires a rationale.");
  const raw = body?.params ?? {};
  if (Object.keys(raw).some((k) => k.replace(/^bc\./, "").startsWith("acquisition_ev_revenue_band"))) {
    return badRequest(
      "invalid_request",
      "EV/Revenue bands can only be confirmed via the human-only path (business-case/ev-band).",
    );
  }
  // ADR-0178: switching a project to the pinned S5 reference is a person's opt-in - never an agent's.
  if (raw["s5_source"] !== undefined && raw["s5_source"] !== null && raw["s5_source"] !== "" && currentPrincipal()) {
    return withRouteRefusalAudit(auth.auth, { code: "human_only", detail: "human_session_required" }, () =>
      forbidden("human_only", "Only a human can confirm the switch to pinned S5 reference (boundary #2)."),
    );
  }
  // ADR-0178 slice 2 (s5_pnl): switching to the plan P&L basis is a person's act too, and it is
  // Green Field + pinned-path only (OD-5/OD-6). Checked before the other field validations.
  if (raw["investment_basis"] !== undefined && raw["investment_basis"] !== null && raw["investment_basis"] !== "") {
    const nb =
      typeof raw["investment_basis"] === "number"
        ? investmentBasisOfCode(raw["investment_basis"] as number)
        : String(raw["investment_basis"]);
    if (nb === "s5_pnl") {
      if (currentPrincipal())
        return withRouteRefusalAudit(auth.auth, { code: "human_only", detail: "human_session_required" }, () =>
          forbidden("human_only", "Only a human can confirm the switch to the s5_pnl basis (boundary #2)."),
        );
      const proj = getDb().query("SELECT track FROM md_project WHERE id = ?").get(id) as
        | { track: string | null }
        | undefined;
      if (proj?.track !== "greenfield")
        return badRequest("invalid_request", "The s5_pnl basis is available only for Green Field projects (OD-5).");
      if (!getCurrentS5PlanPin(getDb(), id) || !resolveS5InvestmentPlan(getDb(), id)) {
        return badRequest("invalid_request", "The s5_pnl basis requires a pinned S5 reference (OD-6).");
      }
    }
  }
  if (raw.contract_schedule !== undefined) {
    const project = getDb().query("SELECT track FROM md_project WHERE id = ?").get(id) as {
      track: string | null;
    } | null;
    if (project?.track !== "greenfield") {
      return badRequest("invalid_request", "The contract schedule is available only for Green Field projects.");
    }
  }
  const num = (key: string): number | undefined => {
    const v = raw[key];
    if (v === undefined || v === null || v === "") return undefined;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) throw new Error(`${key} must be a number greater than or equal to 0.`);
    return n;
  };
  let parsed: Parameters<typeof recordBusinessCaseParams>[1]["params"];
  try {
    parsed = {
      contract_schedule:
        raw.contract_schedule === undefined ? undefined : contractScheduleSchema.parse(raw.contract_schedule),
      capture_rate: num("capture_rate"),
      opex_ratio: num("opex_ratio"),
      capex_ratio: num("capex_ratio"),
      initial_investment_ratio: num("initial_investment_ratio"),
      exit_ev_revenue: num("exit_ev_revenue"),
      fade_horizon_years: num("fade_horizon_years"),
      growth_terminal: num("growth_terminal"),
      growth_override: num("growth_override"),
      profit_tax_mode: (() => {
        const v = raw.profit_tax_mode;
        if (v === undefined) return undefined;
        if (v !== 0 && v !== 1 && v !== 2) throw new Error("profit_tax_mode must be 0, 1 or 2");
        return v;
      })(),
      corporate_profit_tax_pct: num("corporate_profit_tax_pct"),
      local_corporate_profit_tax_pct: num("local_corporate_profit_tax_pct"),
      working_capital_outflow_krw_m: (() => {
        const v = raw.working_capital_outflow_krw_m;
        if (v === undefined) return undefined;
        if (!Array.isArray(v) || v.length > 50 || !v.every((x) => typeof x === "number" && Number.isFinite(x))) {
          throw new Error("working_capital_outflow_krw_m must contain at most 50 finite numbers");
        }
        return v;
      })(),
      sigma_override: num("sigma_override"),
      // ADR-0174: 투자비 기준 — numeric code 0/1/2 (team-lead spec) or the
      // string name; stored as a numeric code in the bc.* assumption value
      // column (REAL NOT NULL).
      investment_basis: (() => {
        const v = raw["investment_basis"];
        if (v === undefined || v === null || v === "") return undefined;
        if (typeof v === "number") {
          if (!Number.isInteger(v) || v < 0 || v > 3)
            throw new Error("investment_basis must be an integer among 0, 1, 2, 3.");
          return investmentBasisOfCode(v);
        }
        if (typeof v === "string" && v in INVESTMENT_BASIS_CODES) return v as InvestmentBasis;
        throw new Error("investment_basis must be 0|1|2|3 or ratio|s5_plan|s5_plan_full|s5_pnl.");
      })(),
      // ADR-0178: 0 = promotion copy (default), 1 = pinned S5 reference. Green Field with a pin only.
      s5_source: (() => {
        const v = raw["s5_source"];
        if (v === undefined || v === null || v === "") return undefined;
        const n = Number(v);
        if (n !== 0 && n !== 1) throw new Error("s5_source must be 0 (copy) or 1 (pinned reference).");
        if (n === 1) {
          const proj = getDb().query("SELECT track FROM md_project WHERE id = ?").get(id) as
            | { track: string | null }
            | undefined;
          if (proj?.track !== "greenfield")
            throw new Error("A pinned S5 reference is available only for Green Field projects.");
          if (!getCurrentS5PlanPin(getDb(), id))
            throw new Error("No pinned S5 reference exists — create an S5 pinned reference first.");
        }
        return n as 0 | 1;
      })(),
      horizon_years: num("horizon_years"),
      iterations: num("iterations"),
      // ADR-0179 slice 1 — IRR ceiling guard thresholds (ratios). Person-settable
      // display metadata; flag > caution is validated again in recordBusinessCaseParams.
      irr_flag_threshold: num("irr_flag_threshold"),
      irr_caution_threshold: num("irr_caution_threshold"),
      ramp_up: Array.isArray(raw.ramp_up)
        ? (raw.ramp_up as unknown[]).map((v) => {
            if (v === null) return null;
            const n = Number(v);
            if (!Number.isFinite(n) || n < 0)
              throw new Error("Each ramp_up entry must be a number greater than or equal to 0.");
            return n;
          })
        : undefined,
    };
    const result = await recordBusinessCaseParams(getDb(), {
      projectId: id,
      params: parsed,
      rationale,
      actor: auth.auth.userId,
      referenceClassKey: typeof body?.reference_class_key === "string" ? body.reference_class_key : null,
    });
    return ok(
      {
        written: result.written,
        run_id: result.run_id,
        warnings: result.warnings,
        params: resolveBusinessCaseParams(
          getDb(),
          id,
          resolveOutputLocale(await resolveRequestLocale(request, auth.auth, { db: getDb() })),
        ),
      },
      201,
      { written_count: String(result.written.length), warning_count: String(result.warnings.length) },
    );
  } catch (err) {
    return badRequest("invalid_request", err instanceof Error ? err.message : "Failed to save the parameters.");
  }
}
