// 사람 보정의 단일 쓰기 경로 (design 2026-12-12-s1-consistency §5, 결정 4).
//
// 사람은 **입력**만 바꾼다(앵커·가중치·믹스·CAGR). 서버가:
//  1. 바뀐 입력으로 모든 셀을 다시 유도하고(§5.1 — lib/market-sizing-derivation.ts의
//     순수 함수. 파이프라인과 같은 구현이다. 두 번째 구현을 만들지 않는다),
//  2. 셀에서 계산되는 저장 파생 수치를 다시 계산하고(§5.3a),
//  3. 퇴화 그룹을 다시 표시하고,
//  4. 저장 전 정합 점검(결정 3)을 실행하고,
//  5. 통과하면 새 버전(N+1)의 페이로드를 만든다. 통과하지 못하면 저장하지 않는다.
//
// 이 모듈은 DB도 LLM도 부르지 않는다 — 입력은 기준 버전의 페이로드와 변경 목록,
// 출력은 새 페이로드·변경 기록·미리보기다. 라우트가 저장과 감사를 담당한다.
// DB 그래프(access-control)를 import하는 모듈(market-calibration·calibration-sweep)을
// 쓰므로 **클라이언트에서 import하지 않는다** — 계약 타입은 market-sizing.ts에 있다.
import { formatPct, pctPoints } from "./format.ts";
import {
  type CagrBand,
  type ConsistencyWarning,
  type CorrectionPreview,
  type CorrectionPreviewCell,
  type CorrectionPreviewRegion,
  type CorrectionRequestChange,
  type CorrectionViolation,
  type MatrixCorrectionChange,
  type MatrixCorrectionRecord,
  type SizingMatrix,
  bandFor,
  checkBandOverride,
  checkMatrixConsistencyDetailed,
  checkMatrixPinningGates,
  checkSectionScope,
  checkSegmentAxis,
  markDegenerateRegions,
  segmentsOf,
} from "./market-sizing.ts";
import { catalogText, legacyKoText, type ProseValue } from "./localization/prose.ts";
import {
  CAGR_FALLBACK,
  type DerivedMatrix,
  deriveMatrix,
  positiveWeightRegions,
  cagrNumberFromLegs,
  projectedTotal,
  rollupCagr,
  rollupCagrLegs,
  storedCagrFields,
  round3,
  toCagrPct,
} from "./market-sizing-derivation.ts";
import { ANCHOR_CITATION_TOLERANCE_PCT, isCalibrationTriggered, relativeCagrGapPct } from "./market-calibration.ts";
import { buildOvershootSignal } from "./calibration-sweep.ts";

/** 저장 페이로드의 요약 행 — 파이프라인이 쓰는 형태 그대로(재작성 없이 유지·덧붙임). */
export interface CorrectionStepSummary {
  step: number;
  summary: string;
  source: string;
  summaryCodes?: ProseValue[];
  pendingInputs: ProseValue[];
}

/** 분석 스코프 자체 선언(ADR-0179/ADR-0181) — 버전 페이로드에 매트릭스와 함께 실린다. */
export interface CorrectionScope {
  regions: string[];
  segments: string[];
  unit_basis?: string | null;
}

/** 매트릭스 버전 페이로드 — 보정은 이 전체를 새 버전으로 복제하며 파생값만 다시 쓴다. */
export interface CorrectionPayload {
  methodology?: string;
  /** 저장 형태는 `matrix` + `scope`(파이프라인과 동일 — scope는 매트릭스 옆에 선다). */
  matrix: SizingMatrix & { scope?: CorrectionScope };
  stepSummaries?: CorrectionStepSummary[];
  scope?: CorrectionScope;
  [key: string]: unknown;
}

export interface CorrectionRequest {
  base_version_no: number;
  new_version_no: number;
  reason: string;
  changes: CorrectionRequestChange[];
  by: string;
  /** ISO 시각 — 기록·문구에 그대로 실린다. */
  at: string;
  /** D-8 two modes: keep pinning (default) or unpin (explicit confirm + reason). */
  mode?: "keep" | "unpin";
  confirm?: boolean;
}

export interface CorrectionOutcome {
  /** 저장할 새 페이로드(새 버전 N+1). */
  payload: CorrectionPayload;
  matrix: SizingMatrix;
  /** 이번 보정이 더한 변경 기록(누적 목록의 마지막 항목). */
  record: MatrixCorrectionRecord;
  /** 버전 changelog 한 줄 (§5.4). */
  changelog: string;
  /** 저장 전 정합 점검 결과 — 비어 있지 않으면 저장하면 안 된다. */
  violations: CorrectionViolation[];
  preview: CorrectionPreview;
  /** Typed warnings (R-13). */
  warnings: ConsistencyWarning[];
  /** Sections implicated by SECTION_SCOPE violations. */
  sections: string[];
  /** True when this correction used the explicit unpin mode. */
  unpinned: boolean;
  unpinReason?: string;
}

export type CorrectionResult =
  | { ok: true; outcome: CorrectionOutcome }
  | {
      ok: false;
      code: string;
      message: string;
      /** 구조화된 거부 사유 — `band_override_rejected`의 위반 목록(§4.7). */
      details?: Record<string, unknown>;
    };

const isFiniteNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Localized kind label (deterministic prose follows the request locale). */
function kindLabel(kind: MatrixCorrectionChange["kind"], locale = "ko"): string {
  return catalogText(locale, `components.sizingCorrection.kind.${kind}`);
}

/** English label for the developer-facing error prose (`errors.codes.*` localizes the copy). */
const KIND_LABEL_EN: Record<MatrixCorrectionChange["kind"], string> = {
  anchor: "Anchor",
  weight: "Weight",
  mix: "Mix",
  cagr: "CAGR",
  band: "Band",
  band_remove: "Band removal",
};

/** 성장률 소수를 기록·문구에 쓰는 표기(소수 4자리, 예: 0.081). */
const rate = (v: number): number => Math.round(v * 1e6) / 1e6;

/**
 * 저장 문면에 쓰는 수 표기 — **저장 값은 바꾸지 않고 표기만** 걷어낸다.
 *
 * 요청은 화면이 계산한 수를 그대로 실어 보낼 수 있다(12 × 1.2 =
 * 14.399999999999999). 그 수를 문장에 그대로 넣으면 저장된 변경 기록·changelog·
 * 권역 노트가 사람이 넣지 않은 잔여를 인용한다. 값(앵커·가중치 %·믹스 %)은 저장
 * 단위와 같은 `round3`으로, 성장률은 `rate`(소수 6자리)로 적는다.
 */
const shown = (v: number | undefined, kind: MatrixCorrectionChange["kind"]): string => {
  // 밴드 제거는 `to`가 없고 두 호출부 모두 앞에서 반환한다 — 방어적 표기일 뿐이다.
  if (!isFiniteNumber(v)) return "—";
  return String(kind === "cagr" ? rate(v) : round3(v));
};

/** 변경 하나를 사람이 읽는 한 조각으로 — changelog·권역 노트가 같은 표기를 쓴다. */
function changePart(c: MatrixCorrectionChange, locale = "ko"): string {
  // 제거는 "무엇이 없어졌나"를 적는다 — 뒤에 오는 값이 없으므로 화살표를 쓰지 않는다.
  if (c.kind === "band_remove" && c.band) {
    return `${c.region}/${c.segment} ${kindLabel("band_remove", locale)} ${rate(c.band.from.down)}~${rate(c.band.from.up)}`;
  }
  if (c.kind === "band" && c.band?.to) {
    return `${c.region}/${c.segment} ${kindLabel("band", locale)} ${rate(c.band.from.down)}~${rate(c.band.from.up)} → ${rate(c.band.to.down)}~${rate(c.band.to.up)}`;
  }
  const where =
    c.kind === "weight" ? `${c.region} ` : c.kind === "mix" || c.kind === "cagr" ? `${c.region}/${c.segment} ` : "";
  return `${where}${kindLabel(c.kind, locale)} ${shown(c.from, c.kind)} → ${shown(c.to, c.kind)}`;
}

/** 권역 근거 열에 붙는 조각 — 권역 이름은 그 행이 이미 말하므로 뺀다. */
function notePart(c: MatrixCorrectionChange, locale = "ko"): string {
  if (c.kind === "band_remove" && c.band) {
    return `${kindLabel("band_remove", locale)} ${c.segment} ${rate(c.band.from.down)}~${rate(c.band.from.up)}`;
  }
  if (c.kind === "band" && c.band?.to) {
    return `${kindLabel("band", locale)} ${c.segment} ${rate(c.band.from.down)}~${rate(c.band.from.up)} → ${rate(c.band.to.down)}~${rate(c.band.to.up)}`;
  }
  return `${kindLabel(c.kind, locale)} ${c.segment ? `${c.segment} ` : ""}${shown(c.from, c.kind)} → ${shown(c.to, c.kind)}`;
}

/**
 * 재정규화로 **움직인** 권역의 근거 열에 붙는 조각 (design §5.6, 수치 검토 2026-12-14).
 *
 * 재정규화는 편집 대상이 아닌 권역의 가중치·믹스를 옮긴다. 그 행의 `adjustment`는
 * 모델이 **보정 전** 수치를 인용해 쓴 문장이므로, 아무것도 덧붙이지 않으면 표는 바뀐
 * 수와 옛 수를 설명하는 문장을 나란히 보여준다 — §5.6이 금지하는 "보정 전 숫자를
 * 설명하는 문장"이 남는 자리가 정확히 이 행이다. 값을 넣은 것은 여전히 모델이므로
 * `valueOrigin`은 바꾸지 않고(폴백 칩도 그대로), **왜 움직였는지**만 적는다.
 */
function renormalizedPart(
  c: MatrixCorrectionChange,
  x: { region: string; segment?: string; from: number; to: number },
  locale = "ko",
): string {
  const label =
    c.kind === "mix" ? `${kindLabel("mix", locale)} ${x.segment ?? ""}`.trim() : kindLabel("weight", locale);
  return catalogText(locale, "components.sizingCorrection.prose.renormalizedNote", {
    label,
    from: shown(x.from, c.kind),
    to: shown(x.to, c.kind),
    region: c.region ?? "",
    kind: kindLabel(c.kind, locale),
  });
}

/**
 * 입력 검증 — 거부 조건은 400(요청이 틀림)이다. 버전·상태 거부(409)는 라우트가
 * 한다. 범위: 가중치·믹스 0–100%, CAGR 0–0.25(§5.2 "범위 밖은 400"), 앵커 > 0,
 * 밴드 down·up은 유한한 수(범위·순서 판정은 **보정 후** CAGR을 알아야 하므로
 * `applyBands`가 맡는다 — §4.7).
 *
 * `band_remove`(design §10.8, DEC-20261214-02)는 값이 없는 변경이다: 대상 셀에
 * **저장된 오버라이드가 있어야** 하고, 없으면 400 `band_override_missing`이다.
 * "없는 것을 지웠다"고 기록하지 않는다 — 조용히 아무 일도 하지 않은 저장이
 * 가장 나쁜 답이다(사람은 바뀐 줄 안다). 같은 셀에 set과 remove를 함께 보내는
 * 것도 400 `conflicting_change`다(둘 중 무엇이 이겼는지 기록이 말할 수 없다).
 *
 * `message`는 영어 개발자 문면이다 — 화면 문구는 `errors.codes.<code>` 카탈로그가
 * 로컬라이즈한다(wire contract: code는 안정 키, message는 영어 폴백 — lib/error-messages.ts,
 * 형제 라우트 analyses/route.ts와 같은 규칙).
 */
function validateChanges(
  matrix: SizingMatrix,
  changes: CorrectionRequestChange[],
): { ok: true; changes: CorrectionRequestChange[] } | { ok: false; code: string; message: string } {
  if (!Array.isArray(changes) || changes.length === 0) {
    return { ok: false, code: "no_changes", message: "No change items — send at least one value to change." };
  }
  const regionCodes = new Set(matrix.regions.map((r) => r.code));
  const segCodes = new Set(segmentsOf(matrix).map((s) => s.code));
  /** 셀 단위 종류는 한 칸에 하나만 — 키는 (계열, 권역, 세그먼트)다. */
  const seen = new Map<string, MatrixCorrectionChange["kind"]>();
  for (const c of changes) {
    if (!c || typeof c !== "object")
      return { ok: false, code: "invalid_change", message: "A change item has an invalid shape." };
    if (!["anchor", "weight", "mix", "cagr", "band", "band_remove"].includes(c.kind)) {
      return { ok: false, code: "invalid_change", message: `Unknown change kind: ${String(c.kind)}` };
    }
    if (c.kind === "band") {
      if (!isFiniteNumber(c.down) || !isFiniteNumber(c.up)) {
        return {
          ok: false,
          code: "invalid_change",
          message: "A band change needs both bounds as finite numbers (down, up).",
        };
      }
    } else if (c.kind === "band_remove") {
      // 제거는 값이 없는 변경이다 — 값을 함께 보내면 무엇을 하라는 것인지 알 수 없다.
      if (c.down !== undefined || c.up !== undefined || c.to !== undefined) {
        return {
          ok: false,
          code: "invalid_change",
          message: "A band removal carries no value — send only kind, region and segment.",
        };
      }
    } else if (!isFiniteNumber(c.to)) {
      return { ok: false, code: "invalid_change", message: `${KIND_LABEL_EN[c.kind]} value is not a finite number.` };
    }
    if (c.kind === "anchor") {
      if (seen.has("anchor")) return { ok: false, code: "duplicate_change", message: "Two anchor changes were sent." };
      seen.set("anchor", c.kind);
      if (!((c.to as number) > 0))
        return { ok: false, code: "invalid_change", message: "The anchor must be greater than 0." };
      continue;
    }
    if (!c.region || !regionCodes.has(c.region)) {
      return {
        ok: false,
        code: "unknown_region",
        message: `Region not in this version: ${String(c.region)}`,
      };
    }
    if (c.kind === "weight") {
      const key = `weight|${c.region}`;
      if (seen.has(key))
        return {
          ok: false,
          code: "duplicate_change",
          message: `Two weight changes were sent for ${c.region}.`,
        };
      seen.set(key, c.kind);
      if ((c.to as number) < 0 || (c.to as number) > 100)
        return { ok: false, code: "invalid_change", message: "Weight must be between 0 and 100." };
      continue;
    }
    // mix · cagr · band · band_remove — 세그먼트까지 지정해야 한다.
    if (!c.segment || !segCodes.has(c.segment)) {
      return {
        ok: false,
        code: "unknown_segment",
        message: `Segment code not in this version's axis: ${String(c.segment)}`,
      };
    }
    // 밴드 계열은 한 칸에 **하나의 결정**만 받는다 — set과 remove가 함께 오면
    // 어느 쪽이 저장 값을 정했는지 기록이 말할 수 없다.
    const bandKind = c.kind === "band" || c.kind === "band_remove";
    const key = bandKind ? `band|${c.region}|${c.segment}` : `${c.kind}|${c.region}|${c.segment}`;
    const previous = seen.get(key);
    if (previous !== undefined) {
      const conflict = bandKind && previous !== c.kind;
      return {
        ok: false,
        code: conflict ? "conflicting_change" : "duplicate_change",
        message: conflict
          ? `A band override and a band removal were both sent for ${c.region}/${c.segment} — send only one.`
          : `Two ${KIND_LABEL_EN[c.kind]} changes were sent for ${c.region}/${c.segment}.`,
      };
    }
    seen.set(key, c.kind);
    if (c.kind === "mix") {
      if ((c.to as number) < 0 || (c.to as number) > 100)
        return { ok: false, code: "invalid_change", message: "Mix must be between 0 and 100." };
    } else if (c.kind === "cagr") {
      // 결함 수정 §4.7과 같은 상한 — 셀 CAGR의 고정 범위 [0, 0.25].
      if ((c.to as number) < 0 || (c.to as number) > 0.25)
        return { ok: false, code: "invalid_change", message: "CAGR must be between 0 and 0.25." };
    } else if (c.kind === "band_remove") {
      // 지울 것이 있는가 — 이 버전에 **읽을 수 있는** 오버라이드가 있어야 한다.
      // ( bounds가 유한하지 않은 레거시 항목은 쓰기 경로가 어차피 복사하지 않으므로
      //   "제거할 오버라이드가 없다"로 접는다. )
      const stored = matrix.bandOverrides?.[`${c.region}|${c.segment}`];
      if (!stored || !isFiniteNumber(stored.down) || !isFiniteNumber(stored.up)) {
        return {
          ok: false,
          code: "band_override_missing",
          message: `No band override is stored for ${c.region}/${c.segment}, so there is nothing to remove.`,
        };
      }
    }
  }
  return { ok: true, changes };
}

/**
 * 변경 적용 — **입력**만 만든다(가중치·믹스·앵커·CAGR). 바뀐 값 하나만 사람이
 * 정하고, 나머지는 **비례 재정규화**한다(§5.2). 재정규화 결과를 여기서 기록하지
 * 않는다 — 기록은 도출이 끝난 뒤 **저장 값**에서 만든다(`buildChangeRecord`).
 * 중간 상태로 기록하면 요청 순서가 값을 바꾸고(뒤의 편집이 앞의 편집을 다시
 * 재정규화한다), 정규화·k·잔여 패스가 다시 값을 옮긴 뒤의 저장 값과 갈린다.
 */
function applyInputs(
  matrix: SizingMatrix,
  changes: CorrectionRequestChange[],
): {
  weights: Record<string, number>;
  mix: Record<string, Record<string, number>>;
  anchorTotal: number;
  cagr: Record<string, Record<string, number>>;
} {
  const segCodes = segmentsOf(matrix).map((s) => s.code);
  const weights: Record<string, number> = {};
  const mix: Record<string, Record<string, number>> = {};
  const cagr: Record<string, Record<string, number>> = {};
  for (const r of matrix.regions) {
    weights[r.code] = r.weight;
    mix[r.code] = {};
    cagr[r.code] = {};
    for (const seg of segCodes) {
      mix[r.code][seg] = r.mix?.[seg] ?? 0;
      // 읽기 경로가 이미 유한한 수만 저장하지만, 레거시 페이로드 방어로 폴백을 쓴다.
      cagr[r.code][seg] = isFiniteNumber(matrix.cagrBase?.[r.code]?.[seg]) ? matrix.cagrBase[r.code][seg] : 0.05;
    }
  }
  let anchorTotal = matrix.anchor.total;

  for (const c of changes) {
    // 밴드 계열은 셀 값을 바꾸지 않는다 — `applyBands`가 따로 본다.
    if (c.kind === "band" || c.kind === "band_remove") continue;
    if (c.kind === "anchor") {
      anchorTotal = c.to as number;
      continue;
    }
    const code = c.region as string;
    if (c.kind === "weight") {
      const to = round3(c.to as number);
      const others = Object.keys(weights).filter((k) => k !== code);
      const othersSum = others.reduce((a, k) => a + weights[k], 0);
      for (const k of others) {
        weights[k] = othersSum > 0 ? round3((weights[k] / othersSum) * (100 - to)) : 0;
      }
      weights[code] = to;
      continue;
    }
    const seg = c.segment as string;
    if (c.kind === "mix") {
      const to = round3(c.to as number);
      const others = segCodes.filter((s) => s !== seg);
      const othersSum = others.reduce((a, s) => a + mix[code][s], 0);
      for (const s of others) {
        mix[code][s] = othersSum > 0 ? round3((mix[code][s] / othersSum) * (100 - to)) : 0;
      }
      mix[code][seg] = to;
      continue;
    }
    cagr[code][seg] = c.to as number;
  }
  return { weights, mix, anchorTotal, cagr };
}

/**
 * 밴드 오버라이드 편집 (§4.7·§5.7 조각 2) — **거부이지 고정이 아니다**.
 *
 * 판정은 보정 **후**의 저장 CAGR(`cagrAfter`)에 대고 한다: 한 요청에 CAGR 변경과
 * 밴드 변경이 함께 오면 둘은 같은 최종 상태를 말해야 한다(요청 순서가 판정을
 * 바꾸면 미리보기와 저장이 갈린다).
 *
 * 제거(`band_remove`, design §10.8·DEC-20261214-02)는 판정할 경계가 없다 — 오버라이드를
 * 목록에서 빼면 그 셀의 밴드는 **모델이 유도한** 기본 밴드(0.5c–1.55c)로 돌아간다.
 * 기본 밴드는 사람이 정한 수가 아니므로 `0 ≤ down ≤ c ≤ up ≤ 0.25` 판정을 걸지 않는다
 * (걸면 상한이 0.1613을 넘는 셀은 오버라이드를 되돌릴 수 없다 — 사람이 넣지 않은
 * 숫자를 이유로 사람의 되돌림을 막는 셈이다). 존재 여부는 `validateChanges`가 이미 봤다.
 *
 * 레거시 예외: 이 버전에 이미 저장된 범위 밖 오버라이드는 **다른 셀의 보정을
 * 막지 않는다** — §7이 레거시 매트릭스를 읽기 전용으로 두고 §4.7이 "이미 저장된
 * 범위 밖 오버라이드는 고치지 않는다"고 정했다. 다만 **그 셀의 CAGR을 이 요청이
 * 바꾸는 경우**는 다르다: 바꾸면 저장 값이 밴드의 정의(`down ≤ c ≤ up`)를 어기게
 * 되므로 저장하지 않고 거부한다(밴드 변경을 같은 요청에 함께 보내라는 뜻이다).
 */
function applyBands(
  base: SizingMatrix,
  changes: CorrectionRequestChange[],
  cagrAfter: Record<string, Record<string, number>>,
  reason: string,
):
  | { ok: true; overrides: SizingMatrix["bandOverrides"]; edited: Set<string> }
  | { ok: false; violations: ReturnType<typeof checkBandOverride> } {
  const overrides: Record<string, CagrBand & { reason?: ProseValue }> = {};
  for (const [key, band] of Object.entries(base.bandOverrides ?? {})) {
    if (band && isFiniteNumber(band.down) && isFiniteNumber(band.up)) overrides[key] = { ...band };
  }
  const edited = new Set<string>();
  const violations: ReturnType<typeof checkBandOverride> = [];
  const baseCagrOf = (region: string, segment: string) =>
    cagrAfter[region]?.[segment] ??
    (isFiniteNumber(base.cagrBase?.[region]?.[segment]) ? (base.cagrBase[region][segment] as number) : CAGR_FALLBACK);

  for (const c of changes) {
    if (c.kind !== "band" && c.kind !== "band_remove") continue;
    const region = c.region as string;
    const segment = c.segment as string;
    if (c.kind === "band_remove") {
      // 오버라이드를 **없앤다** — 그 셀의 밴드는 이제 `bandFor`가 유도한다.
      delete overrides[`${region}|${segment}`];
      edited.add(`${region}|${segment}`);
      continue;
    }
    const down = c.down as number;
    const up = c.up as number;
    const found = checkBandOverride(region, segment, down, up, baseCagrOf(region, segment));
    if (found.length) {
      violations.push(...found);
      continue;
    }
    // 오버라이드의 `reason`은 사람이 이번에 적은 보정 사유다 — LLM이 제안했던
    // 사유보다 지금의 결정을 설명하는 문장이 맞다.
    overrides[`${region}|${segment}`] = { down, up, reason };
    edited.add(`${region}|${segment}`);
  }

  // CAGR만 바뀌어 기존 오버라이드가 성립하지 않게 되는 셀 — 저장 전에 거부한다.
  const cagrTargets = new Set(changes.filter((c) => c.kind === "cagr").map((c) => `${c.region}|${c.segment}`));
  for (const [key, band] of Object.entries(overrides)) {
    if (edited.has(key) || !cagrTargets.has(key)) continue;
    const [region, segment] = key.split("|");
    const found = checkBandOverride(region, segment, band.down, band.up, baseCagrOf(region, segment)).map((v) => ({
      ...v,
      detail: `${v.detail} (send the band change with this correction)`,
    }));
    violations.push(...found);
  }

  if (violations.length) return { ok: false, violations };
  return { ok: true, overrides: Object.keys(overrides).length ? overrides : undefined, edited };
}

/**
 * §5.4 변경 기록 — **저장된 값을 말한다**.
 *
 * 기록은 "사람이 요청한 값"이 아니라 "이 버전에 실제로 저장된 값"을 적는다:
 *  - `from`은 기준 버전에 저장돼 있던 값이다(요청 순서의 중간값이 아니다 — 앞의
 *    가중치 편집이 뒤의 편집 때문에 다시 재정규화되면 중간값은 어느 버전에도 없는 수다),
 *  - `to`는 도출이 끝난 **최종 저장 값**이다(정규화·k 재정합·잔여 패스 뒤 — 셀 표와
 *    배분 표가 보여주는 그 수),
 *  - `renormalized`는 **최종 상태에서** 움직였고 편집 대상이 아닌 값만 담는다.
 * 두 가중치 편집이 한 요청에 오면 앞의 편집은 뒤의 편집이 다시 재정규화하므로
 * "요청한 값"(예: 32)과 "저장된 값"(예: 30.231)이 갈린다. 모든 다른 권역이 0이면
 * 남은 권역의 저장 점유율은 100이므로 요청한 40이 아니라 100을 적는다.
 */
function buildChangeRecord(
  base: SizingMatrix,
  changes: CorrectionRequestChange[],
  derived: DerivedMatrix,
  anchorTotal: number,
  overridesAfter: SizingMatrix["bandOverrides"],
): MatrixCorrectionChange[] {
  const baseRegion = (code: string) => base.regions.find((r) => r.code === code);
  const baseWeight = (code: string) => baseRegion(code)?.weight ?? 0;
  const baseMix = (code: string, seg: string) => baseRegion(code)?.mix?.[seg] ?? 0;
  const { storedWeight, storedMix } = derived.structure;

  // 편집 대상 — 재정규화 목록에서 뺀다(그 값은 자기 항목이 이미 말한다).
  const weightTargets = new Set(changes.filter((c) => c.kind === "weight").map((c) => c.region as string));
  const mixTargets = new Set(changes.filter((c) => c.kind === "mix").map((c) => `${c.region}|${c.segment}`));
  const movedWeights = base.regions
    .map((r) => r.code)
    .filter((code) => !weightTargets.has(code) && storedWeight[code] !== baseWeight(code))
    .map((code) => ({ region: code, from: baseWeight(code), to: storedWeight[code] }));
  const movedMix = (code: string) =>
    Object.keys(storedMix[code] ?? {})
      .filter((seg) => !mixTargets.has(`${code}|${seg}`) && storedMix[code][seg] !== baseMix(code, seg))
      .map((seg) => ({ region: code, segment: seg, from: baseMix(code, seg), to: storedMix[code][seg] }));
  /** 첫 (종류, 권역) 항목의 위치 — 재정규화 목록을 한 번만 싣기 위한 자리. */
  const firstOf = (kind: "weight" | "mix", code?: string) =>
    changes.findIndex((c) => c.kind === kind && (code === undefined || c.region === code));

  return changes.map((c, index) => {
    if (c.kind === "anchor") return { kind: "anchor", from: base.anchor.total, to: anchorTotal };
    const code = c.region as string;
    if (c.kind === "band_remove") {
      const seg = c.segment as string;
      // 앞 = **이 버전에 저장돼 있던** 오버라이드(검증이 존재를 확인했다). 뒤는 없다 —
      // 되돌아간 밴드는 모델이 유도한 것이고, 그것을 `to`로 적으면 "이 숫자로 바꿨다"는
      // 거짓이 된다(design §10.8, DEC-20261214-02). `removed: true`가 제거를 말한다.
      const before = base.bandOverrides?.[`${code}|${seg}`];
      const beforeBand = {
        down: isFiniteNumber(before?.down) ? rate(before.down) : 0,
        up: isFiniteNumber(before?.up) ? rate(before.up) : 0,
      };
      return {
        kind: "band_remove",
        region: code,
        segment: seg,
        from: beforeBand.down,
        removed: true,
        band: { from: beforeBand, to: null, fromOverride: true },
      };
    }
    if (c.kind === "band") {
      const seg = c.segment as string;
      const key = `${code}|${seg}`;
      // 앞 = 이 버전에서 **유효했던** 밴드(오버라이드가 없으면 기본 밴드 0.5c–1.55c).
      // 뒤 = 저장된 오버라이드. `from`/`to` 스칼라는 `down` 경계다(두 경계는 `band`가 진다).
      const before = base.bandOverrides?.[key];
      const effectiveBefore = bandFor(base, code, seg);
      const after = overridesAfter?.[key] ?? { down: effectiveBefore.down, up: effectiveBefore.up };
      const beforeBand = before
        ? { down: rate(before.down), up: rate(before.up) }
        : { down: rate(effectiveBefore.down), up: rate(effectiveBefore.up) };
      const afterBand = { down: rate(after.down), up: rate(after.up) };
      return {
        kind: "band",
        region: code,
        segment: seg,
        from: beforeBand.down,
        to: afterBand.down,
        band: { from: beforeBand, to: afterBand, fromOverride: Boolean(before) },
      };
    }
    if (c.kind === "weight") {
      // 재정규화 목록은 기록에 **한 번만** 실린다(첫 가중치 항목). 같은 종류의 편집이
      // 여럿이면 최종 상태는 그 전부의 결과라 어느 한 항목의 몫으로 나눌 수 없다 —
      // 각 항목에 중복해 적으면 "이 편집이 저 값을 옮겼다"는 거짓 인과가 된다.
      const renormalized = index === firstOf("weight") ? movedWeights : [];
      return {
        kind: "weight",
        region: code,
        from: baseWeight(code),
        to: storedWeight[code],
        ...(renormalized.length ? { renormalized } : {}),
      };
    }
    const seg = c.segment as string;
    if (c.kind === "mix") {
      const renormalized = index === firstOf("mix", code) ? movedMix(code) : [];
      return {
        kind: "mix",
        region: code,
        segment: seg,
        from: baseMix(code, seg),
        to: storedMix[code]?.[seg] ?? baseMix(code, seg),
        ...(renormalized.length ? { renormalized } : {}),
      };
    }
    const from = isFiniteNumber(base.cagrBase?.[code]?.[seg]) ? (base.cagrBase[code][seg] as number) : CAGR_FALLBACK;
    return { kind: "cagr", region: code, segment: seg, from, to: derived.cagrBase[code]?.[seg] ?? (c.to as number) };
  });
}

/** §5.6 — 보정된 권역의 근거 열에 기계 노트를 덧붙인다. 문장이 보정 전 숫자를
 *  설명한 채 남으면 "텍스트와 숫자가 어긋나는" 결함이 한 층 위에서 재현된다. */
function appendRegionNote(
  adjustment: ProseValue,
  parts: string[],
  date: string,
  reason: string,
  locale = "ko",
): string {
  const base = typeof adjustment === "string" ? adjustment : legacyKoText(adjustment.code, adjustment.params);
  return `${base} ${catalogText(locale, "components.sizingCorrection.prose.appendRegionNote", {
    parts: parts.join(", "),
    date,
    reason,
  })}`;
}

const regionTotals = (
  cells: Record<string, Record<string, number>>,
  regionCodes: string[],
  segCodes: string[],
): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const r of regionCodes) out[r] = segCodes.reduce((a, s) => a + (cells[r]?.[s] ?? 0), 0);
  return out;
};

/**
 * 보정 실행 — §5.1의 다섯 단계 전체. 저장 라우트와 미리보기 라우트가 **같은
 * 함수**를 부른다(미리보기와 저장이 다른 수를 낼 수 없게, §5.5 규칙 2).
 */
export function buildCorrection(payloadIn: CorrectionPayload, req: CorrectionRequest, locale = "ko"): CorrectionResult {
  const base = payloadIn.matrix;
  if (!base || !Array.isArray(base.regions) || base.regions.length === 0) {
    return {
      ok: false,
      code: "matrix_incomplete",
      message: catalogText(locale, "components.sizingCorrection.error.incompleteMatrix"),
    };
  }
  if (!isFiniteNumber(base.anchor?.total)) {
    return {
      ok: false,
      code: "matrix_incomplete",
      message: catalogText(locale, "components.sizingCorrection.error.invalidAnchor"),
    };
  }
  const validated = validateChanges(base, req.changes);
  if (!validated.ok) return validated;

  const segs = segmentsOf(base);
  const segCodes = segs.map((s) => s.code);
  const regionCodes = base.regions.map((r) => r.code);
  const applied = applyInputs(base, validated.changes);
  const date = req.at.slice(0, 10);

  // 1) 모든 셀을 다시 유도한다 — 파이프라인과 같은 순수 함수.
  const derived = deriveMatrix({
    anchorTotal: applied.anchorTotal,
    regions: regionCodes.map((code) => ({ code, weight: applied.weights[code], mix: applied.mix[code] })),
    segmentCodes: segCodes,
    cagrInput: applied.cagr,
  });
  const baseline2026 = derived.baseline2026;
  const cagrBase = derived.cagrBase;
  // §4.7 — 밴드 오버라이드 편집은 **보정 후** CAGR에 대고 판정한다(거부이지 고정이
  // 아니다). 위반이 하나라도 있으면 아무것도 쓰지 않는다 — 미리보기도 같은 판정을
  // 하므로 화면은 저장 전에 거부를 본다.
  const bandEdit = applyBands(base, validated.changes, cagrBase, req.reason);
  if (!bandEdit.ok) {
    return {
      ok: false,
      code: "band_override_rejected",
      message:
        "A band override was rejected — the bounds must satisfy 0 ≤ down ≤ base CAGR ≤ up ≤ 0.25. Nothing was saved.",
      details: { violations: bandEdit.violations },
    };
  }
  const bandOverrides = bandEdit.overrides;
  // 변경 기록은 도출이 끝난 뒤 만든다 — 기록·changelog·권역 노트가 모두 **저장된 값**을
  // 말하게 하려면 최종 저장 수치를 알아야 한다(§5.4).
  const changeRecord = buildChangeRecord(base, validated.changes, derived, applied.anchorTotal, bandOverrides);

  // 2) 권역 레코드 — 저장 가중치·믹스, 값 기원, 근거 열 노트, 퇴화 그룹.
  // 밴드 편집·제거는 권역의 **수치** 입력이 아니므로(§4.7: 오버라이드는 셀 값의 기원이
  // 아니다) `valueOrigin`을 "user"로 바꾸지 않는다 — 근거 열 노트에는 남는다.
  const touched = new Set(
    changeRecord
      .filter((c) => c.kind !== "anchor" && c.kind !== "band" && c.kind !== "band_remove" && c.region)
      .map((c) => c.region as string),
  );
  // 재정규화로 움직인 권역 — 편집 대상이 아니어도 근거 열이 **왜** 움직였는지 말해야 한다
  // (§5.6, 수치 검토 2026-12-14). 기록에 실린 `renormalized[]`가 곧 그 목록이다.
  const movedNotes = new Map<string, string[]>();
  for (const c of changeRecord) {
    for (const x of c.renormalized ?? []) {
      const list = movedNotes.get(x.region) ?? [];
      list.push(renormalizedPart(c, x, locale));
      movedNotes.set(x.region, list);
    }
  }
  const regions = base.regions.map((r) => {
    const next: SizingMatrix["regions"][number] = {
      ...r,
      weight: derived.structure.storedWeight[r.code] ?? r.weight,
      mix: segCodes.reduce<Record<string, number>>((acc, s) => {
        acc[s] = derived.structure.storedMix[r.code]?.[s] ?? r.mix?.[s] ?? 0;
        return acc;
      }, {}),
    };
    // §5.6 — 사람이 실제 수치를 넣은 권역은 더 폴백이 아니다("user").
    if (touched.has(r.code)) next.valueOrigin = "user";
    const parts = [
      ...changeRecord.filter((c) => c.region === r.code).map((c) => notePart(c, locale)),
      ...(movedNotes.get(r.code) ?? []),
    ];
    if (parts.length) next.adjustment = appendRegionNote(r.adjustment ?? "", parts, date, req.reason, locale);
    return next;
  });
  // 3) 퇴화 재판정 — 파이프라인과 같은 입력(잔여 분배 앞의 도출값).
  markDegenerateRegions(regions, derived.reconcile.preResidualBaseline ?? baseline2026, cagrBase, segCodes);

  // 4) §5.3a — 셀에서 계산되는 저장 파생 수치를 같은 실행 안에서 다시 계산한다.
  const bottomUpLegs = rollupCagrLegs(applied.anchorTotal, baseline2026, cagrBase, regionCodes, segCodes);
  const bottomUpCagr = cagrNumberFromLegs(bottomUpLegs);
  const bottomUpCagrFields = storedCagrFields(bottomUpLegs);
  const ourCagrPct = toCagrPct(bottomUpCagr);
  const targetYear = base.externalForecast?.targetYear ?? 2030;
  const yearIndex = Math.max(1, targetYear - 2026);
  const ourSize = projectedTotal(baseline2026, cagrBase, regionCodes, segCodes, yearIndex);
  const extCagrPct = isFiniteNumber(base.externalForecast?.cagr)
    ? Math.round((base.externalForecast?.cagr as number) * 1000) / 10
    : null;
  const cagrGap = extCagrPct != null ? relativeCagrGapPct(ourCagrPct, extCagrPct) : null;
  const sizeGapPct =
    isFiniteNumber(base.externalForecast?.marketSize) && (base.externalForecast?.marketSize as number) > 0
      ? Math.round(((base.externalForecast?.marketSize as number) / ourSize - 1) * 1000) / 10
      : undefined;

  // 앵커 인용 — 규모 일치가 유지되면 격차만 새 값으로, 깨지면 인용을 걷는다
  // (파이프라인은 ±ANCHOR_CITATION_TOLERANCE_PCT 안에서만 인용을 만들므로 같은
  // 규칙을 되돌려 적용한다).
  const anchorSources = [...(base.anchor.sources ?? [])];
  let externalReferenceMatch = base.anchor.externalReferenceMatch;
  let citationNote = "";
  // 외부 전망(참조 연도·규모)이 없는 페이로드는 격차를 다시 만들 수 없다 — 손대지 않는다
  // (파이프라인은 전망이 있을 때만 인용을 만들므로 정상 페이로드에는 도달하지 않는다).
  if (externalReferenceMatch && base.externalForecast) {
    const deviation = sizeGapPct ?? Math.round((externalReferenceMatch.sizeB / ourSize - 1) * 1000) / 10;
    const citedIndex = anchorSources.findIndex((s) => {
      if (typeof s.methodology === "string") return s.methodology.startsWith("external_reference —");
      return s.methodology?.code === "payload.s1.source_note.external_reference_methodology";
    });
    if (Math.abs(deviation) <= ANCHOR_CITATION_TOLERANCE_PCT) {
      externalReferenceMatch = { ...externalReferenceMatch, deviationPct: deviation };
      if (citedIndex >= 0) {
        const cited = anchorSources[citedIndex];
        anchorSources[citedIndex] = {
          ...cited,
          methodology: `external_reference — 기록 참조 ${targetYear}년 규모 (격차 ${formatPct(deviation, { unit: "percent", signed: true })})`,
        };
      }
    } else {
      externalReferenceMatch = undefined;
      if (citedIndex >= 0) anchorSources.splice(citedIndex, 1);
      citationNote = catalogText(locale, "components.sizingCorrection.prose.citationReleased", {
        deviation: formatPct(deviation, { unit: "percent", locale }),
        tolerance: pctPoints(ANCHOR_CITATION_TOLERANCE_PCT, { unit: "percent", locale }),
      });
    }
  }

  const externalForecast = base.externalForecast
    ? {
        ...base.externalForecast,
        ourMarketSize: Math.round(ourSize * 100) / 100,
        gapPct: sizeGapPct ?? cagrGap ?? undefined,
        cagrGapPct: cagrGap ?? undefined,
        cagrBasis: sizeGapPct === undefined,
      }
    : undefined;

  const calibration = base.calibration
    ? {
        ...base.calibration,
        triggered: extCagrPct != null && isCalibrationTriggered(ourCagrPct, extCagrPct),
        ourCagrPct,
        gapPct: cagrGap ?? null,
        // 직전 버전(기준 버전)의 격차가 이 보정 버전의 "이전"이다 (§5.3a).
        previousGapPct: base.calibration.gapPct ?? null,
        overshoot:
          buildOvershootSignal({
            ourCagrPct,
            externalCagrPct: extCagrPct ?? 0,
            acceptedImpactSumPct: base.calibration.overshoot?.acceptedImpactSumPct ?? 0,
            runStartFeasibleRatio: base.calibration.overshoot?.feasibleRatio ?? null,
          }) ?? undefined,
      }
    : undefined;

  // 5) 변경 기록 (§5.4) — 누적 목록에 하나 더한다.
  const prior = base.corrections ?? [];
  const record: MatrixCorrectionRecord = {
    seq: (prior[prior.length - 1]?.seq ?? 0) + 1,
    version_no: req.new_version_no,
    at: req.at,
    by: req.by,
    reason: req.reason,
    changes: changeRecord,
  };

  const changelog = catalogText(locale, "components.sizingCorrection.prose.changelog", {
    version: req.new_version_no,
    count: changeRecord.length,
    by: req.by,
    date,
    changes: changeRecord.map((c) => changePart(c, locale)).join("; "),
  });

  const anchorNext: SizingMatrix["anchor"] = { ...base.anchor, total: applied.anchorTotal, sources: anchorSources };
  if (externalReferenceMatch) anchorNext.externalReferenceMatch = externalReferenceMatch;
  else delete anchorNext.externalReferenceMatch;
  const matrix: SizingMatrix = {
    ...base,
    anchor: anchorNext,
    regions,
    baseline2026,
    cagrBase,
    consistency: { ...base.consistency, bottomUpCagr: toCagrPct(bottomUpCagr), ...bottomUpCagrFields },
    ...(externalForecast ? { externalForecast } : {}),
    ...(calibration ? { calibration } : {}),
    corrections: [...prior, record],
  };
  // §4.7 — 편집(과 이어받은) 오버라이드를 저장하고, **제거로 전부 사라졌으면 키를 없앤다**.
  // `...base`가 이전 버전의 오버라이드를 그대로 데려오므로 여기서 명시적으로 정해야 한다 —
  // 그러지 않으면 제거가 저장 단계에서 조용히 되살아난다(화면은 지웠다는데 저장은 아니다).
  if (bandOverrides) matrix.bandOverrides = bandOverrides;
  else delete matrix.bandOverrides;
  // 6) 저장 전 정합 점검 (결정 3, §4.3 — 보정 경로는 저장 값을 그대로 본다).
  //
  // **왜 저장 값을 판정해도 되는가** (수치 판정, design §4.3·§10 편차 2): 이 경로의
  // 셀은 방금 `deriveMatrix`가 만든 값이고 그 안에 격자 잔여 패스가 들어 있다. 즉
  // 파이프라인이 `REGION_SHARE`만 잔여 패스 **앞** 값(preResidualBaseline)으로 보는
  // 것과 달리, 여기서는 잔여 패스 **뒤** 저장 셀이 그대로 판정 대상이다. 두 기준선의
  // 차이는 잔여 패스가 칸을 0.001B 격자로 옮긴 양뿐이고, 그 드리프트는 허용치보다
  // 항상 작다 — 드리프트/허용치 ≤ n/(n+1) < 1 (n = 권역 수, 모든 n·s·앵커에서 성립;
  // 27,586건 보정 실측에서 불일치 0건). 그러니 정상 매트릭스가 잔여 패스 때문에
  // 거부되는 일은 없고, 쓰기 경로는 "자기가 저장할 값"을 판정한다. 이 성질은
  // tests/unit/sizing-correction.test.ts의 잔여 패스 회귀 테스트가 고정한다.
  const detailedConsistency = checkMatrixConsistencyDetailed(matrix);
  const warnings: ConsistencyWarning[] = [...detailedConsistency.warnings];
  const violations: CorrectionViolation[] = [
    ...detailedConsistency.violations,
    ...checkSegmentAxis(matrix).map((v) => ({ ...v, code: "SEGMENT_AXIS" })),
  ];
  const unpinMode = req.mode === "unpin";
  let unpinned = false;
  if (base.sourcePinning) {
    if (unpinMode) {
      // D-8 mode 2 — deliberate unpin: state unpinned, coherence not_applicable
      // with the reason, never "pass". Not a violation; no failure-store row.
      matrix.sourcePinning = {
        ...base.sourcePinning,
        state: "unpinned",
        coherence: {
          ...(base.sourcePinning.coherence ?? { status: "not_applicable" }),
          status: "not_applicable",
          reason: req.reason,
        },
        waived: false,
        waiver: base.sourcePinning.waiver ?? null,
      };
      unpinned = true;
    } else {
      // D-8 mode 1 — keep pinning: anchor invariant + coherence / country /
      // section-scope gates re-run on the corrected matrix.
      const gate = checkMatrixPinningGates(matrix, { mode: "keep" });
      const updatedPin = {
        ...base.sourcePinning,
        ...(gate.coherence ? { coherence: gate.coherence } : {}),
        ...(gate.degraded
          ? {
              state: "degraded" as const,
              degradation: gate.degradation ?? {
                code: "segment_source_divergence",
                detail: catalogText(locale, "payload.s1.degradation.segment_source_divergence"),
              },
            }
          : {}),
      };
      matrix.sourcePinning = updatedPin;
      for (const v of gate.violations) violations.push({ code: v.code, detail: v.detail });
      warnings.push(...(gate.warnings as ConsistencyWarning[]));
    }
  }
  const sectionScope = checkSectionScope(matrix);
  for (const v of sectionScope) {
    violations.push({ code: v.code, detail: v.detail, ...(v.segment ? { segment: v.segment } : {}) });
  }
  warnings.push(...sectionScope.warnings);
  if (warnings.length > 0) {
    matrix.consistency = {
      ...matrix.consistency,
      warnings: [...(base.consistency?.warnings ?? []), ...warnings].filter(
        (w, i, arr) => arr.findIndex((x) => x.code === w.code && x.detail === w.detail) === i,
      ),
    };
  }
  const sections = sectionScope.sections;
  const remedy = catalogText(locale, "components.sizingCorrection.prose.remedy");

  // 7) 페이로드 — 요약·스코프는 유지하고 기계 사실만 덧붙인다(§5.3b).
  const stepSummaries = (payloadIn.stepSummaries ?? []).map((s) => ({ ...s }));
  if (unpinned) {
    const fact = catalogText(locale, "components.sizingCorrection.prose.unpinFact", {
      version: req.new_version_no,
      reason: req.reason,
    });
    for (const step of [3, 4, 5]) {
      const row = stepSummaries.find((s) => s.step === step);
      if (row) row.summary += fact;
    }
  }
  const factSuffix = catalogText(locale, "components.sizingCorrection.prose.factSuffix", {
    version: req.new_version_no,
    changes: changeRecord.map((c) => changePart(c, locale)).join("; "),
  });
  for (const step of [3, 4, 5]) {
    const row = stepSummaries.find((s) => s.step === step);
    if (row) row.summary += factSuffix;
  }
  // 인용이 걷힌 사실(§5.3b) — LLM 서술은 유지하고 기계 사실만 덧붙인다.
  if (citationNote) {
    const row = stepSummaries.find((s) => s.step === 5);
    if (row) row.summary += citationNote;
  }
  // §5.3b — LLM이 쓴 격차 서술(gapAnalysis·newDrivers)은 다시 계산할 수 없다.
  // 값을 유지하되 "보정 전 생성"임을 저장 문자열에 밝힌다(변경 기록은 §5.4의
  // 정확한 필드만 담으므로 표시는 서술 옆에 둔다 — 재생성은 다음 재분석의 일).
  if (externalForecast && (externalForecast.gapAnalysis || externalForecast.newDrivers?.length)) {
    const row = stepSummaries.find((s) => s.step === 5);
    if (row) row.summary += catalogText(locale, "components.sizingCorrection.prose.gapNarrativePreCorrection");
  }
  const scope = {
    regions: positiveWeightRegions(regions),
    segments: segCodes,
    unit_basis: payloadIn.scope?.unit_basis ?? null,
  };
  const payload: CorrectionPayload = {
    ...payloadIn,
    matrix: { ...matrix, scope },
    stepSummaries,
    scope,
    // Source locale of the new version — the requester's resolved locale.
    meta: {
      ...(payloadIn.meta && typeof payloadIn.meta === "object" ? (payloadIn.meta as Record<string, unknown>) : {}),
      outputLocale: locale,
    },
  };

  // 8) 미리보기 (§5.5) — 같은 계산에서 나온다.
  const fromTotals = regionTotals(base.baseline2026 ?? {}, regionCodes, segCodes);
  const toTotals = regionTotals(baseline2026, regionCodes, segCodes);
  const grandFrom = regionCodes.reduce((a, r) => a + fromTotals[r], 0);
  const grandTo = regionCodes.reduce((a, r) => a + toTotals[r], 0);
  const renormalizedRegions = new Set(changeRecord.flatMap((c) => (c.renormalized ?? []).map((x) => x.region)));
  const previewRegions: CorrectionPreviewRegion[] = regions.map((r) => ({
    code: r.code,
    label: r.label,
    weightFrom: base.regions.find((b) => b.code === r.code)?.weight ?? r.weight,
    weightTo: r.weight,
    renormalized: renormalizedRegions.has(r.code) && !touched.has(r.code),
    total2026From: fromTotals[r.code] ?? 0,
    total2026To: toTotals[r.code] ?? 0,
    shareTo: grandTo > 0 ? Math.round((toTotals[r.code] / grandTo) * 1000) / 10 : 0,
  }));
  const previewCells: CorrectionPreviewCell[] = [];
  for (const r of regionCodes) {
    for (const s of segCodes) {
      const key = `${r}|${s}`;
      const from = base.baseline2026?.[r]?.[s] ?? 0;
      const to = baseline2026[r]?.[s] ?? 0;
      const cagr = cagrBase[r]?.[s] ?? 0;
      const cagrFrom = isFiniteNumber(base.cagrBase?.[r]?.[s]) ? (base.cagrBase[r][s] as number) : CAGR_FALLBACK;
      const bandBefore = base.bandOverrides?.[key] ?? null;
      const bandAfter = bandOverrides?.[key] ?? null;
      const band =
        bandBefore || bandAfter
          ? {
              from: bandBefore ? { down: bandBefore.down, up: bandBefore.up } : null,
              to: bandAfter ? { down: bandAfter.down, up: bandAfter.up } : null,
            }
          : undefined;
      previewCells.push({
        region: r,
        segment: s,
        from,
        to,
        cagr,
        cagrFrom,
        proj2030From: Math.round(from * (1 + cagrFrom) ** 4 * 1000) / 1000,
        proj2030To: Math.round(to * (1 + cagr) ** 4 * 1000) / 1000,
        ...(band ? { band } : {}),
      });
    }
  }
  const total2030To = projectedTotal(baseline2026, cagrBase, regionCodes, segCodes, 4);
  const total2030From = projectedTotal(base.baseline2026 ?? {}, base.cagrBase ?? {}, regionCodes, segCodes, 4);
  const bottomUpFrom = rollupCagr(
    base.anchor.total,
    base.baseline2026 ?? {},
    base.cagrBase ?? {},
    regionCodes,
    segCodes,
    4,
  );
  const preview: CorrectionPreview = {
    base_version_no: req.base_version_no,
    new_version_no: req.new_version_no,
    anchor: { from: base.anchor.total, to: applied.anchorTotal },
    regions: previewRegions,
    segments: segs.map((s) => ({ code: s.code, label: s.label })),
    cells: previewCells,
    summary: {
      total2026From: Math.round(grandFrom * 1000) / 1000,
      total2026To: Math.round(grandTo * 1000) / 1000,
      total2030From: Math.round(total2030From * 1000) / 1000,
      total2030To: Math.round(total2030To * 1000) / 1000,
      bottomUpCagrFrom: toCagrPct(bottomUpFrom),
      bottomUpCagrTo: toCagrPct(bottomUpCagr),
      // A reversed side is shown with its legs in the preview instead of as one headline.
      ...(base.consistency?.bottomUpCagrBasis ? { bottomUpCagrFromBasis: base.consistency.bottomUpCagrBasis } : {}),
      ...(base.consistency?.bottomUpCagrLegs ? { bottomUpCagrFromLegs: base.consistency.bottomUpCagrLegs } : {}),
      bottomUpCagrToBasis: bottomUpCagrFields.bottomUpCagrBasis,
      ...(bottomUpCagrFields.bottomUpCagrLegs ? { bottomUpCagrToLegs: bottomUpCagrFields.bottomUpCagrLegs } : {}),
      externalGapFrom: base.externalForecast?.gapPct ?? null,
      externalGapTo: externalForecast?.gapPct ?? base.externalForecast?.gapPct ?? null,
      calibrationTriggeredFrom: base.calibration?.triggered ?? false,
      calibrationTriggeredTo: calibration?.triggered ?? false,
      loopStateChanged: (base.calibration?.triggered ?? false) !== (calibration?.triggered ?? false),
    },
    changes: changeRecord,
    consistency: violations,
    warnings,
    sections,
    remedy,
  };
  return {
    ok: true,
    outcome: {
      payload,
      matrix,
      record,
      changelog,
      violations,
      preview,
      warnings,
      sections,
      unpinned,
      ...(unpinned ? { unpinReason: req.reason } : {}),
    },
  };
}
