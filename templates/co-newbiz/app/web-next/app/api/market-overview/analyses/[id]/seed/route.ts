// Seed a market-sizing analysis directly from an agent-researched SizingMatrix
// (e.g. an S1 agent-research pass run outside the LLM pipeline) — bypasses the
// 8-step pipeline entirely and lands the payload as a new version row, then
// marks the analysis 'completed'. Body is validated against a minimal shape
// of SizingMatrix (industryLabel/provenance/anchor/regions/baseline2026/
// cagrBase/chainGrade/chainDirection/qualitative/consistency/crossValidation/
// limitations required; all ADR-0077-and-later optional fields pass through
// untouched — this route does not attempt to fully re-validate the whole
// schema, only the fields the pipeline itself always produces).
//
// The optional research model uses a strict input schema before the standard
// seed validation and persistence path.
import { getDb } from "../../../../../../../../db/client.ts";
import { ulid } from "../../../../../../../../db/lib/ulid.ts";
import { appendAudit } from "../../../../../../../../db/lib/access-control.ts";
import { deriveDataConfidence } from "../../../../../../../../db/lib/data-confidence.ts";
import { authenticate, requireBusinessActor } from "../../../../../../lib/auth.ts";
import { badRequest, fail, notFound, ok } from "../../../../../../lib/envelope.ts";
import {
  checkMatrixConsistencyDetailed,
  checkMatrixPinningGates,
  checkSectionScope,
  checkSegmentAxis,
  consistencyTolerances,
  segmentsOf,
  type ConsistencyWarning,
  type SizingMatrix,
} from "../../../../../../lib/market-sizing.ts";
import { releaseQueueNext } from "../../../../../../lib/market-sizing-pipeline.ts";
import {
  buildSourcedRegionalMatrix,
  sourcedRegionalModelSchema,
} from "../../../../../../lib/market-sourced-regional-model.ts";
import {
  findPublisherEvidenceApproval,
  getPublisherEvidenceRun,
  latestPublisherBaseVersion,
  publisherEvidenceReviewInfo,
} from "../../../../../../lib/s1-publisher-evidence-store.ts";
import {
  buildEvidenceAcquisitionMetadata,
  buildForecastComparability,
  coverageSummaryFromEvidence,
  deriveEvidenceTier,
  type EvidenceAcquisitionMetadata,
  type ForecastComparabilityRecord,
} from "../../../../../../lib/s1-evidence-acquisition.ts";
import {
  getEvidenceReviewBaseMatrix,
  getEvidenceReviewRecord,
  markEvidenceReviewCancelledOnManualSeed,
  markEvidenceReviewPublished,
} from "../../../../../../lib/s1-evidence-review-store.ts";
import { recordRunFailureSafe } from "../../../../../../lib/market-failure.ts";
import { catalogText, encodeProseRef, prose } from "../../../../../../lib/localization/prose.ts";
import { insertLocalizedSourceRows } from "../../../../../../lib/localization/source-writes.ts";
import { enqueueEagerLocalizationJobs } from "../../../../../../lib/localization/enqueue.ts";
import { resolveRequestLocale } from "../../../../../../lib/request-locale.ts";

function failureCodeOf(violations: Array<{ code: string }>): string {
  for (const code of [
    "SOURCE_COHERENCE",
    "COUNTRY_RECONCILIATION",
    "SECTION_SCOPE",
    "PIN_ANCHOR_MISMATCH",
    "SCOPE_COHERENCE",
  ]) {
    if (violations.some((v) => v.code === code)) return code;
  }
  return "matrix_inconsistent";
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Minimal structural validation — matches the fields runSizingPipeline always sets. */
function validateMatrix(body: unknown): { ok: true; matrix: SizingMatrix } | { ok: false; message: string } {
  if (!isRecord(body)) return { ok: false, message: "Request body must be a JSON object." };
  const b = body;

  if (typeof b.industryLabel !== "string" || !b.industryLabel.trim()) {
    return { ok: false, message: "industryLabel (string) is required." };
  }
  if (b.provenance !== "frozen-research" && b.provenance !== "llm-estimate") {
    return { ok: false, message: "provenance must be 'frozen-research' or 'llm-estimate'." };
  }
  if (!isRecord(b.anchor) || !Array.isArray(b.anchor.sources) || typeof b.anchor.total !== "number") {
    return { ok: false, message: "anchor.{sources[],total} is required." };
  }
  if (!Array.isArray(b.regions) || b.regions.length === 0) {
    return { ok: false, message: "regions (non-empty array) is required." };
  }
  for (const r of b.regions) {
    if (
      !isRecord(r) ||
      typeof r.code !== "string" ||
      typeof r.label !== "string" ||
      typeof r.weight !== "number" ||
      !isRecord(r.mix)
    ) {
      return { ok: false, message: "each region requires {code, label, weight, mix}." };
    }
  }
  if (!isRecord(b.baseline2026) || !isRecord(b.cagrBase)) {
    return { ok: false, message: "baseline2026 and cagrBase (region-keyed objects) are required." };
  }
  if (!isRecord(b.chainGrade) || typeof b.chainGrade.grade !== "string") {
    return { ok: false, message: "chainGrade.grade is required." };
  }
  if (
    !isRecord(b.chainDirection) ||
    typeof b.chainDirection.position !== "string" ||
    !Array.isArray(b.chainDirection.relatedIndustries)
  ) {
    return { ok: false, message: "chainDirection.{position, relatedIndustries[]} is required." };
  }
  if (
    !isRecord(b.qualitative) ||
    !Array.isArray(b.qualitative.opportunityFactors) ||
    !Array.isArray(b.qualitative.riskFactors)
  ) {
    return { ok: false, message: "qualitative.{opportunityFactors[], riskFactors[]} is required." };
  }
  if (
    !isRecord(b.consistency) ||
    typeof b.consistency.bottomUpCagr !== "number" ||
    typeof b.consistency.topDownCagr !== "number"
  ) {
    return { ok: false, message: "consistency.{bottomUpCagr, topDownCagr} (numbers) is required." };
  }
  if (!Array.isArray(b.crossValidation)) {
    return { ok: false, message: "crossValidation (array) is required." };
  }
  if (!Array.isArray(b.limitations)) {
    return { ok: false, message: "limitations (array) is required." };
  }

  return { ok: true, matrix: body as unknown as SizingMatrix };
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const ctx = auth.auth;
  const denied = requireBusinessActor(ctx, "write", {
    viewerMessage: "Matrix seed registration requires the analyst role or higher.",
  });
  if (denied) return denied;

  const { id } = await params;
  const db = getDb();
  const requestLocale = await resolveRequestLocale(request, ctx, { db });
  const analysis = db
    .query("SELECT id, industry_id, market_geography, output_locale FROM market_sizing_analysis WHERE id = ?")
    .get(id) as {
    id: string;
    industry_id: string;
    market_geography: string | null;
  } | null;
  if (!analysis) return notFound("Analysis not found.");

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return badRequest("invalid_json", "Request body must be JSON.");
  }

  let prebuiltEvidenceMetadata: EvidenceAcquisitionMetadata | null = null;
  if (isRecord(body) && Object.hasOwn(body, "sourced_regional_model")) {
    if (Object.keys(body).length !== 1 || analysis.market_geography !== "global") {
      return badRequest("invalid_sourced_model", "Submit the sourced model alone on a global analysis.");
    }
    const parsed = sourcedRegionalModelSchema.safeParse(body.sourced_regional_model);
    if (!parsed.success) {
      return fail(400, "invalid_sourced_model", "Invalid sourced regional model.", {
        issues: parsed.error.issues.map(({ path, message }) => ({ path, message })),
      });
    }
    const input = parsed.data;
    const approval = input.publisher_evidence_run_id ? findPublisherEvidenceApproval(db, id, input) : null;
    if (input.publisher_evidence_run_id && !approval) {
      return fail(
        409,
        "publisher_evidence_review_required",
        "A person must approve this exact publisher model before it can be saved.",
      );
    }
    if (approval && latestPublisherBaseVersion(db, id) !== input.base_version_no) {
      return fail(409, "stale_base_version", "The publisher model is based on an older analysis version.");
    }
    let base: unknown = null;
    if (input.base_version_no === 0) {
      base = getEvidenceReviewBaseMatrix(db, id) ?? null;
      if (!base) {
        return badRequest(
          "base_matrix_unavailable",
          "The pending first-version review does not carry a base matrix to publish from.",
        );
      }
    } else {
      const baseVersion = db
        .query("SELECT payload FROM market_sizing_version WHERE analysis_id = ? AND version_no = ?")
        .get(id, input.base_version_no) as { payload: string } | null;
      if (!baseVersion) return notFound("Source analysis version not found.");
      try {
        base = (JSON.parse(baseVersion.payload) as { matrix?: unknown }).matrix;
      } catch {
        return badRequest("invalid_base_version", "Source analysis version is not a valid S1 payload.");
      }
    }
    const prior = validateMatrix(base);
    if (!prior.ok) return badRequest("invalid_base_version", prior.message);
    for (const { supporting_source_id } of input.sources) {
      if (
        supporting_source_id &&
        !db
          .query("SELECT 1 FROM market_supporting_source WHERE industry_id = ? AND id = ?")
          .get(analysis.industry_id, supporting_source_id)
      ) {
        return notFound("Supporting source not found for this industry.");
      }
    }
    const result = buildSourcedRegionalMatrix(input, prior.matrix);
    if ("error" in result) return badRequest("invalid_sourced_model", result.error);
    const runForEvidence = input.publisher_evidence_run_id
      ? getPublisherEvidenceRun(db, id, input.publisher_evidence_run_id)
      : null;
    const reviewRecord = getEvidenceReviewRecord(db, id);
    const reviewPayload = reviewRecord?.payload ?? null;
    const coverageSummary = runForEvidence
      ? coverageSummaryFromEvidence(runForEvidence.evidence)
      : (reviewPayload?.coverage_summary ?? null);
    const comparability: ForecastComparabilityRecord =
      reviewPayload?.comparability ??
      buildForecastComparability({
        internalGeography: analysis.market_geography ?? null,
        internalSizeUsd: result.matrix.anchor.total,
        internalCagrPct: result.matrix.consistency.bottomUpCagr,
        internalTargetYear: reviewPayload?.comparability?.internal.target_year ?? 2030,
        external: null,
      });
    const supportingIds = [
      ...new Set(
        input.sources
          .map((source) => source.supporting_source_id)
          .filter((value): value is string => typeof value === "string" && value.length > 0),
      ),
    ];
    const candidatesLength = reviewPayload?.supporting_candidates?.length ?? 0;
    const publisherEvidenceFound = Boolean(
      runForEvidence?.evidence.pages.some((page) => page.status === "evidence_found"),
    );
    const tierResult = deriveEvidenceTier({
      mode: reviewRecord?.mode === "lightweight" ? "lightweight" : "standard",
      hasPrimary: true,
      hasPublisherRun: Boolean(runForEvidence),
      publisherEvidenceFound,
      hasSourcedModel: true,
      supportingSourceCount: supportingIds.length,
      supportingCandidatesReviewed: Boolean(reviewRecord && candidatesLength === 0),
      comparabilityRecorded: comparability !== null,
      budgetExhausted: Boolean(coverageSummary?.limits_hit.length),
      pageRestricted: Boolean(
        coverageSummary?.missing_actions.includes("refresh_publisher_evidence") &&
          runForEvidence?.evidence.pages.some((page) => page.status === "unavailable"),
      ),
    });
    const supportingIdsForMetadata =
      supportingIds.length > 0 ? supportingIds : (reviewPayload?.supporting_source_ids ?? []);
    prebuiltEvidenceMetadata = buildEvidenceAcquisitionMetadata({
      mode: reviewRecord?.mode === "lightweight" ? "lightweight" : "standard",
      tier: tierResult.tier,
      status: tierResult.tier === "standard" ? "approved" : "limited",
      publisherEvidenceRunId: input.publisher_evidence_run_id ?? null,
      evidenceDigest: runForEvidence?.evidence_digest ?? reviewPayload?.evidence_digest ?? null,
      modelDigest: approval?.model_digest ?? null,
      supportingSourceIds: supportingIdsForMetadata,
      coverageSummary,
      comparability,
      limits: [...(reviewPayload?.limits ?? []), ...tierResult.reasons],
      budgetState: reviewPayload?.budget_state
        ? {
            page_budget:
              typeof reviewPayload.budget_state.page_budget === "number"
                ? reviewPayload.budget_state.page_budget
                : undefined,
            pages_fetched:
              typeof reviewPayload.budget_state.pages_fetched === "number"
                ? reviewPayload.budget_state.pages_fetched
                : undefined,
            limits_hit: Array.isArray(reviewPayload.budget_state.limits_hit)
              ? reviewPayload.budget_state.limits_hit.filter((v): v is string => typeof v === "string")
              : [],
            adapter_id:
              typeof reviewPayload.budget_state.adapter_id === "string" ? reviewPayload.budget_state.adapter_id : null,
          }
        : coverageSummary
          ? {
              page_budget: runForEvidence?.evidence.page_budget,
              pages_fetched: coverageSummary.page_count,
              limits_hit: coverageSummary.limits_hit,
              adapter_id: coverageSummary.adapter_id,
            }
          : null,
      review: approval
        ? publisherEvidenceReviewInfo({
            base_version_no: approval.base_version_no,
            decision_by: approval.decision_by,
            decision_at: approval.decision_at,
            decision_reason: approval.decision_reason,
          })
        : null,
      reasons: tierResult.reasons,
    });
    body = approval ? { ...result.matrix, publisherEvidenceReview: approval } : result.matrix;
  } else if (
    isRecord(body) &&
    (Object.hasOwn(body, "sourcedRegionalModel") ||
      Object.hasOwn(body, "publisherEvidenceReview") ||
      (isRecord(body.anchor) && Object.hasOwn(body.anchor, "sourceDecisions")))
  ) {
    return badRequest("invalid_sourced_model", "Submit source decisions through sourced_regional_model.");
  }

  const validated = validateMatrix(body);
  if (!validated.ok) return badRequest("invalid_matrix", validated.message);
  const matrix = validated.matrix;

  // 결정 3(design 2026-12-12-s1-consistency §4.3·§4.4.1, 사용자 판정 2026-12-12) —
  // seed도 저장 전 정합 점검을 거부로 적용한다. 구조 위반은 기존대로 400(badRequest),
  // 수치 정합 위반(가중치·믹스 합, 셀 합계 vs 앵커, 점유율 vs 가중치, CAGR 범위,
  // 유한성, 세그먼트 축)은 422 + 위반 목록 — 조용한 열화가 아니라 무엇이 어디서
  // 얼마나 어긋났는지 알려줘야 고칠 수 있다. 쓰기는 일어나지 않는다(위반 목록은
  // 저장되지 않고 끝난다 — 감사 행·버전 모두 없음). 서버가 seed의 셀을 대신
  // 고쳐주지는 않는다 — seed는 "이 매트릭스를 그대로 등록하라"는 경로다.
  // 축 위반(SegmentAxisViolation)에는 code 필드가 없다 — 응답을 code로 키잉하는
  // 기계 소비자를 위해 SEGMENT_AXIS로 태깅한다(파이프라인 stepSummaries 접두어와
  // 같은 식별자). 수치 정합 위반은 기존 코드(WEIGHT_SUM·MIX_SUM·CELL_SUM·
  // REGION_SHARE·CAGR_RANGE)를 그대로 유지한다.
  // Legacy seed (no sourcePinning / marketGeography) keeps the existing
  // consistency gate only; a new pinned/scoped seed passes the SAME gates the
  // pipeline uses (D-6, D-8, F-1, R-13, R-15): source coherence, country
  // reconciliation (summary), section scope and scope coherence.
  const detailed = checkMatrixConsistencyDetailed(matrix);
  const violations: Array<{ code: string; detail: string; region?: string; segment?: string }> = [
    ...detailed.violations.map((v) => ({
      code: v.code as string,
      detail: v.detail,
      ...(v.region ? { region: v.region } : {}),
      ...(v.segment ? { segment: v.segment } : {}),
    })),
    ...checkSegmentAxis(matrix).map((v) => ({
      code: "SEGMENT_AXIS",
      detail: v.detail,
      ...(v.region ? { region: v.region } : {}),
      ...(v.segment ? { segment: v.segment } : {}),
    })),
  ];
  const warnings: ConsistencyWarning[] = [...detailed.warnings];
  let sections: string[] = [];
  const isNewScopedSeed = Boolean(matrix.sourcePinning || matrix.primarySource || matrix.marketGeography);
  if (matrix.sourcePinning || matrix.primarySource) {
    const gate = checkMatrixPinningGates(matrix, { mode: "keep" });
    if (matrix.sourcePinning) {
      matrix.sourcePinning = {
        ...matrix.sourcePinning,
        ...(gate.coherence ? { coherence: gate.coherence } : {}),
        ...(gate.degraded
          ? {
              state: "degraded" as const,
              degradation: gate.degradation ?? {
                code: "segment_source_divergence",
                detail: catalogText(requestLocale, "payload.s1.degradation.segment_source_divergence"),
              },
            }
          : {}),
      };
    }
    for (const v of gate.violations) violations.push({ code: v.code, detail: v.detail });
    if (gate.degraded && gate.degradation) {
      warnings.push({ code: "SOURCE_COHERENCE", detail: gate.degradation.detail } as unknown as ConsistencyWarning);
    }
    warnings.push(...(gate.warnings as ConsistencyWarning[]));
    if (gate.warnings.length > 0) {
      // Non-blocking warnings are recorded on the matrix as well.
      matrix.consistency = {
        ...matrix.consistency,
        warnings: [...(matrix.consistency?.warnings ?? []), ...(gate.warnings as ConsistencyWarning[])],
      };
    }
  }
  if (isNewScopedSeed && matrix.marketGeography) {
    const scope = checkSectionScope(matrix);
    for (const v of scope) {
      violations.push({
        code: v.code as string,
        detail: v.detail,
        ...(v.region ? { region: v.region } : {}),
        ...(v.segment ? { segment: v.segment } : {}),
      });
    }
    warnings.push(...scope.warnings);
    sections = scope.sections;
    if (scope.warnings.length > 0) {
      matrix.consistency = {
        ...matrix.consistency,
        warnings: [...(matrix.consistency?.warnings ?? []), ...scope.warnings],
      };
    }
    if (
      analysis.market_geography &&
      (analysis.market_geography === "domestic" || analysis.market_geography === "global") &&
      matrix.marketGeography !== analysis.market_geography
    ) {
      violations.push({
        code: "SCOPE_COHERENCE",
        detail: `matrix marketGeography ${matrix.marketGeography} ≠ analysis market_geography ${analysis.market_geography}`,
      });
    }
  } else if (analysis.market_geography && (matrix.sourcePinning || matrix.primarySource) && !matrix.marketGeography) {
    violations.push({
      code: "SCOPE_COHERENCE",
      detail: `analysis market_geography is ${analysis.market_geography} but matrix.marketGeography is missing`,
    });
  }
  if (violations.length > 0) {
    const cellTotal = Object.values(matrix.baseline2026 ?? {})
      .flatMap((row) => Object.values(row ?? {}))
      .filter((v): v is number => typeof v === "number" && Number.isFinite(v))
      .reduce((a, b) => a + b, 0);
    const tol = consistencyTolerances(matrix.regions.length, segmentsOf(matrix).length);
    const nowFail = new Date().toISOString();
    recordRunFailureSafe(db, {
      industryId: analysis.industry_id,
      analysisId: id,
      code: failureCodeOf(violations),
      route: "seed",
      detail: {
        route: "seed",
        requester: ctx.userId,
        violations,
        warnings,
        sections,
      },
      asOf: nowFail,
      now: nowFail,
    });
    return fail(422, "matrix_inconsistent", catalogText(requestLocale, "components.routeTexts.seedInconsistent"), {
      violations,
      warnings,
      sections,
      anchor_total: matrix.anchor.total,
      cell_total: Math.round(cellTotal * 1e6) / 1e6,
      tolerances: { weight_sum: tol.weightSum, mix_sum: tol.mixSum, cell_sum: tol.cellSum },
      remedy: catalogText(requestLocale, "components.routeTexts.seedRemedy"),
    });
  }

  // ADR-0129 — reconcile against already-curated proxy_link demand-industry
  // edges so a seeded matrix's chainDirection.relatedIndustries doesn't
  // silently diverge from what a human already registered. Read-only: this
  // route never writes proxy_link rows, it only merges curated rows missing
  // from the incoming payload into relatedIndustries. Same query shape as
  // runSizingPipeline's curatedDemandIndustries (market-sizing-pipeline.ts).
  const curatedDemandIndustries = db
    .query(
      `SELECT p.id, p.relation, p.hop_distance,
              CASE WHEN p.from_industry_id = ? THEN p.to_industry_id ELSE p.from_industry_id END AS related_industry_id,
              i.name_ko AS related_industry_name
       FROM proxy_link p
       JOIN md_industry i
         ON i.id = (CASE WHEN p.from_industry_id = ? THEN p.to_industry_id ELSE p.from_industry_id END)
       WHERE (p.from_industry_id = ? OR p.to_industry_id = ?)
         AND p.status = 'active' AND p.relation IS NOT NULL`,
    )
    .all(analysis.industry_id, analysis.industry_id, analysis.industry_id, analysis.industry_id) as Array<{
    id: string;
    relation: string;
    hop_distance: number | null;
    related_industry_id: string;
    related_industry_name: string;
  }>;

  if (curatedDemandIndustries.length > 0) {
    const existingNames = new Set(matrix.chainDirection.relatedIndustries.map((r) => r.name));
    for (const c of curatedDemandIndustries) {
      if (existingNames.has(c.related_industry_name)) continue;
      matrix.chainDirection.relatedIndustries.push({
        relation: c.relation,
        name: c.related_industry_name,
        note: prose("payload.s1.chain_direction.registered_demand_note"),
      });
      existingNames.add(c.related_industry_name);
    }
  }

  const now = new Date().toISOString();
  // Evidence metadata is derived server-side only; any client-supplied value is
  // overwritten. A plain seed (no sourced publisher model + human approval) is
  // recorded as the explicit manual-curated lineage.
  if (!prebuiltEvidenceMetadata) {
    const manualCoverage = null;
    prebuiltEvidenceMetadata = buildEvidenceAcquisitionMetadata({
      mode: "manual_seed",
      tier: "manual_curated",
      status: "manual_curated",
      coverageSummary: manualCoverage,
      comparability: buildForecastComparability({
        internalGeography: analysis.market_geography ?? null,
        internalSizeUsd: matrix.anchor.total,
        internalCagrPct: matrix.consistency.bottomUpCagr,
        internalTargetYear: 2030,
        external: null,
      }),
      reasons: [],
    });
  }
  matrix.evidenceAcquisition = prebuiltEvidenceMetadata;
  const payloadObject = {
    methodology: matrix.sourcedRegionalModel ? "s1-sourced-regional-model v1" : "s1-agent-research v1",
    matrix,
    stepSummaries: [] as unknown[],
    // ADR-0230 / design 2026-12-19-multilingual-coverage §8 S1: every new
    // version carries its source locale so legacy-prose detection and the
    // localized_content read path agree on the source language.
    meta: { outputLocale: requestLocale },
  };
  const payload = JSON.stringify(payloadObject);
  const nextVersionNo =
    ((
      db.query("SELECT MAX(version_no) m FROM market_sizing_version WHERE analysis_id = ?").get(id) as {
        m: number | null;
      }
    ).m ?? 0) + 1;
  const versionId = ulid();
  const locale = requestLocale;

  const confidence = deriveDataConfidence(
    db,
    analysis.industry_id,
    (matrix as { provenance?: string }).provenance ?? null,
  );
  const changelogRef = prose("payload.s1.changelog.seed", { versionNo: nextVersionNo });
  const confidenceBasisRef = prose(confidence.basisCode, confidence.basisParams);
  const saved = db
    .transaction(() => {
      if (
        matrix.publisherEvidenceReview &&
        latestPublisherBaseVersion(db, id) !== matrix.sourcedRegionalModel?.base_version_no
      ) {
        return false;
      }
      db.run(
        `INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, changelog, created_by, created_at, data_confidence_grade, chain_hops, confidence_basis)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [
          versionId,
          id,
          nextVersionNo,
          payload,
          encodeProseRef(changelogRef),
          ctx.userId,
          now,
          confidence.grade,
          confidence.chainHops,
          encodeProseRef(confidenceBasisRef),
        ],
      );
      insertLocalizedSourceRows(db, {
        entityType: "market_sizing_version",
        entityId: versionId,
        payload: payloadObject,
        locale,
        createdBy: ctx.userId,
        createdAt: now,
      });
      db.run(
        "UPDATE market_sizing_analysis SET status = 'completed', completed_at = ?, output_locale = ? WHERE id = ?",
        [now, locale, id],
      );
      return true;
    })
    .immediate();
  if (!saved) return fail(409, "stale_base_version", "The analysis version changed before publishing.");
  try {
    enqueueEagerLocalizationJobs(db, {
      entityType: "market_sizing_version",
      entityId: versionId,
      sourceLocale: locale,
      createdBy: ctx.userId,
    });
  } catch {
    /* Honest degradation: on-demand localization remains available. */
  }

  appendAudit(db, { actor: ctx.userId, action: "market_sizing_analysis.seed", target: `${id}:v${nextVersionNo}`, now });
  if (prebuiltEvidenceMetadata.publisher_evidence_run_id || prebuiltEvidenceMetadata.mode === "standard") {
    try {
      markEvidenceReviewPublished(db, {
        analysisId: id,
        versionNo: nextVersionNo,
        versionId,
        actor: ctx.userId,
        now,
      });
      appendAudit(db, {
        actor: ctx.userId,
        action: "s1_evidence_acquisition.publish",
        target: `${id}:v${nextVersionNo}:${prebuiltEvidenceMetadata.tier}`,
        now,
      });
    } catch {
      /* review pointer sync must not undo an already committed version */
    }
  } else {
    try {
      markEvidenceReviewCancelledOnManualSeed(db, { analysisId: id, now });
    } catch {
      /* legacy manual seed without a review table row is fine */
    }
  }

  // 완료 훅 — 이 분석을 앵커로 대기 중인 연계 분석이 있으면 직렬 큐에서 시작.
  releaseQueueNext(db, id);

  return ok(
    {
      analysis_id: id,
      version_no: nextVersionNo,
      version_id: versionId,
      reconciliation: matrix.sourcedRegionalReconciliation ?? null,
    },
    201,
    {
      seeded: true,
      ...(warnings.length > 0 ? { warnings } : {}),
    },
  );
}
