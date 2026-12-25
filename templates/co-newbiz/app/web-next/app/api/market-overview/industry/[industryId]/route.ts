// Industry detail — value chain, driver sensitivities, and regional data
// for one industry (S1 drill-down). Aggregates from chain_node_sensitivity,
// structure_simulation_result, and md_industry.
import { getDb } from "../../../../../../../db/client.ts";
import { appendAudit } from "../../../../../../../db/lib/access-control.ts";
import { authenticate, requireBusinessActor } from "../../../../../lib/auth.ts";
import { fail, notFound, ok, badRequest } from "../../../../../lib/envelope.ts";
import { matchChainCandidates, relationForIndustry } from "../../../../../lib/value-chain-proposals.ts";
import { parseKsicInput } from "../../../../../lib/ksic.ts";
import { weightedMeanCagrOfCells } from "../../../../../lib/market-sizing.ts";
import { catalogText } from "../../../../../lib/localization/prose.ts";
import { resolveRequestLocale } from "../../../../../lib/request-locale.ts";
import { classifyStoredVersionGrounding } from "../../../../../lib/s1-grounding.ts";
import { latestCompletedS1 } from "../../../../../lib/s1-reference.ts";
import { isAutoManagedNameEn, validateExplicitNameEn } from "../../../../../lib/industry-name-en.ts";
import {
  NAME_EN_LLM_FILL_ACTION,
  NAME_EN_SET_ACTION,
  lastAutoNameEn,
  nameEnAuditTarget,
  suggestIndustryNameEn,
} from "../../../../../lib/industry-name-en-suggest.ts";

/** 시장분석 매트릭스 가운데 이 라우트가 읽는 부분 — 저장 payload는 신뢰할 수 없는 JSON이다. */
type SizingMatrixShape = {
  segments?: Array<{ code: string; label: string }>;
  baseline2026?: Record<string, Record<string, number>>;
  cagrBase?: Record<string, Record<string, number>>;
};

/**
 * 표시 척도로 옮긴 파생 민감도 — CAGR(비율) × 10, 소수 둘째 자리(시드 스크립트와 같은
 * placeholder 척도). 가중 평균 자체는 파이프라인과 **같은 정의**인 `weightedMeanCagrOfCells`가
 * 계산하고, 이 함수는 그 값을 화면 척도로 옮기기만 한다.
 *
 * 가중할 2026년 셀이 없으면 `null`(미측정)이다 — 예전처럼 0을 돌려주면 "성장률 0%"라는
 * 측정된 주장이 되어 버린다(design 2026-12-13-forward-demand-growth-weighted-mean §10).
 */
const sensitivityOf = (matrix: SizingMatrixShape | undefined): number | null => {
  const weighted = weightedMeanCagrOfCells(matrix);
  return weighted.value === null ? null : Math.round(weighted.value * 10 * 100) / 100;
};

/**
 * 한 세그먼트의 셀만 남긴 두 표 — **어느 셀을 볼지**만 고르고, 합성 규칙(가중치 조건·
 * 부호 무관·0/누락 처리)은 헬퍼가 그대로 소유한다. 세그먼트별 민감도를 전체 매트릭스
 * 기준으로 계산하면 같은 화면에서 두 정의가 갈라진다.
 */
const cellsOfSegment = (
  matrix: SizingMatrixShape | undefined,
  segment: string,
): { baseline2026: Record<string, Record<string, number>>; cagrBase: Record<string, Record<string, number>> } => {
  const pick = (table: Record<string, Record<string, number>> | undefined) => {
    const out: Record<string, Record<string, number>> = {};
    for (const [region, row] of Object.entries(table ?? {})) {
      const cell = row?.[segment];
      if (typeof cell === "number") out[region] = { [segment]: cell };
    }
    return out;
  };
  return { baseline2026: pick(matrix?.baseline2026), cagrBase: pick(matrix?.cagrBase) };
};

export async function GET(request: Request, { params }: { params: Promise<{ industryId: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "read");
  if (denied) return denied;
  const { industryId } = await params;
  const db = getDb();
  const locale = await resolveRequestLocale(request, auth.auth, { db });

  const industry = db
    .query("SELECT id, name_ko, name_en, ksic_code, naics_code FROM md_industry WHERE id = ?")
    .get(industryId) as {
    id: string;
    name_ko: string;
    name_en: string | null;
    ksic_code: string | null;
    naics_code: string | null;
  } | null;
  if (!industry) return notFound();

  // Driver sensitivities grouped by driver + region
  const driverSensitivities = db
    .query(
      `SELECT cs.driver_id, d.label_ko AS driver_label, cs.sensitivity, cs.lag_months,
              cs.region_code, cs.segment_code, cs.evidence_ref
       FROM chain_node_sensitivity cs
       JOIN industry_driver d ON d.id = cs.driver_id
       WHERE cs.industry_id = ?
       ORDER BY cs.driver_id, cs.region_code`,
    )
    .all(industryId) as Array<{
    driver_id: string;
    driver_label: string;
    /** DB 컬럼은 `REAL NOT NULL`이지만, 아래에서 파생으로 만드는 행은 미측정일 수 있다(null). */
    sensitivity: number | null;
    lag_months: number | null;
    region_code: string | null;
    segment_code: string | null;
    evidence_ref: string | null;
  }>;

  // 신규 산업(검토/안건 미연계)은 chain_node_sensitivity rows가 없다 — 우선 ADR-0129
  // 큐레이션된 수요산업(전방/전전방)의 CAGR에서 민감도를 파생하고, 아직 큐레이션이
  // 없는 산업은 기존 자기 매트릭스 세그먼트×CAGR 파생(폴백의 폴백)으로 같은 화면을 제공한다.
  // (민감도 = CAGR × 10, 시드 스크립트와 동일한 placeholder 척도)
  //
  // 가중 평균은 여기서 다시 구현하지 않는다 — 파이프라인의 전방 수요 성장률과 **같은
  // 정의**(`weightedMeanCagrOfCells`)를 쓴다. 두 표면이 같은 질문("이 산업의 성장률은?")에
  // 다른 답을 내던 상태를 닫는 변경이다(design 2026-12-13-forward-demand-growth-weighted-mean §10).
  if (driverSensitivities.length === 0) {
    // 1) ADR-0129 큐레이션된 수요산업(전방/전전방) 기반 파생.
    const demandIndustries = db
      .query(
        `SELECT p.relation, p.hop_distance,
                CASE WHEN p.from_industry_id = ? THEN p.to_industry_id ELSE p.from_industry_id END AS related_industry_id
         FROM proxy_link p
         WHERE (p.from_industry_id = ? OR p.to_industry_id = ?)
           AND p.status = 'active' AND p.relation IN ('전방','전전방')`,
      )
      .all(industryId, industryId, industryId) as Array<{
      relation: string;
      hop_distance: number | null;
      related_industry_id: string;
    }>;

    for (const d of demandIndustries) {
      const relatedIndustry = db
        .query("SELECT id, name_ko FROM md_industry WHERE id = ?")
        .get(d.related_industry_id) as { id: string; name_ko: string } | null;
      if (!relatedIndustry) continue;
      const relatedLatestPayload = latestCompletedS1(db, relatedIndustry.id)?.payload ?? null;
      if (!relatedLatestPayload) continue;
      try {
        const matrix = (JSON.parse(relatedLatestPayload) as { matrix?: SizingMatrixShape }).matrix;
        driverSensitivities.push({
          driver_id: `demand-${relatedIndustry.id}`,
          driver_label: catalogText(locale, "components.routeTexts.industryDemandDriver", {
            name: relatedIndustry.name_ko,
          }),
          sensitivity: sensitivityOf(matrix),
          lag_months: 0,
          region_code: null,
          segment_code: null,
          evidence_ref: `proxy_link 전방/전전방 큐레이션 — ${d.relation} ${relatedIndustry.name_ko}`,
        });
      } catch {
        // payload 파싱 실패 시 이 수요산업은 건너뜀
      }
    }

    // 2) 큐레이션된 수요산업이 없으면 기존 자기 매트릭스 세그먼트×CAGR 파생으로 폴백.
    if (driverSensitivities.length === 0) {
      const latestPayload = latestCompletedS1(db, industryId)?.payload ?? null;
      if (latestPayload) {
        try {
          const matrix = (JSON.parse(latestPayload) as { matrix?: SizingMatrixShape }).matrix;
          // 세그먼트 단위로 집계해 표시한다 — 권역별 조합은 3단계(권역·세그먼트 배분)의 역할이고,
          // 1단계 축 정의에서는 산업의 세그먼트 구조만 보면 충분하다. 세그먼트 선택만 하고
          // 가중 평균은 헬퍼가 계산한다(정의는 파이프라인과 동일). 그 세그먼트에 가중할 셀이
          // 없으면 sensitivity는 null(미측정)이다 — 0으로 채우면 "성장률 0%"라는 거짓 주장이 된다.
          // 레거시 매트릭스(segments 없음)의 축 기본값은 종전과 같은 3세그먼트를 유지한다.
          const segs = matrix?.segments ?? [
            {
              code: "construction",
              label: catalogText(locale, "components.routeTexts.industryLegacySegment.construction"),
            },
            { code: "mining", label: catalogText(locale, "components.routeTexts.industryLegacySegment.mining") },
            { code: "other", label: catalogText(locale, "components.routeTexts.industryLegacySegment.other") },
          ];
          for (const seg of segs) {
            driverSensitivities.push({
              driver_id: `derived-${seg.code}`,
              driver_label: catalogText(locale, "components.routeTexts.industryDemandDerived", {
                label: seg.label,
              }),
              sensitivity: sensitivityOf(cellsOfSegment(matrix, seg.code)),
              lag_months: 0,
              region_code: null,
              segment_code: seg.code,
              evidence_ref: catalogText(locale, "components.routeTexts.industryDemandEvidence"),
            });
          }
        } catch {
          // payload 파싱 실패 시 빈 배열 유지
        }
      }
    }
  }

  // Structure simulation results (regional demand scenarios)
  const simulations = db
    .query(
      `SELECT ss.scenario, ss.region_code, ss.segment_code, ss.metric,
              ss.p05, ss.p50, ss.p95
       FROM structure_simulation_result ss
       JOIN run r ON r.id = ss.run_id
       WHERE ss.industry_id = ?
       ORDER BY ss.scenario, ss.region_code, ss.p50`,
    )
    .all(industryId) as Array<{
    scenario: string;
    region_code: string | null;
    segment_code: string | null;
    metric: string;
    p05: number | null;
    p50: number | null;
    p95: number | null;
  }>;

  // Regional aggregation from simulations
  const regionMap = new Map<string, { region: string; scenarios: Set<string>; p50s: number[] }>();
  for (const s of simulations) {
    if (!s.region_code) continue;
    let entry = regionMap.get(s.region_code);
    if (!entry) {
      entry = { region: s.region_code, scenarios: new Set(), p50s: [] };
      regionMap.set(s.region_code, entry);
    }
    entry.scenarios.add(s.scenario);
    if (s.p50 !== null) entry.p50s.push(s.p50);
  }
  const regions = [...regionMap.values()].map((r) => ({
    region: r.region,
    scenario_count: r.scenarios.size,
    avg_p50: r.p50s.length > 0 ? Math.round(r.p50s.reduce((a, b) => a + b, 0) / r.p50s.length) : null,
  }));

  // Time series observations for this industry
  const series = db
    .query(
      `SELECT fmo.series_id, fmo.period_id, fmo.value, fmo.unit_id, fmo.source_id,
              fmo.revision_no, fmo.fetched_at
       FROM fact_market_observation fmo
       WHERE fmo.series_id LIKE '%' || ? || '%'
       ORDER BY fmo.series_id, fmo.period_id`,
    )
    .all(industry.name_ko ?? industryId) as Array<{
    series_id: string;
    period_id: string;
    value: number;
    unit_id: string;
    source_id: string;
    revision_no: number;
    fetched_at: string;
  }>;

  // Assumption-registry rows for the market-sizing report (step 8 of the
  // systematic-market-sizing procedure): hb.* rows live on the seed run.
  const sizingRun = db
    .query("SELECT id FROM run WHERE label = ? ORDER BY created_at DESC LIMIT 1")
    .get("hydraulic-breaker-matrix-seed") as { id: string } | null;
  const sizingAssumptions = sizingRun
    ? (db
        .query(
          `SELECT assumption_key, kind, value, rationale, anchor_ref, as_of, ttl_days
           FROM assumption WHERE run_id = ? AND assumption_key LIKE 'hb.%' ORDER BY assumption_key`,
        )
        .all(sizingRun.id) as Array<{
        assumption_key: string;
        kind: string;
        value: number;
        rationale: string | null;
        anchor_ref: string | null;
        as_of: string;
        ttl_days: number | null;
      }>)
    : [];

  // 가치사슬 연계 — 링크(후방=공급처, 전방=수요처)와 체인 등급 (구칭: 프록시 체인).
  // S1 "가치사슬 구조" 산출물의 산업 단위 조회 surface가 된다.
  // ADR-0129 — id·relation/hop_distance/source/status를 함께 내려준다. 활성
  // 링크만 기본 chain.links에 포함하고(은퇴 링크는 제외), relation 미태깅
  // 레거시 행은 별도로 chain.legacyUntagged에 담아 검토 큐 UI가 소비하게 한다.
  const chainLinkRows = db
    .query(
      `SELECT pl.id, pl.hop_type, pl.coefficient, pl.beta, pl.r2, pl.lag_months, pl.evidence_ref,
              pl.relation, pl.hop_distance, pl.source, pl.status,
              i.id AS industry_id, i.name_ko,
              CASE WHEN pl.to_industry_id = ? THEN 'upstream' ELSE 'downstream' END AS direction
       FROM proxy_link pl
       JOIN md_industry i ON i.id = CASE WHEN pl.to_industry_id = ? THEN pl.from_industry_id ELSE pl.to_industry_id END
       WHERE (pl.from_industry_id = ? OR pl.to_industry_id = ?) AND pl.status = 'active'
       ORDER BY direction, i.name_ko`,
    )
    .all(industryId, industryId, industryId, industryId) as Array<{
    id: string;
    hop_type: "engineering" | "statistical" | "structural";
    coefficient: number | null;
    beta: number | null;
    r2: number | null;
    lag_months: number | null;
    evidence_ref: string;
    relation: string | null;
    hop_distance: number | null;
    source: string;
    status: string;
    industry_id: string;
    name_ko: string;
    direction: "upstream" | "downstream";
  }>;
  const chainLinks = chainLinkRows.filter((r) => r.relation !== null);
  const legacyUntagged = chainLinkRows.filter((r) => r.relation === null);
  const chainGradeRow = db
    .query("SELECT reliability_grade, grade_rationale FROM proxy_chain WHERE target_industry_id = ? LIMIT 1")
    .get(industryId) as { reliability_grade: string; grade_rationale: string } | null;

  // ADR-0126 — S1 시장 구조 정의가 LLM으로 도출한 인접 산업을 md_industry와
  // 매칭해 승인 대기 제안으로 내려준다. 제안은 payload에서 매번 파생한다 —
  // 승인(POST chain-links) 전까지는 데이터가 아니다. 이미 등록된 링크는 제외.
  interface RelatedIndustry {
    relation: string;
    name: string;
    note?: string;
  }
  const query = new URL(request.url).searchParams;
  const analysisId = query.get("analysisId");
  const versionNo = query.get("versionNo");
  if ((analysisId === null) !== (versionNo === null))
    return badRequest("invalid_request", "analysisId and versionNo must be provided together.");
  let related: RelatedIndustry[] = [];
  if (analysisId !== null && versionNo !== null) {
    if (!/^[1-9]\d*$/.test(versionNo)) return badRequest("invalid_request", "Invalid versionNo.");
    const row = db
      .query(`SELECT v.payload FROM market_sizing_version v JOIN market_sizing_analysis a ON a.id = v.analysis_id
      WHERE a.id = ? AND a.industry_id = ? AND a.status = 'completed' AND v.version_no = ?
        AND v.invalidated_at IS NULL
        AND COALESCE(json_extract(v.payload, '$.matrix.primarySource.raw.sourceType'), '') <> 'llm_prior'`)
      .get(analysisId, industryId, Number(versionNo)) as { payload: string } | null;
    if (!row || !classifyStoredVersionGrounding(row.payload).grounded)
      return badRequest("invalid_request", "Analysis version does not belong to this industry.");
    try {
      const data = JSON.parse(row.payload);
      const value = data.matrix?.chainDirection?.relatedIndustries ?? data.chainDirection?.relatedIndustries;
      if (!Array.isArray(value) || value.some((r: unknown) => r === null || typeof r !== "object" || Array.isArray(r)))
        return badRequest("invalid_request", "Analysis has no valid chain candidates.");
      related = value;
    } catch {
      return badRequest("invalid_request", "Invalid analysis payload.");
    }
  }
  // 활성(active) 링크만 "이미 연계됨"으로 취급한다 — 은퇴(retired)된 행은
  // 그 특정 관계 주장이 철회됐다는 뜻일 뿐, 같은 산업 쌍을 다시(예: 관계를
  // 교정해) 등록하는 길까지 영구히 막아서는 안 된다. status 조건이 없으면
  // 은퇴된 행이 있다는 이유만으로 제안 목록과 "직접 등록" 드롭다운 양쪽에서
  // 그 산업이 사라져 재등록할 방법이 없어진다(2026-09-13 사용자 리포트).
  const linkedRows = db
    .query(`SELECT CASE WHEN from_industry_id = ? THEN to_industry_id ELSE from_industry_id END AS other, relation, from_industry_id, to_industry_id
    FROM proxy_link WHERE (from_industry_id = ? OR to_industry_id = ?) AND status = 'active'`)
    .all(industryId, industryId, industryId) as Array<{
    other: string;
    relation: string | null;
    from_industry_id: string;
    to_industry_id: string;
  }>;
  const linkedRelations = new Map<string, string | null>();
  for (const row of linkedRows) {
    const relation = relationForIndustry(row.relation, row.from_industry_id, row.to_industry_id, industryId);
    if (linkedRelations.has(row.other) && linkedRelations.get(row.other) !== relation)
      linkedRelations.set(row.other, null);
    else linkedRelations.set(row.other, relation);
  }
  const existingLinkedIds = new Set(linkedRelations.keys());
  const allIndustries = db.query("SELECT id, name_ko FROM md_industry").all() as Array<{ id: string; name_ko: string }>;
  const { proposals, unmatchedProposals } = matchChainCandidates(related, allIndustries, industryId, linkedRelations);

  return ok(
    {
      industry,
      chain: {
        links: chainLinks,
        legacyUntagged,
        grade: chainGradeRow,
      },
      proposals,
      unmatchedProposals,
      proposalContext:
        analysisId !== null && versionNo !== null ? { analysisId, versionNo: Number(versionNo), industryId } : null,
      linkableIndustries: allIndustries
        .filter((m) => m.id !== industryId && !existingLinkedIds.has(m.id))
        .map((m) => ({ id: m.id, name_ko: m.name_ko })),
      driver_sensitivities: driverSensitivities,
      regions,
      simulations,
      series,
      sizing: sizingRun
        ? {
            run_id: sizingRun.id,
            run_label: "hydraulic-breaker-matrix-seed",
            assumptions: sizingAssumptions,
          }
        : null,
      versions: (
        db
          .query(
            `SELECT v.version_no, v.changelog, v.created_by, v.created_at, v.payload
             FROM market_sizing_version v
             JOIN market_sizing_analysis a ON a.id = v.analysis_id
             WHERE a.industry_id = ? AND v.invalidated_at IS NULL
             ORDER BY v.version_no DESC`,
          )
          .all(industryId) as Array<{
          version_no: number;
          changelog: string | null;
          created_by: string;
          created_at: string;
          payload: string;
        }>
      )
        .filter((v) => classifyStoredVersionGrounding(v.payload).grounded)
        .map(({ payload: _payload, ...rest }) => rest),
    },
    200,
    {
      drivers: driverSensitivities.length,
      regions: regions.length,
      simulations: simulations.length,
      series: series.length,
    },
  );
}

// 산업 정보 수정 — 산업명·영문명·KSIC 코드·고정(pin) 부분 수정 (analyst+).
// 전달된 필드만 변경한다: name_ko·name_en·ksic_code·pinned 각각 단독 또는 조합 가능.
// ksic_code 는 생략 시 기존 값 유지, null/빈 문자열이면 해제(미지정).
// name_en: 문자열이면 그대로 저장(명시 값이 우선), null 이면 자동 제안을 요청한다.
// 생략하고 name_ko 만 바뀌면, 현재 name_en 이 사람이 정한 값이 아닐 때만(비어 있음·
// 이전 한글명과 동일·한글 포함·자동 제안값 그대로) 영문명을 자동 갱신한다.
export async function PATCH(request: Request, { params }: { params: Promise<{ industryId: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "write", {
    viewerMessage: "Industry update requires the analyst role.",
  });
  if (denied) return denied;
  const { industryId } = await params;
  const rawBody = await request.json().catch(() => null);
  const body =
    rawBody !== null && typeof rawBody === "object" && !Array.isArray(rawBody)
      ? (rawBody as Record<string, unknown>)
      : null;

  const hasName = body !== null && Object.hasOwn(body, "name_ko");
  const hasKsic = body !== null && Object.hasOwn(body, "ksic_code");
  const hasPinned = body !== null && Object.hasOwn(body, "pinned");
  const hasNameEn = body !== null && Object.hasOwn(body, "name_en");

  if (body === null || (!hasName && !hasKsic && !hasPinned && !hasNameEn)) {
    return badRequest("invalid_request", "Industry name is required.");
  }

  let name: string | undefined;
  if (hasName) {
    const rawName = body.name_ko;
    const trimmed = typeof rawName === "string" ? rawName.trim() : "";
    if (!trimmed) return badRequest("invalid_request", "Industry name is required.");
    name = trimmed;
  }

  // name_en: string → explicit (wins); null → request an automatic suggestion; else 400.
  let explicitNameEn: string | undefined;
  let requestAutoNameEn = false;
  if (hasNameEn) {
    const rawNameEn = body.name_en;
    if (rawNameEn === null) {
      requestAutoNameEn = true;
    } else {
      const checked = validateExplicitNameEn(rawNameEn);
      if (!checked.ok) return badRequest("invalid_name_en", checked.reason);
      explicitNameEn = checked.value;
    }
  }

  let pinned: boolean | undefined;
  if (hasPinned) {
    const rawPinned = body.pinned;
    if (typeof rawPinned !== "boolean") {
      return badRequest("invalid_request", "pinned must be a boolean.");
    }
    pinned = rawPinned;
  }

  let code: string | null = null;
  if (hasKsic) {
    const rawKsic = body.ksic_code;
    const ksic = parseKsicInput(rawKsic === null || typeof rawKsic === "string" ? rawKsic : "\u0000");
    if (!ksic.ok) return badRequest("invalid_ksic_code", ksic.reason);
    code = ksic.code;
  }

  const db = getDb();
  const industry = db.query("SELECT id, name_ko, name_en FROM md_industry WHERE id = ?").get(industryId) as {
    id: string;
    name_ko: string;
    name_en: string | null;
  } | null;
  if (!industry) return notFound();

  // English name resolution (design 2026-12-15-industry-name-en-auto):
  // explicit value > explicit null (suggest) > auto-follow of a Korean rename when the stored
  // value was never human-set. A failed/unavailable suggestion leaves name_en untouched.
  let nameEnToSet: string | undefined;
  let nameEnAction: string | null = null;
  let nameEnSource: "explicit" | "llm" | "latin_passthrough" | "unchanged" = "unchanged";
  const renamed = name !== undefined && name !== industry.name_ko;
  if (explicitNameEn !== undefined) {
    nameEnToSet = explicitNameEn;
    nameEnAction = NAME_EN_SET_ACTION;
    nameEnSource = "explicit";
  } else if (
    requestAutoNameEn ||
    (renamed && isAutoManagedNameEn(industry.name_en, industry.name_ko, lastAutoNameEn(db, industryId)))
  ) {
    const suggestion = await suggestIndustryNameEn(name ?? industry.name_ko);
    if (suggestion.nameEn) {
      nameEnToSet = suggestion.nameEn;
      nameEnSource = suggestion.source;
      nameEnAction = suggestion.source === "llm" ? NAME_EN_LLM_FILL_ACTION : null;
    }
  }

  const sets: string[] = [];
  const values: Array<string | number | null> = [];
  if (name !== undefined) {
    sets.push("name_ko = ?");
    values.push(name);
  }
  if (nameEnToSet !== undefined) {
    sets.push("name_en = ?");
    values.push(nameEnToSet);
  }
  if (hasKsic) {
    sets.push("ksic_code = ?");
    values.push(code);
  }
  if (pinned !== undefined) {
    sets.push("pinned = ?");
    values.push(pinned ? 1 : 0);
  }

  try {
    // An auto-suggestion request that produced nothing leaves nothing to write.
    if (sets.length > 0) db.query(`UPDATE md_industry SET ${sets.join(", ")} WHERE id = ?`).run(...values, industryId);
  } catch (err) {
    if (err instanceof Error && err.message.includes("UNIQUE")) {
      return fail(409, "code_in_use", `KSIC code ${code} is already assigned to another industry.`);
    }
    return fail(
      500,
      "update_failed",
      `Error updating the industry: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (nameEnToSet !== undefined && nameEnAction) {
    appendAudit(db, {
      actor: auth.auth.userId,
      action: nameEnAction,
      target: nameEnAuditTarget(industryId, nameEnToSet),
      now: new Date().toISOString(),
    });
  }
  const updated = db
    .query("SELECT id, name_ko, name_en, ksic_code, naics_code, pinned FROM md_industry WHERE id = ?")
    .get(industryId);
  return ok(updated, 200, { name_en_source: nameEnSource });
}

// 산업 삭제 — S1 기준선(산업·분석·버전·산출물)과 그에 종속된 S2/S3 미승격
// 파생 행을 한 트랜잭션에서 정리한다.
// 3단계 정책(design 2026-09-14, revision 2026-12-15):
//  1) S2 사용이 없으면 S1 소유 행 전체를 지우고 삭제한다.
//  2) 승격되지 않은(project_id IS NULL) S2 기회·파생 행만 있으면 FK 안전한
//     순서로 함께 삭제한다(감사로그 cascade 맵에 단계별 건수 기록).
//  3) 승격된 프로젝트/확정된 하위 산출물이 이 S1 기준선을 실제로 쓰면
//     아무것도 지우지 않고 409 industry_in_use(promoted_usage)로 fail-closed.
// 승격된 기회의 market_scope 를 해제해 보존하던 이전 동작은 폐기했다.
export async function DELETE(request: Request, { params }: { params: Promise<{ industryId: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "write", {
    viewerMessage: "Industry deletion requires the analyst role.",
  });
  if (denied) return denied;
  const ctx = auth.auth;
  const { industryId } = await params;
  const db = getDb();
  const locale = await resolveRequestLocale(request, auth.auth, { db });

  const industry = db.query("SELECT id, name_ko FROM md_industry WHERE id = ?").get(industryId) as {
    id: string;
    name_ko: string;
  } | null;
  if (!industry) return notFound();

  // 분석(또는 보호 모드 재분석)이 실행 중이면 삭제를 막는다 — 백그라운드
  // 파이프라인이 삭제 뒤에도 이 industry_id의 market_sizing_analysis 행에
  // current_step을 계속 쓰려 하고, 완료 시점엔 사라진 analysis_id로 새
  // market_sizing_version을 넣으려다 FK 위반으로 실패한다.
  const running = db
    .query(
      "SELECT 1 FROM market_sizing_analysis WHERE industry_id = ? AND (status = 'in_progress' OR rerun_in_progress = 1) LIMIT 1",
    )
    .get(industryId);
  if (running) {
    return fail(
      409,
      "analysis_running",
      "This industry cannot be deleted while an analysis (or re-analysis) is running — retry after it completes.",
    );
  }

  const ph = (n: number) => Array.from({ length: n }, () => "?").join(",");
  const idsOf = (sql: string, params: string[] = []): string[] =>
    (db.query(sql).all(...params) as Array<{ id: string }>).map((r) => r.id);
  const condIn = (col: string, ids: string[]) =>
    ids.length > 0 ? { sql: `${col} IN (${ph(ids.length)})`, params: ids } : null;
  const combineOr = (...parts: Array<{ sql: string; params: string[] } | null>) => {
    const present = parts.filter((p): p is { sql: string; params: string[] } => p !== null);
    if (present.length === 0) return { sql: "0", params: [] as string[] };
    return {
      sql: `(${present.map((p) => p.sql).join(" OR ")})`,
      params: present.flatMap((p) => p.params),
    };
  };

  // 이 산업의 S1 분석·버전과, 그 기준선을 참조하는 기회(승격/미승격 모두).
  const analysisIds = idsOf("SELECT id FROM market_sizing_analysis WHERE industry_id = ?", [industryId]);
  const versionIds = idsOf(
    `SELECT id FROM market_sizing_version WHERE analysis_id ${analysisIds.length ? `IN (${ph(analysisIds.length)})` : "IN (NULL)"}`,
    analysisIds,
  );
  const analysisIn = condIn("o.sizing_analysis_id", analysisIds);
  const versionRefConds = [
    condIn("o.sizing_version_id", versionIds),
    versionIds.length > 0
      ? {
          sql: `EXISTS (SELECT 1 FROM route_decision rd WHERE rd.opportunity_id = o.id AND rd.s1_sizing_version_id IN (${ph(versionIds.length)}))`,
          params: versionIds,
        }
      : null,
    versionIds.length > 0
      ? {
          sql: `EXISTS (SELECT 1 FROM brownfield_target bt WHERE bt.opportunity_id = o.id AND bt.s1_sizing_version_id IN (${ph(versionIds.length)}))`,
          params: versionIds,
        }
      : null,
    versionIds.length > 0
      ? {
          sql: `EXISTS (SELECT 1 FROM opportunity_sketch_version osv WHERE osv.opportunity_id = o.id AND osv.s1_sizing_version_id IN (${ph(versionIds.length)}))`,
          params: versionIds,
        }
      : null,
    versionIds.length > 0
      ? {
          sql: `EXISTS (SELECT 1 FROM entry_market em WHERE em.opportunity_id = o.id AND em.sizing_version_id IN (${ph(versionIds.length)}))`,
          params: versionIds,
        }
      : null,
  ];
  const linkedWhere = combineOr(
    { sql: "o.industry_id = ?", params: [industryId] },
    { sql: "o.market_scope = ?", params: [industry.name_ko] },
    analysisIn,
    ...versionRefConds,
  );
  const linkedOppRows = db
    .query(`SELECT o.id, o.project_id FROM opportunity o WHERE ${linkedWhere.sql}`)
    .all(...linkedWhere.params) as Array<{ id: string; project_id: string | null }>;
  const linkedOppIds = linkedOppRows.map((r) => r.id);
  const promotedLinkedOppIds = linkedOppRows.filter((r) => r.project_id !== null).map((r) => r.id);
  const oppIds = linkedOppRows.filter((r) => r.project_id === null).map((r) => r.id);

  const targetCond = combineOr(
    condIn("bt.opportunity_id", linkedOppIds),
    condIn("bt.s1_sizing_version_id", versionIds),
  );
  const linkedTargetIds =
    targetCond.sql === "0"
      ? []
      : idsOf(`SELECT bt.id FROM brownfield_target bt WHERE ${targetCond.sql}`, targetCond.params);

  // Tier 3 — 승격된 프로젝트/확정된 하위 산출물이 이 S1 기준선을 쓰는지
  // 삭제 전에 검사하고, 하나라도 있으면 아무것도 바꾸지 않고 409로 막는다.
  const usage: Record<string, string[]> = {};
  if (promotedLinkedOppIds.length > 0) usage.promoted_opportunities = [...new Set(promotedLinkedOppIds)].sort();

  const projectIds = new Set<string>();
  const addIds = (sql: string, params: string[] = []) => {
    for (const id of idsOf(sql, params)) projectIds.add(id);
  };
  const linkedOppIn = condIn("opportunity_id", linkedOppIds);
  const linkedOppIdIn = condIn("id", linkedOppIds);
  if (linkedOppIn && linkedOppIdIn) {
    addIds(
      `SELECT DISTINCT project_id AS id FROM opportunity WHERE ${linkedOppIdIn.sql} AND project_id IS NOT NULL`,
      linkedOppIds,
    );
    addIds(
      `SELECT DISTINCT project_id AS id FROM route_decision WHERE ${linkedOppIn.sql} AND project_id IS NOT NULL`,
      linkedOppIds,
    );
    addIds(
      `SELECT DISTINCT project_id AS id FROM entity_establishment_step WHERE ${linkedOppIn.sql} AND project_id IS NOT NULL`,
      linkedOppIds,
    );
  }
  const sourceOppIn = condIn("source_opportunity_id", linkedOppIds);
  if (sourceOppIn) {
    addIds(`SELECT DISTINCT id FROM md_project WHERE ${sourceOppIn.sql}`, linkedOppIds);
  }
  const targetIn = condIn("target_id", linkedTargetIds);
  if (targetIn) {
    for (const table of [
      "business_case_model",
      "antitrust",
      "dd_finding",
      "dd_target_open",
      "waiver",
      "project_checklist_item_custom",
      "project_checklist_item_state",
    ]) {
      addIds(`SELECT DISTINCT project_id AS id FROM ${table} WHERE ${targetIn.sql}`, linkedTargetIds);
    }
  }
  // Append-only confirmed-plan pins cannot be cascade-deleted; treat them as
  // promoted/confirmed usage and fail closed.
  if (linkedOppIds.length > 0) {
    const inLinkedOpp = `IN (${ph(linkedOppIds.length)})`;
    const pinRows = db
      .query(
        `SELECT sp.id, sp.project_id FROM s5_plan_pin sp
         WHERE sp.opportunity_id ${inLinkedOpp}
            OR sp.s5_sim_run_id IN (
              SELECT isr.id FROM investment_simulation_run isr WHERE isr.opportunity_id ${inLinkedOpp}
            )`,
      )
      .all(...linkedOppIds, ...linkedOppIds) as Array<{ id: string; project_id: string }>;
    for (const pin of pinRows) projectIds.add(pin.project_id);
    if (pinRows.length > 0) usage.s5_plan_pins = [...new Set(pinRows.map((p) => p.id))].sort();
  }
  if (projectIds.size > 0) usage.projects = [...projectIds].sort();

  const bcmIds = new Set<string>();
  const bcmWhere = combineOr(condIn("s1_sizing_version_id", versionIds), targetIn);
  if (bcmWhere.sql !== "0") {
    for (const id of idsOf(`SELECT DISTINCT id FROM business_case_model WHERE ${bcmWhere.sql}`, bcmWhere.params))
      bcmIds.add(id);
  }
  if (bcmIds.size > 0) usage.business_case_models = [...bcmIds].sort();

  if (versionIds.length > 0) {
    const inV = `IN (${ph(versionIds.length)})`;
    const likeParts = versionIds.map(() => "artifact_pins_json LIKE ?").join(" OR ");
    const gateRefIds = idsOf(
      `SELECT DISTINCT decision_id FROM gate_decision_s1_reference
       WHERE s1_sizing_version_id ${inV} OR latest_sizing_version_id ${inV} OR (${likeParts})`,
      [...versionIds, ...versionIds, ...versionIds.map((v) => `%${v}%`)],
    );
    if (gateRefIds.length > 0) usage.gate_decision_s1_references = [...new Set(gateRefIds)].sort();
  }

  if (promotedLinkedOppIds.length > 0) {
    const entryMarketIds = idsOf(
      `SELECT DISTINCT id FROM entry_market WHERE opportunity_id IN (${ph(promotedLinkedOppIds.length)})`,
      promotedLinkedOppIds,
    );
    if (entryMarketIds.length > 0) usage.entry_markets = [...new Set(entryMarketIds)].sort();
  }

  if (Object.keys(usage).length > 0) {
    return fail(
      409,
      "industry_in_use",
      "This industry is used by a promoted project or confirmed downstream artifact and cannot be deleted.",
      { reason: "promoted_usage", usage },
    );
  }

  try {
    db.query("BEGIN").run();
    const cascaded: Record<string, number> = {};
    const cascade = (label: string, sql: string, params: Array<string | number | null> = []) => {
      cascaded[label] = Number(db.run(sql, params).changes);
    };
    const delWhere = (label: string, table: string, where: { sql: string; params: string[] } | null) => {
      if (!where || where.sql === "0") {
        cascaded[label] = 0;
        return;
      }
      cascade(label, `DELETE FROM ${table} WHERE ${where.sql}`, where.params);
    };
    const of = (table: string, where: { sql: string; params: string[] } | null) =>
      !where || where.sql === "0" ? [] : idsOf(`SELECT id FROM ${table} WHERE ${where.sql}`, where.params);

    // --- self-referencing FKs: null before deleting referenced rows ---
    const analysisAfter = condIn("after_analysis_id", analysisIds);
    if (analysisAfter) {
      cascade(
        "market_sizing_analysis_after_ref",
        `UPDATE market_sizing_analysis SET after_analysis_id = NULL WHERE ${analysisAfter.sql}`,
        analysisAfter.params,
      );
    }
    const extRefIds = idsOf("SELECT id FROM market_external_reference WHERE industry_id = ?", [industryId]);
    const extSup = condIn("superseded_by", extRefIds);
    if (extSup) {
      cascade(
        "market_external_reference_superseded_by",
        `UPDATE market_external_reference SET superseded_by = NULL WHERE ${extSup.sql}`,
        extSup.params,
      );
    }
    const piIds = idsOf("SELECT id FROM project_industry WHERE industry_id = ?", [industryId]);
    const piSup = condIn("superseded_by", piIds);
    if (piSup) {
      cascade(
        "project_industry_superseded",
        `UPDATE project_industry SET superseded_by = NULL WHERE ${piSup.sql}`,
        piSup.params,
      );
    }

    const routeDecisionIds = of("route_decision", condIn("opportunity_id", oppIds));
    const routeSup = condIn("superseded_by", routeDecisionIds);
    if (routeSup) {
      cascade(
        "route_decision_superseded_by",
        `UPDATE route_decision SET superseded_by = NULL WHERE ${routeSup.sql}`,
        routeSup.params,
      );
    }
    const dealShapeIds = of("opportunity_deal_shape_evaluation", condIn("opportunity_id", oppIds));
    const dealShapeSup = condIn("superseded_by", dealShapeIds);
    if (dealShapeSup) {
      cascade(
        "opportunity_deal_shape_evaluation_superseded_by",
        `UPDATE opportunity_deal_shape_evaluation SET superseded_by = NULL WHERE ${dealShapeSup.sql}`,
        dealShapeSup.params,
      );
    }

    // --- S2/S3 children of unpromoted opportunities (FK-safe order) ---
    const criterionIds = of("brownfield_eval_criterion", condIn("opportunity_id", oppIds));
    const draftRunIds = of("brownfield_eval_draft_run", condIn("opportunity_id", oppIds));
    const draftVersionIds = of(
      "brownfield_eval_draft_version",
      combineOr(condIn("brownfield_target_id", linkedTargetIds), condIn("run_id", draftRunIds)),
    );
    const targetCondUnprefixed = condIn("brownfield_target_id", linkedTargetIds);
    delWhere(
      "brownfield_target_eval_state",
      "brownfield_target_eval_state",
      combineOr(
        targetCondUnprefixed,
        condIn("criterion_id", criterionIds),
        condIn("source_version_id", draftVersionIds),
        condIn("confirmed_from_version_id", draftVersionIds),
      ),
    );
    delWhere(
      "brownfield_target_capability_judgement",
      "brownfield_target_capability_judgement",
      combineOr(targetCondUnprefixed, condIn("criterion_id", criterionIds)),
    );
    delWhere(
      "brownfield_eval_draft_run_item",
      "brownfield_eval_draft_run_item",
      combineOr(
        targetCondUnprefixed,
        condIn("run_id", draftRunIds),
        condIn("financial_version_id", draftVersionIds),
        condIn("technical_version_id", draftVersionIds),
      ),
    );

    const synergyIds = of("synergy_analysis", condIn("opportunity_id", oppIds));
    delWhere("synergy_linkage_item", "synergy_linkage_item", condIn("analysis_id", synergyIds));
    delWhere("synergy_shortlist_curation", "synergy_shortlist_curation", condIn("analysis_id", synergyIds));
    delWhere("synergy_version", "synergy_version", condIn("analysis_id", synergyIds));
    delWhere("synergy_analysis", "synergy_analysis", condIn("id", synergyIds));

    const entryMarketIds = of(
      "entry_market",
      combineOr(condIn("opportunity_id", oppIds), condIn("sizing_version_id", versionIds)),
    );
    delWhere("entry_market_step", "entry_market_step", condIn("entry_market_id", entryMarketIds));
    delWhere("entry_market_fx", "entry_market_fx", condIn("entry_market_id", entryMarketIds));
    delWhere("entry_market_competitive", "entry_market_competitive", condIn("entry_market_id", entryMarketIds));
    delWhere("entry_market", "entry_market", condIn("id", entryMarketIds));

    const targetScopeIds = of("opportunity_target_scope", condIn("opportunity_id", oppIds));
    delWhere("target_scope_region", "target_scope_region", condIn("scope_id", targetScopeIds));
    delWhere("target_scope_segment", "target_scope_segment", condIn("scope_id", targetScopeIds));
    delWhere("target_scope_country", "target_scope_country", condIn("scope_id", targetScopeIds));
    delWhere("opportunity_target_scope", "opportunity_target_scope", condIn("id", targetScopeIds));

    delWhere(
      "opportunity_sketch_version",
      "opportunity_sketch_version",
      combineOr(condIn("opportunity_id", oppIds), condIn("s1_sizing_version_id", versionIds)),
    );

    const simRunIds = of("investment_simulation_run", condIn("opportunity_id", oppIds));
    delWhere("investment_simulation_run", "investment_simulation_run", condIn("id", simRunIds));

    delWhere("route_decision_score", "route_decision_score", condIn("decision_id", routeDecisionIds));
    delWhere("route_decision", "route_decision", condIn("id", routeDecisionIds));

    delWhere("opportunity_deal_shape_evaluation", "opportunity_deal_shape_evaluation", condIn("id", dealShapeIds));

    const stepIds = of("entity_establishment_step", condIn("opportunity_id", oppIds));
    delWhere("entity_establishment_step_event", "entity_establishment_step_event", condIn("step_id", stepIds));
    delWhere("entity_establishment_step", "entity_establishment_step", condIn("id", stepIds));

    delWhere("deal_intake", "deal_intake", condIn("opportunity_id", oppIds));
    delWhere("greenfield_assessment", "greenfield_assessment", condIn("opportunity_id", oppIds));
    delWhere("investment_decision", "investment_decision", condIn("opportunity_id", oppIds));
    delWhere("portfolio_entry", "portfolio_entry", condIn("opportunity_id", oppIds));

    // gate_decision / gate_decision_snapshot / gate_decision_s1_reference are
    // append-only (ADR-0186) and are never deleted here; gate_decision_s1_reference
    // blocks above when it pins an S1 version of this industry.
    const oppIdCond = condIn("entity_id", oppIds);
    const oppEntityWhere = oppIdCond
      ? { sql: `entity_type = 'opportunity' AND ${oppIdCond.sql}`, params: oppIdCond.params }
      : null;
    delWhere("decision_proposal", "decision_proposal", oppEntityWhere);
    delWhere("decision", "decision", oppEntityWhere);

    delWhere("brownfield_target_evidence", "brownfield_target_evidence", condIn("target_id", linkedTargetIds));
    delWhere(
      "brownfield_target",
      "brownfield_target",
      combineOr(condIn("id", linkedTargetIds), condIn("opportunity_id", oppIds)),
    );
    // Draft versions are deleted only by the brownfield_target ON DELETE CASCADE
    // (immutability trigger trg_bedv_no_orphan_delete); record the cascaded count.
    if (draftVersionIds.length > 0) {
      const remainingDraftVersions = idsOf(
        `SELECT id FROM brownfield_eval_draft_version WHERE id IN (${ph(draftVersionIds.length)})`,
        draftVersionIds,
      );
      cascaded.brownfield_eval_draft_version = draftVersionIds.length - remainingDraftVersions.length;
    }
    delWhere("brownfield_eval_draft_run", "brownfield_eval_draft_run", condIn("opportunity_id", oppIds));
    delWhere("brownfield_eval_criterion", "brownfield_eval_criterion", condIn("opportunity_id", oppIds));
    delWhere(
      "brownfield_target_proposal_ignore",
      "brownfield_target_proposal_ignore",
      condIn("opportunity_id", oppIds),
    );

    delWhere(
      "opportunity_industry_backfill_report",
      "opportunity_industry_backfill_report",
      condIn("opportunity_id", oppIds),
    );
    delWhere("opportunity", "opportunity", condIn("id", oppIds));

    // --- S1 industry-scoped rows (analyses/versions and all extended S1 tables) ---
    delWhere(
      "fact_market_country_observation",
      "fact_market_country_observation",
      combineOr(
        condIn("industry_id", [industryId]),
        condIn("analysis_id", analysisIds),
        condIn("matrix_version_id", versionIds),
      ),
    );
    delWhere(
      "market_country_label_unresolved",
      "market_country_label_unresolved",
      combineOr(
        condIn("industry_id", [industryId]),
        condIn("analysis_id", analysisIds),
        condIn("matrix_version_id", versionIds),
      ),
    );
    delWhere(
      "segment_axis_remap",
      "segment_axis_remap",
      combineOr(
        condIn("analysis_id", analysisIds),
        condIn("from_version_id", versionIds),
        condIn("to_version_id", versionIds),
      ),
    );
    delWhere(
      "industry_driver_calibration",
      "industry_driver_calibration",
      combineOr(condIn("industry_id", [industryId]), condIn("version_id", versionIds)),
    );
    delWhere(
      "calibration_escalation",
      "calibration_escalation",
      combineOr(condIn("industry_id", [industryId]), condIn("version_id", versionIds)),
    );
    delWhere("calibration_sweep_result", "calibration_sweep_result", condIn("industry_id", [industryId]));
    delWhere(
      "market_sizing_waiver",
      "market_sizing_waiver",
      combineOr(condIn("industry_id", [industryId]), condIn("analysis_id", analysisIds)),
    );
    delWhere(
      "market_sizing_run_failure",
      "market_sizing_run_failure",
      combineOr(condIn("industry_id", [industryId]), condIn("analysis_id", analysisIds)),
    );
    delWhere(
      "market_sizing_propagation",
      "market_sizing_propagation",
      combineOr(
        condIn("industry_id", [industryId]),
        condIn("root_industry_id", [industryId]),
        condIn("analysis_id", analysisIds),
      ),
    );
    const propagationItemCond = combineOr(condIn("industry_id", [industryId]), condIn("analysis_id", analysisIds));
    const affectedBatchIds = of("market_sizing_propagation_batch_item", propagationItemCond);
    delWhere("market_sizing_propagation_batch_item", "market_sizing_propagation_batch_item", propagationItemCond);
    if (affectedBatchIds.length > 0) {
      const orphanBatches = idsOf(
        `SELECT b.id FROM market_sizing_propagation_batch b
         WHERE b.id IN (${ph(affectedBatchIds.length)})
           AND NOT EXISTS (SELECT 1 FROM market_sizing_propagation_batch_item i WHERE i.batch_id = b.id)`,
        affectedBatchIds,
      );
      if (orphanBatches.length > 0) {
        cascade(
          "market_sizing_propagation_batch",
          `DELETE FROM market_sizing_propagation_batch WHERE id IN (${ph(orphanBatches.length)})`,
          orphanBatches,
        );
      }
    }
    delWhere("market_external_reference", "market_external_reference", condIn("industry_id", [industryId]));
    delWhere("market_sizing_version", "market_sizing_version", condIn("analysis_id", analysisIds));
    delWhere("market_sizing_analysis", "market_sizing_analysis", condIn("industry_id", [industryId]));

    // --- direct industry references (existing cascade + new self-ref handling) ---
    cascade("project_industry", "DELETE FROM project_industry WHERE industry_id = ?", [industryId]);
    cascade("value_chain_link", "DELETE FROM value_chain_link WHERE from_industry_id = ? OR to_industry_id = ?", [
      industryId,
      industryId,
    ]);
    cascade("proxy_link", "DELETE FROM proxy_link WHERE from_industry_id = ? OR to_industry_id = ?", [
      industryId,
      industryId,
    ]);
    cascade("proxy_chain", "DELETE FROM proxy_chain WHERE target_industry_id = ?", [industryId]);
    cascade("fact_industry", "DELETE FROM fact_industry WHERE industry_id = ?", [industryId]);
    cascade("chain_node_sensitivity", "DELETE FROM chain_node_sensitivity WHERE industry_id = ?", [industryId]);
    cascade("structure_simulation_result", "DELETE FROM structure_simulation_result WHERE industry_id = ?", [
      industryId,
    ]);
    cascade("pipeline_run", "DELETE FROM pipeline_run WHERE industry_id = ?", [industryId]);
    cascade("md_industry", "DELETE FROM md_industry WHERE id = ?", [industryId]);

    const fkViolations = db.query("PRAGMA foreign_key_check").all() as unknown[];
    if (fkViolations.length > 0) {
      throw new Error(`FOREIGN KEY check failed after cascade: ${JSON.stringify(fkViolations.slice(0, 5))}`);
    }
    db.query("COMMIT").run();
    appendAudit(db, {
      actor: ctx.userId,
      action: "industry_delete",
      target: `${industry.name_ko} (${industry.id}) — cascade=${JSON.stringify(cascaded)}`,
      now: new Date().toISOString(),
    });
  } catch (err) {
    try {
      db.query("ROLLBACK").run();
    } catch {
      /* no open transaction */
    }
    const msg = err instanceof Error ? err.message : String(err);
    if (/FOREIGN KEY|constraint/i.test(msg)) {
      return fail(
        409,
        "industry_in_use",
        "This industry is referenced by other data (value chain, reviews/cases, etc.) and cannot be deleted.",
      );
    }
    return fail(500, "delete_failed", `Error deleting the industry: ${msg}`);
  }

  return ok({ deleted: industry.id, name_ko: industry.name_ko }, 200);
}
