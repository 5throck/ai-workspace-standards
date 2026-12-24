// 시장분석 인사이트 (S1 → S2 브리지) — 완료된 산업 분석의 요약(성장률,
// 외부 전망 대비 격차, 신규 드라이버)을 기회 발굴 화면에 노출한다.
// Read-only, any authenticated role. 외부 전망이 없는 분석은 gap 없이
// CAGR만 노출한다.
import { getDb } from "../../../../../../db/client.ts";
import { authenticate, requireBusinessActor } from "../../../../lib/auth.ts";
import { ok } from "../../../../lib/envelope.ts";
import { acceptedCalibrationDrivers } from "../../../../lib/market-calibration.ts";
import { isSyntheticSizing } from "../../../../lib/synthetic-value.ts";
import { classifyStoredVersionGrounding } from "../../../../lib/s1-grounding.ts";
import { resolveRequestLocale } from "../../../../lib/request-locale.ts";
import { overlayLocalized } from "../../../../lib/localization/read.ts";
import { localizeProseDeep } from "../../../../lib/localization/server-prose.ts";
import type { Locale } from "../../../../i18n/config.ts";

export async function GET(request: Request) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "read");
  if (denied) return denied;
  const db = getDb();
  const locale = await resolveRequestLocale(request, auth.auth, { db });

  // 산업당 최신 완료 analysis만 (가치사슬 연계 재분석이 analysis 행을 추가로
  // 만들어도 같은 산업이 중복 노출되지 않게 한다 — dedupe는 질의에서 하고,
  // 응답 shape은 그대로 유지한다).
  const rawRows = db
    .query(
      `SELECT a.id, a.completed_at,
              i.id AS industry_id, i.name_ko, i.ksic_code,
              v.id AS version_id, v.payload, v.version_no
       FROM market_sizing_analysis a
       JOIN md_industry i ON i.id = a.industry_id
       JOIN market_sizing_version v ON v.analysis_id = a.id
       WHERE a.status = 'completed' AND v.invalidated_at IS NULL
         AND COALESCE(json_extract(v.payload, '$.matrix.primarySource.raw.sourceType'), '') <> 'llm_prior'
         AND a.id = (SELECT a2.id FROM market_sizing_analysis a2
                     WHERE a2.industry_id = a.industry_id AND a2.status = 'completed'
                     ORDER BY a2.completed_at DESC, a2.id DESC LIMIT 1)
         AND v.version_no = (SELECT MAX(x.version_no) FROM market_sizing_version x
                             WHERE x.analysis_id = a.id AND x.invalidated_at IS NULL)
       ORDER BY a.completed_at DESC`,
    )
    .all() as Array<{
    id: string;
    completed_at: string | null;
    industry_id: string;
    name_ko: string;
    ksic_code: string | null;
    version_id: string;
    payload: string;
    version_no: number;
  }>;
  const rows = rawRows.filter((r) => classifyStoredVersionGrounding(r.payload).grounded);

  const insights = rows.map((r) => {
    type MatrixShape = {
      cagrBase?: Record<string, Record<string, number>>;
      consistency?: { bottomUpCagr?: number };
      externalForecast?: {
        sourceLabel: string;
        targetYear: number;
        marketSize: number;
        ourMarketSize?: number;
        gapPct?: number;
        gapAnalysis?: string;
        newDrivers?: string[];
      };
      qualitative?: { opportunityFactors?: string[]; riskFactors?: string[] };
      chainDirection?: {
        position?: string;
        note?: string;
        relatedIndustries?: Array<{ relation?: string; name?: string; note?: string }>;
      };
      calibration?: {
        triggered?: boolean;
        ourCagrPct?: number;
        externalCagrPct?: number | null;
        gapPct?: number | null;
        previousGapPct?: number | null;
        appliedDrivers?: string[];
      };
      acceptedDrivers?: Array<{
        id: string;
        driver: string;
        direction: "upside" | "downside";
        impact_pct: number;
        rationale: string;
        decided_by: string | null;
        decided_at: string | null;
        version_no: number | null;
      }>;
    };
    let matrix: MatrixShape | null = null;
    let synthetic = false;
    let localization: unknown = null;
    try {
      const parsed = JSON.parse(r.payload) as { matrix?: MatrixShape; stepSummaries?: Array<{ source?: string }> };
      // ADR-0230 / design 2026-12-19-multilingual-coverage §8 S1: overlay the
      // stored market_sizing_version narrative before projecting the insight.
      const overlaid = localizeProseDeep(
        overlayLocalized(parsed, "market_sizing_version", r.version_id, locale as Locale, { db }),
        locale,
      );
      localization = (overlaid as { _localization?: unknown })._localization ?? null;
      matrix = (overlaid.matrix as MatrixShape | undefined) ?? null;
      synthetic = isSyntheticSizing(overlaid.stepSummaries);
    } catch {
      matrix = null;
    }
    const ef = matrix?.externalForecast;
    const bottomUp = matrix?.consistency?.bottomUpCagr ?? null;
    return {
      analysis_id: r.id,
      industry_id: r.industry_id,
      industry_name: r.name_ko,
      ksic_code: r.ksic_code,
      completed_at: r.completed_at,
      version_no: r.version_no,
      ...(localization ? { _localization: localization } : {}),
      bottom_up_cagr_pct: bottomUp,
      synthetic,
      // escalated_cagr_pct 필드는 제거되었다 (design 2026-11-13-calibration-
      // loop-convergence §3.2) — 에스컬레이션 삭제로 항상 null이던 필드다.
      external_forecast: ef
        ? {
            source_label: ef.sourceLabel,
            target_year: ef.targetYear,
            external_size_b: ef.marketSize,
            our_size_b: ef.ourMarketSize ?? null,
            gap_pct: ef.gapPct ?? null,
            gap_analysis: ef.gapAnalysis ?? null,
            new_drivers: ef.newDrivers ?? [],
          }
        : null,
      opportunity_factors: matrix?.qualitative?.opportunityFactors ?? [],
      risk_factors: matrix?.qualitative?.riskFactors ?? [],
      chain_direction: matrix?.chainDirection ?? null,
      calibration: matrix?.calibration
        ? {
            triggered: matrix.calibration.triggered ?? false,
            our_cagr_pct: matrix.calibration.ourCagrPct ?? null,
            external_cagr_pct: matrix.calibration.externalCagrPct ?? null,
            gap_pct: matrix.calibration.gapPct ?? null,
            previous_gap_pct: matrix.calibration.previousGapPct ?? null,
            applied_drivers: matrix.calibration.appliedDrivers ?? [],
            // 사람이 수용한 보정 드라이버(행 ID 포함, design
            // 2026-11-13-s2-driver-linkage D-A) — 보정 GET이 쓰는 동일 리졸버.
            // payload 스냅샷인 applied_drivers(이름)와 라이브 수용 세트는 원래
            // 달라질 수 있으며 각자 기존 의미 그대로 유지된다. calibration이
            // 없는 산업은 null 유지(형태 변화 없음), 있으면 수용 행이 없어도 [].
            accepted_drivers: acceptedCalibrationDrivers(db, r.industry_id).map((d) => ({
              id: d.id,
              driver: d.driver,
              direction: d.direction,
              impact_pct: d.impact_pct,
              rationale: d.rationale,
              decided_by: d.decided_by,
              decided_at: d.decided_at,
              version_no:
                (
                  db.query("SELECT version_no FROM market_sizing_version WHERE id = ?").get(d.version_id) as
                    | { version_no: number | null }
                    | undefined
                )?.version_no ?? null,
            })),
          }
        : null,
    };
  });

  return ok({ insights }, 200, { count: insights.length });
}
