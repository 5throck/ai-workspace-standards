// One market-sizing analysis: status + current pipeline step (for the
// "분석 중" polling) and, once completed, its version history. GET is
// read-only for any authenticated role.
import { getDb } from "../../../../../../../db/client.ts";
import { authenticate, requireBusinessActor } from "../../../../../lib/auth.ts";
import { notFound, ok } from "../../../../../lib/envelope.ts";
import {
  checkMatrixConsistency,
  detectUniformFallback,
  LEGACY_CONSISTENCY_CODES,
  type ConsistencyViolation,
  type MatrixRegion,
  type SizingMatrix,
  type UniformFallbackFinding,
} from "../../../../../lib/market-sizing.ts";
import { readPropagationItems } from "../../../../../lib/sizing-propagation.ts";
import { latestPropagationBatchForAnalysis } from "../../../../../lib/sizing-propagation-batch.ts";
import { buildAnalysisDataState, classifyStoredVersionGrounding } from "../../../../../lib/s1-grounding.ts";
import { resolveRequestLocale } from "../../../../../lib/request-locale.ts";
import { localizeProseDeep, translateStoredColumn } from "../../../../../lib/localization/server-prose.ts";
import { overlayLocalized } from "../../../../../lib/localization/read.ts";
import { detectLegacyProse } from "../../../../../lib/localization/legacy-prose.ts";
import { readEvidenceAcquisitionFromPayload } from "../../../../../lib/s1-evidence-acquisition.ts";
import { getEvidenceReview } from "../../../../../lib/s1-evidence-review-store.ts";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "read");
  if (denied) return denied;
  const { id } = await params;
  const db = getDb();
  const locale = await resolveRequestLocale(request, auth.auth, { db });

  const analysis = db
    .query(
      `SELECT a.id, a.status, a.current_step, a.methodology_version, a.created_by, a.created_at, a.completed_at,
              a.market_geography, a.error_message,
              a.evidence_mode, a.evidence_mode_reason, a.evidence_review_state,
              i.id AS industry_id, i.name_ko, i.ksic_code
       FROM market_sizing_analysis a JOIN md_industry i ON i.id = a.industry_id
       WHERE a.id = ?`,
    )
    .get(id) as {
    id: string;
    status: string;
    current_step: number;
    methodology_version: string;
    created_by: string;
    created_at: string;
    completed_at: string | null;
    market_geography: string | null;
    error_message: string | null;
    industry_id: string;
    name_ko: string;
    ksic_code: string | null;
    evidence_mode: string | null;
    evidence_mode_reason: string | null;
    evidence_review_state: string | null;
  } | null;
  if (!analysis) return notFound();

  const versionRows = db
    .query(
      `SELECT id, version_no, payload, changelog, created_by, created_at, data_confidence_grade, confidence_basis
       FROM market_sizing_version
       WHERE analysis_id = ? AND invalidated_at IS NULL
         AND COALESCE(json_extract(payload, '$.matrix.primarySource.raw.sourceType'), '') <> 'llm_prior'
       ORDER BY version_no DESC`,
    )
    .all(id) as Array<{
    id: string;
    version_no: number;
    payload: string;
    changelog: string | null;
    created_by: string;
    created_at: string;
    data_confidence_grade: string | null;
    confidence_basis: string | null;
  }>;
  // D-9 read guard: active grounded versions only (defense in depth even before cleanup).
  const versions = versionRows.filter((v) => classifyStoredVersionGrounding(v.payload).grounded);
  const invalidatedVersions = (
    db
      .query("SELECT COUNT(*) AS n FROM market_sizing_version WHERE analysis_id = ? AND invalidated_at IS NOT NULL")
      .get(id) as { n: number }
  ).n;
  const versionsWithParsed = versions.map((v) => {
    let payload: unknown = null;
    try {
      payload = JSON.parse(v.payload) as unknown;
    } catch {
      payload = null;
    }
    // Legacy prose verdict (design §8): pre-change versions store prose only
    // (no meta.outputLocale / ProseRef codes). Fixed legacy constants are
    // recognized as codes; remaining Korean prose is flagged for the UI badge
    // and re-run action. Computed on the stored payload, before rendering.
    const legacyProse = detectLegacyProse("market_sizing_version", payload, {
      extraTexts: [v.changelog, v.confidence_basis],
    });
    const evidenceAcquisition = readEvidenceAcquisitionFromPayload(payload);
    // Narrative overlay (ADR-0230 §7.5): manifest fields come from the current
    // localized_content rows in the resolved viewer locale, with locale
    // fallback metadata in payload._localization. Overlay BEFORE rendering
    // ProseRef codes so narrative params inside ProseRef objects localize too.
    // Read-only: no row, job or audit is written by this GET.
    const overlaid = overlayLocalized(payload, "market_sizing_version", v.id, locale);
    return {
      ...v,
      // Deterministic ProseRef codes render server-side in the resolved viewer
      // locale so MCP/API consumers never receive raw code objects (ADR-0230 §8).
      payload: localizeProseDeep(overlaid, locale),
      changelog: translateStoredColumn(v.changelog, locale),
      confidence_basis: translateStoredColumn(v.confidence_basis, locale),
      legacyProse,
      legacyWarnings: localizeProseDeep(legacyWarningsOf(payload), locale),
      uniformFallback: uniformFallbackOf(payload),
      // Server-derived evidence metadata. Older versions without the field read
      // as legacy_unknown; the stored payload is never rewritten.
      evidenceAcquisition,
    };
  });
  const latestGroundedVersionNo = versionsWithParsed.length > 0 ? versionsWithParsed[0].version_no : null;
  const dataState = buildAnalysisDataState({
    status: analysis.status,
    errorMessage: analysis.error_message,
    hasGroundedVersions: versionsWithParsed.length > 0,
    latestGroundedVersionNo,
    invalidatedVersions,
  });
  // D-9/D-10/D-17 additive read: latest data_source_required failure row whose
  // detail_json carries a `search` diagnostics payload. Scrubbed/whitelisted
  // fields only (URLs, titles, reasons, counters); no raw text or secrets.
  const searchDiagnostics = latestSearchDiagnostics(db, id, analysis.market_geography);
  const evidenceReview = getEvidenceReview(db, id);
  const awaitingEvidenceReview = evidenceReview?.state === "pending" || analysis.evidence_review_state === "pending";
  const latestEvidenceAcquisition =
    versionsWithParsed[0]?.evidenceAcquisition ?? readEvidenceAcquisitionFromPayload(null);

  return ok(
    {
      ...analysis,
      versions: versionsWithParsed,
      data_state: dataState,
      search_diagnostics: searchDiagnostics,
      evidence_review: evidenceReview,
      awaiting_evidence_review: awaitingEvidenceReview,
      evidence_acquisition: latestEvidenceAcquisition,
      propagation: readPropagationItems(db, id),
      // 일괄 반영(§6.6) — 이 분석이 마지막으로 참여한 배치의 산업별 진행. 행 상태는
      // `execution_job.status`에서 읽는다(사본 없음). 패널은 새 폴링 기법을 만들지 않고
      // 이미 있는 3초 주기(작업 진행 중)를 그대로 쓴다.
      propagation_batch: latestPropagationBatchForAnalysis(db, id),
    },
    200,
    { status: analysis.status, versions: versionsWithParsed.length },
  );
}

// 레거시 저장 매트릭스 경고(design 2026-12-12-s1-consistency §4.5 — 차단 없는
// 경고, 결정 3 저장 전 점검 이전에 저장된 버전용). 저장 값을 바꾸지 않고 읽을 때
// 순수 점검으로 계산해 응답에 실는다 — 점검은 가볍고(셀 수 선형), 차단하지 않는
// 이유는 레거시 매트릭스가 읽기 전용 데이터이기 때문이다. CAGR 범위·유한성은
// 경고 대상에서 빼고 점유율 정합 4항(WEIGHT_SUM·MIX_SUM·CELL_SUM·REGION_SHARE)만
// 본다 — 발화 1("어긋난 숫자는 판단을 그르친다")은 점유율 정합에 관한 것이다.
// 배너·행 표식 렌더링은 UI의 몫이다. 백필·마이그레이션 없음(설계 §4.5 "포함하지
// 않는 것"). 저장 페이로드는 임의 JSON이므로(QA LOW-1) 손상된 형태 — 권역이 배열이
// 아니거나 segments가 배열이 아니거나 권역 항목이 레코드가 아닐 때(null 등) — 는
// 점검을 계산하지 않고 빈 경고로 귀결시킨다(남은 잘록힌 권역이 있으면 그 위에서만
// 계산한다). 읽기 경로가 500이 되어서는 안 된다.
function legacyWarningsOf(payload: unknown): ConsistencyViolation[] {
  const axes = storedMatrixAxes(payload);
  if (!axes) return [];
  if (typeof axes.matrix.baseline2026 !== "object" || axes.matrix.baseline2026 === null) return [];
  return checkMatrixConsistency({ ...axes.matrix, regions: axes.regions } as Pick<
    SizingMatrix,
    "regions" | "baseline2026" | "cagrBase" | "anchor" | "segments"
  >).filter((v) => (LEGACY_CONSISTENCY_CODES as ReadonlyArray<string>).includes(v.code));
}

/**
 * 저장 페이로드에서 매트릭스 축(권역·세그먼트)만 안전하게 꺼낸다 — 저장 페이로드는
 * 임의 JSON이므로 손상된 형태는 null("모른다")로 귀결하고, 읽기 경로는 500이 되지
 * 않는다(§4.5 QA LOW-1의 규율을 두 읽기 시점 점검이 함께 쓴다).
 */
function storedMatrixAxes(payload: unknown): { matrix: Partial<SizingMatrix>; regions: MatrixRegion[] } | null {
  const matrix = (payload as { matrix?: unknown } | null)?.matrix;
  if (typeof matrix !== "object" || matrix === null) return null;
  const m = matrix as Partial<SizingMatrix>;
  if (!Array.isArray(m.regions) || !Array.isArray(m.segments) || !m.regions.length) return null;
  const regions = m.regions.filter((r): r is MatrixRegion => typeof r === "object" && r !== null && !Array.isArray(r));
  if (!regions.length) return null;
  return { matrix: m, regions };
}

/**
 * 균등 prior 산출물 표시 (design 2026-12-12-s1-consistency Amendment 2026-12-14 §11,
 * DEC-20261214-04) — 이 수정 이전에 저장된 버전은 step 3 응답의 빈칸이 균등 prior로
 * 채워진 매트릭스를 담을 수 있다(6권역 16.67/16.66, 전 권역 동일 믹스). 저장 값을
 * 바꾸지 않고 읽을 때 서명을 계산해 응답에 싣는다 — 배너 렌더링은 UI의 몫이고,
 * 백필·마이그레이션은 없다. `legacyWarnings`와 별도 필드인 이유: 그것은 점유율
 * 정합 경고(칩·행 표식)이고 이것은 "이 버전으로 판단하지 마라"는 배너다.
 */
function uniformFallbackOf(payload: unknown): UniformFallbackFinding | null {
  const axes = storedMatrixAxes(payload);
  if (!axes) return null;
  return detectUniformFallback({
    regions: axes.regions,
    segments: axes.matrix.segments ?? [],
    // 명명 출처의 genuinely-equal 분해를 폴백으로 오표시하지 않기 위해 prior 블록을
    // 함께 넘긴다(design 2026-12-14-region-share-benchmark-prior §10 D15).
    ...(axes.matrix.anchor ? { anchor: { regionPrior: axes.matrix.anchor.regionPrior } } : {}),
  });
}

// ── search_diagnostics view (design 2026-12-15-s1-search-source-acquisition D-9/D-10/D-17) ──
// Whitelists only the additive SearchDiagnosticsView fields and scrubs values:
// no fetched text, headers, API keys, credentials or arbitrary JSON keys pass.
type JsonRecord = Record<string, unknown>;
const isRecord = (v: unknown): v is JsonRecord => typeof v === "object" && v !== null && !Array.isArray(v);

function stripDiagnosticControlChars(s: string): string {
  let out = "";
  for (const ch of s) {
    const code = ch.codePointAt(0) ?? 0;
    out += code < 32 || code === 127 ? " " : ch;
  }
  return out;
}

function cleanDiagnosticText(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const cleaned = stripDiagnosticControlChars(v)
    .replace(/\s+/g, " ")
    .trim()
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/-]+=*/gi, "$1[redacted]")
    .replace(/\b(?:sk|pk|rk)-[A-Za-z0-9_-]{8,}\b/g, "[redacted]")
    .replace(/((?:api[_-]?key|access[_-]?token|token|secret|password)\s*[:=]\s*)[^\s,;]+/gi, "$1[redacted]");
  if (!cleaned) return null;
  return cleaned.length > max ? `${cleaned.slice(0, max - 1)}…` : cleaned;
}

function cleanDiagnosticUrl(v: unknown): string | null {
  const s = cleanDiagnosticText(v, 2000);
  if (!s) return null;
  try {
    const u = new URL(s);
    u.username = "";
    u.password = "";
    for (const key of [...u.searchParams.keys()]) {
      const k = key.toLowerCase();
      if (
        k.startsWith("utm_") ||
        ["gclid", "fbclid", "ref", "api_key", "apikey", "key", "token", "access_token", "auth", "signature"].includes(k)
      ) {
        u.searchParams.delete(key);
      }
    }
    return u.toString().slice(0, 2000);
  } catch {
    return s;
  }
}

function numOrZero(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

function sanitizeLineage(v: unknown): JsonRecord | null {
  if (!isRecord(v)) return null;
  const out: JsonRecord = {};
  for (const key of ["kind", "resolution", "verification"] as const) {
    const s = cleanDiagnosticText(v[key], 60);
    if (s) out[key] = s;
  }
  if (typeof v.depth === "number" && Number.isFinite(v.depth)) out.depth = v.depth;
  const citedFromUrl = cleanDiagnosticUrl(v.citedFromUrl);
  if (citedFromUrl) out.citedFromUrl = citedFromUrl;
  const citedFromLabel = cleanDiagnosticText(v.citedFromLabel, 200);
  if (citedFromLabel) out.citedFromLabel = citedFromLabel;
  const citedFromQuote = cleanDiagnosticText(v.citedFromQuote, 500);
  if (citedFromQuote) out.citedFromQuote = citedFromQuote;
  const referenceRaw = cleanDiagnosticText(v.referenceRaw, 500);
  if (referenceRaw) out.referenceRaw = referenceRaw;
  return Object.keys(out).length > 0 ? out : null;
}

function sanitizeSearchDiagnostics(
  search: JsonRecord,
  analysisId: string,
  fallbackGeography: string | null,
  rowCreatedAt: string,
): JsonRecord {
  const localeRaw = isRecord(search.locale) ? search.locale : {};
  const locale: JsonRecord = {
    gl: cleanDiagnosticText(localeRaw.gl, 20) ?? "",
    hl: cleanDiagnosticText(localeRaw.hl, 20) ?? "",
  };
  if (typeof localeRaw.locale_fallback === "boolean") locale.locale_fallback = localeRaw.locale_fallback;

  const rounds = (Array.isArray(search.rounds) ? search.rounds : []).slice(0, 10).map((r) => {
    const round = isRecord(r) ? r : {};
    const queries = (Array.isArray(round.queries) ? round.queries : []).slice(0, 20).map((q) => {
      const query = isRecord(q) ? q : {};
      const providers = (Array.isArray(query.providers) ? query.providers : []).slice(0, 12).map((p) => {
        const pv = isRecord(p) ? p : {};
        const out: JsonRecord = {
          name: cleanDiagnosticText(pv.name, 60) ?? "",
          status: cleanDiagnosticText(pv.status, 60) ?? "",
        };
        if (typeof pv.http === "number" && Number.isFinite(pv.http)) out.http = pv.http;
        if (typeof pv.circuitOpen === "boolean") out.circuitOpen = pv.circuitOpen;
        if (typeof pv.resultCount === "number" && Number.isFinite(pv.resultCount)) out.resultCount = pv.resultCount;
        return out;
      });
      const out: JsonRecord = {
        query: cleanDiagnosticText(query.query, 200) ?? "",
        origin: cleanDiagnosticText(query.origin, 40) ?? "",
        providers,
        resultCount: numOrZero(query.resultCount),
      };
      const family = cleanDiagnosticText(query.family, 60);
      if (family) out.family = family;
      return out;
    });
    const skipped = (Array.isArray(round.skipped) ? round.skipped : []).slice(0, 100).map((s) => {
      const sk = isRecord(s) ? s : {};
      const out: JsonRecord = { reason: cleanDiagnosticText(sk.reason, 80) ?? "" };
      const url = cleanDiagnosticUrl(sk.url);
      if (url) out.url = url;
      const detail = cleanDiagnosticText(sk.detail, 300);
      if (detail) out.detail = detail;
      return out;
    });
    return {
      round: numOrZero(round.round),
      queries,
      groundedCount: numOrZero(round.groundedCount),
      skipped,
    };
  });

  const candidates = (Array.isArray(search.candidates) ? search.candidates : []).slice(0, 100).map((c) => {
    const cv = isRecord(c) ? c : {};
    const out: JsonRecord = {
      title: cleanDiagnosticText(cv.title, 300) ?? "",
      url: cleanDiagnosticUrl(cv.url) ?? "",
      status: cleanDiagnosticText(cv.status, 80) ?? "",
    };
    const publisher = cleanDiagnosticText(cv.publisher, 200);
    if (publisher) out.publisher = publisher;
    if (typeof cv.credibilityTier === "number" && Number.isFinite(cv.credibilityTier))
      out.credibilityTier = cv.credibilityTier;
    const category = cleanDiagnosticText(cv.category, 80);
    if (category) out.category = category;
    const reason = cleanDiagnosticText(cv.reason, 120);
    if (reason) out.reason = reason;
    const lineage = sanitizeLineage(cv.lineage);
    if (lineage) out.lineage = lineage;
    return out;
  });

  const totalsRaw = isRecord(search.totals) ? search.totals : {};
  const totals = {
    queries: numOrZero(totalsRaw.queries),
    candidates: numOrZero(totalsRaw.candidates),
    fetches: numOrZero(totalsRaw.fetches),
    groundedItems: numOrZero(totalsRaw.groundedItems),
    llmExpansionCalls: numOrZero(totalsRaw.llmExpansionCalls),
    durationMs: numOrZero(totalsRaw.durationMs),
  };
  const failureCauses = (Array.isArray(search.failure_causes) ? search.failure_causes : [])
    .slice(0, 20)
    .map((s) => cleanDiagnosticText(s, 300))
    .filter((s): s is string => s !== null);

  const view: JsonRecord = {
    failed_at: cleanDiagnosticText(search.failed_at, 40) ?? cleanDiagnosticText(rowCreatedAt, 40) ?? rowCreatedAt,
    search_run_id: cleanDiagnosticText(search.search_run_id, 64),
    analysis_id: cleanDiagnosticText(search.analysis_id, 64) ?? analysisId,
    stage: cleanDiagnosticText(search.stage, 40),
    started_at: cleanDiagnosticText(search.started_at, 40),
    finished_at: cleanDiagnosticText(search.finished_at, 40),
    geography: cleanDiagnosticText(search.geography, 20) ?? fallbackGeography ?? "",
    locale,
    rounds,
    candidates,
    totals,
    failure_causes: failureCauses,
  };
  return view;
}

function latestSearchDiagnostics(
  db: ReturnType<typeof getDb>,
  analysisId: string,
  fallbackGeography: string | null,
): JsonRecord | null {
  const rows = db
    .query(
      `SELECT detail_json, created_at FROM market_sizing_run_failure
       WHERE analysis_id = ? AND code = 'data_source_required'
       ORDER BY created_at DESC, id DESC`,
    )
    .all(analysisId) as Array<{ detail_json: string; created_at: string }>;
  for (const row of rows) {
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(row.detail_json) as unknown;
    } catch {
      parsed = null;
    }
    if (!isRecord(parsed) || !isRecord(parsed.search)) continue;
    return sanitizeSearchDiagnostics(parsed.search, analysisId, fallbackGeography, row.created_at);
  }
  return null;
}
