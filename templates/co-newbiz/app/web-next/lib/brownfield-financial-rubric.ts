// brownfield-financial-rubric.ts — S7 재무 평가 자동 초안 루브릭(ADR-0140).
// DART facts(deriveFinancialAnalysis 결과, ADR-0093)를 결정론적 규칙으로
// 판정 제안(pass/partial/fail)으로 바꾼다 — LLM을 쓰지 않는다: 같은 facts와
// 같은 임계값이면 항상 같은 제안이 나와야 하고, 근거 숫자가 note에 그대로
// 남아야 하기 때문. 초안은 어디에도 저장되지 않는다 — 사람이 확인·수정한 뒤
// 기존 판정 저장(PUT eval-state, ADR-0139)으로 확정한다(경계 #2 — 판정은
// 항상 사람). 데이터가 부족(동기화 없음·minYears 미달)하면 제안을 만들지
// 않고 이유만 반환한다 — 어떤 판정값도 날조하지 않는다(screening-draft와
// 같은 원칙).
import type { FinancialAnalysis, FinancialSeries } from "./company-financials.ts";
import { cagrLegs, type CagrBreakCandidate, type CagrLeg } from "./cagr-legs.ts";
import { formatNumber, formatPct, pctPoints, type Locale } from "./format.ts";
import { catalogText } from "./localization/prose.ts";

export type FinancialDataRef = "revenue_5y" | "operating_profit_5y" | "net_income_5y" | "debt_5y";

export const FINANCIAL_DATA_REFS: readonly FinancialDataRef[] = [
  "revenue_5y",
  "operating_profit_5y",
  "net_income_5y",
  "debt_5y",
] as const;

export function isFinancialDataRef(v: string | null | undefined): v is FinancialDataRef {
  return !!v && (FINANCIAL_DATA_REFS as readonly string[]).includes(v);
}

/** 항목별 루브릭 임계값 — 단위: 성장률·마진·부채비율은 %, 상승 폭은 p.p. */
export interface RevenueRubric {
  minYears: number;
  cagrPass: number;
  cagrPartial: number;
}
export interface ProfitRubric {
  minYears: number;
  marginPass: number;
}
export interface DebtRubric {
  minYears: number;
  ratioPass: number;
  ratioPartial: number;
  maxRisePp: number;
}
export type FinancialRubric = RevenueRubric | ProfitRubric | DebtRubric;

// 기본 임계값(ADR-0140) — 항목별로 PATCH(임계값 편집)로 조정 가능하며,
// 조정값은 brownfield_eval_criterion.rubric_json에 저장된다.
const DEFAULTS: Record<FinancialDataRef, Record<string, number>> = {
  revenue_5y: { minYears: 3, cagrPass: 5, cagrPartial: 0 },
  operating_profit_5y: { minYears: 3, marginPass: 5 },
  net_income_5y: { minYears: 3, marginPass: 3 },
  debt_5y: { minYears: 3, ratioPass: 200, ratioPartial: 300, maxRisePp: 50 },
};

export interface RubricFieldSpec {
  key: string;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  hint: string;
}

/** 임계값 편집 UI·입력 검증이 공유하는 필드 정의 — 루브릭 모양은 data_ref별로 정해진다. */
export function rubricFields(ref: FinancialDataRef, locale = "ko"): RubricFieldSpec[] {
  const field = (key: string, min: number, max: number, step: number): RubricFieldSpec => ({
    key,
    label: catalogText(locale, `components.brownfieldFinancialRubric.field.${key}.label`),
    unit: catalogText(locale, `components.brownfieldFinancialRubric.field.${key}.unit`),
    min,
    max,
    step,
    hint: catalogText(locale, `components.brownfieldFinancialRubric.field.${key}.hint`),
  });
  const minYears = field("minYears", 2, 5, 1);
  switch (ref) {
    case "revenue_5y":
      return [minYears, field("cagrPass", -50, 100, 0.5), field("cagrPartial", -50, 100, 0.5)];
    case "operating_profit_5y":
    case "net_income_5y":
      return [minYears, field("marginPass", 0, 50, 0.5)];
    case "debt_5y":
      return [
        minYears,
        field("ratioPass", 50, 500, 10),
        field("ratioPartial", 50, 800, 10),
        field("maxRisePp", 0, 300, 10),
      ];
  }
}

/** 저장된 rubric_json → 검증된 루브릭. 알 수 없거나 범위 밖 필드는 기본값으로
 * 되돌린다 — 깨진 JSON이 하위호환을 깨뜨리지 않게. */
export function parseRubric(ref: FinancialDataRef, json: string | null): Record<string, number> {
  const out = { ...DEFAULTS[ref] };
  if (!json) return out;
  let raw: Record<string, unknown> | null = null;
  try {
    raw = JSON.parse(json) as Record<string, unknown>;
  } catch {
    raw = null;
  }
  if (!raw || typeof raw !== "object") return out;
  for (const f of rubricFields(ref)) {
    const v = Number(raw[f.key]);
    if (Number.isFinite(v) && v >= f.min && v <= f.max) out[f.key] = v;
  }
  return out;
}

/** PATCH 입력 정규화 — 알려진 필드·범위 안의 숫자만 남긴다. 유효 필드가
 * 하나도 없으면 null(거부). 부분 PATCH를 허용한다(병합은 저장 시점). */
export function sanitizeRubricInput(ref: FinancialDataRef, input: unknown): Record<string, number> | null {
  if (!input || typeof input !== "object") return null;
  const raw = input as Record<string, unknown>;
  const out: Record<string, number> = {};
  for (const f of rubricFields(ref)) {
    const v = Number(raw[f.key]);
    if (Number.isFinite(v) && v >= f.min && v <= f.max) out[f.key] = v;
  }
  return Object.keys(out).length > 0 ? out : null;
}

// ── 초안 엔진 ──

export interface DraftMetric {
  label: string;
  value: string;
}
export interface FinancialDraft {
  dataRef: FinancialDataRef;
  /** pass/partial/fail 제안. null = 데이터 부족 등으로 제안 불가(이유는 reason). */
  status: "pass" | "partial" | "fail" | null;
  reason: string | null;
  metrics: DraftMetric[];
  /** 근거 숫자가 담긴 제안 노트 — 사람이 수정한 뒤 판정과 함께 저장된다. */
  note: string;
}

const fmtEok = (v: number, locale: Locale | string = "ko"): string =>
  formatNumber(v, locale, { maximumFractionDigits: 0 });
const fmtPct = (ratio: number): string => formatPct(ratio);
const fmtSignedPct = (ratio: number): string => formatPct(ratio, { signed: true });

function seriesPoints(
  analysis: FinancialAnalysis,
  key: FinancialSeries["key"],
): Array<{ year: string; value: number }> {
  const s = analysis.series.find((x) => x.key === key);
  return (s?.points ?? []).filter((p): p is { year: string; value: number } => p.value !== null);
}

function ratioPoints(
  analysis: FinancialAnalysis,
  key: "operatingMargin" | "netMargin" | "debtRatio",
): Array<{ year: string; value: number }> {
  const out: Array<{ year: string; value: number }> = [];
  for (const r of analysis.ratios) {
    const v = r[key];
    if (v != null) out.push({ year: r.year, value: v });
  }
  return out;
}

function insufficient(dataRef: FinancialDataRef, reason: string, metrics: DraftMetric[] = []): FinancialDraft {
  return { dataRef, status: null, reason, metrics, note: "" };
}

/** 구간 분할 근거 — 변이점을 먼저 말하고 그 기준으로 모든 구간을 연도와 함께 인쇄한다(설계 §4.2, §3.8). */
function legBasis(
  pointCount: number,
  cagrPass: number,
  breakPeriod: string,
  legs: CagrLeg[],
  candidates: CagrBreakCandidate[],
  yoy: number | null,
  status: "pass" | "partial" | "fail",
  locale: string,
): string {
  const br = (suffix: string, params: Record<string, string | number> = {}): string =>
    catalogText(locale, `components.brownfieldFinancialRubric.${suffix}`, params);
  const accepted = candidates.find((c) => c.accepted);
  const yoyText = yoy != null ? fmtSignedPct(yoy) : "—";
  const legsText = legs
    .map((leg) =>
      br("legBasis.leg", {
        from: leg.fromPeriod,
        to: leg.toPeriod,
        cagr: leg.cagr != null ? fmtSignedPct(leg.cagr) : br("legBasis.unavailable"),
        direction: br(`legBasis.direction.${leg.direction}`),
      }),
    )
    .join(br("legBasis.legSeparator"));
  return br("legBasis.template", {
    pointCount,
    breakPeriod,
    legs: legsText,
    sse: fmtPct(accepted?.sseReduction ?? 0),
    cagrPass: fmtPct(cagrPass / 100),
    capClause: br(status === "partial" ? "legBasis.capPartial" : "legBasis.capNone"),
    yoy: yoyText,
  });
}

/** 재무 빌트인 항목 1건의 판정 초안 — 결정론적. facts·임계값이 같으면 같은 결과. */
export function draftFinancialVerdict(
  ref: FinancialDataRef,
  analysis: FinancialAnalysis,
  rubricJson: string | null,
  locale = "ko",
): FinancialDraft {
  const br = (suffix: string, params: Record<string, string | number> = {}): string =>
    catalogText(locale, `components.brownfieldFinancialRubric.${suffix}`, params);
  const r = parseRubric(ref, rubricJson);
  const verdict = (status: "pass" | "partial" | "fail"): string => br(`verdict.${status}`);
  if (!analysis.available) return insufficient(ref, br("reason.noFacts"));

  if (ref === "revenue_5y") {
    const pts = seriesPoints(analysis, "revenue");
    if (pts.length === 0) return insufficient(ref, br("reason.revenueNoFacts"));
    if (pts.length < r.minYears) {
      return insufficient(ref, br("reason.revenueMinYears", { count: pts.length, min: r.minYears }));
    }
    const first = pts[0].value;
    const last = pts[pts.length - 1].value;
    const prev = pts.length >= 2 ? pts[pts.length - 2].value : null;
    const yoy = prev != null && prev !== 0 ? last / prev - 1 : null;
    // CAGR은 구간별로만 정의한다 — 추세가 뚜렷하게 꺾인 계열에는 단일 CAGR이
    // 없으므로(design 2026-12-13-cagr-leg-segmentation §4.2) 마지막 구간에 기존
    // 임계값을 적용하고 상한을 partial로 잡는다. 전환점이 없으면 지금과 동일하다.
    const legs = cagrLegs(pts.map((p) => ({ period: p.year, value: p.value })));
    const split = legs.status === "one_break";
    const cagr = split ? null : legs.headline;
    const lastLeg = legs.legs[legs.legs.length - 1];
    const armCagr = split ? lastLeg.cagr : cagr;
    let status: "pass" | "partial" | "fail";
    let basis: string;
    if (armCagr != null) {
      status =
        armCagr * 100 >= r.cagrPass && (yoy == null || yoy >= 0)
          ? "pass"
          : armCagr * 100 >= r.cagrPartial
            ? "partial"
            : "fail";
      // 전환점 채택 시 상한 partial — 꺾인 이력은 성장 지속을 증명하지 못한다.
      if (split && status === "pass") status = "partial";
      basis = split
        ? legBasis(
            pts.length,
            r.cagrPass,
            legs.breakPeriod ?? lastLeg.fromPeriod,
            legs.legs,
            legs.candidates,
            yoy,
            status,
            locale,
          )
        : br("revenue.basis", {
            count: pts.length,
            cagr: fmtSignedPct(armCagr),
            pass: fmtPct(r.cagrPass / 100),
            yoy: yoy != null ? fmtSignedPct(yoy) : "—",
          });
    } else if (split) {
      // Q3/§4.2: a split whose LAST leg has no computable CAGR (endpoint ≤ 0) is judged
      // by that leg's level direction — the same fallback the unsplit branch uses.
      status = lastLeg.toValue > lastLeg.fromValue ? "partial" : "fail";
      basis = legBasis(
        pts.length,
        r.cagrPass,
        legs.breakPeriod ?? lastLeg.fromPeriod,
        legs.legs,
        legs.candidates,
        yoy,
        status,
        locale,
      );
    } else {
      status = last > first ? "partial" : "fail";
      basis = br("revenue.basisNonPositive", { first: fmtEok(first), last: fmtEok(last) });
    }
    return {
      dataRef: ref,
      status,
      reason: null,
      metrics: [
        {
          label: br("revenue.metricRecent", { year: pts[pts.length - 1].year }),
          value: br("revenue.metricValue", { value: fmtEok(last) }),
        },
        ...(split
          ? legs.legs.map((leg) => ({
              label: br("revenue.metricLeg", { from: leg.fromPeriod, to: leg.toPeriod }),
              // 이 구간의 CAGR을 만들 수 없으면 근거(basis)가 사유를 말한다 — 행은 값을 비우지 않고 "—"로 남긴다.
              value: leg.cagr != null ? fmtSignedPct(leg.cagr) : "—",
            }))
          : cagr != null
            ? [{ label: br("revenue.metricCagr", { count: pts.length }), value: fmtSignedPct(cagr) }]
            : []),
        ...(yoy != null ? [{ label: br("revenue.metricYoY"), value: fmtSignedPct(yoy) }] : []),
      ],
      note: br("note.revenue", { basis, verdict: verdict(status) }),
    };
  }

  if (ref === "operating_profit_5y" || ref === "net_income_5y") {
    const isOp = ref === "operating_profit_5y";
    const label = br(isOp ? "profitLabel.operating" : "profitLabel.net");
    const kind = br(isOp ? "profitKind.operating" : "profitKind.net");
    const pts = seriesPoints(analysis, isOp ? "operatingProfit" : "netIncome");
    if (pts.length === 0) return insufficient(ref, br("reason.profitNoFacts", { label }));
    if (pts.length < r.minYears) {
      return insufficient(ref, br("reason.profitMinYears", { label, count: pts.length, min: r.minYears }));
    }
    const last = pts[pts.length - 1].value;
    const blacks = pts.filter((p) => p.value > 0).length;
    const marginArr = ratioPoints(analysis, isOp ? "operatingMargin" : "netMargin");
    const margin = marginArr.length > 0 ? marginArr[marginArr.length - 1] : null;
    // 최근 연도 적자면 미충족; 전 기간 흑자 + 최근 마진 기충족만 충족; 그 외(과거
    // 일부 적자·마진 미달)는 부분충족 — 사람이 상황 판단으로 조정한다.
    const status: "pass" | "partial" | "fail" =
      last <= 0
        ? "fail"
        : blacks === pts.length && margin != null && margin.value * 100 >= r.marginPass
          ? "pass"
          : "partial";
    return {
      dataRef: ref,
      status,
      reason: null,
      metrics: [
        {
          label: br("profit.metricRecent", { label, year: pts[pts.length - 1].year }),
          value: br("profit.metricValue", { value: fmtEok(last) }),
        },
        { label: br("profit.metricBlacks"), value: br("profit.metricBlacksValue", { blacks, total: pts.length }) },
        ...(margin != null ? [{ label: br("profit.metricMargin", { kind }), value: fmtPct(margin.value) }] : []),
      ],
      note: br("note.profit", {
        blacks,
        total: pts.length,
        kind,
        margin: margin != null ? fmtPct(margin.value) : "—",
        pass: fmtPct(r.marginPass / 100),
        verdict: verdict(status),
      }),
    };
  }

  // debt_5y — 부채비율(부채총계/자본총계) 수준과 기간 상승 폭으로 판정.
  const pts = ratioPoints(analysis, "debtRatio");
  if (pts.length === 0) return insufficient(ref, br("reason.debtNoFacts"));
  if (pts.length < r.minYears) {
    return insufficient(ref, br("reason.debtMinYears", { count: pts.length, min: r.minYears }));
  }
  const latest = pts[pts.length - 1];
  const first = pts[0];
  const latestPct = latest.value * 100;
  const risePp = (latest.value - first.value) * 100;
  // 자본잠식(자본 ≤ 0)이면 부채비율이 음수·무한(0 나눗셈)으로 나온다 —
  // 수치가 낮거나 커 보여도 판정 근거가 될 수 없다.
  const insolvent = !Number.isFinite(latest.value) || latest.value <= 0;
  const dispLatest = insolvent ? br("debt.unavailable") : fmtPct(latest.value);
  let status: "pass" | "partial" | "fail";
  let extra = "";
  if (insolvent) {
    status = "fail";
    extra = br("debt.insolvent");
  } else if (latestPct > r.ratioPartial) {
    status = "fail";
  } else if (latestPct <= r.ratioPass && risePp <= r.maxRisePp) {
    status = "pass";
  } else {
    status = "partial";
  }
  return {
    dataRef: ref,
    status,
    reason: null,
    metrics: [
      { label: br("debt.metricRecent", { year: latest.year }), value: dispLatest },
      ...(!insolvent
        ? [
            {
              label: br("debt.metricPeriodChange", { first: first.year }),
              value: pctPoints(risePp, { unit: "percent", signed: true }),
            },
          ]
        : []),
    ],
    note: br("note.debt", {
      latest: dispLatest,
      pass: fmtPct(r.ratioPass / 100),
      rise: insolvent ? "—" : pctPoints(risePp, { unit: "percent", signed: true }),
      allowed: pctPoints(r.maxRisePp, { unit: "percent" }),
      extra: extra ? br("debt.extraFormat", { extra }) : "",
      verdict: verdict(status),
    }),
  };
}

/** Code default thresholds for one data_ref (copy) — lets the UI mark a rubric as default vs adjusted. */
export function rubricDefaults(ref: FinancialDataRef): Record<string, number> {
  return { ...DEFAULTS[ref] };
}
