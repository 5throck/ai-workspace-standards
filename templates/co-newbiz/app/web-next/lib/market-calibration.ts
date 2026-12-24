// market-calibration.ts — S1 성장율 격차 보정 루프의 순수 로직(design
// 2026-09-18-s1-growth-gap-calibration). 외부 참조 해석 순위, 수렴 목표선
// 판정, 재분석 제약 문자열 조립, 제안 수용/기각을 담당한다. 판정·수용은
// 사람의 행위이며 이 파일은 계산과 저장만 한다(경계 #2).
import type { getDb } from "../../../db/client.ts";

type Db = ReturnType<typeof getDb>;
import { appendAudit } from "../../../db/lib/access-control.ts";
import { CONVERGENCE_GOAL_PCT } from "./market-reference-staleness.ts";
import {
  checkReferenceCoherence,
  isLegacyIncompleteReference,
  LEGACY_REFERENCE_FAILURE_CODE,
  legacyIncompleteReferenceFields,
  periodHorizonBreach,
  type LegacyReferenceField,
  type MarketGeography,
} from "./market-pinning.ts";
import { parseMarketGeographyInput } from "./market-geography.ts";
import { formatPct, pctPoints } from "./format.ts";
import { renderFragment } from "./prompts.ts";
import { classifyStoredVersionGrounding } from "./s1-grounding.ts";

/** 수렴 목표선 — 상수 본체는 클라이언트에서도 쓰는
 * market-reference-staleness.ts에 있다(design
 * 2026-11-13-calibration-loop-convergence §3.1: 이 파일은 appendAudit 경유로
 * db 그래프를 끌어와 클라이언트 번들에 들어갈 수 없다). */
export { CONVERGENCE_GOAL_PCT };

/** 앵커 인용 일치 임계값 (design 2026-11-06-s1-quantitative-web-grounding,
 * amendment 2026-11-12) — 외부 참조 규모가 우리 기준선 외삽치(참조 target_year
 * 기준)와 이 상대 격차(%) 안에 들어오면 참조를 앵커 인용으로 기록한다.
 * 수렴 목표선(15%)과는 다른 값으로 유지한다(design 2026-11-13 §6): 인용은
 * ±20% 규모 일치의 출처 기록이고 목표선은 다음 행동 신호다. 트리거가 15%로
 * 내려온 뒤로는 15~20% 구간에서 인용과 루프가 함께 발동될 수 있으나 서로
 * 충돌하지 않는다(인용=provenance, 루프=다음 행동). */
export const ANCHOR_CITATION_TOLERANCE_PCT = 20;

/** 드라이버 제외 제안의 격차 악화 판정 밴드(%p) — 새 격차가 이전 격차보다 이
 *  밴드를 초과해 악화되었을 때만 leave-one-out 제외 검토를 제안한다. 근거:
 *  동일 입력 재분석에서 관측된 스윕 격차 자체 흔들림이 10.6→10.3(≈0.3pp) 수준
 *  이므로, 그 소음 대역 이내의 악화는 제외 근거로 삼지 않는다(amendment
 *  2026-11-13b). 제안은 어디까지나 제안이다 — 실제 제외는 사람의 기각 확정으로
 *  만 적용된다(경계 #2). */
export const EXCLUSION_NOISE_BAND_PCT = 3.0;

/** 제외 제안 행의 proposed_by 마커 — industry_driver_calibration 테이블을
 *  드라이버 귀인 제안과 공유하므로(스키마 변경 없는 최소 표현), 이 문자열로만
 *  두 행 종류를 구별한다. GET 라우트가 is_exclusion 불리언으로 번역해 UI에
 *  내려보내고, UI는 이 값을 직접 모른다(서버 전용). */
export const EXCLUSION_PROPOSAL_BY = "market-sizing-pipeline:exclusion";

export interface ExternalReferenceRow {
  id: string;
  industry_id: string;
  version_no: number;
  source_label: string;
  source_url: string | null;
  target_year: number;
  /** Stated CAGR in percent units, 2 decimals. NULL = the source did not state
   *  one (migration 0224, ADR-0228) — never the legacy 0 sentinel. */
  external_cagr_pct: number | null;
  external_size_b: number | null;
  captured_from: "user" | "web_research" | "llm_prior";
  created_by: string;
  created_at: string;
  /** 참조 폐기 시각 (migration 0191, amendment 2026-11-12c) — NULL이면 유효. */
  superseded_at: string | null;
  /** 폐기 시 후속 참조 id (평문 폐기는 NULL — 행은 지워지지 않는다). */
  superseded_by: string | null;
  /** Market geography (migration 0212) — NULL = legacy unspecified (never inferred). */
  market_geography?: "domestic" | "global" | null;
  /** Reference's own base year / base size (migration 0212). */
  base_year?: number | null;
  base_size_b?: number | null;
}

/** Where a reference's usable CAGR comes from: `stated` = the source's own
 *  figure; `implied` = derived from base/target sizes at read time (never
 *  persisted as stated); `none` = neither is available ("not stated"). */
export type ReferenceCagrBasis = "stated" | "implied" | "none";

export interface EffectiveReferenceCagr {
  cagrPct: number | null;
  basis: ReferenceCagrBasis;
}

/** 2-decimal percent rounding shared by storage, read-time derivation and the
 *  top-down consensus (ADR-0228 D-3): 7.73 stays 7.73, never 7.7. */
export function roundCagrPct(pct: number): number {
  return Math.round(pct * 100) / 100;
}

/** Effective reference CAGR in percent: the stated value when positive, else
 *  the implied CAGR from (base_year, base_size_b) → (target_year,
 *  external_size_b), else none. Pure; the implied value is a read-time
 *  derivation and is never written back as a stated CAGR. */
export function effectiveReferenceCagr(row: {
  external_cagr_pct?: number | null;
  external_size_b?: number | null;
  base_year?: number | null;
  base_size_b?: number | null;
  target_year: number;
}): EffectiveReferenceCagr {
  const stated = row.external_cagr_pct;
  if (typeof stated === "number" && Number.isFinite(stated) && stated > 0) {
    return { cagrPct: stated, basis: "stated" };
  }
  const { base_year: by, base_size_b: bs, external_size_b: es, target_year: ty } = row;
  if (typeof by === "number" && typeof bs === "number" && bs > 0 && typeof es === "number" && es > 0 && ty > by) {
    const implied = ((es / bs) ** (1 / (ty - by)) - 1) * 100;
    if (Number.isFinite(implied) && implied > 0) return { cagrPct: roundCagrPct(implied), basis: "implied" };
  }
  return { cagrPct: null, basis: "none" };
}

export interface ExternalReferenceView extends Omit<ExternalReferenceRow, "market_geography"> {
  /** Usable CAGR (percent) and its basis — `implied` must be shown as computed. */
  effective_cagr_pct: number | null;
  cagr_basis: ReferenceCagrBasis;
  /** Stored NULL geography presented as "unspecified" (never read as domestic). */
  market_geography: MarketGeography | "unspecified" | null;
  base_year: number | null;
  base_size_b: number | null;
  legacy_incomplete: boolean;
  missing_fields: LegacyReferenceField[];
  primaryEligible: boolean;
  reason?: string;
}

/** Structural primary eligibility of a recorded reference (legacy read rules §9.2). */
export function deriveReferenceView(row: ExternalReferenceRow): ExternalReferenceView {
  const geography =
    row.market_geography === "domestic" || row.market_geography === "global" ? row.market_geography : "unspecified";
  let primaryEligible = false;
  let reason: string | undefined;
  const baseYear = typeof row.base_year === "number" ? row.base_year : null;
  const baseSize = typeof row.base_size_b === "number" ? row.base_size_b : null;
  const extSize = typeof row.external_size_b === "number" ? row.external_size_b : null;
  const extCagr = typeof row.external_cagr_pct === "number" ? row.external_cagr_pct : null;
  const effective = effectiveReferenceCagr(row);
  const missingFields = legacyIncompleteReferenceFields(row);
  const legacyIncomplete = isLegacyIncompleteReference(row);
  const coherence = checkReferenceCoherence({
    baseYear,
    baseSizeB: baseSize,
    externalSizeB: extSize,
    targetYear: row.target_year,
    externalCagrPct: extCagr,
  });
  if (legacyIncomplete) {
    // D-4 fail-closed takes priority over period/coherence diagnostics.
    primaryEligible = false;
    reason = LEGACY_REFERENCE_FAILURE_CODE;
  } else if (baseSize !== null && baseSize > 0 && baseYear !== null) {
    if (periodHorizonBreach(baseYear) !== null) {
      primaryEligible = false;
      reason = "period_too_far";
    } else if (coherence.applicable && !coherence.coherent) {
      primaryEligible = false;
      reason = "reference_incoherent";
    } else {
      primaryEligible = true;
    }
  } else if (extSize !== null && extSize > 0 && extCagr !== null && extCagr > 0) {
    if (periodHorizonBreach(row.target_year) !== null) {
      primaryEligible = false;
      reason = "period_too_far";
    } else {
      primaryEligible = true;
    }
  } else if (extSize !== null && extSize > 0) {
    reason = "reverse_projection_impossible";
  } else {
    reason = "no_size";
  }
  if (coherence.applicable && !coherence.coherent && !reason) reason = "reference_incoherent";
  return {
    ...row,
    effective_cagr_pct: effective.cagrPct,
    cagr_basis: effective.basis,
    market_geography: geography,
    base_year: baseYear,
    base_size_b: baseSize,
    legacy_incomplete: legacyIncomplete,
    missing_fields: missingFields,
    primaryEligible,
    ...(reason ? { reason } : {}),
  };
}

export type ExternalReferenceValidation =
  | {
      ok: true;
      value: {
        source_label: string;
        source_url: string | null;
        target_year: number;
        /** NULL when the caller stated no (positive) CAGR — never the 0 sentinel. */
        external_cagr_pct: number | null;
        external_size_b: number | null;
        market_geography: MarketGeography;
        base_year: number | null;
        base_size_b: number | null;
      };
    }
  | { ok: false; status: number; code: string; message: string; details?: Record<string, unknown> };

const SOURCE_LABEL_MAX_LENGTH = 300;
const SOURCE_URL_MAX_LENGTH = 2048;
const HTTP_URL_PATTERN = /^https?:\/\//i;

/** PUT contract validation (design §10.1 / §7.3). Pure — no DB. */
export function validateExternalReferenceInput(body: unknown): ExternalReferenceValidation {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return {
      ok: false,
      status: 400,
      code: "source_required",
      message: "source_label is required — references without a source are not recorded.",
    };
  }
  const b = body as Record<string, unknown>;
  const label = typeof b.source_label === "string" ? b.source_label.trim() : "";
  if (!label) {
    return {
      ok: false,
      status: 400,
      code: "source_required",
      message: "source_label is required — references without a source are not recorded.",
    };
  }
  if (label.length > SOURCE_LABEL_MAX_LENGTH) {
    return {
      ok: false,
      status: 400,
      code: "source_label_too_long",
      message: `source_label must be at most ${SOURCE_LABEL_MAX_LENGTH} characters.`,
    };
  }
  // source_url is stored and later rendered as a link; only http(s) is accepted so a
  // javascript:/data: URL can never be recorded. Absent, null or blank stays "no URL".
  let sourceUrl: string | null = null;
  if (b.source_url !== undefined && b.source_url !== null) {
    if (typeof b.source_url !== "string") {
      return {
        ok: false,
        status: 400,
        code: "invalid_source_url",
        message: "source_url must be an http(s) URL string.",
      };
    }
    const trimmedUrl = b.source_url.trim();
    if (trimmedUrl) {
      if (trimmedUrl.length > SOURCE_URL_MAX_LENGTH) {
        return {
          ok: false,
          status: 400,
          code: "source_url_too_long",
          message: `source_url must be at most ${SOURCE_URL_MAX_LENGTH} characters.`,
        };
      }
      if (!HTTP_URL_PATTERN.test(trimmedUrl)) {
        return {
          ok: false,
          status: 400,
          code: "invalid_source_url",
          message: "source_url must start with http:// or https://.",
        };
      }
      sourceUrl = trimmedUrl;
    }
  }
  const geo = parseMarketGeographyInput(b.market_geography);
  if (!geo.ok) {
    return { ok: false, status: 400, code: geo.code, message: geo.message };
  }
  if (typeof b.target_year !== "number" || !Number.isFinite(b.target_year) || b.target_year <= 2026) {
    return { ok: false, status: 400, code: "year_required", message: "The target year must be after 2026." };
  }
  const targetYear = Math.round(b.target_year);

  const cagrRaw = b.external_cagr_pct;
  let cagr: number | null = null;
  if (cagrRaw !== undefined && cagrRaw !== null) {
    if (typeof cagrRaw !== "number" || !Number.isFinite(cagrRaw) || cagrRaw < 0) {
      return {
        ok: false,
        status: 400,
        code: "invalid_cagr",
        message: "external_cagr_pct must be a non-negative number.",
      };
    }
    // A zero/omitted CAGR means "not stated" — stored as NULL; positive input is
    // kept at 2 decimals (ADR-0228 D-3).
    cagr = cagrRaw > 0 ? roundCagrPct(cagrRaw) : null;
  }
  const extSizeRaw = b.external_size_b;
  let extSize: number | null = null;
  if (extSizeRaw !== undefined && extSizeRaw !== null) {
    if (typeof extSizeRaw !== "number" || !Number.isFinite(extSizeRaw)) {
      return { ok: false, status: 400, code: "invalid_size", message: "external_size_b must be a finite number." };
    }
    if (extSizeRaw > 0) extSize = extSizeRaw;
  }
  const baseSizeRaw = b.base_size_b;
  let baseSize: number | null = null;
  if (baseSizeRaw !== undefined && baseSizeRaw !== null) {
    if (typeof baseSizeRaw !== "number" || !Number.isFinite(baseSizeRaw) || baseSizeRaw <= 0) {
      return {
        ok: false,
        status: 400,
        code: "invalid_base_size",
        message: "base_size_b must be a positive finite number.",
      };
    }
    baseSize = baseSizeRaw;
  }
  if (cagr === null && extSize === null && baseSize === null) {
    return {
      ok: false,
      status: 400,
      code: "size_or_cagr_required",
      message: "Provide a positive external_cagr_pct or size fields (external_size_b / base_size_b).",
    };
  }
  const baseYearRaw = b.base_year;
  let baseYear: number | null = null;
  if (baseYearRaw !== undefined && baseYearRaw !== null) {
    if (
      typeof baseYearRaw !== "number" ||
      !Number.isInteger(baseYearRaw) ||
      baseYearRaw < 1900 ||
      baseYearRaw > 2026 ||
      baseYearRaw > targetYear
    ) {
      return {
        ok: false,
        status: 400,
        code: "invalid_base_year",
        message: "base_year must be an integer in 1900–2026 and not after target_year.",
      };
    }
    baseYear = baseYearRaw;
  }
  const coherence = checkReferenceCoherence({
    baseYear,
    baseSizeB: baseSize,
    externalSizeB: extSize,
    targetYear,
    externalCagrPct: cagr,
  });
  if (coherence.applicable && !coherence.coherent) {
    return {
      ok: false,
      status: 422,
      code: "reference_incoherent",
      message: "The reference's implied CAGR differs from the stated CAGR by more than 1.5pp/yr.",
      details: {
        gapPpPerYear: coherence.gapPpPerYear,
        tolerancePp: coherence.tolerancePp,
        impliedCagrPct: coherence.impliedCagrPct,
      },
    };
  }
  return {
    ok: true,
    value: {
      source_label: label,
      source_url: sourceUrl,
      target_year: targetYear,
      external_cagr_pct: cagr,
      external_size_b: extSize,
      market_geography: geo.value,
      base_year: baseYear,
      base_size_b: baseSize,
    },
  };
}

export interface CalibrationDriverRow {
  id: string;
  industry_id: string;
  version_id: string;
  driver: string;
  direction: "upside" | "downside";
  impact_pct: number;
  rationale: string;
  status: "proposed" | "accepted" | "dismissed";
  proposed_by: string;
  decided_by: string | null;
  decided_at: string | null;
  created_at: string;
}

/** 상대 격차(%) — |our − external| / external × 100. external ≤ 0이면 null
 * (판정 불가 — 트리거 금지). */
export function relativeCagrGapPct(ourCagrPct: number, externalCagrPct: number): number | null {
  if (!(externalCagrPct > 0)) return null;
  return Math.round((Math.abs(ourCagrPct - externalCagrPct) / externalCagrPct) * 1000) / 10;
}

/** 수렴 판정 — 격차가 산출되고 목표선 이상이면 미수렴(보정 루프 가동: 드라이버
 * 제안·미수렴 배지·재분석 CTA). 목표선 미만이면 수렴으로 루프를 끝낸다(사용자
 * 결정 2026-11-13: 트리거 = 미수렴, 한 격차 하나의 선). */
export function isCalibrationTriggered(ourCagrPct: number, externalCagrPct: number): boolean {
  const gap = relativeCagrGapPct(ourCagrPct, externalCagrPct);
  return gap !== null && gap >= CONVERGENCE_GOAL_PCT;
}

/** 최신 외부 참조 — version_no 내림차순 1건. 폐기된 행은 제외한다
 * (amendment 2026-11-12c: 폐기는 다음 재분석 기준선만 바꾸고, 완료된 분석은
 * 당시 참조를 유지한다). 없으면 null. */
export function resolveExternalReference(db: Db, industryId: string): ExternalReferenceRow | null {
  return (
    (db
      .query(
        "SELECT * FROM market_external_reference WHERE industry_id = ? AND superseded_at IS NULL ORDER BY version_no DESC, created_at DESC LIMIT 1",
      )
      .get(industryId) as ExternalReferenceRow | undefined) ?? null
  );
}

/** 폐기 여부와 무관한 최신 참조 행 (design 2026-11-13 §3.3b) — 표시 버전이
 * 폐기된 참조를 인용하는지 판정하는 UI용. active 참조가 없어도 마지막 행을
 * 돌려주므로, GET이 { reference, latest }로 함께 실어 보낸다. */
export function latestExternalReferenceRow(db: Db, industryId: string): ExternalReferenceRow | null {
  return (
    (db
      .query(
        "SELECT * FROM market_external_reference WHERE industry_id = ? ORDER BY version_no DESC, created_at DESC LIMIT 1",
      )
      .get(industryId) as ExternalReferenceRow | undefined) ?? null
  );
}

/** Active reference matching a market geography filter (for scoped analyses). */
export function resolveExternalReferenceForScope(
  db: Db,
  industryId: string,
  marketGeography: MarketGeography,
): ExternalReferenceRow | null {
  return (
    (db
      .query(
        "SELECT * FROM market_external_reference WHERE industry_id = ? AND superseded_at IS NULL AND market_geography = ? ORDER BY version_no DESC, created_at DESC LIMIT 1",
      )
      .get(industryId, marketGeography) as ExternalReferenceRow | undefined) ?? null
  );
}

/** All rows for the GET contract (optional geography filter; default both). */
export function listExternalReferences(
  db: Db,
  industryId: string,
  marketGeography?: MarketGeography | null,
): ExternalReferenceRow[] {
  if (marketGeography) {
    return db
      .query(
        "SELECT * FROM market_external_reference WHERE industry_id = ? AND market_geography = ? ORDER BY version_no DESC, created_at DESC",
      )
      .all(industryId, marketGeography) as ExternalReferenceRow[];
  }
  return db
    .query("SELECT * FROM market_external_reference WHERE industry_id = ? ORDER BY version_no DESC, created_at DESC")
    .all(industryId) as ExternalReferenceRow[];
}

/** Sources a person retired (plain supersede: superseded_at set, superseded_by
 * NULL). Rows replaced by a newer reference (superseded_by set) are NOT retired
 * — they were updated, not rejected. The pipeline must never pick a retired
 * source again from web search or the LLM prior; only a person can re-record it. */
export function retiredExternalSources(db: Db, industryId: string): Array<{ label: string; url: string | null }> {
  return (
    db
      .query(
        "SELECT source_label, source_url FROM market_external_reference WHERE industry_id = ? AND superseded_at IS NOT NULL AND superseded_by IS NULL",
      )
      .all(industryId) as Array<{ source_label: string; source_url: string | null }>
  ).map((r) => ({ label: r.source_label, url: r.source_url }));
}

// Generic report words that carry no identity ("… Market Forecast 2030 Report").
const GENERIC_LABEL_WORDS =
  /\b(?:global|world(?:wide)?|market|markets|size|forecast|outlook|report|reports|analysis|research|industry|trends?|insights?|edition|ed|vol|version|v|update[d]?|annual|study|overview|and|the|of|to|by|in|for)\b|시장|전망|보고서|리포트|분석|연구|산업|글로벌|세계|규모|동향|예측|판|개정|연간/gu;

/** Exact key: case, spacing and punctuation ignored. */
const normLabel = (s: string): string =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, "");

/** Fuzzy key: additionally drops years, numbers, edition markers and generic
 * report words, so "Acme Battery Market Report 2030 (2025 ed.)" and "Acme
 * Battery Outlook 2031" collapse to the same identity ("acmebattery"). Keys
 * shorter than 6 characters are too generic to compare (they would block
 * unrelated sources), so they fall back to exact matching only. */
const fuzzyLabel = (s: string): string =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(GENERIC_LABEL_WORDS, " ")
    .replace(/[\d\s\p{P}\p{S}]+/gu, "");

const hostOf = (u: string): string => normUrl(u).split("/")[0] ?? "";

const normUrl = (u: string): string =>
  u
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/[?#].*$/, "")
    .replace(/\/+$/, "");

/** Fuzzy URL key: host plus path with digits (years, ids, page numbers) and
 * file extension removed. Requires a non-empty path — a bare domain would
 * block every report from that publisher. */
const fuzzyUrl = (u: string): string => {
  const n = normUrl(u);
  const slash = n.indexOf("/");
  if (slash < 0) return "";
  const path = n
    .slice(slash)
    .replace(/\.(?:html?|php|aspx?|pdf)$/, "")
    .replace(/\d+/g, "");
  // The path must carry identity of its own (>= 6 letters); "/r/1" vs "/r/2"
  // differ only by an id and are different documents.
  return path.replace(/[^a-z\p{L}]/gu, "").length >= MIN_FUZZY_LABEL ? `${hostOf(u)}${path}` : "";
};

const MIN_FUZZY_LABEL = 6;

/** True when a candidate source matches a retired one: same URL (scheme, www,
 * query, trailing slash ignored), same label (case/spacing/punctuation
 * ignored), same URL host+path once digits are dropped (a re-dated edition),
 * or the same label identity once years/editions/generic words are dropped. */
export function isRetiredSource(
  retired: ReadonlyArray<{ label: string; url: string | null }>,
  candidate: { label?: string | null; url?: string | null },
): boolean {
  const cu = candidate.url ? normUrl(candidate.url) : "";
  const cl = candidate.label ? normLabel(candidate.label) : "";
  const cfu = candidate.url ? fuzzyUrl(candidate.url) : "";
  const cfl = candidate.label ? fuzzyLabel(candidate.label) : "";
  return retired.some((r) => {
    if (cu !== "" && r.url != null && normUrl(r.url) === cu) return true;
    if (cl !== "" && normLabel(r.label) === cl) return true;
    if (cfu !== "" && r.url != null && fuzzyUrl(r.url) === cfu) return true;
    const rfl = fuzzyLabel(r.label);
    return cfl.length >= MIN_FUZZY_LABEL && rfl === cfl;
  });
}

/** 참조 폐기 (amendment 2026-11-12c) — 사람이 기록 참조를 은퇴시킨다. 행은
 * 지워지지 않는다(추가 전용 보존): superseded_at만 남기고 superseded_by는
 * NULL(평문 폐기 — 후속 참조 없음). 완료된 분석은 당시 참조를 그대로 유지하고,
 * 다음 재분석부터 웹 검색·LLM 선험 폴백이 다시 동작한다.
 *
 * 계약: 행이 없거나 industry_id가 다르면 null(루트에서 404 처리). 이미 폐기된
 * 행에 대한 재호출은 **멱등 no-op**이다 — 재기록·재감사 없이 본 행을 그대로
 * 돌려준다(409가 아니라 조용한 재확인: DELETE는 멱등 연산이다 — 루트·설계문서
 * 개정판에 문서화됨). 감사는 첫 폐기에만 남는다. */
export function supersedeExternalReference(
  db: Db,
  industryId: string,
  id: string,
  actor: string,
): ExternalReferenceRow | null {
  const row = db.query("SELECT * FROM market_external_reference WHERE id = ?").get(id) as
    | ExternalReferenceRow
    | undefined;
  if (!row || row.industry_id !== industryId) return null;
  if (row.superseded_at !== null) return row;
  const now = new Date().toISOString();
  // Retire every still-active row for the industry, not just this one. Older
  // active rows (pre-chain duplicates, or pipeline-saved web_research/llm_prior
  // rows) would otherwise resurface as the "effective" reference and the next
  // rerun would keep citing the value the user just removed.
  db.run(
    "UPDATE market_external_reference SET superseded_at = ?, superseded_by = NULL WHERE industry_id = ? AND superseded_at IS NULL",
    [now, industryId],
  );
  appendAudit(db, { actor, action: "market_external_reference.supersede", target: industryId, now });
  return db.query("SELECT * FROM market_external_reference WHERE id = ?").get(id) as ExternalReferenceRow;
}

export function appendExternalReference(
  db: Db,
  input: {
    industry_id: string;
    source_label: string;
    source_url?: string | null;
    target_year: number;
    /** NULL = the source stated no CAGR; callers must not pass 0 as a sentinel. */
    external_cagr_pct: number | null;
    external_size_b?: number | null;
    captured_from: "user" | "web_research" | "llm_prior";
    created_by: string;
    market_geography?: "domestic" | "global" | null;
    base_year?: number | null;
    base_size_b?: number | null;
    /** Call path (ADR-0165 addendum): "ui" | "api" | "mcp"; omitted → "unknown". */
    via?: string;
  },
): ExternalReferenceRow {
  // version_no counts over all rows (superseded included) so it never repeats
  // after a full supersede.
  const maxRow = db
    .query("SELECT MAX(version_no) AS v FROM market_external_reference WHERE industry_id = ?")
    .get(input.industry_id) as { v: number | null } | undefined;
  const versionNo = (maxRow?.v ?? 0) + 1;
  const id = `mer-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
  const now = new Date().toISOString();
  db.run(
    `INSERT INTO market_external_reference (id, industry_id, version_no, source_label, source_url, target_year, external_cagr_pct, external_size_b, captured_from, created_by, created_at, market_geography, base_year, base_size_b)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      id,
      input.industry_id,
      versionNo,
      input.source_label,
      input.source_url ?? null,
      input.target_year,
      typeof input.external_cagr_pct === "number" && input.external_cagr_pct > 0
        ? roundCagrPct(input.external_cagr_pct)
        : null,
      input.external_size_b ?? null,
      input.captured_from,
      input.created_by,
      now,
      input.market_geography ?? null,
      input.base_year ?? null,
      input.base_size_b ?? null,
    ],
  );
  // A new reference replaces the previous ones: chain every other active row to
  // the new id (after the insert — superseded_by is an FK) so exactly one
  // effective reference exists per industry.
  db.run(
    "UPDATE market_external_reference SET superseded_at = ?, superseded_by = ? WHERE industry_id = ? AND superseded_at IS NULL AND id <> ?",
    [now, id, input.industry_id, id],
  );
  if (input.captured_from === "user") {
    appendAudit(db, {
      actor: input.created_by,
      action: "market_external_reference.set",
      // audit_log has no detail column, so the call path rides in the target (ADR-0165 addendum).
      target: `${input.industry_id}@${input.via ?? "unknown"}`,
      now,
    });
  }
  const resolved = resolveExternalReference(db, input.industry_id);
  if (!resolved) throw new Error(`market external reference missing after append (${input.industry_id})`);
  return resolved;
}

/** 수용된 보정 드라이버 — 사람이 수용(status='accepted')한 행. 사람이 제외를
 *  확정한 드라이버(제외 제안 행이 status='dismissed'로 기각 확정된 것,
 *  amendment 2026-11-13b)는 이 목록에서 뺀다 — 파이프라인은 절대 스스로 제외
 *  하지 않고(경계 #2), 확정된 사람의 결정만 다음 재분석 제약·스윕에서
 *  반영하지 않는다. 일반 귀인 제안의 기각(proposed_by 마커 없음)은 수용 행에
 *  영향을 주지 않는다. */
export function acceptedCalibrationDrivers(db: Db, industryId: string): CalibrationDriverRow[] {
  return db
    .query(
      `SELECT * FROM industry_driver_calibration
       WHERE industry_id = ? AND status = 'accepted'
         AND driver NOT IN (
           SELECT driver FROM industry_driver_calibration
           WHERE industry_id = ? AND proposed_by = ? AND status = 'dismissed' AND decided_by IS NOT NULL
         )
       ORDER BY decided_at DESC`,
    )
    .all(industryId, industryId, EXCLUSION_PROPOSAL_BY) as CalibrationDriverRow[];
}

/** 드라이버 제외 제안 삽입 (amendment 2026-11-13b) — 파이프라인이 재분석 종료
 *  시점에 격차 악화 + leave-one-out 근거를 이유로 삽입한다. 교체 주기는 드라이버
 *  귀인 제안과 같다: 새 제안 삽입 전 이 산업의 미결(status='proposed') 제외 제안
 *  행을 지운다 — 패널에는 항상 최신 재분석의 근거만 남는다. 감사는 삽입이
 *  아니라 사람의 decide에서 기록된다(귀인 제안과 동일). */
export function insertExclusionProposal(
  db: Db,
  input: {
    industryId: string;
    versionId: string;
    driver: string;
    direction: "upside" | "downside";
    impact_pct: number;
    rationale: string;
  },
): CalibrationDriverRow {
  db.run("DELETE FROM industry_driver_calibration WHERE industry_id = ? AND status = 'proposed' AND proposed_by = ?", [
    input.industryId,
    EXCLUSION_PROPOSAL_BY,
  ]);
  db.run(
    `INSERT INTO industry_driver_calibration (id, industry_id, version_id, driver, direction, impact_pct, rationale, status, proposed_by, created_at)
     VALUES (?,?,?,?,?,?,?,'proposed',?,?)`,
    [
      `idc-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`,
      input.industryId,
      input.versionId,
      input.driver,
      input.direction,
      input.impact_pct,
      input.rationale,
      EXCLUSION_PROPOSAL_BY,
      new Date().toISOString(),
    ],
  );
  return db
    .query(
      "SELECT * FROM industry_driver_calibration WHERE industry_id = ? AND proposed_by = ? AND status = 'proposed' ORDER BY created_at DESC LIMIT 1",
    )
    .get(input.industryId, EXCLUSION_PROPOSAL_BY) as CalibrationDriverRow;
}

/** 몬테카를로 스윕 주입 블록의 입력 (amendment 2026-11-13a) — 파이프라인이
 *  실행한 결정론 스윕의 요약. 소프트 제약일 뿐이며 셀 값을 바꾸지 않는다. */
export interface CalibrationSweepInject {
  feasibleRatio: number; // 0..1
  goalPct: number;
  p50GapPct: number;
  p90GapPct: number;
  sampleCount: number;
  /** 기여 상위 드라이버 (p50 내림차순 상위 3개). */
  topDrivers: Array<{ driver: string; p50: number }>;
}

/** 재분석 프롬프트 제약 문자열 — 외부 참조·이전 격차·수용된 보정 드라이버가
 *  모일 때만 문장을 돌려준다(빈 문자열 = 주입할 것 없음). sweepView가 있으면
 *  (amendment 2026-11-13a) 몬테카를로 스윕 블록을 덧붙인다 — 프롬프트 수준의
 *  소프트 제약이며 매트릭스 셀을 결정론적으로 수정하지 않는다(경계 #2). */
export interface CalibrationConstraintParams {
  hasCalibration: boolean;
  params: Record<string, string | number | boolean>;
}

/** Data/flags for the calibration-constraint fragment (English instruction
 * live in prompt registry `_shared.s1_calibration_constraints`). */
export function buildCalibrationConstraintParams(input: {
  industry: string;
  externalCagrPct: number | null;
  previousGapPct: number | null;
  acceptedDrivers: Array<{ driver: string; direction: string; impact_pct: number; rationale: string }>;
  sweepView?: CalibrationSweepInject | null;
}): CalibrationConstraintParams {
  const hasExternalCagr = input.externalCagrPct !== null && input.externalCagrPct > 0;
  const hasPreviousGap = input.previousGapPct !== null;
  const hasAcceptedDrivers = input.acceptedDrivers.length > 0;
  const s = input.sweepView ?? null;
  const hasSweep = s !== null;
  const hasTopDrivers = !!(s && s.topDrivers.length > 0);
  const params: Record<string, string | number | boolean> = {
    hasExternalCagr,
    externalCagrText: hasExternalCagr ? formatPct(input.externalCagrPct as number, { unit: "percent" }) : "",
    hasPreviousGap,
    previousGapText: hasPreviousGap ? formatPct(input.previousGapPct as number, { unit: "percent" }) : "",
    hasAcceptedDrivers,
    acceptedDriversText: hasAcceptedDrivers
      ? input.acceptedDrivers
          .map(
            (d) =>
              `${d.driver} (${d.direction === "upside" ? "upside" : "downside"} factor, CAGR ±${pctPoints(d.impact_pct, { unit: "percent" })})`,
          )
          .join(", ")
      : "",
    hasSweep,
    sweepSampleCount: s ? s.sampleCount : 0,
    sweepFeasibleRatio: s ? formatPct(s.feasibleRatio) : "",
    sweepGoalPct: s ? formatPct(s.goalPct, { unit: "percent" }) : "",
    sweepP50GapPct: s ? formatPct(s.p50GapPct, { unit: "percent" }) : "",
    sweepP90GapPct: s ? formatPct(s.p90GapPct, { unit: "percent" }) : "",
    hasTopDrivers,
    sweepTopDriversText:
      s && hasTopDrivers
        ? s.topDrivers.map((d) => `${d.driver} contribution P50 ±${pctPoints(d.p50, { unit: "percent" })}`).join(", ")
        : "",
  };
  return {
    hasCalibration: hasExternalCagr || hasPreviousGap || hasAcceptedDrivers || hasSweep,
    params,
  };
}

/** 재분석 프롬프트 제약 문자열 — 외부 참조·이전 격차·수용된 보정 드라이버가
 *  모일 때만 문장을 돌려준다(빈 문자열 = 주입할 것 없음). sweepView가 있으면
 *  (amendment 2026-11-13a) 몬테카를로 스윕 블록을 덧붙인다 — 프롬프트 수준의
 *  소프트 제약이며 매트릭스 셀을 결정론적으로 수정하지 않는다(경계 #2). */
export function buildCalibrationConstraints(input: {
  industry: string;
  externalCagrPct: number | null;
  previousGapPct: number | null;
  acceptedDrivers: Array<{ driver: string; direction: string; impact_pct: number; rationale: string }>;
  sweepView?: CalibrationSweepInject | null;
}): string {
  const { hasCalibration, params } = buildCalibrationConstraintParams(input);
  if (!hasCalibration) return "";
  return renderFragment("_shared.s1_calibration_constraints", { params });
}

/** 제안 수용/기각 — 사람의 결정을 기록한다. decided_by는 항상 사용자다.
 *  제외 제안(amendment 2026-11-13b, proposed_by 마커 행)은 기각(dismiss)만
 *  허용된다 — 기각 확정이 곧 "그 드라이버를 수용 목록에서 뺀다"는 사람의
 *  결정이고, 수용(accept)으로 마커 행을 수용 목록에 넣는 것은 행 종류의
 *  의미를 뒤집으므로 금지한다(경계 #2). */
export function decideCalibrationDriver(
  db: Db,
  rowId: string,
  action: "accept" | "dismiss",
  userId: string,
): CalibrationDriverRow | null {
  const row = db.query("SELECT * FROM industry_driver_calibration WHERE id = ?").get(rowId) as
    | CalibrationDriverRow
    | undefined;
  if (!row) return null;
  if (action === "accept" && row.proposed_by === EXCLUSION_PROPOSAL_BY) {
    throw new Error("exclusion proposals are dismiss-only — accepting one is a contract violation (boundary #2)");
  }
  const now = new Date().toISOString();
  db.run("UPDATE industry_driver_calibration SET status = ?, decided_by = ?, decided_at = ? WHERE id = ?", [
    action === "accept" ? "accepted" : "dismissed",
    userId,
    now,
    rowId,
  ]);
  appendAudit(db, { actor: userId, action: `market_calibration.${action}`, target: row.industry_id, now });
  return db.query("SELECT * FROM industry_driver_calibration WHERE id = ?").get(rowId) as CalibrationDriverRow;
}

/** 유효 CAGR 해석기 — 최근 완료 버전의 바텀업 CAGR을 그대로 돌려준다. 결정론
 * 스케일링 에스컬레이션(×0.85)은 design 2026-11-13-calibration-loop-
 * convergence §3.2에서 완전히 제거되었다: 에스컬레이션 결정은 이제 resolver에
 * 영향을 주지 않으며 calibration_escalation은 읽기 전용 이력으로만 남는다.
 * payload에 수치가 없으면 null — 절대 날조하지 않는다. 모든 소비자는 source를
 * 표기해야 한다(무표기 치환 금지). */
export interface EffectiveCagr {
  cagrPct: number;
  source: "bottom_up";
}

export function resolveEffectiveCagr(db: Db, industryId: string): EffectiveCagr | null {
  const versions = db
    .query(
      `SELECT v.payload FROM market_sizing_version v
       JOIN market_sizing_analysis a ON a.id = v.analysis_id
       WHERE a.industry_id = ? AND a.status = 'completed' AND v.invalidated_at IS NULL
         AND COALESCE(json_extract(v.payload, '$.matrix.primarySource.raw.sourceType'), '') <> 'llm_prior'
       ORDER BY v.version_no DESC LIMIT 25`,
    )
    .all(industryId) as Array<{ payload: string }>;
  const version = versions.find((v) => classifyStoredVersionGrounding(v.payload).grounded);
  if (!version) return null;
  let bottomUp: number | null = null;
  try {
    const payload = JSON.parse(version.payload) as {
      matrix?: { calibration?: { ourCagrPct?: number | null }; consistency?: { bottomUpCagr?: number | null } };
    };
    const cal = payload?.matrix?.calibration;
    bottomUp =
      typeof cal?.ourCagrPct === "number"
        ? cal.ourCagrPct
        : typeof payload?.matrix?.consistency?.bottomUpCagr === "number"
          ? payload.matrix.consistency.bottomUpCagr
          : null;
  } catch {
    bottomUp = null;
  }
  return bottomUp !== null ? { cagrPct: bottomUp, source: "bottom_up" } : null;
}

// ── 에스컬레이션 이력 (읽기 전용) — 결정론 스케일링 에스컬레이션은 제거되었다
// (design 2026-11-13 §3.2)만 calibration_escalation 테이블과 기록 행은 보존된다
// (파괴 이행 없음, ADR-0012 계열). 이 조회는 보정 GET의 escalation 필드와
// 패널의 읽기 전용 이력 카드를 위해만 남는다. 쓰기 경로는 존재하지 않는다.
export interface CalibrationEscalationRow {
  id: string;
  industry_id: string;
  version_id: string;
  method: string;
  base_our_cagr_pct: number;
  external_cagr_pct: number;
  scaled_cagr_pct: number;
  residual_gap_pct: number;
  rationale: string;
  decided_by: string;
  created_at: string;
}

export function latestCalibrationEscalation(db: Db, industryId: string): CalibrationEscalationRow | null {
  return (
    (db
      .query("SELECT * FROM calibration_escalation WHERE industry_id = ? ORDER BY created_at DESC LIMIT 1")
      .get(industryId) as CalibrationEscalationRow | undefined) ?? null
  );
}
