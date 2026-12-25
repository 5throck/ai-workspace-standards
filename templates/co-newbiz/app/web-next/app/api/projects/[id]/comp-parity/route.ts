import { getDb } from "../../../../../../../db/client.ts";
import { appendAudit } from "../../../../../../../db/lib/access-control.ts";
import { ulid } from "../../../../../../../db/lib/ulid.ts";
import { authenticate, requireBusinessActor } from "../../../../../lib/auth.ts";
import { badRequest, notFound, ok } from "../../../../../lib/envelope.ts";
import { compMedianGapPct, harmonizationAnnualCostDelta } from "../../../../../lib/comp-harmonization.ts";
import { visibleProject } from "../../../../../lib/project-visibility.ts";

// GET /api/projects/[id]/comp-parity — aggregate-only pay parity + management
// incentive package (hr-integration-agent). Executive refs only, never names
// (SEC-05). B9.
// POST — 2026-10-19 decider: the Wave 0 read-only scaffold had NO writer, so the
// page could never hold real data. Analyst+ person entry for comp_benchmark rows
// (job family × grade medians), audited; management packages stay batch-fed.
//
// 2026-12-12 (design 2026-12-12-comp-parity-cost-direction-design, ADR-0027
// amendment): the single `headcount` became per-side `acquirer_headcount` +
// `target_headcount`, because the harmonization cost is a full-population figure
// and one scalar cannot say whose employees it counted. Both are REQUIRED here
// and each must satisfy the k-anonymity floor (>= 5) — `policies/group/neb-policy.md`
// §2.6 is the floor's source; migration 0207 is where the per-side CHECKs land.
// The schema admits 0 on either side for the single-side (legacy) special case; no
// API path writes it, so the entry boundary is stricter than the CHECK. A request
// still carrying `headcount` is refused by name rather than aliased, so an old
// client fails loudly instead of silently costing half the population.
const K_FLOOR = 5;

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const { id } = await params;
  if (!visibleProject(auth.auth, id, { includeClosed: true, includeDeleted: true })) return notFound();
  const db = getDb();
  // `legacy_row` is derived, never stored: a row with 0 on EITHER side is the
  // single-side special case — the acquiree-only shape migration 0207 backfills
  // (acquirer_headcount = 0), or the mirror case a direct writer could hold. No
  // API path writes 0 (the route enforces >= 5 per side), so in practice such a
  // row is a legacy row; consumers render a re-entry prompt instead of presenting
  // its cost as a full-population figure or a 0 as a computed result.
  const parity = db
    .query(
      `SELECT job_family, grade, acquirer_headcount, target_headcount, target_median, acquirer_median,
            gap_pct, annual_cost_delta,
            CASE WHEN acquirer_headcount = 0 OR target_headcount = 0 THEN 1 ELSE 0 END AS legacy_row
     FROM comp_benchmark WHERE project_id = ? ORDER BY job_family`,
    )
    .all(id);
  const packages = db
    .query(
      `SELECT id, executive_ref, role_title, base_pay, coc_trigger, coc_payout_estimate,
            accelerated_vesting, non_compete_months, flight_risk, value_impact
     FROM management_package WHERE project_id = ? ORDER BY executive_ref`,
    )
    .all(id);
  return ok({ parity, management_packages: packages }, 200, { parity: parity.length, packages: packages.length });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "write", {
    viewerMessage: "Recording pay-parity data requires the analyst role or higher.",
  });
  if (denied) return denied;
  const { id } = await params;
  if (!visibleProject(auth.auth, id)) return notFound();
  const body = (await request.json().catch(() => null)) as {
    job_family?: unknown;
    grade?: unknown;
    headcount?: unknown;
    acquirer_headcount?: unknown;
    target_headcount?: unknown;
    target_median?: unknown;
    acquirer_median?: unknown;
  } | null;
  const jobFamily = typeof body?.job_family === "string" ? body.job_family.trim() : "";
  const grade = typeof body?.grade === "string" ? body.grade.trim() : "";
  const acquirerHeadcount = Number(body?.acquirer_headcount);
  const targetHeadcount = Number(body?.target_headcount);
  const targetMedian = Number(body?.target_median);
  const acquirerMedian = Number(body?.acquirer_median);
  if (!jobFamily) return badRequest("invalid_request", "job_family is required.");
  if (!grade) return badRequest("invalid_request", "grade is required.");
  // No silent alias: a legacy body is named as such so the caller fixes the call
  // instead of landing a row that costs only one population.
  if (body?.headcount !== undefined && body?.headcount !== null) {
    return badRequest(
      "invalid_request",
      "headcount is no longer accepted — send acquirer_headcount and target_headcount (each an integer, at least 5).",
    );
  }
  // k-익명성 ≥5 per side (정책: `policies/group/neb-policy.md` §2.6 "comp_benchmark requires a
  // minimum cohort of 5"; 스키마 CHECK는 migration 0207) — 5인 미만 집계 억제 원칙의 스키마 수준
  // 강제를 진입 경계에서도 적용한다. Both sides are required here: a row modeling only one
  // population is the legacy special case, not a new entry.
  if (!Number.isInteger(acquirerHeadcount) || acquirerHeadcount < K_FLOOR) {
    return badRequest("invalid_request", "acquirer_headcount must be an integer of at least 5 (k-anonymity).");
  }
  if (!Number.isInteger(targetHeadcount) || targetHeadcount < K_FLOOR) {
    return badRequest("invalid_request", "target_headcount must be an integer of at least 5 (k-anonymity).");
  }
  if (!Number.isInteger(targetMedian) || targetMedian <= 0)
    return badRequest("invalid_request", "target_median must be a positive integer (KRW/year).");
  if (!Number.isInteger(acquirerMedian) || acquirerMedian <= 0)
    return badRequest("invalid_request", "acquirer_median must be a positive integer (KRW/year).");
  const db = getDb();
  const now = new Date().toISOString();
  const rowId = ulid();
  // Two different questions on one row (ADR-0027, T-20261209-002):
  //   gap_pct          — signed median comparison (percentage points, positive = acquirer pays more)
  //   annual_cost_delta — COST at the upward-bias floor max(target, acquirer), over BOTH populations;
  //                       never a saving, never one side's population standing in for both
  const gapPct = compMedianGapPct(targetMedian, acquirerMedian);
  const annualCostDelta = harmonizationAnnualCostDelta(
    targetMedian,
    acquirerMedian,
    acquirerHeadcount,
    targetHeadcount,
  );
  db.run(
    `INSERT INTO comp_benchmark (id, project_id, job_family, grade, acquirer_headcount, target_headcount, target_median, acquirer_median, gap_pct, annual_cost_delta)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [
      rowId,
      id,
      jobFamily,
      grade,
      acquirerHeadcount,
      targetHeadcount,
      targetMedian,
      acquirerMedian,
      gapPct,
      annualCostDelta,
    ],
  );
  appendAudit(db, {
    actor: auth.auth.userId,
    action: "comp_benchmark.recorded",
    target: `${id}:${rowId}:${jobFamily}`,
    now,
  });
  return ok({ id: rowId, gap_pct: gapPct, annual_cost_delta: annualCostDelta }, 201);
}
